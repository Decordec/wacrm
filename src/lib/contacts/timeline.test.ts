import { describe, expect, it } from 'vitest'
import { buildContactTimeline } from './timeline'

describe('buildContactTimeline', () => {
  it('merges and sorts newest first', () => {
    const events = buildContactTimeline({
      contact: { created_at: '2026-01-01T00:00:00Z', source: 'import' },
      conversations: [{ id: 'c1', created_at: '2026-01-02T00:00:00Z', whatsapp_config_id: 'b1', status: 'open' }],
      recipients: [
        { status: 'failed', sent_at: null, created_at: '2026-01-05T00:00:00Z', error_message: 'no WA', broadcast: { name: 'Eid', whatsapp_config_id: 'b2' } },
        { status: 'read', sent_at: '2026-01-04T00:00:00Z', broadcast: null },
        { status: 'pending' },
      ],
      deals: [{ created_at: '2026-01-03T00:00:00Z', title: 'Rug order', stage: { name: 'Won' } }],
      notes: [{ created_at: 'bad-date', note_text: 'x' }],
      optOuts: [{ created_at: '2026-01-06T00:00:00Z', whatsapp_config_id: 'b2', reason: 'keyword', keyword: 'STOP' }],
    })
    expect(events.map((e) => e.kind)).toEqual(['opt_out', 'broadcast', 'broadcast', 'deal', 'conversation', 'created'])
    expect(events[1]).toMatchObject({ name: 'Eid', error: 'no WA', brandId: 'b2' })
    expect(events[2]).toMatchObject({ name: '—', error: null })
  })
  it('respects the limit', () => {
    const notes = Array.from({ length: 5 }, (_, i) => ({ created_at: `2026-01-0${i + 1}T00:00:00Z`, note_text: String(i) }))
    expect(buildContactTimeline({ contact: null, conversations: [], recipients: [], deals: [], notes, optOuts: [] }, 2)).toHaveLength(2)
  })
})
