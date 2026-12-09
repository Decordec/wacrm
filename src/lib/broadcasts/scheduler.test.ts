import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

const h = vi.hoisted(() => ({
  claimed: true,
  remaining: 0,
  delivered: [] as { headerMediaUrl?: string | null; planned: unknown[] }[],
  released: [] as string[],
  sending: [] as string[],
}))

vi.mock('@/lib/whatsapp/broadcast-resume', () => ({
  claimBroadcastDelivery: async () => h.claimed,
  planBroadcastResume: async () => ({
    plan: { broadcastId: 'b1', planned: [{}, {}], headerMediaUrl: null },
    remaining: h.remaining,
    unsendable: 0,
  }),
  markBroadcastSending: async (_db: unknown, id: string) => {
    h.sending.push(id)
  },
  releaseBroadcastDelivery: async (_db: unknown, id: string) => {
    h.released.push(id)
  },
}))
vi.mock('@/lib/whatsapp/broadcast-core', () => ({
  BroadcastError: class extends Error {},
  deliverBroadcast: async (_db: unknown, plan: { headerMediaUrl?: string | null; planned: unknown[] }) => {
    h.delivered.push(plan)
  },
  finalizeBroadcastStatus: async () => {},
}))

import { autoResolveConversations, runDueScheduledBroadcast } from './scheduler'

/** Chainable fake: records filters/updates, resolves with `result`. */
function fakeDb(tables: Record<string, { data: unknown; error?: unknown }>, log: string[] = []) {
  return {
    from(table: string) {
      const result = tables[table] ?? { data: [], error: null }
      const chain: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'not', 'lte', 'lt', 'in', 'order', 'limit']) {
        chain[m] = (...args: unknown[]) => {
          log.push(`${table}.${m}(${args.map(String).join(',')})`)
          return chain
        }
      }
      chain.update = (v: unknown) => {
        log.push(`${table}.update(${JSON.stringify(v)})`)
        return chain
      }
      chain.then = (res: (v: unknown) => unknown) => res({ error: null, ...result })
      return chain
    },
  } as unknown as SupabaseClient
}

beforeEach(() => {
  h.claimed = true
  h.remaining = 0
  h.delivered = []
  h.released = []
  h.sending = []
})

describe('runDueScheduledBroadcast', () => {
  it('does nothing when nothing is due', async () => {
    const r = await runDueScheduledBroadcast(fakeDb({ broadcasts: { data: [] } }))
    expect(r).toEqual({ broadcastId: null, sent: 0, remaining: 0 })
    expect(h.delivered).toHaveLength(0)
  })

  it('skips a broadcast someone else is already sending', async () => {
    h.claimed = false
    const r = await runDueScheduledBroadcast(
      fakeDb({ broadcasts: { data: [{ id: 'b1', account_id: 'a', audience_filter: null }] } }),
    )
    expect(r.skipped).toBe('locked')
    expect(h.delivered).toHaveLength(0)
    expect(h.released).toHaveLength(0)
  })

  it('delivers with the stored header media and releases the lock', async () => {
    const log: string[] = []
    const r = await runDueScheduledBroadcast(
      fakeDb(
        { broadcasts: { data: [{ id: 'b1', account_id: 'a', audience_filter: { headerMediaUrl: ' https://img ' } }] } },
        log,
      ),
      new Date('2026-12-10T10:00:00Z'),
    )
    expect(r).toEqual({ broadcastId: 'b1', sent: 2, remaining: 0 })
    expect(h.delivered[0].headerMediaUrl).toBe('https://img')
    expect(h.sending).toEqual(['b1'])
    expect(h.released).toEqual(['b1'])
    expect(log).toContain('broadcasts.eq(status,scheduled)')
    expect(log).toContain('broadcasts.lte(scheduled_at,2026-12-10T10:00:00.000Z)')
  })

  it('hands a large broadcast back to the next tick', async () => {
    h.remaining = 500
    const log: string[] = []
    await runDueScheduledBroadcast(
      fakeDb({ broadcasts: { data: [{ id: 'b1', account_id: 'a', audience_filter: null }] } }, log),
    )
    expect(log).toContain('broadcasts.update({"status":"scheduled"})')
  })
})

describe('autoResolveConversations', () => {
  it('closes quiet threads per number using its own hours', async () => {
    const log: string[] = []
    const n = await autoResolveConversations(
      fakeDb(
        {
          whatsapp_config: { data: [{ id: 'n1', auto_resolve_hours: 24 }, { id: 'n2', auto_resolve_hours: 0 }] },
          conversations: { data: [{ id: 'c1' }, { id: 'c2' }] },
        },
        log,
      ),
      new Date('2026-12-10T10:00:00Z'),
    )
    expect(n).toBe(2)
    expect(log).toContain('conversations.eq(whatsapp_config_id,n1)')
    expect(log).toContain('conversations.lt(last_message_at,2026-12-09T10:00:00.000Z)')
    expect(log.some((l) => l.includes('whatsapp_config_id,n2'))).toBe(false)
  })

  it('is a no-op before migration 065', async () => {
    expect(await autoResolveConversations(fakeDb({ whatsapp_config: { data: null, error: { message: 'column' } } }))).toBe(0)
  })
})
