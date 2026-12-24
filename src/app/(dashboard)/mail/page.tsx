'use client';

// ============================================================
// Email inbox — every email that reaches a brand's mailbox (info@…),
// sorted into lead / customer / supplier / other / spam. A member
// confirms or changes the category and turns an enquiry into a lead
// (contact + deal in the brand's pipeline) with one click.
// The mailbox itself is only read, never changed.
// ============================================================

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Archive, Check, Loader2, Paperclip, RefreshCw, Search, UserPlus } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useBrand } from '@/hooks/use-brand';
import { useCan } from '@/hooks/use-can';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { extractPhone, type InboxCategory } from '@/lib/inbox/classify';

interface InboxEmail {
  id: string;
  brand_id: string;
  from_email: string | null;
  from_name: string | null;
  to_emails: string[];
  cc_emails: string[];
  subject: string | null;
  snippet: string | null;
  body_text: string | null;
  attachment_names: string[];
  received_at: string;
  category: InboxCategory;
  category_source: 'auto' | 'manual';
  category_reason: string | null;
  status: 'new' | 'done' | 'archived';
  contact_id: string | null;
  lead_id: string | null;
}

const CATEGORIES: { value: InboxCategory; label: string; style: string }[] = [
  { value: 'lead', label: 'Leads', style: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' },
  { value: 'unsorted', label: 'To sort', style: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  { value: 'customer', label: 'Customers', style: 'bg-sky-500/10 text-sky-700 dark:text-sky-400' },
  { value: 'supplier', label: 'Suppliers & orders', style: 'bg-violet-500/10 text-violet-700 dark:text-violet-400' },
  { value: 'other', label: 'Other', style: 'bg-muted text-muted-foreground' },
  { value: 'spam', label: 'Spam', style: 'bg-destructive/10 text-destructive' },
];
const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.value, c])) as Record<InboxCategory, (typeof CATEGORIES)[number]>;

const LIST_COLUMNS =
  'id, brand_id, from_email, from_name, to_emails, cc_emails, subject, snippet, attachment_names, received_at, category, category_source, category_reason, status, contact_id, lead_id';

const selectClass =
  'h-9 rounded-md border border-input bg-background px-2.5 text-sm text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function when(iso: string): string {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? d.toLocaleTimeString(undefined, { timeStyle: 'short' })
    : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

async function api(path: string, method: string, body?: unknown) {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error((json.error as string) || `Request failed (${res.status})`);
  return json;
}

