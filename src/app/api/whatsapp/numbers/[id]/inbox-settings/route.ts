import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'

/**
 * GET/PUT /api/whatsapp/numbers/:id/inbox-settings
 *
 * `auto_resolve_hours` (migration 065): close this number's open and
 * pending conversations after N quiet hours; null turns it off. A
 * database without 065 answers 409 `migration_required`.
 */

type Ctx = { params: Promise<{ id: string }> }

export async function GET(_request: Request, context: Ctx) {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const { id } = await context.params
    const { data, error } = await supabase
      .from('whatsapp_config')
      .select('id, auto_resolve_hours')
      .eq('account_id', accountId)
      .eq('id', id)
      .maybeSingle()
    if (error) return NextResponse.json({ error: 'migration_required' }, { status: 409 })
    if (!data) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    return NextResponse.json({ auto_resolve_hours: data.auto_resolve_hours ?? null })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PUT(request: Request, context: Ctx) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const { id } = await context.params
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const raw = body.auto_resolve_hours
    let hours: number | null
    if (raw === null || raw === undefined || raw === '') hours = null
    else {
      hours = Number(raw)
      if (!Number.isInteger(hours) || hours < 1 || hours > 720) {
        return NextResponse.json({ error: 'invalid_hours' }, { status: 400 })
      }
    }
    const { data, error } = await supabase
      .from('whatsapp_config')
      .update({ auto_resolve_hours: hours })
      .eq('account_id', accountId)
      .eq('id', id)
      .select('id, auto_resolve_hours')
      .maybeSingle()
    if (error) return NextResponse.json({ error: 'migration_required' }, { status: 409 })
    if (!data) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    return NextResponse.json({ auto_resolve_hours: data.auto_resolve_hours ?? null })
  } catch (err) {
    return toErrorResponse(err)
  }
}
