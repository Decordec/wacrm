import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  updates: [] as Record<string, unknown>[],
  uploads: 0,
}))

vi.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 }),
  },
}))
vi.mock('@/lib/auth/account', () => {
  const ctx = async () => ({ accountId: 'acc-1', userId: 'user-1', role: 'admin', supabase: {} })
  return {
    getCurrentAccount: ctx,
    requireRole: ctx,
    toErrorResponse: () => ({ body: { error: 'x' }, status: 403 }),
  }
})
vi.mock('@/lib/whatsapp/config-resolver', () => ({
  getWhatsAppConfigById: async () => h.row,
}))
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: (v: string) => `plain:${v}` }))
vi.mock('@/lib/whatsapp/meta-api', () => ({
  MetaApiError: class extends Error {},
  getBusinessProfile: async () => ({ about: 'Hi', profile_picture_url: 'https://pic' }),
  updateBusinessProfile: async (args: { accessToken: string; profile: Record<string, unknown> }) => {
    h.updates.push({ token: args.accessToken, ...args.profile })
  },
  uploadResumableMedia: async () => {
    h.uploads++
    return { handle: 'H1' }
  },
}))

import { GET, POST, PUT } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

const ctx = { params: Promise.resolve({ id: 'n1' }) }
type Res = { status: number; body: Record<string, unknown> }

beforeEach(() => {
  __resetRateLimitForTests()
  h.row = { id: 'n1', phone_number_id: 'P1', access_token: 'enc', status: 'connected' }
  h.updates = []
  h.uploads = 0
  process.env.META_APP_ID = 'app'
})

describe('number profile route', () => {
  it('404s for a number outside the account', async () => {
    h.row = null
    const res = (await GET(new Request('http://t'), ctx)) as unknown as Res
    expect(res.status).toBe(404)
  })

  it('reads the profile', async () => {
    const res = (await GET(new Request('http://t'), ctx)) as unknown as Res
    expect(res.body.profile).toMatchObject({ about: 'Hi' })
  })

  it('validates before calling Meta', async () => {
    const res = (await PUT(
      new Request('http://t', { method: 'PUT', body: JSON.stringify({ about: '' }) }),
      ctx,
    )) as unknown as Res
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('aboutRequired')
    expect(h.updates).toHaveLength(0)
  })

  it('saves cleaned fields with the decrypted token', async () => {
    const res = (await PUT(
      new Request('http://t', {
        method: 'PUT',
        body: JSON.stringify({ about: ' Rugs ', websites: ['https://rmc.example'], vertical: 'RETAIL' }),
      }),
      ctx,
    )) as unknown as Res
    expect(res.status).toBe(200)
    expect(h.updates[0]).toMatchObject({ token: 'plain:enc', about: 'Rugs', vertical: 'RETAIL' })
  })

  it('rejects a non-image photo and uploads a valid one', async () => {
    const bad = new FormData()
    bad.append('photo', new File(['x'], 'a.gif', { type: 'image/gif' }))
    const r1 = (await POST(new Request('http://t', { method: 'POST', body: bad }), ctx)) as unknown as Res
    expect(r1.body.error).toBe('photo_type')

    const good = new FormData()
    good.append('photo', new File(['png'], 'a.png', { type: 'image/png' }))
    const r2 = (await POST(new Request('http://t', { method: 'POST', body: good }), ctx)) as unknown as Res
    expect(r2.status).toBe(200)
    expect(h.uploads).toBe(1)
    expect(h.updates[0]).toMatchObject({ profile_picture_handle: 'H1' })
    expect(r2.body.profile_picture_url).toBe('https://pic')
  })
})
