import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ updates: [] as unknown[], error: null as unknown, row: {} as unknown }))

vi.mock('next/server', () => ({
  NextResponse: { json: (body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 }) },
}))
vi.mock('@/lib/auth/account', () => {
  const chain: Record<string, unknown> = {}
  chain.select = () => chain
  chain.eq = () => chain
  chain.update = (v: unknown) => {
    h.updates.push(v)
    return chain
  }
  chain.maybeSingle = async () => ({ data: h.error ? null : h.row, error: h.error })
  const ctx = async () => ({ accountId: 'a', userId: 'u', role: 'admin', supabase: { from: () => chain } })
  return { getCurrentAccount: ctx, requireRole: ctx, toErrorResponse: () => ({ status: 403, body: {} }) }
})

import { GET, PUT } from './route'

const ctx = { params: Promise.resolve({ id: 'n1' }) }
type Res = { status: number; body: Record<string, unknown> }
const put = (b: unknown) =>
  PUT(new Request('http://t', { method: 'PUT', body: JSON.stringify(b) }), ctx) as unknown as Promise<Res>

beforeEach(() => {
  h.updates = []
  h.error = null
  h.row = { id: 'n1', auto_resolve_hours: 24 }
})

describe('inbox-settings route', () => {
  it('reads the setting', async () => {
    const res = (await GET(new Request('http://t'), ctx)) as unknown as Res
    expect(res.body.auto_resolve_hours).toBe(24)
  })
  it('409s before migration 065', async () => {
    h.error = { message: 'column does not exist' }
    const res = (await GET(new Request('http://t'), ctx)) as unknown as Res
    expect(res.status).toBe(409)
  })
  it('validates hours and allows turning it off', async () => {
    expect((await put({ auto_resolve_hours: 0 })).status).toBe(400)
    expect((await put({ auto_resolve_hours: 2.5 })).status).toBe(400)
    expect(h.updates).toHaveLength(0)
    await put({ auto_resolve_hours: 48 })
    await put({ auto_resolve_hours: null })
    expect(h.updates).toEqual([{ auto_resolve_hours: 48 }, { auto_resolve_hours: null }])
  })
})
