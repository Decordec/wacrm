'use client';

// Campaign results across broadcasts for a date range (and the brand
// picked in the header): totals, funnel rates and a CSV export.

import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { useTranslations } from 'next-intl';

import type { Broadcast } from '@/types';
import { Button } from '@/components/ui/button';
import {
  REPORT_RANGES,
  broadcastsReportCsv,
  rate,
  summarizeBroadcasts,
  type ReportRange,
} from '@/lib/broadcasts/report';

export function CampaignReport({
  broadcasts,
  brandLabel,
  scopeLabel,
}: {
  broadcasts: Broadcast[];
  brandLabel: (id: string | null | undefined) => string | null;
  /** "All brands" or the selected brand, shown in the title. */
  scopeLabel: string;
}) {
  const t = useTranslations('CampaignReport');
  const [range, setRange] = useState<ReportRange>(30);
  const totals = useMemo(() => summarizeBroadcasts(broadcasts, range), [broadcasts, range]);

  function download() {
    const csv = broadcastsReportCsv(broadcasts, range, brandLabel);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `campaign-report-${range || 'all'}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const tiles: { key: string; value: number; sub?: string }[] = [
    { key: 'campaigns', value: totals.campaigns },
    { key: 'sent', value: totals.sent },
    { key: 'delivered', value: totals.delivered, sub: `${rate(totals.delivered, totals.sent)}%` },
    { key: 'read', value: totals.read, sub: `${rate(totals.read, totals.sent)}%` },
    { key: 'replied', value: totals.replied, sub: `${rate(totals.replied, totals.sent)}%` },
    { key: 'failed', value: totals.failed, sub: `${rate(totals.failed, totals.recipients)}%` },
  ];

  return (
    <section className="rounded-xl border border-border bg-card p-4" aria-label={t('title')}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">
          {t('title')} <span className="font-normal text-muted-foreground">· {scopeLabel}</span>
        </h2>
        <div className="flex items-center gap-2">
          <div className="flex rounded-md border border-border p-0.5" role="group" aria-label={t('range')}>
            {REPORT_RANGES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                aria-pressed={range === r}
                className={`rounded px-2 py-1 text-xs ${
                  range === r ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground'
                }`}
              >
                {r === 0 ? t('allTime') : t('lastDays', { days: r })}
              </button>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={download} disabled={totals.campaigns === 0}>
            <Download className="h-3.5 w-3.5" />
            {t('export')}
          </Button>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tiles.map((tile) => (
          <div key={tile.key} className="rounded-lg bg-muted/40 px-3 py-2">
            <dt className="text-xs text-muted-foreground">{t(`tiles.${tile.key}`)}</dt>
            <dd className="mt-0.5 flex items-baseline gap-1.5">
              <span className="text-lg font-semibold tabular-nums text-foreground">
                {tile.value.toLocaleString()}
              </span>
              {tile.sub && <span className="text-xs text-muted-foreground">{tile.sub}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
