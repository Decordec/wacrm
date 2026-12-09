/**
 * One merged, newest-first activity feed for a contact: when they were
 * added, each conversation per brand, every broadcast they received and
 * how far it got, deals, notes and opt-outs.
 */

export type TimelineEvent =
  | { kind: 'created'; at: string; source: string | null }
  | { kind: 'conversation'; at: string; brandId: string | null; status: string; conversationId: string }
  | { kind: 'broadcast'; at: string; name: string; status: string; brandId: string | null; error: string | null }
  | { kind: 'deal'; at: string; title: string; stage: string | null; status: string | null }
  | { kind: 'note'; at: string; text: string }
  | { kind: 'opt_out'; at: string; brandId: string; reason: string; keyword: string | null }

export interface TimelineInput {
  contact: { created_at: string; source?: string | null } | null
  conversations: { id: string; created_at: string; whatsapp_config_id?: string | null; status: string }[]
  recipients: {
    status: string
    sent_at?: string | null
    created_at?: string | null
    error_message?: string | null
    broadcast?: { name?: string | null; whatsapp_config_id?: string | null; created_at?: string | null } | null
  }[]
  deals: { created_at: string; title: string; status?: string | null; stage?: { name?: string | null } | null }[]
  notes: { created_at: string; note_text: string }[]
  optOuts: { created_at: string; whatsapp_config_id: string; reason: string; keyword?: string | null }[]
}

export function buildContactTimeline(input: TimelineInput, limit = 100): TimelineEvent[] {
  const events: TimelineEvent[] = []
  if (input.contact?.created_at) {
    events.push({ kind: 'created', at: input.contact.created_at, source: input.contact.source ?? null })
  }
  for (const c of input.conversations) {
    events.push({
      kind: 'conversation',
      at: c.created_at,
      brandId: c.whatsapp_config_id ?? null,
      status: c.status,
      conversationId: c.id,
    })
  }
  for (const r of input.recipients) {
    const at = r.sent_at || r.created_at || r.broadcast?.created_at
    if (!at) continue
    events.push({
      kind: 'broadcast',
      at,
      name: r.broadcast?.name || '—',
      status: r.status,
      brandId: r.broadcast?.whatsapp_config_id ?? null,
      error: r.status === 'failed' ? r.error_message ?? null : null,
    })
  }
  for (const d of input.deals) {
    events.push({ kind: 'deal', at: d.created_at, title: d.title, stage: d.stage?.name ?? null, status: d.status ?? null })
  }
  for (const n of input.notes) {
    events.push({ kind: 'note', at: n.created_at, text: n.note_text })
  }
  for (const o of input.optOuts) {
    events.push({
      kind: 'opt_out',
      at: o.created_at,
      brandId: o.whatsapp_config_id,
      reason: o.reason,
      keyword: o.keyword ?? null,
    })
  }
  return events
    .filter((e) => !Number.isNaN(Date.parse(e.at)))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, limit)
}
