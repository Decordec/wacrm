import type { SupabaseClient } from '@supabase/supabase-js'
import {
  BroadcastError,
  deliverBroadcast,
  finalizeBroadcastStatus,
} from '@/lib/whatsapp/broadcast-core'
import {
  claimBroadcastDelivery,
  markBroadcastSending,
  planBroadcastResume,
  releaseBroadcastDelivery,
} from '@/lib/whatsapp/broadcast-resume'

/**
 * Scheduled broadcasts. The wizard stores a `scheduled` broadcast with
 * its recipients already resolved (status `pending`) and `scheduled_at`.
 * The scheduler cron runs this every minute: it takes the oldest due
 * broadcast, claims the same delivery lock a manual Resume uses (so a
 * send can never run twice), and delivers up to one pass of recipients.
 * A broadcast bigger than one pass goes back to `scheduled` and the next
 * tick carries on.
 */

export interface ScheduledRunResult {
  broadcastId: string | null
  sent: number
  remaining: number
  skipped?: 'locked' | 'error'
}

interface DueRow {
  id: string
  account_id: string
  audience_filter: Record<string, unknown> | null
}

export async function runDueScheduledBroadcast(
  db: SupabaseClient,
  now: Date = new Date(),
): Promise<ScheduledRunResult> {
  const { data, error } = await db
    .from('broadcasts')
    .select('id, account_id, audience_filter')
    .eq('status', 'scheduled')
    .not('scheduled_at', 'is', null)
    .lte('scheduled_at', now.toISOString())
    .order('scheduled_at', { ascending: true })
    .limit(1)
  if (error) {
    console.error('[scheduler] due lookup failed:', error.message)
    return { broadcastId: null, sent: 0, remaining: 0, skipped: 'error' }
  }
  const row = (data as DueRow[] | null)?.[0]
  if (!row) return { broadcastId: null, sent: 0, remaining: 0 }

  const claimed = await claimBroadcastDelivery(db, row.account_id, row.id, now)
  if (!claimed) return { broadcastId: row.id, sent: 0, remaining: 0, skipped: 'locked' }

  try {
    const { plan, remaining } = await planBroadcastResume(db, row.account_id, row.id, 'pending')
    const media = row.audience_filter?.headerMediaUrl
    if (typeof media === 'string' && media.trim()) plan.headerMediaUrl = media.trim()

    await markBroadcastSending(db, row.id)
    await deliverBroadcast(db, plan)

    if (remaining > 0) {
      // More than one pass: hand it back to the next tick.
      await db.from('broadcasts').update({ status: 'scheduled' }).eq('id', row.id)
    }
    return { broadcastId: row.id, sent: plan.planned.length, remaining }
  } catch (err) {
    console.error(
      '[scheduler] delivery failed:',
      err instanceof BroadcastError || err instanceof Error ? err.message : err,
    )
    await finalizeBroadcastStatus(db, row.id).catch(() => {})
    return { broadcastId: row.id, sent: 0, remaining: 0, skipped: 'error' }
  } finally {
    await releaseBroadcastDelivery(db, row.id)
  }
}

/**
 * Close open / pending conversations that have been quiet for longer
 * than their number's `auto_resolve_hours` (migration 065). Numbers
 * without the setting, or a database without the column, do nothing.
 */
export async function autoResolveConversations(
  db: SupabaseClient,
  now: Date = new Date(),
): Promise<number> {
  const { data, error } = await db
    .from('whatsapp_config')
    .select('id, auto_resolve_hours')
    .not('auto_resolve_hours', 'is', null)
  if (error || !data) return 0
  let closed = 0
  for (const cfg of data as { id: string; auto_resolve_hours: number | null }[]) {
    const hours = Number(cfg.auto_resolve_hours)
    if (!Number.isFinite(hours) || hours < 1) continue
    const cutoff = new Date(now.getTime() - hours * 3_600_000).toISOString()
    const { data: rows, error: upErr } = await db
      .from('conversations')
      .update({ status: 'closed', closed_at: now.toISOString() })
      .eq('whatsapp_config_id', cfg.id)
      .in('status', ['open', 'pending'])
      .lt('last_message_at', cutoff)
      .select('id')
    if (upErr) {
      console.error('[scheduler] auto-resolve failed:', upErr.message)
      continue
    }
    closed += rows?.length ?? 0
  }
  return closed
}
