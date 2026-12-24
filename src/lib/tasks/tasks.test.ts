import { describe, expect, it } from 'vitest'
import { bucketFor, groupTasks, presetDue, toLocalInput, fromLocalInput } from './tasks'

const now = new Date(2026, 11, 24, 12, 0, 0) // 24 Dec 2026 12:00 local

describe('bucketFor', () => {
  it('puts done tasks in done regardless of date', () => {
    expect(bucketFor({ status: 'done', due_at: null }, now)).toBe('done')
  })
  it('handles no date and bad dates', () => {
    expect(bucketFor({ status: 'open', due_at: null }, now)).toBe('someday')
    expect(bucketFor({ status: 'open', due_at: 'nope' }, now)).toBe('someday')
  })
  it('past due is overdue, even earlier today', () => {
    expect(bucketFor({ status: 'open', due_at: new Date(2026, 11, 24, 9).toISOString() }, now)).toBe('overdue')
  })
  it('later today, tomorrow, this week, later', () => {
    expect(bucketFor({ status: 'open', due_at: new Date(2026, 11, 24, 17).toISOString() }, now)).toBe('today')
    expect(bucketFor({ status: 'open', due_at: new Date(2026, 11, 25, 9).toISOString() }, now)).toBe('tomorrow')
    expect(bucketFor({ status: 'open', due_at: new Date(2026, 11, 31, 9).toISOString() }, now)).toBe('week')
    expect(bucketFor({ status: 'open', due_at: new Date(2027, 0, 5, 9).toISOString() }, now)).toBe('later')
  })
})

describe('groupTasks', () => {
  it('orders sections and sorts by due then priority', () => {
    const d = (h: number) => new Date(2026, 11, 24, h).toISOString()
    const groups = groupTasks(
      [
        { id: 'a', status: 'open', due_at: d(16), priority: 'low', done_at: null },
        { id: 'b', status: 'open', due_at: d(16), priority: 'high', done_at: null },
        { id: 'c', status: 'open', due_at: d(8), priority: 'normal', done_at: null },
        { id: 'd', status: 'open', due_at: null, priority: 'normal', done_at: null },
        { id: 'e', status: 'done', due_at: null, priority: 'normal', done_at: d(10) },
      ],
      now,
    )
    expect(groups.map((g) => g.bucket)).toEqual(['overdue', 'today', 'someday', 'done'])
    expect(groups[1].tasks.map((t) => t.id)).toEqual(['b', 'a'])
  })
})

describe('due helpers', () => {
  it('presets land in the future', () => {
    for (const p of ['today', 'tomorrow', 'in3', 'nextweek'] as const) {
      expect(presetDue(p, now).getTime()).toBeGreaterThan(now.getTime())
    }
    expect(presetDue('tomorrow', now).getHours()).toBe(10)
  })
  it('round-trips local input values', () => {
    const iso = new Date(2026, 11, 24, 15, 30).toISOString()
    expect(fromLocalInput(toLocalInput(iso))).toBe(iso)
    expect(toLocalInput(null)).toBe('')
    expect(fromLocalInput('')).toBeNull()
  })
})
