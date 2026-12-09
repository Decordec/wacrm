import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Validate a brand id (whatsapp_config.id) sent by a client before a
 * service-role write stamps it on a record. Returns:
 *   - `undefined` when the body didn't mention the field (leave as is),
 *   - `null` for an explicit "shared by every brand",
 *   - the id when it is a number of this account,
 *   - `false` when it is not (caller answers 400).
 */
export async function resolveBrandIdInput(
  db: SupabaseClient,
  accountId: string,
  body: Record<string, unknown>,
): Promise<string | null | undefined | false> {
  if (!('whatsapp_config_id' in body)) return undefined;
  const raw = body.whatsapp_config_id;
  if (raw === null || raw === '') return null;
  if (typeof raw !== 'string') return false;
  const { data, error } = await db
    .from('whatsapp_config')
    .select('id')
    .eq('id', raw)
    .eq('account_id', accountId)
    .maybeSingle();
  if (error || !data) return false;
  return raw;
}
