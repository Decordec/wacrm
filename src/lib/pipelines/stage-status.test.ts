import { describe, expect, it } from 'vitest'

import { statusForStage } from './stage-status'

describe('statusForStage', () => {
  it('closes a deal moved into Won or Lost', () => {
    expect(statusForStage('Won', 'open')).toBe('won')
    expect(statusForStage(' closed won ', 'open')).toBe('won')
    expect(statusForStage('Lost', 'open')).toBe('lost')
    expect(statusForStage('Won', 'lost')).toBe('won')
  })

  it('reopens a closed deal moved back into a working stage', () => {
    expect(statusForStage('Negotiation', 'won')).toBe('open')
    expect(statusForStage('New Lead', 'lost')).toBe('open')
  })

  it('leaves the status alone when nothing changes', () => {
    expect(statusForStage('Qualified', 'open')).toBeNull()
    expect(statusForStage('Won', 'won')).toBeNull()
    expect(statusForStage('Won something else', 'open')).toBeNull()
    expect(statusForStage(null, undefined)).toBeNull()
  })
})
