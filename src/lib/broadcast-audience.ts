import type { SupabaseClient } from '@supabase/supabase-js';

import { fetchAllInChunks, fetchAllPages } from '@/lib/supabase/paged-query';
import { fetchSuppressedContactIds } from '@/lib/contacts/consent';
import type { Contact } from '@/types';

export type CustomFieldOperator = 'is' | 'is_not' | 'contains';

export interface CustomFieldFilter {
  fieldId: string;
  operator: CustomFieldOperator;
  value: string;
}

export type AudienceType = 'all' | 'tags' | 'custom_field' | 'csv' | 'segment' | 'retarget';

/** Saved audience filter (migration 064, contact_segments.filter). */
export interface SegmentFilter {
  /** Contacts with ANY of these tags. Empty/absent = no tag condition. */
  tagIds?: string[];
  /** Contacts with any of these tags are left out. */
  excludeTagIds?: string[];
  customField?: CustomFieldFilter | null;
  /** Only contacts with chat activity in the last N days. */
  activeWithinDays?: number | null;
}

/** Statuses of a past broadcast's recipients that can be retargeted. */
export type RetargetStatus = 'failed' | 'sent' | 'delivered' | 'read' | 'replied';

export interface RetargetConfig {
  broadcastId: string;
  /** Recipient statuses to resend to (status is the furthest step reached). */
  statuses: RetargetStatus[];
}

export interface CsvAudienceRow {
  phone: string;
  name?: string;
}

export interface AudienceConfig {
  type: AudienceType;
  tagIds?: string[];
  customField?: CustomFieldFilter;
  csvContacts?: CsvAudienceRow[];
  excludeTagIds?: string[];
  /**
   * Brand scoping: only contacts that have a conversation on this
   * WhatsApp number (Decordec, RMC, Saze Home …). Null/undefined = no
   * restriction. Ignored for CSV uploads, which are an explicit list.
   */
  brandConfigId?: string | null;
  /**
   * The number the broadcast sends from. When set, contacts who opted
   * out of that brand, and blocked contacts, are left out (migration
   * 063). Applies to every audience type, CSV included.
   */
  suppressConfigId?: string | null;
  /** type 'segment': the saved filter (copied in when the segment is picked). */
  segment?: SegmentFilter | null;
  /** Saved segment id, for the record on the broadcast row. */
  segmentId?: string | null;
  /** type 'retarget': recipients of a past broadcast, by status. */
  retarget?: RetargetConfig | null;
}

/** Contacts with chat activity (any direction) in the last `days` days. */
export function fetchRecentlyActiveContactIds(
  db: SupabaseClient,
  days: number,
  whatsappConfigId?: string | null,
  now: Date = new Date(),
): Promise<Set<string>> {
  return withContext('recent activity', async () => {
    const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
    const rows = await fetchAllPages<{ contact_id: string }>((from, to) => {
      let q = db.from('conversations').select('contact_id').gte('last_message_at', since);
      if (whatsappConfigId) q = q.eq('whatsapp_config_id', whatsappConfigId);
      return q.order('id').range(from, to);
    });
    return new Set(rows.map((r) => r.contact_id).filter(Boolean));
  });
}

/** Recipients of a past broadcast whose status is one of `statuses`. */
export function fetchRetargetContactIds(
  db: SupabaseClient,
  retarget: RetargetConfig,
): Promise<Set<string>> {
  return withContext('retarget recipients', async () => {
    if (retarget.statuses.length === 0) return new Set<string>();
    const rows = await fetchAllPages<{ contact_id: string | null }>((from, to) =>
      db
        .from('broadcast_recipients')
        .select('contact_id')
        .eq('broadcast_id', retarget.broadcastId)
        .in('status', retarget.statuses)
        .order('id')
        .range(from, to),
    );
    return new Set(rows.map((r) => r.contact_id).filter((id): id is string => Boolean(id)));
  });
}

/**
 * Contact ids a saved segment matches, narrowed to the brand when one
 * is given. Conditions combine with AND; tags inside the tag list OR.
 */
