// ============================================================
// Tasks and follow-ups — shared types and pure helpers.
// ============================================================

export type TaskKind = 'todo' | 'call' | 'whatsapp' | 'email' | 'meeting' | 'quote' | 'sample'
export type TaskPriority = 'low' | 'normal' | 'high'
export type TaskStatus = 'open' | 'done'

export interface TaskRow {
  id: string
  account_id: string
  brand_id: string | null
  contact_id: string | null
  deal_id: string | null
  title: string
  notes: string | null
  kind: TaskKind
  priority: TaskPriority
  due_at: string | null
  assigned_to: string | null
  status: TaskStatus
  done_at: string | null
  created_by: string | null
  created_at: string
  contact?: { id: string; name: string | null; phone: string | null; email: string | null } | null
}

export const TASK_COLUMNS =
  'id, account_id, brand_id, contact_id, deal_id, title, notes, kind, priority, due_at, assigned_to, status, done_at, created_by, created_at, contact:contacts(id, name, phone, email)'

export const TASK_KINDS: { value: TaskKind; label: string }[] = [
  { value: 'call', label: 'Call' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email' },
  { value: 'meeting', label: 'Meeting' },
  { value: 'quote', label: 'Send quote' },
  { value: 'sample', label: 'Samples' },
  { value: 'todo', label: 'To-do' },
]

export const KIND_LABEL = Object.fromEntries(TASK_KINDS.map((k) => [k.value, k.label])) as Record<TaskKind, string>

export type TaskBucket = 'overdue' | 'today' | 'tomorrow' | 'week' | 'later' | 'someday' | 'done'

export const BUCKET_LABEL: Record<TaskBucket, string> = {
  overdue: 'Overdue',
  today: 'Today',
  tomorrow: 'Tomorrow',
  week: 'Next 7 days',
  later: 'Later',
  someday: 'No due date',
  done: 'Done',
}

const BUCKET_ORDER: TaskBucket[] = ['overdue', 'today', 'tomorrow', 'week', 'later', 'someday', 'done']

function startOfDay(d: Date): Date {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

/** Which list section a task belongs to, in the viewer's local time. */
export function bucketFor(task: Pick<TaskRow, 'status' | 'due_at'>, now: Date = new Date()): TaskBucket {
  if (task.status === 'done') return 'done'
  if (!task.due_at) return 'someday'
  const due = new Date(task.due_at)
  if (Number.isNaN(due.getTime())) return 'someday'
  if (due.getTime() < now.getTime()) return 'overdue'
  const today = startOfDay(now)
  const day = 86_400_000
  const diffDays = Math.floor((startOfDay(due).getTime() - today.getTime()) / day)
  if (diffDays <= 0) return 'today'
  if (diffDays === 1) return 'tomorrow'
  if (diffDays <= 7) return 'week'
  return 'later'
}

const PRIORITY_RANK: Record<TaskPriority, number> = { high: 0, normal: 1, low: 2 }

/** Group into ordered sections; inside each, soonest first, then priority. */
export function groupTasks<T extends Pick<TaskRow, 'status' | 'due_at' | 'priority' | 'done_at'>>(
  tasks: T[],
  now: Date = new Date(),
): { bucket: TaskBucket; tasks: T[] }[] {
  const map = new Map<TaskBucket, T[]>()
  for (const t of tasks) {
    const b = bucketFor(t, now)
    const list = map.get(b) ?? []
    list.push(t)
    map.set(b, list)
  }
  const time = (s: string | null) => (s ? new Date(s).getTime() : Number.POSITIVE_INFINITY)
  return BUCKET_ORDER.filter((b) => map.has(b)).map((bucket) => {
    const list = map.get(bucket)!
    list.sort((a, b) =>
      bucket === 'done'
        ? time(b.done_at) - time(a.done_at)
        : time(a.due_at) - time(b.due_at) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
    )
    return { bucket, tasks: list }
  })
}

/** Quick due-date presets used by the task form. */
export function presetDue(preset: 'today' | 'tomorrow' | 'in3' | 'nextweek', now: Date = new Date()): Date {
  const d = new Date(now)
  const add = { today: 0, tomorrow: 1, in3: 3, nextweek: 7 }[preset]
  d.setDate(d.getDate() + add)
  if (preset === 'today') {
    // later today: next whole hour, at least 1h ahead, capped at 18:00 unless already past
    d.setMinutes(0, 0, 0)
    d.setHours(Math.max(d.getHours() + 1, Math.min(18, d.getHours() + 2)))
  } else {
    d.setHours(10, 0, 0, 0)
  }
  return d
}

/** Value for <input type="datetime-local"> in local time. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export function fromLocalInput(v: string): string | null {
  if (!v) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}
