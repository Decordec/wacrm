'use client';

// ============================================================
// One email campaign: edit it while it's a draft (content, audience,
// test send, send now / schedule), then follow its results.
// ============================================================

import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowLeft, BookmarkPlus, CalendarClock, Loader2, Pause, Play, Send, Trash2, Users, X } from 'lucide-react';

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
import { LEAD_STATUSES, type EmailCampaignRecord, type EmailTemplateRecord } from '@/lib/leads/types';
import { previewHtml, STATUS_LABEL } from '@/components/campaigns/preview';
import { EmailBuilder, themeFor } from '@/components/campaigns/email-builder';
import { HtmlImportButton } from '@/components/campaigns/html-import';
import { parseBlocks, renderBlocks, STARTER_LAYOUTS, type EmailBlock } from '@/lib/email/blocks';

interface Recipient {
  id: string;
  email: string;
  name: string | null;
  status: string;
  error: string | null;
  sent_at: string | null;
  opened_at: string | null;
  clicked_at: string | null;
  unsubscribed_at: string | null;
}

function pct(n: number, d: number) {
  return d ? `${Math.round((n / d) * 100)}%` : '—';
}

function Chips({
  options,
  value,
  onChange,
  disabled,
}: {
  options: { value: string; label: string }[];
  value: string[];
  onChange: (v: string[]) => void;
  disabled?: boolean;
}) {
  if (!options.length) return <p className="text-xs text-muted-foreground">None recorded yet.</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            disabled={disabled}
            onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
            className={cn(
              'rounded-full border px-2.5 py-0.5 text-xs transition-colors disabled:opacity-60',
              on ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export default function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const { profile, accountId } = useAuth();
  const canEdit = useCan('send-messages');
  // Owners and admins, same rule as the send API. useAuth().isAdmin reads the
  // legacy profiles.role column, which is 'user' even for the account owner.
  const isAdmin = useCan('edit-settings');

  const [campaign, setCampaign] = useState<EmailCampaignRecord | null>(null);
  const [draft, setDraft] = useState<EmailCampaignRecord | null>(null);
  const [brand, setBrand] = useState<{ id: string; name: string; website: string | null; email_provider: string | null; email_from_address: string | null; has_email_secret: boolean } | null>(null);
  // null = not decided yet (set from the first loaded html)
  const [blocks, setBlocks] = useState<EmailBlock[] | null>(null);
  const [mode, setMode] = useState<'visual' | 'html' | null>(null);
  const [savingTpl, setSavingTpl] = useState(false);
  const editorInit = useRef(false);
  const [templates, setTemplates] = useState<EmailTemplateRecord[]>([]);
  const [leadTypes, setLeadTypes] = useState<string[]>([]);
  const [leadChannels, setLeadChannels] = useState<string[]>([]);
  const [tags, setTags] = useState<{ id: string; name: string }[]>([]);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [audience, setAudience] = useState<{ count: number; sample: { email: string; name: string | null }[] } | null>(null);
  const [counting, setCounting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testTo, setTestTo] = useState('');
  const [testing, setTesting] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [scheduleAt, setScheduleAt] = useState('');
  const [sending, setSending] = useState(false);
  const [notFound, setNotFound] = useState(false);

  const load = useCallback(async () => {
    const { data: c } = await supabase.from('email_campaigns').select('*').eq('id', id).maybeSingle();
    if (!c) {
      setNotFound(true);
      return;
    }
    const camp = c as EmailCampaignRecord;
    setCampaign(camp);
    setDraft((d) => d ?? camp);
    if (!editorInit.current) {
      editorInit.current = true;
      const parsed = parseBlocks(camp.html);
      setBlocks(parsed);
      setMode(parsed ? 'visual' : 'html');
    }
    const [b, t, l, tg, r] = await Promise.all([
      supabase.from('brands').select('id, name, website, email_provider, email_from_address, has_email_secret').eq('id', camp.brand_id).maybeSingle(),
      supabase.from('email_templates').select('*').or(`brand_id.eq.${camp.brand_id},brand_id.is.null`).order('name'),
      supabase.from('leads').select('lead_type, lead_channel').eq('brand_id', camp.brand_id).limit(2000),
      supabase.from('tags').select('id, name').order('name'),
      camp.status === 'draft'
        ? Promise.resolve({ data: [] })
        : supabase
            .from('email_campaign_recipients')
            .select('id, email, name, status, error, sent_at, opened_at, clicked_at, unsubscribed_at')
            .eq('campaign_id', id)
            .order('created_at')
            .limit(1000),
    ]);
    setBrand((b.data as never) ?? null);
    setTemplates((t.data ?? []) as EmailTemplateRecord[]);
    const ls = (l.data ?? []) as { lead_type: string | null; lead_channel: string | null }[];
    setLeadTypes([...new Set(ls.map((x) => x.lead_type).filter(Boolean) as string[])].sort());
    setLeadChannels([...new Set(ls.map((x) => x.lead_channel).filter(Boolean) as string[])].sort());
    setTags((tg.data ?? []) as { id: string; name: string }[]);
    setRecipients((r.data ?? []) as Recipient[]);
  }, [supabase, id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => setTestTo((t) => t || profile?.email || ''), [profile?.email]);

  useEffect(() => {
    if (!campaign || !['sending', 'scheduled'].includes(campaign.status)) return;
    const t = setInterval(() => void load(), 8_000);
    return () => clearInterval(t);
  }, [campaign, load]);

  const editable = !!draft && canEdit && ['draft', 'paused', 'scheduled'].includes(campaign?.status ?? '');

  const audienceKey = JSON.stringify(draft?.audience ?? {});
  useEffect(() => {
    if (!draft || !editable) return;
    setCounting(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/email/audience-count', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ brand_id: draft.brand_id, audience: draft.audience }),
        });
        if (res.ok) setAudience(await res.json());
      } finally {
        setCounting(false);
      }
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audienceKey, draft?.brand_id, editable]);

  if (notFound) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">Campaign not found.</p>
        <Link href="/campaigns" className="text-sm underline">Back to campaigns</Link>
      </div>
    );
  }
  if (!campaign || !draft) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading…
      </div>
    );
  }

  const set = <K extends keyof EmailCampaignRecord>(k: K, v: EmailCampaignRecord[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));
  const setAud = (k: keyof EmailCampaignRecord['audience'], v: unknown) => setDraft((d) => (d ? { ...d, audience: { ...d.audience, [k]: v } } : d));
  const theme = themeFor(brand ?? undefined);
  const setHtml = (html: string, nextBlocks: EmailBlock[] | null) => {
    setBlocks(nextBlocks);
    setDraft((d) => (d ? { ...d, html } : d));
  };

  async function saveAsTemplate() {
    if (!draft || !campaign || !accountId) return;
    const tplName = window.prompt('Template name', draft.name);
    if (!tplName?.trim()) return;
    setSavingTpl(true);
    const { error } = await supabase.from('email_templates').insert({
      account_id: accountId,
      brand_id: campaign.brand_id,
      name: tplName.trim().slice(0, 200),
      subject: draft.subject,
      preheader: draft.preheader,
      html: draft.html,
    });
    setSavingTpl(false);
    if (error) toast.error(error.message);
    else {
      toast.success('Saved as a template');
      await load();
    }
  }

  async function save(quiet = false) {
    if (!draft) return false;
    setSaving(true);
    const { error } = await supabase
      .from('email_campaigns')
      .update({
        name: draft.name,
        subject: draft.subject,
        preheader: draft.preheader,
        html: draft.html,
        audience: draft.audience,
        updated_at: new Date().toISOString(),
      })
      .eq('id', draft.id);
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return false;
    }
    if (!quiet) toast.success('Saved');
    await load();
    return true;
  }

  async function sendTest() {
    if (!(await save(true))) return;
    setTesting(true);
    try {
      const res = await fetch(`/api/email/campaigns/${id}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: testTo }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Test failed');
      toast.success(`Test sent to ${testTo}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Test failed');
    } finally {
      setTesting(false);
    }
  }

  async function launch(when: 'now' | 'schedule') {
    if (!(await save(true))) return;
    setSending(true);
    try {
      const res = await fetch(`/api/email/campaigns/${id}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ when, scheduled_at: when === 'schedule' ? new Date(scheduleAt).toISOString() : undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not start the campaign');
      toast.success(when === 'now' ? 'Sending starts within a minute' : 'Campaign scheduled');
      setSendOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start the campaign');
    } finally {
      setSending(false);
    }
  }

  async function setStatus(status: 'paused' | 'sending' | 'cancelled' | 'draft') {
    const { error } = await supabase.from('email_campaigns').update({ status, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) toast.error(error.message);
    await load();
  }

  async function remove() {
    if (!window.confirm('Delete this campaign and its results?')) return;
    const { error } = await supabase.from('email_campaigns').delete().eq('id', id);
    if (error) toast.error(error.message);
    else router.push('/campaigns');
  }

  const st = STATUS_LABEL[campaign.status];
  const senderReady = !!brand?.email_provider && !!brand?.email_from_address && !!brand?.has_email_secret;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <Link href="/campaigns" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> Email campaigns
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{campaign.name}</h1>
            <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', st.cls)}>{st.label}</span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {brand?.name}
            {brand?.email_from_address ? ` · from ${brand.email_from_address}` : ''}
            {campaign.status === 'scheduled' && campaign.scheduled_at ? ` · sends ${new Date(campaign.scheduled_at).toLocaleString()}` : ''}
          </p>
          {campaign.last_error ? <p className="mt-1 text-sm text-destructive">{campaign.last_error}</p> : null}
        </div>
        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            {campaign.status === 'sending' ? (
              <Button variant="outline" size="sm" onClick={() => void setStatus('paused')}><Pause className="size-4" /> Pause</Button>
            ) : null}
            {campaign.status === 'paused' && campaign.total_recipients > 0 && isAdmin ? (
              <Button variant="outline" size="sm" onClick={() => void setStatus('sending')}><Play className="size-4" /> Resume</Button>
            ) : null}
            {campaign.status === 'scheduled' ? (
              <Button variant="outline" size="sm" onClick={() => void setStatus('draft')}><X className="size-4" /> Unschedule</Button>
            ) : null}
            {['sending', 'paused'].includes(campaign.status) ? (
              <Button variant="outline" size="sm" onClick={() => void setStatus('cancelled')}><X className="size-4" /> Stop for good</Button>
            ) : null}
            {['draft', 'sent', 'cancelled', 'failed'].includes(campaign.status) ? (
              <Button variant="ghost" size="sm" onClick={() => void remove()}><Trash2 className="size-4" /></Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {campaign.status !== 'draft' ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ['Recipients', campaign.total_recipients],
            ['Sent', campaign.sent_count],
            ['Failed', campaign.failed_count],
            ['Opened', `${campaign.opened_count} · ${pct(campaign.opened_count, campaign.sent_count)}`],
            ['Clicked', `${campaign.clicked_count} · ${pct(campaign.clicked_count, campaign.sent_count)}`],
            ['Unsubscribed', campaign.unsubscribed_count],
          ].map(([label, v]) => (
            <Card key={label as string}>
              <CardContent className="p-4">
                <div className="text-xs text-muted-foreground">{label}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums">{v}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      {editable ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-5">
            <Card>
              <CardContent className="space-y-3 p-5">
                <h2 className="text-sm font-semibold">Content</h2>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Campaign name</Label>
                  <Input value={draft.name} onChange={(e) => set('name', e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Subject line</Label>
                  <Input value={draft.subject} placeholder="New arrivals for {{first_name|you}}" onChange={(e) => set('subject', e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Preview text (shown after the subject in the inbox)</Label>
                  <Input value={draft.preheader ?? ''} onChange={(e) => set('preheader', e.target.value)} />
                </div>
                {templates.length ? (
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Load a template (replaces the content below)</Label>
                    <select
                      className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                      value=""
                      onChange={(e) => {
                        const t = templates.find((x) => x.id === e.target.value);
                        if (t) {
                          const parsed = parseBlocks(t.html);
                          setBlocks(parsed);
                          setMode(parsed ? 'visual' : 'html');
                          setDraft((d) => (d ? { ...d, html: t.html, subject: d.subject || t.subject, preheader: d.preheader || t.preheader } : d));
                        }
                      }}
                    >
                      <option value="">Choose…</option>
                      {templates.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex flex-1 gap-1 rounded-lg bg-muted p-1 text-sm">
                    {(['visual', 'html'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          if (m === 'visual' && !blocks) {
                            if (!window.confirm('Start the visual editor from a blank layout? Your current HTML will be replaced when you edit blocks.')) return;
                            const start = STARTER_LAYOUTS[0].blocks(theme);
                            setHtml(renderBlocks(start, theme), start);
                          }
                          setMode(m);
                        }}
                        className={cn('flex-1 rounded-md px-3 py-1', mode === m ? 'bg-background shadow-sm' : 'text-muted-foreground')}
                      >
                        {m === 'visual' ? 'Visual editor' : 'HTML'}
                      </button>
                    ))}
                  </div>
                  <HtmlImportButton
                    label="Upload HTML / ZIP"
                    onImported={(r) => {
                      setHtml(r.html, null);
                      setMode('html');
                    }}
                  />
                  <Button type="button" size="sm" variant="outline" disabled={savingTpl} onClick={() => void saveAsTemplate()}>
                    <BookmarkPlus className="size-4" /> Save as template
                  </Button>
                </div>
                {mode === 'visual' && blocks ? (
                  <EmailBuilder blocks={blocks} theme={theme} onChange={(next) => setHtml(renderBlocks(next, theme), next)} />
                ) : (
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">
                      Email HTML. Merge tags: {'{{first_name}} {{name}} {{company}} {{email}} {{brand}}'}, with a fallback like {'{{first_name|there}}'}
                    </Label>
                    <Textarea
                      rows={14}
                      className="font-mono text-xs"
                      value={draft.html}
                      onChange={(e) => {
                        setBlocks(null);
                        set('html', e.target.value);
                      }}
                    />
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="space-y-4 p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">Audience</h2>
                  <span className="inline-flex items-center gap-1.5 text-sm">
                    {counting ? <Loader2 className="size-4 animate-spin" /> : <Users className="size-4" />}
                    <b className="tabular-nums">{audience?.count ?? '…'}</b> people
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {brand?.name}&apos;s website leads and contacts with an email address. People who unsubscribed from {brand?.name}, and blocked contacts, are always left out. Filters below narrow it down.
                </p>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Lead type</Label>
                  <Chips options={leadTypes.map((v) => ({ value: v, label: v }))} value={draft.audience.lead_types ?? []} onChange={(v) => setAud('lead_types', v)} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Lead channel</Label>
                  <Chips options={leadChannels.map((v) => ({ value: v, label: v }))} value={draft.audience.lead_channels ?? []} onChange={(v) => setAud('lead_channels', v)} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Lead status</Label>
                  <Chips options={LEAD_STATUSES.filter((s) => s.value !== 'junk')} value={draft.audience.lead_statuses ?? []} onChange={(v) => setAud('lead_statuses', v)} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Contacts with any of these tags</Label>
                  <Chips options={tags.map((t) => ({ value: t.id, label: t.name }))} value={draft.audience.tag_ids ?? []} onChange={(v) => setAud('tag_ids', v)} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Leads received on or after</Label>
                  <Input
                    type="date"
                    className="w-48"
                    value={draft.audience.created_after ? draft.audience.created_after.slice(0, 10) : ''}
                    onChange={(e) => setAud('created_after', e.target.value ? new Date(e.target.value).toISOString() : null)}
                  />
                </div>
                {audience?.sample?.length ? (
                  <p className="text-xs text-muted-foreground">
                    For example: {audience.sample.map((s) => s.name || s.email).join(', ')}
                  </p>
                ) : null}
              </CardContent>
            </Card>
          </div>

          <div className="space-y-5">
            <Card className="overflow-hidden">
              <div className="border-b px-4 py-2 text-xs text-muted-foreground">
                <b className="text-foreground">{draft.subject || 'No subject'}</b>
                {draft.preheader ? ` — ${draft.preheader}` : ''}
              </div>
              <iframe title="Preview" className="h-[620px] w-full bg-white" srcDoc={previewHtml(draft.html, brand?.name ?? '')} sandbox="" />
            </Card>

            <Card>
              <CardContent className="space-y-3 p-5">
                {!senderReady ? (
                  <p className="rounded-md bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
                    {brand?.name} has no email sender yet. Set it up in{' '}
                    <Link href="/settings?tab=brands" className="underline">Settings → Brands &amp; lead forms</Link>.
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  <Input className="h-9 w-60" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="your@email.com" />
                  <Button variant="outline" disabled={testing || !senderReady} onClick={() => void sendTest()}>
                    {testing ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Send test to me
                  </Button>
                </div>
                <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
                  <Button variant="outline" disabled={saving} onClick={() => void save()}>
                    {saving ? <Loader2 className="size-4 animate-spin" /> : null} Save draft
                  </Button>
                  {isAdmin ? (
                    <Button disabled={!senderReady || !audience?.count || !draft.subject.trim()} onClick={() => setSendOpen(true)}>
                      <Send className="size-4" /> Send or schedule…
                    </Button>
                  ) : (
                    <span className="self-center text-xs text-muted-foreground">An admin sends campaigns.</span>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}

      {campaign.status !== 'draft' && recipients.length ? (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Recipient</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Sent</TableHead>
                    <TableHead>Opened</TableHead>
                    <TableHead>Clicked</TableHead>
                    <TableHead>Unsubscribed</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recipients.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>
                        <div className="font-medium">{r.name || r.email}</div>
                        <div className="text-xs text-muted-foreground">{r.email}</div>
                      </TableCell>
                      <TableCell className="text-sm">
                        {r.status}
                        {r.error ? <div className="max-w-[32ch] truncate text-xs text-destructive" title={r.error}>{r.error}</div> : null}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{r.sent_at && r.status === 'sent' ? new Date(r.sent_at).toLocaleString() : '—'}</TableCell>
                      <TableCell className="text-xs">{r.opened_at ? '✓' : ''}</TableCell>
                      <TableCell className="text-xs">{r.clicked_at ? '✓' : ''}</TableCell>
                      <TableCell className="text-xs">{r.unsubscribed_at ? '✓' : ''}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Dialog open={sendOpen} onOpenChange={setSendOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send “{draft.name}”?</DialogTitle>
            <DialogDescription>
              This emails <b>{audience?.count ?? 0}</b> real people from {brand?.email_from_address}. Sending goes out in small batches within {brand?.name}&apos;s daily limit, and you can pause it.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Schedule for later (optional)</Label>
            <Input type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSendOpen(false)}>Cancel</Button>
            <Button variant="outline" disabled={sending || !scheduleAt} onClick={() => void launch('schedule')}>
              <CalendarClock className="size-4" /> Schedule
            </Button>
            <Button disabled={sending} onClick={() => void launch('now')}>
              {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Send now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
