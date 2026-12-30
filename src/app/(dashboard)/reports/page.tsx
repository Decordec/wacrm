'use client';
// Loads the data again when the brand or period changes.
/* eslint-disable react-hooks/set-state-in-effect */

// ============================================================
// Reports — Zoho-style summaries across leads, deals, email
// campaigns and tasks. Follows the brand picked at the top.
// Every table can be downloaded as CSV.
// ============================================================

import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Download, Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ALL_BRANDS, useBrand } from '@/hooks/use-brand';
import { createClient } from '@/lib/supabase/client';
import { LEAD_STATUSES } from '@/lib/leads/types';
import {
  PERIODS,
  countBy,
  countByMonth,
  formatMoney,
  inPeriod,
  pct,
  periodStart,
  summariseDeals,
  toCsv,
  type CountRow,
  type Period,
} from '@/lib/reports/aggregate';
import { cn } from '@/lib/utils';

interface LeadRow {
  brand_id: string | null;
  status: string;
  lead_source: string | null;
  lead_channel: string | null;
  lead_type: string | null;
  created_at: string;
  deal_id: string | null;
  is_duplicate: boolean | null;
}
interface DealRow {
  pipeline_id: string;
  status: string | null;
  value: number | null;
  currency: string | null;
  created_at: string;
  closed_at: string | null;
  updated_at: string | null;
  stage: { name: string } | null;
}
interface CampaignRow {
  name: string;
  brand_id: string;
  status: string;
  sent_count: number;
  opened_count: number;
  clicked_count: number;
  unsubscribed_count: number;
  failed_count: number;
  started_at: string | null;
  created_at: string;
}
interface TaskRow {
  status: string;
  kind: string;
  due_at: string | null;
  done_at: string | null;
  created_at: string;
  brand_id: string | null;
}

const KIND_LABEL: Record<string, string> = {
  todo: 'To-do',
  call: 'Call',
  whatsapp: 'WhatsApp',
  email: 'Email',
  meeting: 'Meeting',
  quote: 'Quote',
  sample: 'Sample',
};

function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
        {hint ? <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div> : null}
      </CardContent>
    </Card>
  );
}

