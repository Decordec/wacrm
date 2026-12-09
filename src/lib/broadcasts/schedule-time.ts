/** Earliest a broadcast can be scheduled, from now. */
export const MIN_SCHEDULE_LEAD_MS = 2 * 60_000
/** Latest, from now (Meta templates and audiences drift past this). */
export const MAX_SCHEDULE_AHEAD_MS = 60 * 24 * 3_600_000

function pad(n: number) {
  return String(n).padStart(2, '0')
}

/** `<input type="datetime-local">` value for a Date, in local time. */
export function toLocalInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function minScheduleInput(now: Date = new Date()): string {
  return toLocalInput(new Date(now.getTime() + MIN_SCHEDULE_LEAD_MS))
}

/**
 * The ISO time for a datetime-local value (read as the browser's local
 * time), or null when it is empty, unparseable, too soon or too far.
 */
export function localInputToIso(value: string, now: Date = new Date()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return null
  const d = new Date(value)
  const t = d.getTime()
  if (Number.isNaN(t)) return null
  if (t < now.getTime() + MIN_SCHEDULE_LEAD_MS - 60_000) return null
  if (t > now.getTime() + MAX_SCHEDULE_AHEAD_MS) return null
  return d.toISOString()
}
