'use client';

// ============================================================
// Email campaigns — per-brand email broadcasts (Zoho Campaigns inside
// the CRM): campaign list with results, and each brand's templates.
// ============================================================

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { FileText, Loader2, Mail, Plus, Trash2 } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import {
  baseTemplateHtml,
  type EmailCampaignRecord,
  type EmailTemplateRecord,
} from '@/lib/leads/types';
import { previewHtml, STATUS_LABEL } from '@/components/campaigns/preview';

const selectClass =
  'h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function pct(n: number, d: number) {
  return d ? `${Math.round((n / d) * 100)}%` : '—';
}

interface BrandLite {
  id: string;
  name: string;
  website: string | null;
  email_provider: string | null;
}

export default function CampaignsPage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const { accountId } = useAuth();
  const canEdit = useCan('send-messages');

  const [tab, setTab] = useState<'campaigns' | 'templates'>('campaigns');
  const [brands, setBrands] = useState<BrandLite[]>([]);
  const [brandId, setBrandId] = useState('all');
  const [campaigns, setCampaigns] = useState<EmailCampaignRecord[]>([]);
  const [templates, setTemplates] = useState<EmailTemplateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [editing, setEditing] = useState<EmailTemplateRecord | null>(null);

  const load = useCallback(async () => {
    const [b, c, t] = await Promise.all([
      supabase.from('brands').select('id, name, website, email_provider').order('name'),
      supabase.from('email_campaigns').select('*').order('created_at', { ascending: false }).limit(200),
      supabase.from('email_templates').select('*').order('updated_at', { ascending: false }),
    ]);
    if (b.error || c.error) {
      setMissing(true);
      setLoading(false);
      return;
    }
    setBrands((b.data ?? []) as BrandLite[]);
    setCampaigns((c.data ?? []) as EmailCampaignRecord[]);
    setTemplates((t.data ?? []) as EmailTemplateRecord[]);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void load();
  }, [load]);

  // Refresh while anything is sending.
  useEffect(() => {
    if (!campaigns.some((c) => c.status === 'sending' || c.status === 'scheduled')) return;
    const t = setInterval(() => void load(), 10_000);
    return () => clearInterval(t);
  }, [campaigns, load]);

  const brandName = (id: string | null) => brands.find((b) => b.id === id)?.name ?? 'All brands';
  const shownCampaigns = campaigns.filter((c) => brandId === 'all' || c.brand_id === brandId);
  const shownTemplates = templates.filter((t) => brandId === 'all' || t.brand_id === brandId || t.brand_id === null);

  async function deleteTemplate(t: EmailTemplateRecord) {
    if (!window.confirm(`Delete the template “${t.name}”?`)) return;
    const { error } = await supabase.from('email_templates').delete().eq('id', t.id);
    if (error) toast.error('Could not delete');
    else await load();
  }

  async function newTemplate() {
    const brand = brands.find((b) => b.id === brandId) ?? brands[0];
    if (!brand || !accountId) return;
    const { data, error } = await supabase
      .from('email_templates')
      .insert({
        account_id: accountId,
        brand_id: brand.id,
        name: `${brand.name} - Base Template`,
        subject: `News from ${brand.name}`,
        html: baseTemplateHtml(brand),
      })
      .select('*')
      .single();
    if (error) {
      toast.error(error.message);
      return;
    }
    await load();
    setEditing(data as EmailTemplateRecord);
  }

  if (missing) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-muted-foreground">
          Email campaigns need database migration 066. Run it in the Supabase SQL editor, then reload.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Email campaigns</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Email each brand&apos;s leads and contacts from that brand&apos;s own sender. Unsubscribes are kept per brand.
          </p>
        </div>
        {canEdit ? (
          tab === 'campaigns' ? (
            <Button onClick={() => setNewOpen(true)} disabled={!brands.length}>
              <Plus className="size-4" /> New campaign
            </Button>
          ) : (
            <Button onClick={newTemplate} disabled={!brands.length}>
              <Plus className="size-4" /> New template
            </Button>
          )
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-lg bg-muted p-1">
          {(['campaigns', 'templates'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn('rounded-md px-3 py-1 text-sm capitalize', tab === t ? 'bg-background shadow-sm' : 'text-muted-foreground')}
            >
              {t}
            </button>
          ))}
        </div>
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
      </div>

      {!loading && brands.some((b) => !b.email_provider) ? (
        <p className="rounded-md bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
          {brands.filter((b) => !b.email_provider).map((b) => b.name).join(', ')} can&apos;t send yet: set up its sender in{' '}
          <Link href="/settings?tab=brands" className="underline">Settings → Brands &amp; lead forms</Link>.
        </p>
      ) : null}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading…
        </div>
      ) : tab === 'campaigns' ? (
        <Card>
          <CardContent className="p-0">
            {shownCampaigns.length === 0 ? (
              <div className="flex flex-col items-center gap-2 p-10 text-center text-sm text-muted-foreground">
                <Mail className="size-8" /> No campaigns yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Campaign</TableHead>
                      <TableHead>Brand</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Recipients</TableHead>
                      <TableHead className="text-right">Sent</TableHead>
                      <TableHead className="text-right">Opened</TableHead>
                      <TableHead className="text-right">Clicked</TableHead>
                      <TableHead className="text-right">Unsubscribed</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shownCampaigns.map((c) => (
                      <TableRow key={c.id} className="cursor-pointer" onClick={() => router.push(`/campaigns/${c.id}`)}>
                        <TableCell>
                          <div className="font-medium">{c.name}</div>
                          <div className="max-w-[28ch] truncate text-xs text-muted-foreground">{c.subject || 'No subject yet'}</div>
                        </TableCell>
                        <TableCell className="text-sm">{brandName(c.brand_id)}</TableCell>
                        <TableCell>
                          <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATUS_LABEL[c.status].cls)}>{STATUS_LABEL[c.status].label}</span>
                          {c.status === 'scheduled' && c.scheduled_at ? (
                            <div className="mt-0.5 text-[11px] text-muted-foreground">{new Date(c.scheduled_at).toLocaleString()}</div>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{c.total_recipients || '—'}</TableCell>
                        <TableCell className="text-right tabular-nums">{c.sent_count}</TableCell>
                        <TableCell className="text-right tabular-nums">{pct(c.opened_count, c.sent_count)}</TableCell>
                        <TableCell className="text-right tabular-nums">{pct(c.clicked_count, c.sent_count)}</TableCell>
                        <TableCell className="text-right tabular-nums">{c.unsubscribed_count}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shownTemplates.length === 0 ? (
            <Card className="sm:col-span-2 lg:col-span-3">
              <CardContent className="flex flex-col items-center gap-2 p-10 text-center text-sm text-muted-foreground">
                <FileText className="size-8" /> No templates yet. “New template” starts from a base layout for the brand.
              </CardContent>
            </Card>
          ) : null}
          {shownTemplates.map((t) => (
            <Card key={t.id} className="overflow-hidden">
              <iframe title={t.name} className="pointer-events-none h-44 w-full border-b bg-white" srcDoc={previewHtml(t.html, brandName(t.brand_id))} sandbox="" />
              <CardContent className="space-y-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{t.name}</div>
                    <div className="truncate text-xs text-muted-foreground">{t.subject}</div>
                  </div>
                  <Badge variant="secondary">{brandName(t.brand_id)}</Badge>
                </div>
                {canEdit ? (
                  <div className="flex gap-1">
                    <Button size="sm" variant="outline" onClick={() => setEditing(t)}>Edit</Button>
                    <Button size="sm" variant="ghost" onClick={() => void deleteTemplate(t)}>
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <NewCampaignDialog
        key={`new-${newOpen}-${brandId}`}
        open={newOpen}
        onOpenChange={setNewOpen}
        brands={brands}
        templates={templates}
        defaultBrand={brandId === 'all' ? brands[0]?.id ?? '' : brandId}
        onCreated={(id) => router.push(`/campaigns/${id}`)}
      />

      <TemplateDialog
        key={editing?.id ?? 'none'}
        template={editing}
        brands={brands}
        onClose={() => setEditing(null)}
        onSaved={load}
      />
    </div>
  );
}

function NewCampaignDialog({
  open,
  onOpenChange,
  brands,
  templates,
  defaultBrand,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  brands: BrandLite[];
  templates: EmailTemplateRecord[];
  defaultBrand: string;
  onCreated: (id: string) => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const { accountId, user } = useAuth();
  const [brand, setBrand] = useState(defaultBrand);
  const [name, setName] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [busy, setBusy] = useState(false);

  const brandTemplates = templates.filter((t) => t.brand_id === brand || t.brand_id === null);

  async function create() {
    const b = brands.find((x) => x.id === brand);
    if (!b || !accountId) return;
    setBusy(true);
    const t = templates.find((x) => x.id === templateId);
    const { data, error } = await supabase
      .from('email_campaigns')
      .insert({
        account_id: accountId,
        brand_id: b.id,
        created_by: user?.id ?? null,
        name: name.trim(),
        subject: t?.subject ?? '',
        preheader: t?.preheader ?? null,
        html: t?.html ?? baseTemplateHtml(b),
      })
      .select('id')
      .single();
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    onOpenChange(false);
    onCreated(data.id as string);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New email campaign</DialogTitle>
          <DialogDescription>It starts as a draft. Nothing is sent until you press Send.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Brand</Label>
            <select className={selectClass} value={brand} onChange={(e) => setBrand(e.target.value)}>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Campaign name (only you see this)</Label>
            <Input value={name} placeholder="January new arrivals" onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Start from</Label>
            <select className={selectClass} value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              <option value="">Base layout</option>
              {brandTemplates.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={create} disabled={busy || !name.trim() || !brand}>Create draft</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TemplateDialog({
  template,
  brands,
  onClose,
  onSaved,
}: {
  template: EmailTemplateRecord | null;
  brands: BrandLite[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [draft, setDraft] = useState<EmailTemplateRecord | null>(template);
  if (!draft) return null;
  const brandName = brands.find((b) => b.id === draft.brand_id)?.name ?? '';

  async function save() {
    if (!draft) return;
    const { error } = await supabase
      .from('email_templates')
      .update({
        name: draft.name,
        subject: draft.subject,
        preheader: draft.preheader,
        html: draft.html,
        brand_id: draft.brand_id,
        updated_at: new Date().toISOString(),
      })
      .eq('id', draft.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success('Template saved');
    await onSaved();
    onClose();
  }

  return (
    <Dialog open={!!template} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Edit template</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Name</Label>
                <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Brand</Label>
                <select className={selectClass} value={draft.brand_id ?? ''} onChange={(e) => setDraft({ ...draft, brand_id: e.target.value || null })}>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Subject</Label>
              <Input value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Preview text</Label>
              <Input value={draft.preheader ?? ''} onChange={(e) => setDraft({ ...draft, preheader: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">HTML</Label>
              <Textarea rows={16} className="font-mono text-xs" value={draft.html} onChange={(e) => setDraft({ ...draft, html: e.target.value })} />
            </div>
          </div>
          <iframe title="Preview" className="h-[560px] w-full rounded-md border bg-white" srcDoc={previewHtml(draft.html, brandName)} sandbox="" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save template</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