export async function fetchSegmentContactIds(
  db: SupabaseClient,
  filter: SegmentFilter,
  brand: Set<string> | null,
  brandConfigId?: string | null,
): Promise<Set<string>> {
  let ids: Set<string> | null = brand ? new Set(brand) : null;
  if (filter.tagIds && filter.tagIds.length > 0) {
    ids = intersect(await fetchTaggedContactIds(db, filter.tagIds), ids);
  }
  if (filter.customField?.fieldId) {
    ids = intersect(await fetchCustomFieldContactIds(db, filter.customField), ids);
  }
  if (filter.activeWithinDays && filter.activeWithinDays > 0) {
    ids = intersect(
      await fetchRecentlyActiveContactIds(db, filter.activeWithinDays, brandConfigId),
      ids,
    );
  }
  if (!ids) {
    ids = new Set((await fetchAllContacts(db)).map((c) => c.id));
  }
  if (filter.excludeTagIds && filter.excludeTagIds.length > 0) {
    const out = await fetchTaggedContactIds(db, filter.excludeTagIds);
    for (const id of out) ids.delete(id);
  }
  return ids;
}

/** Ids for the audience types resolved as an explicit id set. */
async function fetchListAudienceIds(
  db: SupabaseClient,
  audience: AudienceConfig,
  brand: Set<string> | null,
): Promise<Set<string> | undefined> {
  if (audience.type === 'segment') {
    if (!audience.segment) return new Set();
    return fetchSegmentContactIds(db, audience.segment, brand, audience.brandConfigId);
  }
  if (audience.type === 'retarget') {
    // An explicit list of past recipients: not narrowed by brand.
    if (!audience.retarget) return new Set();
    return fetchRetargetContactIds(db, audience.retarget);
  }
  return undefined;
}

export function fetchBrandContactIds(
  db: SupabaseClient,
  whatsappConfigId: string,
): Promise<Set<string>> {
  return withContext('brand contacts', async () => {
    const rows = await fetchAllPages<{ contact_id: string }>((from, to) =>
      db
        .from('conversations')
        .select('contact_id')
        .eq('whatsapp_config_id', whatsappConfigId)
        .order('id')
        .range(from, to),
    );
    const ids = new Set(rows.map((row) => row.contact_id).filter(Boolean));
    // Contacts imported or added straight into this brand (migration
    // 063) belong to it even before they have a conversation. Tolerates
    // the column not existing yet.
    try {
      const owned = await fetchAllPages<{ id: string }>((from, to) =>
        db
          .from('contacts')
          .select('id')
          .eq('brand_config_id', whatsappConfigId)
          .order('id')
          .range(from, to),
      );
      for (const row of owned) ids.add(row.id);
    } catch {
      // pre-063 database: conversations alone decide the brand
    }
    return ids;
  });
}

function intersect(a: Set<string>, b: Set<string> | null): Set<string> {
  if (!b) return a;
  const out = new Set<string>();
  for (const id of a) if (b.has(id)) out.add(id);
  return out;
}

