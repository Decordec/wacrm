'use client';

// ============================================================
// Settings → Brands & lead forms
//
// One card per brand (Decordec, RMC Collections, Saze Home):
//   * Lead routing — which pipeline website leads land in, who owns
//     them, the brand's WhatsApp number, default country code.
//   * Lead forms — one key per website form, with copy-paste setup
//     for a PHP handler, an Elementor webhook and a Shopify pixel.
//   * Email sending — the brand's own sender (its mailbox over SMTP,
//     or Resend), daily limit, footer, and a test send.
// ============================================================

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Building2, Copy, Inbox, KeyRound, Loader2, Mail, Plus, PlugZap, RefreshCw, Send, Trash2 } from 'lucide-react';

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
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import {
  BRAND_COLUMNS,
  LEAD_FORM_COLUMNS,
  type BrandRecord,
  type LeadFormRecord,
} from '@/lib/leads/types';
import { SettingsPanelHead } from './settings-panel-head';

interface Option {
  id: string;
  label: string;
}

const selectClass =
  'h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

function fmt(iso: string | null): string {
  if (!iso) return 'never';
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

async function api(path: string, method: string, body?: unknown) {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  return data as Record<string, unknown>;
}

function copy(text: string) {
  void navigator.clipboard.writeText(text).then(
    () => toast.success('Copied'),
    () => toast.error('Could not copy'),
  );
}

// ---- setup snippets -------------------------------------------------------

export function intakeUrl(origin: string): string {
  return `${origin}/api/leads/intake`;
}

function phpSnippet(endpoint: string, key: string, channel: string): string {
  return `<?php
// Send the enquiry to Decordec CRM (after your own save / email).
// Runs on the server, so the key never reaches the browser.
$crmPayload = [
  'name'     => $name,
  'email'    => $email,
  'phone'    => $phone,
  'company'  => $company ?? '',
  'country'  => $country ?? '',
  'message'  => $message,
  'lead_type'=> $service ?? '',
  'page_url' => $_SERVER['HTTP_REFERER'] ?? '',
];
$ch = curl_init('${endpoint}?channel=${encodeURIComponent(channel)}');
curl_setopt_array($ch, [
  CURLOPT_POST => true,
  CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-Lead-Form-Key: ${key}'],
  CURLOPT_POSTFIELDS => json_encode($crmPayload),
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_TIMEOUT => 8,
]);
curl_exec($ch);
curl_close($ch);`;
}

function elementorUrl(endpoint: string, key: string, channel: string): string {
  return `${endpoint}?key=${key}&channel=${encodeURIComponent(channel)}`;
}

function shopifySnippet(endpoint: string, key: string): string {
  return `// Shopify Admin → Settings → Customer events → Add custom pixel
analytics.subscribe('form_submitted', (event) => {
  const el = event.data && event.data.element;
  if (!el || !el.elements) return;
  const fields = {};
  for (const f of el.elements) {
    if (f.name && f.value && f.type !== 'password' && f.type !== 'hidden') fields[f.name] = f.value;
  }
  const isNewsletter = !!el.id && el.id.indexOf('newsletter') !== -1;
  fields.lead_channel = isNewsletter ? 'Newsletter' : 'Contact Form';
  fields.page_url = event.context && event.context.document ? event.context.document.location.href : '';
  fetch('${endpoint}?key=${key}', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
    keepalive: true,
  });
});`;
}

function Snippet({ label, text }: { label: string; text: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <Button type="button" variant="ghost" size="sm" onClick={() => copy(text)}>
          <Copy className="size-3.5" /> Copy
        </Button>
      </div>
      <pre className="max-h-56 overflow-auto rounded-md bg-muted p-3 text-[11px] leading-relaxed whitespace-pre-wrap break-all">{text}</pre>
    </div>
  );
}

// ---- main panel -----------------------------------------------------------

export function BrandsSettings() {
  const { canEditSettings, profile } = useAuth();
  const supabase = useMemo(() => createClient(), []);

  const [brands, setBrands] = useState<BrandRecord[]>([]);
  const [forms, setForms] = useState<LeadFormRecord[]>([]);
  const [pipelines, setPipelines] = useState<Option[]>([]);
  const [numbers, setNumbers] = useState<Option[]>([]);
  const [people, setPeople] = useState<Option[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [newBrandOpen, setNewBrandOpen] = useState(false);
  const [revealed, setRevealed] = useState<{ form: LeadFormRecord; key: string } | null>(null);

  const load = useCallback(async () => {
    const [b, f, p, w, pr] = await Promise.all([
      supabase.from('brands').select(BRAND_COLUMNS).order('name'),
      supabase.from('lead_forms').select(LEAD_FORM_COLUMNS).order('created_at'),
      supabase.from('pipelines').select('id, name').order('name'),
      supabase.from('whatsapp_config').select('id, label, phone_number_id'),
      supabase.from('profiles').select('id, full_name, email').order('full_name'),
    ]);
    if (b.error) {
      // Migration 066 not applied yet.
      setMissing(true);
      setLoading(false);
      return;
    }
    setBrands((b.data ?? []) as unknown as BrandRecord[]);
    setForms((f.data ?? []) as unknown as LeadFormRecord[]);
    setPipelines((p.data ?? []).map((r) => ({ id: r.id as string, label: r.name as string })));
    setNumbers((w.data ?? []).map((r) => ({ id: r.id as string, label: (r.label as string) || (r.phone_number_id as string) })));
    setPeople((pr.data ?? []).map((r) => ({ id: r.id as string, label: (r.full_name as string) || (r.email as string) })));
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading brands…
      </div>
    );
  }

  if (missing) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-muted-foreground">
          Brands need database migration 066 (website leads and email campaigns). Run it in the Supabase SQL editor, then reload.
        </CardContent>
      </Card>
    );
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <div>
      <SettingsPanelHead
        title="Brands & lead forms"
        description="Each brand has its own pipeline, lead owner, website forms and email sender. Nothing is shared between brands."
        action={
          canEditSettings ? (
            <Button size="sm" onClick={() => setNewBrandOpen(true)}>
              <Plus className="size-4" /> Add brand
            </Button>
          ) : null
        }
      />

      {brands.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            No brands yet. Add one for each business (Decordec, RMC Collections, Saze Home).
          </CardContent>
        </Card>
      ) : null}

      <div className="space-y-6">
        {brands.map((brand) => (
          <BrandCard
            key={brand.id}
            brand={brand}
            forms={forms.filter((f) => f.brand_id === brand.id)}
            pipelines={pipelines}
            numbers={numbers}
            people={people}
            editable={canEditSettings}
            myEmail={profile?.email ?? ''}
            onChanged={load}
            onKey={(form, key) => setRevealed({ form, key })}
          />
        ))}
      </div>

      <NewBrandDialog open={newBrandOpen} onOpenChange={setNewBrandOpen} pipelines={pipelines} onCreated={load} />

      <Dialog open={!!revealed} onOpenChange={(o) => !o && setRevealed(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Form key for “{revealed?.form.name}”</DialogTitle>
            <DialogDescription>
              Copy it now. It is shown only once; if it is lost, issue a new key. Put it only in this brand&apos;s own website.
            </DialogDescription>
          </DialogHeader>
          {revealed ? (
            <div className="space-y-4">
              <Snippet label="Form key" text={revealed.key} />
              <Snippet label="Endpoint" text={intakeUrl(origin)} />
              <Snippet
                label="WordPress / Elementor: Actions After Submit → Webhook → URL"
                text={elementorUrl(intakeUrl(origin), revealed.key, revealed.form.default_channel || 'Contact Form')}
              />
              <Snippet label="PHP form handler" text={phpSnippet(intakeUrl(origin), revealed.key, revealed.form.default_channel || 'Contact Form')} />
              <Snippet label="Shopify custom pixel (add your store's address to Allowed websites)" text={shopifySnippet(intakeUrl(origin), revealed.key)} />
            </div>
          ) : null}
          <DialogFooter>
            <Button onClick={() => setRevealed(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---- one brand ------------------------------------------------------------

function BrandCard({
  brand,
  forms,
  pipelines,
  numbers,
  people,
  editable,
  myEmail,
  onChanged,
  onKey,
}: {
  brand: BrandRecord;
  forms: LeadFormRecord[];
  pipelines: Option[];
  numbers: Option[];
  people: Option[];
  editable: boolean;
  myEmail: string;
  onChanged: () => Promise<void> | void;
  onKey: (form: LeadFormRecord, key: string) => void;
}) {
  const [draft, setDraft] = useState<BrandRecord>(brand);
  const [secret, setSecret] = useState('');
  const [saving, setSaving] = useState(false);
  const [testTo, setTestTo] = useState(myEmail);
  const [testing, setTesting] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [inboxTesting, setInboxTesting] = useState(false);

  useEffect(() => setDraft(brand), [brand]);
  useEffect(() => setTestTo((t) => t || myEmail), [myEmail]);

  const set = <K extends keyof BrandRecord>(k: K, v: BrandRecord[K]) => setDraft((d) => ({ ...d, [k]: v }));

  async function save() {
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        name: draft.name,
        website: draft.website ?? '',
        pipeline_id: draft.pipeline_id,
        whatsapp_config_id: draft.whatsapp_config_id,
        owner_profile_id: draft.owner_profile_id,
        default_country_code: draft.default_country_code,
        email_provider: draft.email_provider ?? '',
        email_from_name: draft.email_from_name ?? '',
        email_from_address: draft.email_from_address ?? '',
        email_reply_to: draft.email_reply_to ?? '',
        smtp_host: draft.smtp_host ?? '',
        smtp_port: draft.smtp_port ?? '',
        smtp_secure: draft.smtp_secure,
        smtp_username: draft.smtp_username ?? '',
        email_daily_limit: draft.email_daily_limit,
        email_footer: draft.email_footer ?? '',
        inbox_enabled: draft.inbox_enabled,
        inbox_auto_lead: draft.inbox_auto_lead,
        imap_host: draft.imap_host ?? '',
        imap_port: draft.imap_port ?? 993,
        imap_username: draft.imap_username ?? '',
      };
      if (secret) body.email_secret = secret;
      await api(`/api/brands/${brand.id}`, 'PATCH', body);
      setSecret('');
      toast.success(`${draft.name} saved`);
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  }

  async function sendTest() {
    setTesting(true);
    try {
      await api(`/api/brands/${brand.id}/test-email`, 'POST', { to: testTo });
      toast.success(`Test email sent to ${testTo}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Test failed');
    } finally {
      setTesting(false);
    }
  }

  async function testInbox() {
    setInboxTesting(true);
    try {
      const r = (await api(`/api/brands/${brand.id}/inbox-test`, 'POST')) as { messages?: number };
      toast.success(`Mailbox login works: ${r.messages ?? 0} emails in the inbox`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Mailbox test failed');
    } finally {
      setInboxTesting(false);
    }
  }

  async function formAction(form: LeadFormRecord, action: 'rotate' | 'toggle' | 'delete') {
    try {
      if (action === 'delete') {
        if (!window.confirm(`Delete the form “${form.name}”? Sites using its key will stop sending leads. Leads already received stay.`)) return;
        await api(`/api/leads/forms/${form.id}`, 'DELETE');
        toast.success('Form deleted');
      } else if (action === 'toggle') {
        await api(`/api/leads/forms/${form.id}`, 'PATCH', { active: !form.active });
      } else {
        if (!window.confirm(`Issue a new key for “${form.name}”? The current key stops working at once, so update the website straight after.`)) return;
        const res = await api(`/api/leads/forms/${form.id}`, 'PATCH', { rotate_key: true });
        onKey(form, res.key as string);
      }
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update the form');
    }
  }

  const provider = draft.email_provider;

  return (
    <Card>
      <CardContent className="space-y-6 p-5">
        <div className="flex items-center gap-2.5">
          <Building2 className="size-5 text-primary" />
          <h3 className="text-base font-semibold">{brand.name}</h3>
          {brand.website ? (
            <a href={brand.website} target="_blank" rel="noreferrer" className="truncate text-xs text-muted-foreground hover:underline">
              {brand.website.replace(/^https?:\/\//, '')}
            </a>
          ) : null}
        </div>

        {/* Lead routing */}
        <section className="space-y-3">
          <h4 className="text-sm font-semibold">Lead routing</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Brand name">
              <Input value={draft.name} disabled={!editable} onChange={(e) => set('name', e.target.value)} />
            </Field>
            <Field label="Website">
              <Input value={draft.website ?? ''} disabled={!editable} placeholder="https://" onChange={(e) => set('website', e.target.value)} />
            </Field>
            <Field label="Pipeline for website leads">
              <select className={selectClass} disabled={!editable} value={draft.pipeline_id ?? ''} onChange={(e) => set('pipeline_id', e.target.value || null)}>
                <option value="">No pipeline (leads only)</option>
                {pipelines.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Lead owner">
              <select className={selectClass} disabled={!editable} value={draft.owner_profile_id ?? ''} onChange={(e) => set('owner_profile_id', e.target.value || null)}>
                <option value="">Unassigned</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </Field>
            <Field label="WhatsApp number">
              <select className={selectClass} disabled={!editable} value={draft.whatsapp_config_id ?? ''} onChange={(e) => set('whatsapp_config_id', e.target.value || null)}>
                <option value="">Not connected yet</option>
                {numbers.map((n) => (
                  <option key={n.id} value={n.id}>{n.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Country code for numbers typed without one">
              <Input value={draft.default_country_code} disabled={!editable} inputMode="numeric" onChange={(e) => set('default_country_code', e.target.value)} />
            </Field>
          </div>
        </section>

        {/* Lead forms */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold">Lead forms</h4>
            {editable ? (
              <Button size="sm" variant="outline" onClick={() => setFormOpen(true)}>
                <KeyRound className="size-4" /> New form key
              </Button>
            ) : null}
          </div>
          {forms.length === 0 ? (
            <p className="text-sm text-muted-foreground">No forms yet. Create a key, then add it to {brand.name}&apos;s website form.</p>
          ) : (
            <div className="divide-y rounded-md border">
              {forms.map((f) => (
                <div key={f.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{f.name}</span>
                      <code className="rounded bg-muted px-1.5 py-0.5 text-[11px]">{f.key_prefix}…</code>
                      {f.active ? <Badge variant="secondary">Active</Badge> : <Badge variant="outline">Off</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {[f.default_channel && `Channel: ${f.default_channel}`, f.default_lead_type && `Type: ${f.default_lead_type}`, `${f.submission_count} leads`, `last ${fmt(f.last_submission_at)}`]
                        .filter(Boolean)
                        .join(' · ')}
                      {f.allowed_origins.length ? ` · browser posts from ${f.allowed_origins.join(', ')}` : ''}
                    </p>
                  </div>
                  {editable ? (
                    <div className="flex shrink-0 gap-1">
                      <Button size="sm" variant="ghost" onClick={() => formAction(f, 'toggle')}>{f.active ? 'Turn off' : 'Turn on'}</Button>
                      <Button size="sm" variant="ghost" onClick={() => formAction(f, 'rotate')} title="Issue a new key">
                        <RefreshCw className="size-4" />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => formAction(f, 'delete')} title="Delete form">
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Email sending */}
        <section className="space-y-3">
          <h4 className="flex items-center gap-2 text-sm font-semibold">
            <Mail className="size-4" /> Email sending
          </h4>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Send with">
              <select
                className={selectClass}
                disabled={!editable}
                value={provider ?? ''}
                onChange={(e) => set('email_provider', (e.target.value || null) as BrandRecord['email_provider'])}
              >
                <option value="">Not set up</option>
                <option value="smtp">This brand&apos;s own mailbox (SMTP)</option>
                <option value="resend">Resend</option>
              </select>
            </Field>
            <Field label="Daily sending limit">
              <Input type="number" min={1} value={draft.email_daily_limit} disabled={!editable} onChange={(e) => set('email_daily_limit', Number(e.target.value))} />
            </Field>
            <Field label="From name">
              <Input value={draft.email_from_name ?? ''} placeholder={brand.name} disabled={!editable} onChange={(e) => set('email_from_name', e.target.value)} />
            </Field>
            <Field label="From address">
              <Input value={draft.email_from_address ?? ''} placeholder="info@yourdomain.com" disabled={!editable} onChange={(e) => set('email_from_address', e.target.value)} />
            </Field>
            <Field label="Reply-to (optional)">
              <Input value={draft.email_reply_to ?? ''} disabled={!editable} onChange={(e) => set('email_reply_to', e.target.value)} />
            </Field>
            {provider === 'smtp' ? (
              <>
                <Field label="SMTP server">
                  <Input value={draft.smtp_host ?? ''} placeholder="smtp.hostinger.com" disabled={!editable} onChange={(e) => set('smtp_host', e.target.value)} />
                </Field>
                <Field label="Port">
                  <Input type="number" value={draft.smtp_port ?? ''} placeholder="465" disabled={!editable} onChange={(e) => set('smtp_port', e.target.value ? Number(e.target.value) : null)} />
                </Field>
                <Field label="Mailbox user (usually the From address)">
                  <Input value={draft.smtp_username ?? ''} disabled={!editable} onChange={(e) => set('smtp_username', e.target.value)} />
                </Field>
                <Field label={brand.has_email_secret ? 'Mailbox password (saved — type to replace)' : 'Mailbox password'}>
                  <Input type="password" autoComplete="new-password" value={secret} disabled={!editable} onChange={(e) => setSecret(e.target.value)} />
                </Field>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={draft.smtp_secure} disabled={!editable} onChange={(e) => set('smtp_secure', e.target.checked)} />
                  Use SSL (port 465). Turn off for STARTTLS on port 587.
                </label>
              </>
            ) : null}
            {provider === 'resend' ? (
              <p className="text-xs text-muted-foreground sm:col-span-2">
                Sends through the CRM&apos;s Resend account (one key for all brands, set as RESEND_API_KEY in Vercel).
                The From address must be on a domain verified in Resend. This brand&apos;s saved mailbox password is kept
                for the Email inbox.
              </p>
            ) : null}
          </div>
          <Field label="Footer under every campaign (address, why they get this email)">
            <Textarea rows={2} value={draft.email_footer ?? ''} disabled={!editable} onChange={(e) => set('email_footer', e.target.value)} />
          </Field>
          <p className="text-xs text-muted-foreground">An unsubscribe link is always added. Unsubscribing from {brand.name} does not unsubscribe from other brands.</p>
        </section>

        {/* Email inbox */}
        <section className="space-y-3">
          <h4 className="flex items-center gap-2 text-sm font-semibold">
            <Inbox className="size-4" /> Email inbox
          </h4>
          <p className="text-xs text-muted-foreground">
            Copies every new email in this mailbox into Email inbox, where it is sorted into lead, customer, supplier or
            other. Read-only: nothing is deleted, moved or marked read in the mailbox. Uses the same mailbox password as
            sending (for Google Workspace, an app password).
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={draft.inbox_enabled} disabled={!editable} onChange={(e) => set('inbox_enabled', e.target.checked)} />
            Read this brand&apos;s mailbox into the CRM
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="IMAP server">
              <Input
                value={draft.imap_host ?? ''}
                placeholder={/gmail/i.test(draft.smtp_host ?? '') ? 'imap.gmail.com' : 'imap.hostinger.com'}
                disabled={!editable}
                onChange={(e) => set('imap_host', e.target.value)}
              />
            </Field>
            <Field label="Port">
              <Input type="number" value={draft.imap_port ?? 993} disabled={!editable} onChange={(e) => set('imap_port', Number(e.target.value) || 993)} />
            </Field>
            <Field label="Mailbox (if not the sending user)">
              <Input
                value={draft.imap_username ?? ''}
                placeholder={draft.smtp_username || draft.email_from_address || 'info@yourdomain.com'}
                disabled={!editable}
                onChange={(e) => set('imap_username', e.target.value)}
              />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={draft.inbox_auto_lead} disabled={!editable} onChange={(e) => set('inbox_auto_lead', e.target.checked)} />
            Make a lead automatically when an email is sorted as a lead (otherwise one click in Email inbox)
          </label>
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span>Last checked: {fmt(brand.inbox_last_sync_at)}</span>
            {brand.inbox_last_error ? <span className="text-destructive">Problem: {brand.inbox_last_error}</span> : null}
            {editable ? (
              <Button variant="outline" size="sm" disabled={inboxTesting || !brand.imap_host} onClick={testInbox}>
                {inboxTesting ? <Loader2 className="size-4 animate-spin" /> : <PlugZap className="size-4" />} Test mailbox login
              </Button>
            ) : null}
          </div>
        </section>

        {editable ? (
          <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Input className="h-9 w-56" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="your@email.com" />
              <Button variant="outline" size="sm" disabled={testing || !brand.email_provider} onClick={sendTest}>
                {testing ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Send test email
              </Button>
            </div>
            <Button onClick={save} disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null} Save {brand.name}
            </Button>
          </div>
        ) : null}
      </CardContent>

      <NewFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        brand={brand}
        onCreated={async (form, key) => {
          await onChanged();
          onKey(form, key);
        }}
      />
    </Card>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function NewFormDialog({
  open,
  onOpenChange,
  brand,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  brand: BrandRecord;
  onCreated: (form: LeadFormRecord, key: string) => Promise<void>;
}) {
  const [name, setName] = useState('Contact form');
  const [channel, setChannel] = useState('Contact Form');
  const [type, setType] = useState('');
  const [origins, setOrigins] = useState('');
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    try {
      const res = await api('/api/leads/forms', 'POST', {
        brand_id: brand.id,
        name,
        default_channel: channel,
        default_lead_type: type,
        allowed_origins: origins,
      });
      onOpenChange(false);
      await onCreated(
        {
          id: res.id as string,
          brand_id: brand.id,
          name,
          key_prefix: '',
          default_channel: channel || null,
          default_lead_type: type || null,
          allowed_origins: [],
          active: true,
          submission_count: 0,
          last_submission_at: null,
          created_at: new Date().toISOString(),
        },
        res.key as string,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create the form');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New lead form for {brand.name}</DialogTitle>
          <DialogDescription>Each website form gets its own key. Leads it sends go to {brand.name}&apos;s pipeline.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Name">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Lead channel (e.g. Contact Form, Quote Request, Newsletter)">
            <Input value={channel} onChange={(e) => setChannel(e.target.value)} />
          </Field>
          <Field label="Default lead type (optional, e.g. Wholesale, Retail)">
            <Input value={type} onChange={(e) => setType(e.target.value)} />
          </Field>
          <Field label="Allowed websites for browser posts (only for Shopify pixel; leave empty for PHP / Elementor)">
            <Input value={origins} placeholder="https://www.decordec.com" onChange={(e) => setOrigins(e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={create} disabled={busy || !name.trim()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} Create key
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NewBrandDialog({
  open,
  onOpenChange,
  pipelines,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  pipelines: Option[];
  onCreated: () => Promise<void> | void;
}) {
  const [name, setName] = useState('');
  const [website, setWebsite] = useState('');
  const [pipelineId, setPipelineId] = useState('');
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    try {
      await api('/api/brands', 'POST', { name, website, pipeline_id: pipelineId || null });
      toast.success(`${name} added`);
      onOpenChange(false);
      setName('');
      setWebsite('');
      setPipelineId('');
      await onCreated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add the brand');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add brand</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Name">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Website">
            <Input value={website} placeholder="https://" onChange={(e) => setWebsite(e.target.value)} />
          </Field>
          <Field label="Pipeline">
            <select className={selectClass} value={pipelineId} onChange={(e) => setPipelineId(e.target.value)}>
              <option value="">None</option>
              {pipelines.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={create} disabled={busy || !name.trim()}>Add</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
