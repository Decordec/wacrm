import type { SupabaseClient } from '@supabase/supabase-js'

/** Shortest query that searches message text (shorter = name/phone only). */
export const MESSAGE_SEARCH_MIN = 3
const MAX_ROWS = 200

/** Escape LIKE wildcards so a typed % or _ matches literally. */
export function escapeLike(q: string): string {
  return q.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/** ~`radius` characters either side of the first match, with ellipses. */
export function snippetAround(text: string, q: string, radius = 30): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  const i = flat.toLowerCase().indexOf(q.toLowerCase())
  if (i < 0) return flat.slice(0, radius * 2)
  const start = Math.max(0, i - radius)
  const end = Math.min(flat.length, i + q.length + radius)
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`
}

/**
 * Conversations whose messages contain `q`, newest message first, with
 * a snippet of the most recent match. RLS keeps it to the account.
 */
export async function searchMessageConversations(
  db: SupabaseClient,
  q: string,
): Promise<Map<string, string>> {
  const query = q.trim()
  const hits = new Map<string, string>()
  if (query.length < MESSAGE_SEARCH_MIN) return hits
  const { data, error } = await db
    .from('messages')
    .select('conversation_id, content_text')
    .ilike('content_text', `%${escapeLike(query)}%`)
    .order('created_at', { ascending: false })
    .limit(MAX_ROWS)
  if (error || !data) return hits
  for (const row of data as { conversation_id: string; content_text: string | null }[]) {
    if (!hits.has(row.conversation_id) && row.content_text) {
      hits.set(row.conversation_id, snippetAround(row.content_text, query))
    }
  }
  return hits
}
