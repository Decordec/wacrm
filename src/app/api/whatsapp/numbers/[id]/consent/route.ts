import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { parseKeywordList } from '@/lib/contacts/consent'

/**
 * GET/PUT /api/whatsapp/numbers/:id/consent
 *
 * A number's opt-out / opt-in keywords and the replies sent for them
 * (migration 063), plus how many contacts are opted out of the brand.
 * Kept apart from the numbers list so that list keeps working on a
 * database that hasn't run 063 yet — here a missing column answers 409
 * `migration_required`.
 */

const COLUMNS = 'id, opt_out_keywords, opt_out_reply, opt_in_keywords, opt_in_reply'
const MAX_KEYWORDS = 10
const MAX_REPLY = 1024

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const { id } = await context.params
    const { data, error } = await supabase
      .from('whatsapp_config')
      .select(COLUMNS)
      .eq('account_id', accountId)
      .eq('id', id)
      .maybeSingle()
    if (error) {
      return NextResponse.json({ error: 'migration_required' }, { status: 409 })
    }
    if (!data) return NextResponse.json({ error: 'Number not found' }, { status: 404 })
    const { count } = await supabase
      .from('contact_opt_outs')
      .select('id', { count: 'exact', head: true })
      .eq('whatsapp_config_id', id)
    return NextResponse.json({ consent: data, opted_out_count: count ?? 0 })
  } catch (error) {
    return toErrorResponse(error)
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const { id } = await context.params
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>

    const patch: Record<string, unknown> = {}
    for (const key of ['opt_out_keywords', 'opt_in_keywords'] as const) {
      if (key in body) {
        const raw = body[key]
        const list = Array.isArray(raw)
          ? parseKeywordList(raw.filter((x) => typeof x === 'string').join(','))
          : typeof raw === 'string'
            ? parseKeywordList(raw)
            : null
        if (!list) return NextResponse.json({ error: `${key} must be a list` }, { status: 400 })
        if (list.length > MAX_KEYWORDS) {
          return NextResponse.json({ error: `At most ${MAX_KEYWORDS} keywords` }, { status: 400 })
        }
        patch[key] = list
      }
    }
    for (const key of ['opt_out_reply', 'opt_in_reply'] as const) {
      if (key in body) {
        const raw = body[key]
        if (raw !== null && typeof raw !== 'string') {
          return NextResponse.json({ error: `${key} must be text` }, { status: 400 })
        }
        const text = (raw ?? '').trim()
        if (text.length > MAX_REPLY) {
          return NextResponse.json({ error: `Reply is longer than ${MAX_REPLY} characters` }, { status: 400 })
        }
        patch[key] = text || null
      }
    }
    // The same word can't both opt out and opt in.
    const outs = (patch.opt_out_keywords as string[] | undefined) ?? null
    const ins = (patch.opt_in_keywords as string[] | undefined) ?? null
    if (outs && ins && outs.some((k) => ins.includes(k))) {
      return NextResponse.json({ error: 'A keyword is in both lists' }, { status: 400 })
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
    }

    const { data, error } = await supabase
      .from('whatsapp_config')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('account_id', accountId)
      .eq('id', id)
      .select('id')
      .maybeSingle()
    if (error) {
      console.error('[whatsapp/numbers/consent] update failed:', error.message)
      return NextResponse.json({ error: 'migration_required' }, { status: 409 })
    }
    if (!data) return NextResponse.json({ error: 'Number not found' }, { status: 404 })
    return NextResponse.json({ success: true })
  } catch (error) {
    return toErrorResponse(error)
  }
}
