import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { escapeLike, searchMessageConversations, snippetAround } from './message-search'

describe('escapeLike', () => {
  it('escapes wildcards', () => {
    expect(escapeLike('50%_off\\')).toBe('50\\%\\_off\\\\')
  })
})

describe('snippetAround', () => {
  it('centres on the match', () => {
    const text = 'a'.repeat(50) + ' jute rug ' + 'b'.repeat(50)
    const s = snippetAround(text, 'JUTE', 5)
    expect(s).toBe('…aaaa jute rug …')
  })
  it('no ellipsis when short', () => {
    expect(snippetAround('jute rug', 'rug')).toBe('jute rug')
  })
})

describe('searchMessageConversations', () => {
  function db(rows: unknown[], calls: string[] = []) {
    const chain = {
      select: () => chain,
      ilike: (_c: string, v: string) => {
        calls.push(v)
        return chain
      },
      order: () => chain,
      limit: async () => ({ data: rows, error: null }),
    }
    return { from: () => chain } as unknown as SupabaseClient
  }
  it('skips short queries', async () => {
    const calls: string[] = []
    expect((await searchMessageConversations(db([], calls), 'ru')).size).toBe(0)
    expect(calls).toHaveLength(0)
  })
  it('keeps the newest match per conversation', async () => {
    const calls: string[] = []
    const hits = await searchMessageConversations(
      db(
        [
          { conversation_id: 'c1', content_text: 'new rug price?' },
          { conversation_id: 'c1', content_text: 'old rug' },
          { conversation_id: 'c2', content_text: 'rug 50%' },
        ],
        calls,
      ),
      ' rug ',
    )
    expect(calls).toEqual(['%rug%'])
    expect([...hits.entries()]).toEqual([
      ['c1', 'new rug price?'],
      ['c2', 'rug 50%'],
    ])
  })
})
