import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadAiConfig } from '@/lib/ai/config'
import { generateReply } from '@/lib/ai/generate'
import { logAiUsage } from '@/lib/ai/usage'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { AiError } from '@/lib/ai/types'
import { parseAiTemplateDraft } from '@/lib/templates/studio'
import { getT } from '@/lib/i18n/translate'
import type { MessageTemplate } from '@/types'

const t = getT('Api')

const MAX_BRIEF = 1000

const TEMPLATE_DRAFT_PROMPT = `You write WhatsApp Business message templates that Meta will approve.
Reply with ONE JSON object and nothing else, with these keys:
- "name": short snake_case name, lowercase letters, digits and underscores only
- "category": "Marketing" or "Utility" (Utility only for order, account or appointment updates with no promotion)
- "body_text": the message, under 550 characters, using numbered placeholders {{1}}, {{2}} ... in order, starting at {{1}}; the first placeholder is usually the customer's first name; never start or end the body with a placeholder; never put two placeholders next to each other
- "body_samples": an array with one realistic example value per placeholder
- "footer_text": optional, under 60 characters; for Marketing use an opt-out line such as "Reply STOP to opt out"
- "buttons": up to 3 objects, each {"type":"QUICK_REPLY","text":"..."} or {"type":"URL","text":"...","url":"https://..."}; button text under 25 characters
Rules: friendly and clear, no ALL CAPS, at most one emoji, no misleading urgency, no prohibited goods, write in the requested language.`

/**
 * POST /api/whatsapp/templates/ai-draft  (admin)
 *
 * Body: { brief, category?, language?, brand? }
 * Returns: { draft } — name, category, body, samples, footer, buttons.
 *
 * Uses the account's own AI provider and key (Settings → AI). Read-only:
 * nothing is saved or submitted to Meta; the editor opens with the draft.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')

    const userLimit = checkRateLimit(`ai-draft:${userId}`, RATE_LIMITS.aiDraft)
    if (!userLimit.success) return rateLimitResponse(userLimit)
    const accountLimit = checkRateLimit(`ai-draft-acct:${accountId}`, RATE_LIMITS.aiDraftAccount)
    if (!accountLimit.success) return rateLimitResponse(accountLimit)

    const body = await request.json().catch(() => null)
    const brief = body && typeof body.brief === 'string' ? body.brief.trim().slice(0, MAX_BRIEF) : ''
    if (!brief) {
      return NextResponse.json({ error: t('templates.aiBriefRequired') }, { status: 400 })
    }
    const category: MessageTemplate['category'] =
      body.category === 'Utility' ? 'Utility' : 'Marketing'
    const language =
      typeof body.language === 'string' && /^[A-Za-z_]{2,10}$/.test(body.language)
        ? body.language
        : 'en_US'
    const brand = typeof body.brand === 'string' ? body.brand.trim().slice(0, 80) : ''

    const config = await loadAiConfig(supabase, accountId).catch((err) => {
      console.error('[templates/ai-draft] loadAiConfig error:', err)
      throw new AiError(t('ai.storedKeyUndecryptable'), { code: 'key_decrypt_failed', status: 400 })
    })
    if (!config) {
      return NextResponse.json(
        { error: t('ai.notConfigured'), code: 'ai_not_configured' },
        { status: 400 },
      )
    }

    const request_lines = [
      `Category: ${category}`,
      `Language code: ${language}`,
      brand ? `Business / brand name: ${brand}` : null,
      `What the message is for: ${brief}`,
    ].filter(Boolean)

    const { text, usage } = await generateReply({
      config,
      systemPrompt: TEMPLATE_DRAFT_PROMPT,
      messages: [{ role: 'user', content: request_lines.join('\n') }],
    })

    try {
      void logAiUsage(supabaseAdmin(), {
        accountId,
        conversationId: null,
        mode: 'draft',
        provider: config.provider,
        model: config.model,
        usage,
      })
    } catch (logErr) {
      console.error('[templates/ai-draft] usage log skipped:', logErr)
    }

    const draft = parseAiTemplateDraft(text, category)
    if (!draft) {
      return NextResponse.json(
        { error: t('templates.aiDraftUnusable'), code: 'unusable_draft' },
        { status: 502 },
      )
    }
    return NextResponse.json({ draft })
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    return toErrorResponse(err)
  }
}