async function withContext<T>(label: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to fetch ${label}: ${message}`);
  }
}

export function fetchTaggedContactIds(
  db: SupabaseClient,
  tagIds: readonly string[],
): Promise<Set<string>> {
  return withContext('contact tags', async () => {
    const rows = await fetchAllInChunks<{ contact_id: string }, string>(
      tagIds,
      (slice, from, to) =>
        db
          .from('contact_tags')
          .select('contact_id')
          .in('tag_id', slice)
          .order('id')
          .range(from, to),
    );
    return new Set(rows.map((row) => row.contact_id));
  });
}

export function fetchCustomFieldContactIds(
  db: SupabaseClient,
  filter: CustomFieldFilter,
): Promise<Set<string>> {
  return withContext('custom field matches', async () => {
    const { fieldId, operator, value } = filter;
    const rows = await fetchAllPages<{ contact_id: string }>((from, to) => {
      let query = db
        .from('contact_custom_values')
        .select('contact_id')
        .eq('custom_field_id', fieldId);
      if (operator === 'is') query = query.eq('value', value);
      else if (operator === 'is_not') query = query.neq('value', value);
      else query = query.ilike('value', `%${value}%`);
      return query.order('id').range(from, to);
    });
    return new Set(rows.map((row) => row.contact_id));
  });
}

export function fetchContactsByIds(
  db: SupabaseClient,
  ids: readonly string[],
): Promise<Contact[]> {
  return withContext('contacts', () =>
    fetchAllInChunks<Contact, string>(ids, (slice, from, to) =>
      db.from('contacts').select('*').in('id', slice).order('id').range(from, to),
    ),
  );
}

export function fetchAllContacts(db: SupabaseClient): Promise<Contact[]> {
  return withContext('contacts', () =>
    fetchAllPages<Contact>((from, to) =>
      db.from('contacts').select('*').order('id').range(from, to),
    ),
  );
}

async function fetchExcludedIds(
  db: SupabaseClient,
  audience: AudienceConfig,
): Promise<Set<string>> {
  const excluded =
    audience.excludeTagIds && audience.excludeTagIds.length > 0
      ? await fetchTaggedContactIds(db, audience.excludeTagIds)
      : new Set<string>();
  if (audience.suppressConfigId !== undefined) {
    for (const id of await fetchSuppressedContactIds(db, audience.suppressConfigId)) {
      excluded.add(id);
    }
  }
  return excluded;
}

function hasCustomFieldFilter(
  audience: AudienceConfig,
): audience is AudienceConfig & { customField: CustomFieldFilter } {
  return Boolean(audience.customField?.fieldId);
}

async function fetchAudienceContactIds(
  db: SupabaseClient,
  audience: AudienceConfig,
): Promise<Set<string> | null> {
  if (audience.type === 'tags' && audience.tagIds && audience.tagIds.length > 0) {
    return fetchTaggedContactIds(db, audience.tagIds);
  }
  if (audience.type === 'custom_field' && hasCustomFieldFilter(audience)) {
    return fetchCustomFieldContactIds(db, audience.customField);
  }
  return null;
}

export async function resolveAudienceContacts(
  db: SupabaseClient,
  audience: AudienceConfig,
  resolveCsv: (rows: CsvAudienceRow[]) => Promise<Contact[]>,
): Promise<Contact[]> {
  const excluded = await fetchExcludedIds(db, audience);
  const keep = (contact: Contact) => !excluded.has(contact.id);

  if (audience.type === 'csv') {
    if (!audience.csvContacts) return [];
    return (await resolveCsv(audience.csvContacts)).filter(keep);
  }

  const brand = audience.brandConfigId
    ? await fetchBrandContactIds(db, audience.brandConfigId)
    : null;

  const listIds = await fetchListAudienceIds(db, audience, brand);
  if (listIds) {
    const wantedList = [...listIds].filter((id) => !excluded.has(id));
    return wantedList.length ? fetchContactsByIds(db, wantedList) : [];
  }

  if (audience.type === 'all') {
    if (!brand) return (await fetchAllContacts(db)).filter(keep);
    const wantedBrand = [...brand].filter((id) => !excluded.has(id));
    return wantedBrand.length ? fetchContactsByIds(db, wantedBrand) : [];
  }

  const rawIds = await fetchAudienceContactIds(db, audience);
  if (!rawIds) return [];
  const ids = intersect(rawIds, brand);
  const wanted = [...ids].filter((id) => !excluded.has(id));
  if (wanted.length === 0) return [];
  return fetchContactsByIds(db, wanted);
}

export async function countAudience(
  db: SupabaseClient,
  audience: AudienceConfig,
): Promise<number | null> {
  if (audience.type === 'csv') {
    return audience.csvContacts && audience.csvContacts.length > 0
      ? audience.csvContacts.length
      : null;
  }

  const brand = audience.brandConfigId
    ? await fetchBrandContactIds(db, audience.brandConfigId)
    : null;

  const listIds = await fetchListAudienceIds(db, audience, brand);
  if (listIds) {
    const excluded = await fetchExcludedIds(db, audience);
    let size = 0;
    for (const id of listIds) if (!excluded.has(id)) size++;
    return size;
  }

  if (audience.type === 'all' && brand) {
    const excluded = await fetchExcludedIds(db, audience);
    let size = 0;
    for (const id of brand) if (!excluded.has(id)) size++;
    return size;
  }

  if (audience.type === 'all') {
    const { count, error } = await db
      .from('contacts')
      .select('id', { count: 'exact', head: true });
    if (error) throw new Error(`Failed to count contacts: ${error.message}`);
    const total = count ?? 0;
    const excluded = await fetchExcludedIds(db, audience);
    return Math.max(0, total - excluded.size);
  }

  if (audience.type === 'custom_field' && !audience.customField?.value) {
    return null;
  }

  const rawIds = await fetchAudienceContactIds(db, audience);
  if (!rawIds) return null;
  const ids = intersect(rawIds, brand);
  const excluded = await fetchExcludedIds(db, audience);
  let size = 0;
  for (const id of ids) if (!excluded.has(id)) size++;
  return size;
}
