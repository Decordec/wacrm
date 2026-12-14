'use client';

// ============================================================
// "Connect WhatsApp (keep on phone)" — Meta Embedded Signup with the
// WhatsApp Business app feature (Coexistence). The business logs in with
// Facebook, picks its WhatsApp Business app number and scans a QR code in
// the app; the number keeps working on the phone and becomes available
// in the CRM, with contacts and recent chat history imported.
// ============================================================

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Smartphone, Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface EsConfig {
  enabled: boolean;
  appId: string | null;
  configId: string | null;
  graphVersion: string;
}

const NO_PIPELINE = '__none__';

interface NumberChoice {
  waba_id: string;
  waba_name: string | null;
  phone_number_id: string;
  display_phone_number: string | null;
  verified_name: string | null;
}

export function ConnectWhatsAppButton({ onConnected }: { onConnected: () => void }) {
  const [config, setConfig] = useState<EsConfig | null>(null);
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [pipelineId, setPipelineId] = useState<string>(NO_PIPELINE);
  const [pipelines, setPipelines] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  // Filled by Meta's postMessage when the popup finishes.
  const session = useRef<{ wabaId?: string; phoneNumberId?: string }>({});
  const oauth = useRef<{ state?: string; redirectUri?: string }>({});
  // The message listener is registered once; it calls the latest finish()
  // (set below on every render) so it sees the current label and pipeline.
  const finishRef = useRef<(code: string) => Promise<void>>(async () => {});
  // Set when Meta shared several numbers and the user has to pick one.
  const [choices, setChoices] = useState<NumberChoice[] | null>(null);
  const [tokenRef, setTokenRef] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/whatsapp/embedded-signup')
      .then((r) => r.json())
      .then(setConfig)
      .catch(() => setConfig(null));
    createClient()
      .from('pipelines')
      .select('id, name')
      .order('created_at')
      .then(({ data }) => setPipelines((data as { id: string; name: string }[]) ?? []));
  }, []);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin === window.location.origin) {
        const d = event.data as { type?: string; code?: string | null; state?: string | null; error?: string | null };
        if (d?.type !== 'WA_ES_CODE' || !oauth.current.state || d.state !== oauth.current.state) return;
        oauth.current.state = undefined;
        if (!d.code) {
          setBusy(false);
          toast.error(d.error ? `Facebook: ${d.error}` : 'WhatsApp connection was cancelled.');
          return;
        }
        void finishRef.current(d.code);
        return;
      }
      if (!/(^|\.)facebook\.com$/.test(new URL(event.origin).hostname)) return;
      let data: { type?: string; event?: string; data?: { waba_id?: string; phone_number_id?: string } };
      try {
        data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      } catch {
        // Some SDK versions post a query string instead of JSON.
        if (typeof event.data === 'string' && event.data.includes('waba_id')) {
          const waba = /waba_id["=:\s]+"?(\d+)/.exec(event.data)?.[1];
          const phone = /phone_number_id["=:\s]+"?(\d+)/.exec(event.data)?.[1];
          if (waba) session.current.wabaId = waba;
          if (phone) session.current.phoneNumberId = phone;
        }
        return;
      }
      if (data?.type !== 'WA_EMBEDDED_SIGNUP') return;
      if (data.event === 'CANCEL') {
        setBusy(false);
        return;
      }
      if (data.data?.waba_id) session.current.wabaId = data.data.waba_id;
      if (data.data?.phone_number_id) session.current.phoneNumberId = data.data.phone_number_id;
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  if (!config?.enabled || !config.appId || !config.configId) return null;

  // Meta's OAuth dialog, opened directly (not via FB.login) so the code
  // can be exchanged with a redirect_uri we control. FB.login's internal
  // redirect_uri can't be reproduced server-side, which made Meta reject
  // the exchange ("redirect_uri is identical…").
  function start() {
    if (!config?.appId || !config.configId) return;
    const redirectUri = `${window.location.origin}/api/whatsapp/embedded-signup/callback`;
    const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const params = new URLSearchParams({
      client_id: config.appId,
      config_id: config.configId,
      response_type: 'code',
      override_default_response_type: 'true',
      display: 'popup',
      redirect_uri: redirectUri,
      state,
      extras: JSON.stringify({
        setup: {},
        featureType: 'whatsapp_business_app_onboarding',
        sessionInfoVersion: '3',
      }),
    });
    const url = `https://www.facebook.com/${config.graphVersion}/dialog/oauth?${params}`;
    setBusy(true);
    setChoices(null);
    setTokenRef(null);
    session.current = {};
    oauth.current = { state, redirectUri };
    const w = window.open(url, 'wa_embedded_signup', 'width=720,height=760');
    if (!w) {
      setBusy(false);
      toast.error('The Facebook window was blocked. Allow popups for this site and try again.');
    }
  }

  async function finish(code: string) {
    for (let i = 0; i < 20 && !session.current.wabaId; i++) {
      await new Promise((r) => setTimeout(r, 250));
    }
    // Without a WABA id the server works out which account was shared.
    await submit({
      code,
      redirect_uri: oauth.current.redirectUri,
      waba_id: session.current.wabaId,
      phone_number_id: session.current.phoneNumberId,
    });
  }

  finishRef.current = finish;

  async function pick(choice: NumberChoice) {
    if (!tokenRef) return;
    setBusy(true);
    await submit({ token_ref: tokenRef, waba_id: choice.waba_id, phone_number_id: choice.phone_number_id });
  }

  async function submit(auth: { code?: string; redirect_uri?: string; token_ref?: string; waba_id?: string; phone_number_id?: string }) {
    try {
      const res = await fetch('/api/whatsapp/embedded-signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...auth,
          label,
          pipeline_id: pipelineId === NO_PIPELINE ? null : pipelineId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      if (Array.isArray(data.choose)) {
        setChoices(data.choose as NumberChoice[]);
        setTokenRef(String(data.token_ref ?? ''));
        return;
      }
      setChoices(null);
      setTokenRef(null);
      toast.success(
        `${data.verified_name || data.display_phone_number || 'WhatsApp number'} connected` +
          (data.coexistence ? ' — still works on the phone. Importing contacts and chat history…' : '.'),
      );
      setOpen(false);
      setLabel('');
      onConnected();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Connecting WhatsApp failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Smartphone className="size-4" />
        Connect WhatsApp (keep on phone)
      </Button>
      <Dialog open={open} onOpenChange={(o) => { if (!o) setBusy(false); setOpen(o); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Connect a WhatsApp Business app number</DialogTitle>
            <DialogDescription>
              The number keeps working in the WhatsApp Business app on your phone. You&apos;ll log in
              with Facebook, choose the number and scan a QR code in the app. Contacts and up to 6
              months of chats are imported.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="es-label">Brand / label</Label>
              <Input
                id="es-label"
                placeholder="e.g. Decordec"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Pipeline for new chats</Label>
              <Select value={pipelineId} onValueChange={(v) => setPipelineId(String(v ?? NO_PIPELINE))}>
                <SelectTrigger className="w-full" aria-label="Pipeline for new chats">
                  <SelectValue>
                    {pipelineId === NO_PIPELINE
                      ? 'No pipeline'
                      : pipelines.find((p) => p.id === pipelineId)?.name}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_PIPELINE}>No pipeline</SelectItem>
                  {pipelines.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                New conversations on this number open a lead in this pipeline.
              </p>
            </div>
            {busy && !choices && (
              <p className="text-xs text-muted-foreground">
                A Facebook window should be open. If you don&apos;t see it, check for a blocked-popup
                icon in the address bar, allow popups for this site, then press Cancel and try again.
              </p>
            )}
            {choices && (
              <div className="space-y-1.5">
                <Label>Which number is this?</Label>
                <p className="text-xs text-muted-foreground">
                  Facebook shared more than one WhatsApp number. Pick the one for {label.trim() || 'this brand'}.
                </p>
                <div className="space-y-1.5">
                  {choices.map((c) => (
                    <Button
                      key={c.phone_number_id}
                      variant="outline"
                      className="h-auto w-full justify-start py-2 text-left"
                      disabled={busy}
                      onClick={() => void pick(c)}
                    >
                      <span className="flex flex-col">
                        <span className="font-medium">
                          {c.verified_name || c.display_phone_number || c.phone_number_id}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {[c.display_phone_number, c.waba_name].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                    </Button>
                  ))}
                </div>
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Before you start: if the number is linked to another WhatsApp partner, disconnect it in
              the WhatsApp Business app first (Settings → Account → Business Platform).
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setBusy(false); setOpen(false); }}>
              Cancel
            </Button>
            <Button onClick={start} disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              Continue with Facebook
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
