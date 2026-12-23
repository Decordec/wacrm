import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import {
  autoResolveConversations,
  runDueScheduledBroadcast,
} from '@/lib/broadcasts/scheduler'
import { runEmailCampaigns } from '@/lib/email/runner'
import { runInboxSync } from '@/lib/inbox/sync'

/**
 * GET /api/scheduler/cron — sends due scheduled broadcasts, email
 * campaigns (src/lib/email/runner.ts) and closes
 * quiet conversations per number. Hit every minute by Supabase pg_cron
 * (see docs/scheduler.md), alongside /api/automations/cron and
 * /api/flows/cron. Same shared secret: `x-cron-secret` must equal
 * `AUTOMATION_CRON_SECRET`.
 */

// A broadcast pass is sequential over up to 1 000 recipients.
export const maxDuration = 300

export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  const supplied = Buffer.from(request.headers.get('x-cron-secret') ?? '')
  const want = Buffer.from(expected)
  if (supplied.length !== want.length || !timingSafeEqual(supplied, want)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const admin = supabaseAdmin()
  const autoResolved = await autoResolveConversations(admin).catch((err) => {
    console.error('[scheduler] auto-resolve threw:', err)
    return 0
  })
  const broadcast = await runDueScheduledBroadcast(admin)
  const email = await runEmailCampaigns(admin, new URL(request.url).origin).catch((err) => {
    console.error('[scheduler] email campaigns threw:', err)
    return null
  })
  const inbox = await runInboxSync(admin, 60_000).catch((err) => {
    console.error('[scheduler] inbox sync threw:', err)
    return null
  })
  return NextResponse.json({ autoResolved, broadcast, email, inbox })
}