function BarTable({ title, rows, file, labelHeader = 'Value' }: { title: string; rows: CountRow[]; file: string; labelHeader?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">{title}</h3>
          <Button
            size="sm"
            variant="ghost"
            disabled={!rows.length}
            onClick={() => download(file, toCsv([labelHeader, 'Count', 'Share'], rows.map((r) => [r.key, r.count, pct(r.share)])))}
            aria-label={`Download ${title} as CSV`}
          >
            <Download className="size-4" />
          </Button>
        </div>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing in this period.</p>
        ) : (
          <ul className="space-y-1.5">
            {rows.map((r) => (
              <li key={r.key} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2 text-sm">
                <span className="truncate" title={r.key}>{r.key}</span>
                <span className="h-2 rounded-full bg-muted">
                  <span className="block h-2 rounded-full bg-primary" style={{ width: `${(r.count / max) * 100}%` }} />
                </span>
                <span className="w-16 text-right tabular-nums text-muted-foreground">
                  {r.count} <span className="text-xs">({pct(r.share)})</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export default function ReportsPage() {
  const supabase = useMemo(() => createClient(), []);
  const { crmBrandId, crmBrands } = useBrand();
  const [period, setPeriod] = useState<Period>('90d');
  const [loading, setLoading] = useState(true);
  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [deals, setDeals] = useState<DealRow[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);

  const brandName = useCallback((id: string | null) => crmBrands.find((b) => b.id === id)?.name ?? 'No brand', [crmBrands]);
  const pipelineBrand = useMemo(() => new Map(crmBrands.filter((b) => b.pipeline_id).map((b) => [b.pipeline_id as string, b.name])), [crmBrands]);

  const load = useCallback(async () => {
    setLoading(true);
    const one = crmBrandId !== ALL_BRANDS ? crmBrands.find((b) => b.id === crmBrandId) : null;
    let lq = supabase
      .from('leads')
      .select('brand_id, status, lead_source, lead_channel, lead_type, created_at, deal_id, is_duplicate')
      .order('created_at', { ascending: false })
      .limit(5000);
    let dq = supabase
      .from('deals')
      .select('pipeline_id, status, value, currency, created_at, closed_at, updated_at, stage:pipeline_stages(name)')
      .limit(5000);
    let cq = supabase
      .from('email_campaigns')
      .select('name, brand_id, status, sent_count, opened_count, clicked_count, unsubscribed_count, failed_count, started_at, created_at')
      .order('created_at', { ascending: false })
      .limit(500);
    let tq = supabase.from('tasks').select('status, kind, due_at, done_at, created_at, brand_id').limit(5000);
    if (one) {
      lq = lq.eq('brand_id', one.id);
      cq = cq.eq('brand_id', one.id);
      tq = tq.eq('brand_id', one.id);
      dq = one.pipeline_id ? dq.eq('pipeline_id', one.pipeline_id) : dq.eq('pipeline_id', '00000000-0000-0000-0000-000000000000');
    }
    const [l, d, c, t] = await Promise.all([lq, dq, cq, tq]);
    setLeads((l.data ?? []) as LeadRow[]);
    setDeals((d.data ?? []) as unknown as DealRow[]);
    setCampaigns((c.data ?? []) as CampaignRow[]);
    setTasks((t.data ?? []) as TaskRow[]);
    setLoading(false);
  }, [supabase, crmBrandId, crmBrands]);

  useEffect(() => {
    void load();
  }, [load]);

  const start = periodStart(period);
  const pLeads = leads.filter((l) => inPeriod(l.created_at, start));
  const realLeads = pLeads.filter((l) => l.status !== 'junk');
  const withDeal = realLeads.filter((l) => l.deal_id || l.status === 'converted').length;
  const dealSum = summariseDeals(deals, start);
  const pCampaigns = campaigns.filter((c) => inPeriod(c.started_at ?? c.created_at, start) && c.status !== 'draft');
  const sent = pCampaigns.reduce((n, c) => n + c.sent_count, 0);
  const opened = pCampaigns.reduce((n, c) => n + c.opened_count, 0);
  const clicked = pCampaigns.reduce((n, c) => n + c.clicked_count, 0);
  const nowIso = new Date().toISOString();
  const openTasks = tasks.filter((t) => t.status === 'open');
  const overdue = openTasks.filter((t) => t.due_at && t.due_at < nowIso).length;
  const doneTasks = tasks.filter((t) => t.status === 'done' && inPeriod(t.done_at, start));
  const statusLabel = (s: string) => LEAD_STATUSES.find((x) => x.value === s)?.label ?? s;
  const openByStage = countBy(
    deals.filter((d) => (d.status ?? 'open') === 'open'),
    (d) => (crmBrandId === ALL_BRANDS ? `${pipelineBrand.get(d.pipeline_id) ?? 'Other'} · ` : '') + (d.stage?.name ?? 'No stage'),
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
            <BarChart3 className="size-6" /> Reports
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Leads, deals, email campaigns and follow-ups for {crmBrandId === ALL_BRANDS ? 'all brands' : brandName(crmBrandId)}. Pick a brand at the top.
          </p>
        </div>
        <div className="flex gap-1 rounded-lg bg-muted p-1">
          {PERIODS.map((p) => (
            <button
              key={p.value}
              type="button"
              onClick={() => setPeriod(p.value)}
              className={cn('rounded-md px-3 py-1 text-sm', period === p.value ? 'bg-background shadow-sm' : 'text-muted-foreground')}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading…
        </div>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Leads</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="New leads" value={pLeads.length} hint={`${pLeads.length - realLeads.length} junk`} />
              <Stat label="Turned into deals" value={withDeal} hint={`${pct(realLeads.length ? withDeal / realLeads.length : null)} of real leads`} />
              <Stat label="Repeat enquiries" value={pLeads.filter((l) => l.is_duplicate).length} />
              <Stat label="Still new (not contacted)" value={pLeads.filter((l) => l.status === 'new').length} />
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              {crmBrandId === ALL_BRANDS ? <BarTable title="By brand" labelHeader="Brand" rows={countBy(pLeads, (l) => brandName(l.brand_id))} file="leads-by-brand.csv" /> : null}
              <BarTable title="By status" labelHeader="Status" rows={countBy(pLeads, (l) => statusLabel(l.status))} file="leads-by-status.csv" />
              <BarTable title="By channel (form, WhatsApp, email…)" labelHeader="Channel" rows={countBy(pLeads, (l) => l.lead_channel)} file="leads-by-channel.csv" />
              <BarTable title="By lead type" labelHeader="Lead type" rows={countBy(pLeads, (l) => l.lead_type)} file="leads-by-type.csv" />
              <BarTable title="By source" labelHeader="Source" rows={countBy(pLeads, (l) => l.lead_source)} file="leads-by-source.csv" />
              <BarTable title="By month" labelHeader="Month" rows={countByMonth(pLeads, (l) => l.created_at)} file="leads-by-month.csv" />
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Deals</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Open deals" value={dealSum.open} hint={formatMoney(dealSum.openValue)} />
              <Stat label="Won in period" value={dealSum.won} hint={formatMoney(dealSum.wonValue)} />
              <Stat label="Lost in period" value={dealSum.lost} />
              <Stat label="Win rate" value={pct(dealSum.winRate)} hint={`${dealSum.created} deals created in period`} />
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              <BarTable title="Open deals by stage" labelHeader="Stage" rows={openByStage} file="open-deals-by-stage.csv" />
              <BarTable
                title="Deals created by month"
                labelHeader="Month"
                rows={countByMonth(deals.filter((d) => inPeriod(d.created_at, start)), (d) => d.created_at)}
                file="deals-by-month.csv"
              />
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Email campaigns</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Campaigns sent" value={pCampaigns.length} />
              <Stat label="Emails delivered" value={sent} />
              <Stat label="Open rate" value={pct(sent ? opened / sent : null)} hint={`${opened} opened`} />
              <Stat label="Click rate" value={pct(sent ? clicked / sent : null)} hint={`${clicked} clicked`} />
            </div>
            <Card>
              <CardContent className="p-0">
                <div className="flex items-center justify-between p-4 pb-2">
                  <h3 className="text-sm font-semibold">Campaign results</h3>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!pCampaigns.length}
                    aria-label="Download campaign results as CSV"
                    onClick={() =>
                      download(
                        'campaign-results.csv',
                        toCsv(
                          ['Campaign', 'Brand', 'Status', 'Sent', 'Failed', 'Opened', 'Clicked', 'Unsubscribed', 'Started'],
                          pCampaigns.map((c) => [c.name, brandName(c.brand_id), c.status, c.sent_count, c.failed_count, c.opened_count, c.clicked_count, c.unsubscribed_count, c.started_at]),
                        ),
                      )
                    }
                  >
                    <Download className="size-4" />
                  </Button>
                </div>
                {pCampaigns.length === 0 ? (
                  <p className="px-4 pb-4 text-sm text-muted-foreground">No campaigns sent in this period.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="text-xs text-muted-foreground">
                        <tr className="border-b">
                          <th className="px-4 py-2 text-left font-medium">Campaign</th>
                          <th className="px-2 py-2 text-left font-medium">Brand</th>
                          <th className="px-2 py-2 text-right font-medium">Sent</th>
                          <th className="px-2 py-2 text-right font-medium">Opened</th>
                          <th className="px-2 py-2 text-right font-medium">Clicked</th>
                          <th className="px-4 py-2 text-right font-medium">Unsubscribed</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pCampaigns.map((c, i) => (
                          <tr key={`${c.name}-${i}`} className="border-b last:border-0">
                            <td className="px-4 py-2">{c.name}</td>
                            <td className="px-2 py-2">{brandName(c.brand_id)}</td>
                            <td className="px-2 py-2 text-right tabular-nums">{c.sent_count}</td>
                            <td className="px-2 py-2 text-right tabular-nums">{pct(c.sent_count ? c.opened_count / c.sent_count : null)}</td>
                            <td className="px-2 py-2 text-right tabular-nums">{pct(c.sent_count ? c.clicked_count / c.sent_count : null)}</td>
                            <td className="px-4 py-2 text-right tabular-nums">{c.unsubscribed_count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Tasks &amp; follow-ups</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Open" value={openTasks.length} />
              <Stat label="Overdue" value={overdue} />
              <Stat label="Done in period" value={doneTasks.length} />
              <Stat label="Calls & meetings done" value={doneTasks.filter((t) => t.kind === 'call' || t.kind === 'meeting').length} />
            </div>
            <BarTable title="Done in period, by type" labelHeader="Type" rows={countBy(doneTasks, (t) => KIND_LABEL[t.kind] ?? t.kind)} file="tasks-done-by-type.csv" />
          </section>
        </>
      )}
    </div>
  );
}
