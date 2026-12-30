import type { DealStatus } from '@/types'

/**
 * A deal's status follows the stage it is put in: the "Won" and "Lost"
 * stages close it, any other stage reopens a closed deal. Without this a
 * deal dragged into "Won" kept status "open", so it was missing from the
 * win counts and still listed as open.
 *
 * Returns the status to save, or null when it should stay as it is.
 */
export function statusForStage(
  stageName: string | null | undefined,
  current: DealStatus | null | undefined,
): DealStatus | null {
  const name = (stageName ?? '').trim().toLowerCase()
  const now: DealStatus = current ?? 'open'
  let next: DealStatus
  if (/^(closed[\s-]*)?won$/.test(name)) next = 'won'
  else if (/^(closed[\s-]*)?lost$/.test(name)) next = 'lost'
  else next = now === 'won' || now === 'lost' ? 'open' : now
  return next === now ? null : next
}
