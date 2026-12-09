import type { SupabaseClient } from '@supabase/supabase-js';

import { fetchAllPages } from '@/lib/supabase/paged-query';

/**
 * Consent handling per brand (WhatsApp number), migration 063.
 *
 * A customer who sends one of a number's opt-out words (STOP,
 * UNSUBSCRIBE … configurable per number) is opted out of that brand
 * only. Broadcasts from that number skip them until they send an
 * opt-in word (START …) or a member opts them back in.
 */

export const DEFAULT_OPT_OUT_KEYWORDS = ['STOP', 'UNSUBSCRIBE'];
export const DEFAULT_OPT_IN_KEYWORDS = ['START', 'SUBSCRIBE'];

export type ConsentAction = 'opt_out' | 'opt_in';

/** Uppercase, trim, drop surrounding punctuation and inner extra spaces. */
export function normalizeKeyword(text: string): string {
  return text
    .normalize('NFKC')
    .trim()
    .replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, '')
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

/** Parse a comma/newline separated keyword list typed in settings. */
export function parseKeywordList(input: string): string[] {
  const seen = new Set<string>();
  for (const part of input.split(/[,\n]/)) {
    const k = normalizeKeyword(part);
    if (k) seen.add(k);
  }
  return [...seen];
}

/**
 * Whether an inbound message is a consent keyword. The WHOLE message
 * must be the keyword ("stop", "Stop!", " STOP ") — a sentence that
 * merely contains the word ("don't stop the delivery") is not a match.
 * Opt-out wins if a word is somehow in both lists.
 */
export function matchConsentKeyword(
  text: string | null | undefined,
  optOutKeywords: readonly string[] | null | undefined,
  optInKeywords: readonly string[] | null | undefined,
): { action: ConsentAction; keyword: string } | null {
  if (!text) return null;
  const msg = normalizeKeyword(text);
  if (!msg || msg.length > 40) return null;
  const outs = (optOutKeywords ?? DEFAULT_OPT_OUT_KEYWORDS).map(normalizeKeyword);
  if (outs.includes(msg)) return { action: 'opt_out', keyword: msg };
  const ins = (optInKeywords ?? DEFAULT_OPT_IN_KEYWORDS).map(normalizeKeyword);
  if (ins.includes(msg)) return { action: 'opt_in', keyword: msg };
  return null;
}

/**
 * Contacts who must not get marketing from this number: opted out of
 * the brand, or blocked account-wide. Tolerates the 063 migration not
 * being applied yet (returns an empty set and logs), so broadcasts keep
 * working on a database that hasn't been migrated.
 */
export async function fetchSuppressedContactIds(
  db: SupabaseClient,
  whatsappConfigId: string | null | undefined,
): Promise<Set<string>> {
  const out = new Set<string>();
  try {
    if (whatsappConfigId) {
      const optOuts = await fetchAllPages<{ contact_id: string }>((from, to) =>
        db
          .from('contact_opt_outs')
          .select('contact_id')
          .eq('whatsapp_config_id', whatsappConfigId)
          .order('id')
          .range(from, to),
      );
      for (const r of optOuts) out.add(r.contact_id);
    }
    const blocked = await fetchAllPages<{ id: string }>((from, to) =>
      db.from('contacts').select('id').eq('blocked', true).order('id').range(from, to),
    );
    for (const r of blocked) out.add(r.id);
  } catch (err) {
    console.warn(
      '[consent] could not load opt-outs/blocked contacts (is migration 063 applied?):',
      err instanceof Error ? err.message : err,
    );
  }
  return out;
}

/**
 * Record where newly created contacts came from and which brand they
 * belong to (migration 063). A separate best-effort UPDATE after the
 * insert, never part of it, so creating contacts keeps working on a
 * database that hasn't run 063 yet. Never throws.
 */
export async function stampContactOrigin(
  db: SupabaseClient,
  contactIds: readonly string[],
  origin: { source: 'whatsapp' | 'import' | 'manual' | 'api' | 'broadcast_csv'; brandId?: string | null },
): Promise<void> {
  if (contactIds.length === 0) return;
  const patch: Record<string, unknown> = { source: origin.source };
  if (origin.brandId) patch.brand_config_id = origin.brandId;
  try {
    for (let i = 0; i < contactIds.length; i += 100) {
      const { error } = await db
        .from('contacts')
        .update(patch)
        .in('id', contactIds.slice(i, i + 100));
      if (error) throw new Error(error.message);
    }
  } catch (err) {
    console.warn(
      '[contacts] could not record contact origin (is migration 063 applied?):',
      err instanceof Error ? err.message : err,
    );
  }
}
