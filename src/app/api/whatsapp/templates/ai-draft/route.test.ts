import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  config: null as Record<string, unknown> | null,
  reply: '',
  calls: [] as { systemPrompt: string; messages: { content: string }[] }[],
}))

vi.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 }),
  },
}))
vi.mock('@/lib/auth/account', () => ({
  requireRole: async () => ({ accountId: 'acc-1', userId: 'user-1', role: 'admin', supabase: {} }),
  toErrorResponse: (err: unknown) => ({
    body: { error: err instanceof Error ? err.message : 'error' },
    status: 403,
  }),
}))
vi.mock('@/lib/ai/config', () => ({ loadAiConfig: async () => h.config }))
vi.mock('@/lib/ai/generate', () => ({
  generateReply: async (args: { systemPrompt: string; messages: { content: string }[] }) => {
    h.calls.push(args)
    return { text: h.reply, handoff: false, usage: null }
  },
}))
vi.mock('@/lib/ai/usage', () => ({ logAiUsage: async () => {} }))
vi.mock('@/lib/ai/admin-client', () => ({ supabaseAdmin: () => ({}) }))

import { POST } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

function post(body: unknown) {
  return POST(
    new Request('http://t/api/whatsapp/templates/ai-draft', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  ) as unknown as Promise<{ status: number; body: Record<string, unknown> }>
}

beforeEach(() => {
  __resetRateLimitForTests()
  h.calls = []
  h.config = { provider: 'anthropic', model: 'm', apiKey: 'k' }
  h.reply = '{"name":"winter_sale","category":"Marketing","body_text":"Hi {{1}}, sale is on.","body_samples":["Sara"]}'
})

describe('POST /api/whatsapp/templates/ai-draft', () => {
  it('requires a brief', async () => {
    const res = await post({ brief: '  ' })
    expect(res.status).toBe(400)
    expect(h.calls).toHaveLength(0)
  })

  it('asks the user to set up AI when not configured', async () => {
    h.config = null
    const res = await post({ brief: 'winter sale' })
    expect(res.status).toBe(400)
    expect(res.body.code).toBe('ai_not_configured')
  })

  it('returns a parsed draft and passes brand + language to the model', async () => {
    const res = await post({ brief: 'winter sale', language: 'ur', brand: 'RMC Collections', category: 'Utility' })
    expect(res.status).toBe(200)
    expect((res.body.draft as { body_samples: string[] }).body_samples).toEqual(['Sara'])
    const prompt = h.calls[0].messages[0].content
    expect(prompt).toContain('RMC Collections')
    expect(prompt).toContain('Language code: ur')
    expect(prompt).toContain('Category: Utility')
  })

  it('rejects a weird language code and falls back to en_US', async () => {
    await post({ brief: 'x', language: 'en"; drop' })
    expect(h.calls[0].messages[0].content).toContain('Language code: en_US')
  })

  it('502s when the model returns no usable draft', async () => {
    h.reply = 'sorry'
    const res = await post({ brief: 'x' })
    expect(res.status).toBe(502)
  })
})
