import { describe, expect, it } from 'vitest'
import { localInputToIso, minScheduleInput, toLocalInput } from './schedule-time'

const now = new Date(2026, 11, 10, 10, 0) // local 10 Dec 2026 10:00

describe('schedule time', () => {
  it('round-trips local input', () => {
    expect(toLocalInput(now)).toBe('2026-12-10T10:00')
    expect(localInputToIso('2026-12-10T12:30', now)).toBe(new Date(2026, 11, 10, 12, 30).toISOString())
  })
  it('min is two minutes ahead', () => {
    expect(minScheduleInput(now)).toBe('2026-12-10T10:02')
  })
  it('rejects empty, past, too-soon and too-far times', () => {
    expect(localInputToIso('', now)).toBeNull()
    expect(localInputToIso('2026-12-10T09:59', now)).toBeNull()
    expect(localInputToIso('2026-12-10T10:00', now)).toBeNull()
    expect(localInputToIso('2026-12-10T10:01', now)).not.toBeNull()
    expect(localInputToIso('2027-03-01T10:00', now)).toBeNull()
  })
})
