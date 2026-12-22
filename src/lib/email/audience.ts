// ============================================================
// Email campaign audience for one brand.
//
// Who counts as a brand's audience (like a Zoho Campaigns list built
// from that site's leads):
//   * people who sent a lead through the brand's website forms, and
//   * contacts the brand brought in some other way (lead_brand_id, or
//     a chat on the brand's WhatsApp number via brand_config_id),
// minus anyone blocked, anyone unsubscribed from THIS brand, and
// contacts without an email address. Lead filters (type, channel,
// status, date) narrow it to matching leads; a tag filter keeps only
// contacts carrying one of the tags.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

export interface AudienceFilter {
  lead_types?: string[];
  lead_channels?: string[];
  lead_statuses?: string[];
  tag_ids?: string[];
  created_after?: string | null;
}

export interface AudienceMember {
  email: string;
  name: string | null;
  company: string | null;
  contact_id: string | null;
}

const PAGE = 1000;
const MAX_AUDIENCE = 50_000;

export function sanitizeAudience(raw: unknown): AudienceFilter {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const list = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()).slice(0, 50) : [];
  const out: AudienceFilter = {
    lead_types: list(r.lead_types),
    lead_channels: list(r.lead_channels),
    lead_statuses: list(r.lead_statuses),
    tag_ids: list(r.tag_ids).filter((x) => /^[0-9a-f-]{36}$/i.test(x)),
  };
  if (typeof r.created_after === 'string' && !Number.isNaN(Date.parse(r.created_after))) {
    out.created_after = new Date(r.created_after).toISOString();
  }
  return out;
}

const validEmail = (e: string | null | undefined): e is string =>
  !!e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

async function pageAll<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; out.length < MAX_AUDIENCE; from += PAGE) {
    const { data, error } = await fetchPage(from, from + PAGE - 1);
    if (error) throw new Error(String((error as { message?: string }).message ?? error));
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

export async function resolveAudience(
  db: SupabaseClient,
  accountId: string,
  brand: { id: string; whatsapp_config_id: string | null },
  filter: AudienceFilter,
): Promise<AudienceMember[]> {
  const leadFiltered =
    !!filter.lead_types?.length || !!filter.lead_channels?.length || !!filter.lead_statuses?.length || !!filter.created_after;

  type ContactRow = { id: string; email: string | null; name: string | null; company: string | null; blocked: boolean };
  const byEmail = new Map<string, AudienceMember>();
  const contactIds = new Set<string>();

  // 1. Leads of this brand.
  const leads = await pageAll<{ email: string | null; name: string | null; company: string | null; contact_id: string | null }>((from, to) => {
    let q = db
      .from('leads')
      .select('email, name, company, contact_id')
      .eq('account_id', accountId)
      .eq('brand_id', brand.id)
      .not('email', 'is', null)
      .neq('status', 'junk');
    if (filter.lead_types?.length) q = q.in('lead_type', filter.lead_types);
    if (filter.lead_channels?.length) q = q.in('lead_channel', filter.lead_channels);
    if (filter.lead_statuses?.length) q = q.in('status', filter.lead_statuses);
    if (filter.created_after) q = q.gte('created_at', filter.created_after);
    return q.order('created_at', { ascending: false }).range(from, to);
  });
  for (const l of leads) {
    if (!validEmail(l.email)) continue;
    const key = l.email.trim().toLowerCase();
    if (!byEmail.has(key)) byEmail.set(key, { email: key, name: l.name, company: l.company, contact_id: l.contact_id });
    if (l.contact_id) contactIds.add(l.contact_id);
  }

  // 2. Other contacts of this brand (only when no lead filter is set).
  //    A contact whose only leads for this brand are marked junk stays out.
  if (!leadFiltered) {
    const junk = await pageAll<{ contact_id: string | null; email: string | null }>((from, to) =>
      db
        .from('leads')
        .select('contact_id, email')
        .eq('account_id', accountId)
        .eq('brand_id', brand.id)
        .eq('status', 'junk')
        .range(from, to),
    );
    const junkContacts = new Set(junk.map((j) => j.contact_id).filter((id): id is string => !!id && !contactIds.has(id)));
    const junkEmails = new Set(junk.map((j) => j.email?.trim().toLowerCase()).filter((e): e is string => !!e && !byEmail.has(e)));

    const ors = [`lead_brand_id.eq.${brand.id}`];
    if (brand.whatsapp_config_id) ors.push(`brand_config_id.eq.${brand.whatsapp_config_id}`);
    const contacts = await pageAll<ContactRow>((from, to) =>
      db
        .from('contacts')
        .select('id, email, name, company, blocked')
        .eq('account_id', accountId)
        .or(ors.join(','))
        .not('email', 'is', null)
        .order('created_at', { ascending: false })
        .range(from, to),
    );
    for (const c of contacts) {
      if (!validEmail(c.email)) continue;
      const key = c.email.trim().toLowerCase();
      if (junkContacts.has(c.id) || junkEmails.has(key)) continue;
      contactIds.add(c.id);
      const existing = byEmail.get(key);
      if (existing) {
        existing.contact_id = existing.contact_id ?? c.id;
        existing.name = c.name || existing.name;
      } else {
        byEmail.set(key, { email: key, name: c.name, company: c.company, contact_id: c.id });
      }
    }
  }

  // 3. Drop blocked contacts; apply the tag filter.
  const ids = [...contactIds];
  const blocked = new Set<string>();
  const tagged = new Set<string>();
  for (let i = 0; i < ids.length; i += 300) {
    const chunk = ids.slice(i, i + 300);
    const { data } = await db.from('contacts').select('id, blocked').in('id', chunk);
    for (const r of data ?? []) if (r.blocked) blocked.add(r.id as string);
    if (filter.tag_ids?.length) {
      const { data: t } = await db.from('contact_tags').select('contact_id').in('contact_id', chunk).in('tag_id', filter.tag_ids);
      for (const r of t ?? []) tagged.add(r.contact_id as string);
    }
  }

  // 4. Drop unsubscribes for this brand.
  const unsub = await pageAll<{ email: string }>((from, to) =>
    db.from('email_unsubscribes').select('email').eq('brand_id', brand.id).range(from, to),
  );
  const unsubscribed = new Set(unsub.map((u) => u.email.trim().toLowerCase()));

  const out: AudienceMember[] = [];
  for (const m of byEmail.values()) {
    if (unsubscribed.has(m.email)) continue;
    if (m.contact_id && blocked.has(m.contact_id)) continue;
    if (filter.tag_ids?.length && (!m.contact_id || !tagged.has(m.contact_id))) continue;
    out.push(m);
  }
  return out;
}
