import type { Broadcast } from '@/types';

export interface CampaignTotals {
  campaigns: number;
  recipients: number;
  sent: number;
  delivered: number;
  read: number;
  replied: number;
  failed: number;
}

export const REPORT_RANGES = [7, 30, 90, 0] as const;
/** Days back; 0 = all time. */
export type ReportRange = (typeof REPORT_RANGES)[number];

/**
 * Totals across the broadcasts created in the range. Drafts are left
 * out (nothing was sent). The per-broadcast counters are cumulative
 * (a read message also counts as delivered and sent), the same as on
 * the list, so rates are taken against `sent`.
 */
export function summarizeBroadcasts(
  broadcasts: readonly Broadcast[],
  rangeDays: ReportRange,
  now: Date = new Date(),
): CampaignTotals {
  const since = rangeDays > 0 ? now.getTime() - rangeDays * 24 * 60 * 60 * 1000 : -Infinity;
  const totals: CampaignTotals = {
    campaigns: 0,
    recipients: 0,
    sent: 0,
    delivered: 0,
    read: 0,
    replied: 0,
    failed: 0,
  };
  for (const b of broadcasts) {
    if (b.status === 'draft') continue;
    if (new Date(b.created_at).getTime() < since) continue;
    totals.campaigns++;
    totals.recipients += b.total_recipients ?? 0;
    totals.sent += b.sent_count ?? 0;
    totals.delivered += b.delivered_count ?? 0;
    totals.read += b.read_count ?? 0;
    totals.replied += b.replied_count ?? 0;
    totals.failed += b.failed_count ?? 0;
  }
  return totals;
}

export function rate(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;
}

/** One CSV row per broadcast in the range, RFC 4180 quoted. */
export function broadcastsReportCsv(
  broadcasts: readonly Broadcast[],
  rangeDays: ReportRange,
  brandLabel: (id: string | null | undefined) => string | null,
  now: Date = new Date(),
): string {
  const since = rangeDays > 0 ? now.getTime() - rangeDays * 24 * 60 * 60 * 1000 : -Infinity;
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = [
    'Name',
    'Brand',
    'Template',
    'Status',
    'Created',
    'Recipients',
    'Sent',
    'Delivered',
    'Read',
    'Replied',
    'Failed',
    'Read rate %',
    'Reply rate %',
  ];
  const rows = broadcasts
    .filter((b) => b.status !== 'draft' && new Date(b.created_at).getTime() >= since)
    .map((b) => [
      b.name,
      brandLabel(b.whatsapp_config_id) ?? '',
      b.template_name,
      b.status,
      b.created_at,
      b.total_recipients,
      b.sent_count,
      b.delivered_count,
      b.read_count,
      b.replied_count,
      b.failed_count,
      rate(b.read_count, b.sent_count),
      rate(b.replied_count, b.sent_count),
    ]);
  return [header, ...rows].map((r) => r.map(q).join(',')).join('\r\n');
}
