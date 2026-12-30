'use client';

// ============================================================
// Leads — every website enquiry, per brand (Zoho's Leads module with a
// view per site). Each lead is already a contact and a deal in its
// brand's pipeline; this page is the intake log: who wrote, from which
// site and form, what they asked, and whether they've written before.
// ============================================================

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Download, ExternalLink, Loader2, Search, UserPlus } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useBrand } from '@/hooks/use-brand';
import { useCan } from '@/hooks/use-can';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { LEAD_STATUSES, type LeadRecord, type LeadStatus } from '@/lib/leads/types';

const PAGE_SIZE = 500;

const selectClass =
  'h-9 rounded-md border border-input bg-background px-2.5 text-sm text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

const STATUS_STYLE: Record<LeadStatus, string> = {
  new: 'bg-primary/10 text-primary',
  contacted: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  qualified: 'bg-sky-500/10 text-sky-700 dark:text-sky-400',
  converted: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  junk: 'bg-muted text-muted-foreground',
  attempted: 'bg-orange-500/10 text-orange-700 dark:text-orange-400',
  pre_qualified: 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-400',
  quote_sent: 'bg-violet-500/10 text-violet-700 dark:text-violet-400',
  contact_later: 'bg-yellow-500/10 text-yellow-700 dark:text-yellow-400',
  not_qualified: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400',
  lost: 'bg-red-500/10 text-red-700 dark:text-red-400',
};

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export default function LeadsPage() {
  const supabase = useMemo(() => createClient(), []);
  const canEdit = useCan('send-messages');

  const [brands, setBrands] = useState<{ id: string; name: string }[]>([]);
  const [people, setPeople] = useState<Record<string, string>>({});
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);

  // Follows the brand picked in the header (shared across pages).
  const { crmBrandId: brandId, setCrmBrandId: setBrandId } = useBrand();
  const [status, setStatus] = useState<string>('');
  const [channel, setChannel] = useState<string>('');
  const [type, setType] = useState<string>('');
  const [dupesOnly, setDupesOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<LeadRecord | null>(null);

  useEffect(() => {
    void (async () => {
      const [b, p] = await Promise.all([
        supabase.from('brands').select('id, name').order('name'),
        supabase.from('profiles').select('id, full_name, email'),
      ]);
      if (b.error) {
        setMissing(true);
        setLoading(false);
        return;
      }
      setBrands((b.data ?? []) as { id: string; name: string }[]);
      setPeople(Object.fromEntries((p.data ?? []).map((r) => [r.id as string, ((r.full_name as string) || (r.email as string)) ?? ''])));
    })();
  }, [supabase]);

  const load = useCallback(async () => {
    setLoading(true);
    let q = supabase.from('leads').select('*').order('created_at', { ascending: false }).limit(PAGE_SIZE);
    if (brandId !== 'all') q = q.eq('brand_id', brandId);
    if (status) q = q.eq('status', status);
    if (channel) q = q.eq('lead_channel', channel);
    if (type) q = q.eq('lead_type', type);
    if (dupesOnly) q = q.eq('is_duplicate', true);
    const term = query.trim().replace(/[,()%]/g, ' ');
    if (term) q = q.or(`name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%,company.ilike.%${term}%`);
    const { data, error } = await q;
    if (error) {
      if (/relation|does not exist|schema cache/i.test(error.message)) setMissing(true);
      else toast.error('Could not load leads');
    } else {
      setLeads((data ?? []) as LeadRecord[]);
    }
    setLoading(false);
  }, [supabase, brandId, status, channel, type, dupesOnly, query]);

  useEffect(() => {
    const t = setTimeout(() => void load(), query ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, query]);

  // Live: new leads appear without a reload.
  useEffect(() => {
    const ch = supabase
      .channel('leads-feed')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'leads' }, () => void load())
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [supabase, load]);

  const brandName = useCallback((id: string | null) => brands.find((b) => b.id === id)?.name ?? '—', [brands]);

  const channels = useMemo(() => [...new Set(leads.map((l) => l.lead_channel).filter(Boolean) as string[])].sort(), [leads]);
  const types = useMemo(() => [...new Set(leads.map((l) => l.lead_type).filter(Boolean) as string[])].sort(), [leads]);

  const counts = useMemo(() => {
    const today = new Date().toDateString();
    return {
      total: leads.length,
      today: leads.filter((l) => new Date(l.created_at).toDateString() === today).length,
      fresh: leads.filter((l) => l.status === 'new').length,
      dupes: leads.filter((l) => l.is_duplicate).length,
    };
  }, [leads]);

  async function setLeadStatus(lead: LeadRecord, next: LeadStatus) {
    const { error } = await supabase.from('leads').update({ status: next, updated_at: new Date().toISOString() }).eq('id', lead.id);
    if (error) {
      toast.error('Could not update the lead');
      return;
    }
    setLeads((prev) => prev.map((l) => (l.id === lead.id ? { ...l, status: next } : l)));
    setSelected((s) => (s && s.id === lead.id ? { ...s, status: next } : s));
  }

  function exportCsv() {
    const cols: (keyof LeadRecord)[] = ['created_at', 'name', 'email', 'phone', 'company', 'country', 'city', 'lead_source', 'lead_channel', 'lead_type', 'status', 'is_duplicate', 'page_url', 'utm_source', 'utm_medium', 'utm_campaign', 'message'];
    const header = ['brand', ...cols].join(',');
    const rows = leads.map((l) => [csvCell(brandName(l.brand_id)), ...cols.map((c) => csvCell(l[c]))].join(','));
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `leads-${brandId === 'all' ? 'all-brands' : brandName(brandId).toLowerCase().replace(/\s+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (missing) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-muted-foreground">
          Leads need database migration 066 (website leads and email campaigns). Run it in the Supabase SQL editor, then reload.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Leads</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Website enquiries from each brand. Every lead is also a contact and a deal in that brand&apos;s pipeline.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!leads.length}>
            <Download className="size-4" /> Export CSV
          </Button>
          <Link href="/settings?tab=brands">
            <Button variant="outline" size="sm">Lead forms</Button>
          </Link>
        </div>
      </div>

      {/* Brand views */}
      <div className="flex flex-wrap gap-1.5">
        {[{ id: 'all', name: 'All brands' }, ...brands].map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => setBrandId(b.id)}
            className={cn(
              'rounded-full border px-3 py-1 text-sm transition-colors',
              brandId === b.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted',
            )}
          >
            {b.name}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Leads shown', counts.total],
          ['Today', counts.today],
          ['Still new', counts.fresh],
          ['Repeat enquiries', counts.dupes],
        ].map(([label, n]) => (
          <Card key={label as string}>
            <CardContent className="p-4">
              <div className="text-xs text-muted-foreground">{label}</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">{n}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search name, email, phone" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <select className={selectClass} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>
          {LEAD_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
        <select className={selectClass} value={channel} onChange={(e) => setChannel(e.target.value)}>
          <option value="">Any channel</option>
          {channels.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select className={selectClass} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Any type</option>
          {types.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <input type="checkbox" checked={dupesOnly} onChange={(e) => setDupesOnly(e.target.checked)} /> Repeat enquiries only
        </label>
      </div>

      <Card>
        <CardContent className="p-0">
          {loading && !leads.length ? (
            <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Loading leads…
            </div>
          ) : leads.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-10 text-center text-sm text-muted-foreground">
              <UserPlus className="size-8" />
              No leads here yet. They appear as soon as a website form sends one.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Received</TableHead>
                    <TableHead>Lead</TableHead>
                    <TableHead>Brand</TableHead>
                    <TableHead>Channel</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Owner</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {leads.map((l) => (
                    <TableRow key={l.id} className="cursor-pointer" onClick={() => setSelected(l)}>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{when(l.created_at)}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5 font-medium">
                          {l.name || l.email || l.phone}
                          {l.is_duplicate ? <Badge variant="outline" className="text-[10px]">Repeat</Badge> : null}
                        </div>
                        <div className="text-xs text-muted-foreground">{[l.email, l.phone ? `+${l.phone}` : null].filter(Boolean).join(' · ')}</div>
                      </TableCell>
                      <TableCell className="text-sm">{brandName(l.brand_id)}</TableCell>
                      <TableCell className="text-sm">{l.lead_channel ?? '—'}</TableCell>
                      <TableCell className="text-sm">{l.lead_type ?? '—'}</TableCell>
                      <TableCell className="text-sm">{l.owner_profile_id ? people[l.owner_profile_id] ?? '—' : '—'}</TableCell>
                      <TableCell>
                        <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATUS_STYLE[l.status])}>
                          {LEAD_STATUSES.find((s) => s.value === l.status)?.label}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Sheet open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          {selected ? (
            <>
              <SheetHeader>
                <SheetTitle>{selected.name || selected.email || selected.phone}</SheetTitle>
                <SheetDescription>
                  {brandName(selected.brand_id)} · {selected.lead_source}
                  {selected.lead_channel ? ` · ${selected.lead_channel}` : ''} · {when(selected.created_at)}
                </SheetDescription>
              </SheetHeader>
              <div className="space-y-5 px-4 pb-6">
                <div className="space-y-1.5">
                  <div className="text-xs text-muted-foreground">Status</div>
                  <select
                    className={cn(selectClass, 'w-full')}
                    value={selected.status}
                    disabled={!canEdit}
                    onChange={(e) => void setLeadStatus(selected, e.target.value as LeadStatus)}
                  >
                    {LEAD_STATUSES.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                </div>

                {selected.is_duplicate ? (
                  <p className="rounded-md bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
                    This person has sent {brandName(selected.brand_id)} an enquiry before. It was added to their existing contact and open deal instead of creating new ones.
                  </p>
                ) : null}

                <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-sm">
                  {(
                    [
                      ['Email', selected.email],
                      ['Phone', selected.phone ? `+${selected.phone}` : null],
                      ['Company', selected.company],
                      ['Country', selected.country],
                      ['City', selected.city],
                      ['Lead type', selected.lead_type],
                      ['Owner', selected.owner_profile_id ? people[selected.owner_profile_id] : null],
                      ['UTM', [selected.utm_source, selected.utm_medium, selected.utm_campaign].filter(Boolean).join(' / ') || null],
                      ...Object.entries(selected.extra ?? {}).map(([k, v]) => [k.replace(/_/g, ' '), v] as [string, string]),
                    ] as [string, string | null][]
                  )
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div key={k} className="contents">
                        <dt className="capitalize text-muted-foreground">{k}</dt>
                        <dd className="break-words">{v}</dd>
                      </div>
                    ))}
                  {selected.page_url ? (
                    <div className="contents">
                      <dt className="text-muted-foreground">Page</dt>
                      <dd className="break-all">
                        <a href={selected.page_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">
                          {selected.page_url} <ExternalLink className="size-3" />
                        </a>
                      </dd>
                    </div>
                  ) : null}
                </dl>

                {selected.message ? (
                  <div className="space-y-1.5">
                    <div className="text-xs text-muted-foreground">Message</div>
                    <p className="rounded-md bg-muted p-3 text-sm whitespace-pre-wrap">{selected.message}</p>
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  {selected.deal_id ? (
                    <Link href="/pipelines">
                      <Button size="sm" variant="outline">Open pipeline</Button>
                    </Link>
                  ) : null}
                  {selected.contact_id ? (
                    <Link href="/contacts">
                      <Button size="sm" variant="outline">Open contacts</Button>
                    </Link>
                  ) : null}
                </div>
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