export default function MailPage() {
  const supabase = useMemo(() => createClient(), []);
  const canEdit = useCan('send-messages');
  const isAdmin = useCan('edit-settings');

  const [brands, setBrands] = useState<{ id: string; name: string; inbox_enabled: boolean; inbox_last_sync_at: string | null; inbox_last_error: string | null }[]>([]);
  const [emails, setEmails] = useState<InboxEmail[]>([]);
  const [counts, setCounts] = useState<Partial<Record<InboxCategory, number>>>({});
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Follows the brand picked in the header (shared across pages).
  const { crmBrandId: brandId, setCrmBrandId: setBrandId } = useBrand();
  const [category, setCategory] = useState<InboxCategory | 'all'>('lead');
  const [status, setStatus] = useState<'open' | 'done' | 'archived' | 'any'>('open');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<InboxEmail | null>(null);

  const loadBrands = useCallback(async () => {
    const { data, error } = await supabase
      .from('brands')
      .select('id, name, inbox_enabled, inbox_last_sync_at, inbox_last_error')
      .order('name');
    if (error) {
      setMissing(true);
      setLoading(false);
      return;
    }
    setBrands((data ?? []) as never);
  }, [supabase]);

  useEffect(() => {
    void loadBrands();
  }, [loadBrands]);

  const applyFilters = useCallback(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (q: any, withCategory: boolean) => {
      if (brandId !== 'all') q = q.eq('brand_id', brandId);
      if (withCategory && category !== 'all') q = q.eq('category', category);
      if (status === 'open') q = q.eq('status', 'new');
      else if (status !== 'any') q = q.eq('status', status);
      const term = query.trim().replace(/[,()%]/g, ' ');
      if (term) q = q.or(`from_email.ilike.%${term}%,from_name.ilike.%${term}%,subject.ilike.%${term}%,snippet.ilike.%${term}%`);
      return q;
    },
    [brandId, category, status, query],
  );

  const load = useCallback(async () => {
    setLoading(true);
    const list = applyFilters(supabase.from('inbox_emails').select(LIST_COLUMNS).order('received_at', { ascending: false }).limit(300), true);
    const { data, error } = await list;
    if (error) {
      if (/relation|does not exist|schema cache/i.test(error.message)) setMissing(true);
      else toast.error('Could not load emails');
      setLoading(false);
      return;
    }
    setEmails((data ?? []) as InboxEmail[]);
    // Counts per category for the tabs (same brand / status / search).
    const all = await applyFilters(supabase.from('inbox_emails').select('category').limit(5000), false);
    const c: Partial<Record<InboxCategory, number>> = {};
    for (const r of (all.data ?? []) as { category: InboxCategory }[]) c[r.category] = (c[r.category] ?? 0) + 1;
    setCounts(c);
    setLoading(false);
  }, [supabase, applyFilters]);

  useEffect(() => {
    const t = setTimeout(() => void load(), query ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, query]);

  useEffect(() => {
    const ch = supabase
      .channel('inbox-emails-feed')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'inbox_emails' }, () => void load())
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [supabase, load]);

  const brandName = useCallback((id: string) => brands.find((b) => b.id === id)?.name ?? '—', [brands]);
  const enabled = brands.filter((b) => b.inbox_enabled);

  async function open(e: InboxEmail) {
    setSelected(e);
    if (e.body_text == null) {
      const { data } = await supabase.from('inbox_emails').select('body_text').eq('id', e.id).maybeSingle();
      setSelected((cur) => (cur && cur.id === e.id ? { ...cur, body_text: (data?.body_text as string) ?? '' } : cur));
    }
  }

  // Deep link from search: /mail?open=<id>
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('open');
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return;
    (async () => {
      const { data } = await supabase.from('inbox_emails').select(`${LIST_COLUMNS}, body_text`).eq('id', id).maybeSingle();
      if (data) setSelected(data as unknown as InboxEmail);
    })();
  }, [supabase]);

  async function patch(e: InboxEmail, body: { category?: InboxCategory; status?: InboxEmail['status'] }) {
    try {
      await api(`/api/mail/${e.id}`, 'PATCH', body);
      const next = { ...e, ...body, ...(body.category ? { category_source: 'manual' as const, category_reason: null } : {}) };
      setEmails((prev) => prev.map((x) => (x.id === e.id ? next : x)));
      setSelected((cur) => (cur?.id === e.id ? next : cur));
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update');
    }
  }

  async function checkNow() {
    setSyncing(true);
    try {
      const r = (await api('/api/mail/sync', 'POST', brandId !== 'all' ? { brand_id: brandId } : {})) as {
        results?: { brand: string; inserted: number; error?: string }[];
      };
      for (const x of r.results ?? []) {
        if (x.error) toast.error(`${x.brand}: ${x.error}`);
        else toast.success(`${x.brand}: ${x.inserted} new email${x.inserted === 1 ? '' : 's'}`);
      }
      await Promise.all([load(), loadBrands()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not check the mailbox');
    } finally {
      setSyncing(false);
    }
  }

  if (missing) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-muted-foreground">
          Email inbox needs database migration 067 (email inbox). Run it in the Supabase SQL editor, then reload.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Email inbox</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Emails sent to each brand&apos;s mailbox, sorted for you. Turn an enquiry into a lead with one click. The mailbox
            itself is never changed.
          </p>
        </div>
        <div className="flex gap-2">
          {isAdmin ? (
            <Button variant="outline" size="sm" onClick={checkNow} disabled={syncing || !enabled.length}>
              {syncing ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Check now
            </Button>
          ) : null}
          <Link href="/settings?tab=brands">
            <Button variant="outline" size="sm">Mailbox settings</Button>
          </Link>
        </div>
      </div>

      {!loading && brands.length > 0 && enabled.length === 0 ? (
        <Card>
          <CardContent className="p-4 text-sm text-muted-foreground">
            No mailbox is connected yet. In Settings → Brands &amp; lead forms, save each brand&apos;s mailbox password and tick
            &quot;Read this brand&apos;s mailbox into the CRM&quot;.
          </CardContent>
        </Card>
      ) : null}
      {brands
        .filter((b) => b.inbox_enabled && b.inbox_last_error)
        .map((b) => (
          <p key={b.id} className="text-sm text-destructive">
            {b.name} mailbox: {b.inbox_last_error}
          </p>
        ))}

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

      <div className="flex flex-wrap gap-1 border-b">
        {[...CATEGORIES.map((c) => ({ value: c.value as InboxCategory | 'all', label: c.label })), { value: 'all' as const, label: 'All' }].map((c) => {
          const n = c.value === 'all' ? Object.values(counts).reduce((a, b) => a + (b ?? 0), 0) : counts[c.value as InboxCategory] ?? 0;
          return (
            <button
              key={c.value}
              type="button"
              onClick={() => setCategory(c.value)}
              className={cn(
                '-mb-px border-b-2 px-3 py-2 text-sm transition-colors',
                category === c.value ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {c.label} <span className="ml-1 tabular-nums text-xs text-muted-foreground">{n}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search sender or subject" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <select className={selectClass} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          <option value="open">Open</option>
          <option value="done">Done</option>
          <option value="archived">Archived</option>
          <option value="any">Any status</option>
        </select>
      </div>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Loading…
            </div>
          ) : emails.length === 0 ? (
            <div className="p-6 text-sm text-muted-foreground">No emails here.</div>
          ) : (
            <ul className="divide-y">
              {emails.map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => void open(e)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/50">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className={cn('truncate text-sm', e.status === 'new' ? 'font-semibold' : 'font-medium text-muted-foreground')}>
                          {e.from_name || e.from_email || 'Unknown sender'}
                        </span>
                        <Badge variant="outline" className="shrink-0 text-[10px]">{brandName(e.brand_id)}</Badge>
                        <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-[10px]', CAT[e.category]?.style)}>{CAT[e.category]?.label}</span>
                        {e.lead_id ? <span className="shrink-0 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] text-white">Lead made</span> : null}
                        {e.attachment_names?.length ? <Paperclip className="size-3 shrink-0 text-muted-foreground" /> : null}
                      </div>
                      <div className="truncate text-sm">{e.subject || '(no subject)'}</div>
                      <div className="truncate text-xs text-muted-foreground">{e.snippet}</div>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">{when(e.received_at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Sheet open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
          {selected ? (
            <EmailDetail
              email={selected}
              brandName={brandName(selected.brand_id)}
              canEdit={canEdit}
              onPatch={(b) => patch(selected, b)}
              onLeadMade={(leadId, contactId) => {
                const next = { ...selected, lead_id: leadId, contact_id: contactId, category: 'lead' as const, status: 'done' as const };
                setSelected(next);
                setEmails((prev) => prev.map((x) => (x.id === selected.id ? next : x)));
                void load();
              }}
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function EmailDetail({
  email,
  brandName,
  canEdit,
  onPatch,
  onLeadMade,
}: {
  email: InboxEmail;
  brandName: string;
  canEdit: boolean;
  onPatch: (b: { category?: InboxCategory; status?: InboxEmail['status'] }) => Promise<void>;
  onLeadMade: (leadId: string, contactId: string | null) => void;
}) {
  const [making, setMaking] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', company: '', lead_type: '' });
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    setShowForm(false);
    setForm({ name: email.from_name ?? '', phone: extractPhone(email.body_text) ?? '', company: '', lead_type: '' });
  }, [email.id, email.from_name, email.body_text]);

  async function makeLead() {
    setMaking(true);
    try {
      const r = (await api(`/api/mail/${email.id}/lead`, 'POST', form)) as { leadId: string; contactId: string | null; duplicate: boolean };
      toast.success(r.duplicate ? 'Lead made (this person has written before)' : `Lead made in ${brandName}`);
      onLeadMade(r.leadId, r.contactId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not make the lead');
    } finally {
      setMaking(false);
    }
  }

  return (
    <div className="space-y-4 p-1">
      <SheetHeader>
        <SheetTitle className="pr-6">{email.subject || '(no subject)'}</SheetTitle>
        <SheetDescription>
          {email.from_name ? `${email.from_name} · ` : ''}
          {email.from_email} → {brandName} · {new Date(email.received_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
        </SheetDescription>
      </SheetHeader>

      <div className="flex flex-wrap items-center gap-2 px-4 text-xs">
        <span className={cn('rounded px-1.5 py-0.5', CAT[email.category]?.style)}>{CAT[email.category]?.label}</span>
        <span className="text-muted-foreground">
          {email.category_source === 'manual' ? 'Sorted by a person' : email.category_reason ? `Auto: ${email.category_reason}` : 'Auto'}
        </span>
      </div>

      {canEdit ? (
        <div className="flex flex-wrap items-center gap-2 px-4">
          {email.lead_id ? (
            <Link href="/leads">
              <Button size="sm" variant="outline">
                <UserPlus className="size-4" /> Open in Leads
              </Button>
            </Link>
          ) : (
            <Button size="sm" onClick={() => setShowForm((v) => !v)} disabled={!email.from_email}>
              <UserPlus className="size-4" /> Make lead
            </Button>
          )}
          <select
            className={selectClass}
            value={email.category}
            onChange={(e) => void onPatch({ category: e.target.value as InboxCategory })}
            aria-label="Category"
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
          {email.status !== 'done' ? (
            <Button size="sm" variant="outline" onClick={() => void onPatch({ status: 'done' })}>
              <Check className="size-4" /> Done
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => void onPatch({ status: 'new' })}>Reopen</Button>
          )}
          {email.status !== 'archived' ? (
            <Button size="sm" variant="ghost" onClick={() => void onPatch({ status: 'archived' })}>
              <Archive className="size-4" /> Archive
            </Button>
          ) : null}
        </div>
      ) : null}

      {showForm && !email.lead_id ? (
        <div className="mx-4 space-y-3 rounded-md border p-3">
          <p className="text-xs text-muted-foreground">
            Makes a contact and a deal in {brandName}&apos;s pipeline, like a website enquiry. Nothing is sent to the sender.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ['name', 'Name'],
                ['phone', 'Phone (found in the email if any)'],
                ['company', 'Company'],
                ['lead_type', 'Lead type (e.g. Wholesale / Importer)'],
              ] as const
            ).map(([k, label]) => (
              <div key={k} className="space-y-1">
                <Label className="text-xs">{label}</Label>
                <Input value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} />
              </div>
            ))}
          </div>
          <Button size="sm" onClick={makeLead} disabled={making}>
            {making ? <Loader2 className="size-4 animate-spin" /> : null} Create lead
          </Button>
        </div>
      ) : null}

      <div className="space-y-1 px-4 text-xs text-muted-foreground">
        {email.to_emails?.length ? <div>To: {email.to_emails.join(', ')}</div> : null}
        {email.cc_emails?.length ? <div>Cc: {email.cc_emails.join(', ')}</div> : null}
        {email.attachment_names?.length ? (
          <div className="flex items-center gap-1">
            <Paperclip className="size-3" /> {email.attachment_names.join(', ')} (open the mailbox to download)
          </div>
        ) : null}
      </div>

      <div className="mx-4 whitespace-pre-wrap break-words rounded-md bg-muted/40 p-3 text-sm">
        {email.body_text == null ? <Loader2 className="size-4 animate-spin" /> : email.body_text || '(empty email)'}
      </div>
    </div>
  );
}
