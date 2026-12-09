'use client';

// Opt-out / opt-in keywords and replies for one WhatsApp number
// (migration 063). Shown inside each number's card in Settings →
// WhatsApp, collapsed by default.

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ChevronDown, ShieldCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

interface ConsentState {
  opt_out_keywords: string;
  opt_out_reply: string;
  opt_in_keywords: string;
  opt_in_reply: string;
}

export function NumberConsentSettings({
  numberId,
  canEdit,
}: {
  numberId: string;
  canEdit: boolean;
}) {
  const t = useTranslations('Settings.whatsapp.consent');
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<ConsentState | null>(null);
  const [optedOut, setOptedOut] = useState(0);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || state) return;
    let cancelled = false;
    (async () => {
      const res = await fetch(`/api/whatsapp/numbers/${numberId}/consent`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (cancelled) return;
      if (res.status === 409) {
        setNeedsMigration(true);
        return;
      }
      if (!res.ok) {
        toast.error(t('loadFailed'));
        return;
      }
      setOptedOut(data.opted_out_count ?? 0);
      setState({
        opt_out_keywords: (data.consent.opt_out_keywords ?? []).join(', '),
        opt_out_reply: data.consent.opt_out_reply ?? '',
        opt_in_keywords: (data.consent.opt_in_keywords ?? []).join(', '),
        opt_in_reply: data.consent.opt_in_reply ?? '',
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [open, state, numberId, t]);

  async function save() {
    if (!state) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/whatsapp/numbers/${numberId}/consent`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error === 'migration_required' ? t('migrationNeeded') : data.error);
      toast.success(t('saved'));
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-md border border-border/70">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground"
        aria-expanded={open}
      >
        <ShieldCheck className="size-4 text-muted-foreground" />
        <span className="flex-1">{t('title')}</span>
        <ChevronDown className={`size-4 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="space-y-3 border-t border-border/70 p-3">
          {needsMigration ? (
            <p className="text-xs text-muted-foreground">{t('migrationNeeded')}</p>
          ) : !state ? (
            <p className="text-xs text-muted-foreground">{t('loading')}</p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                {t('description', { count: optedOut })}
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">{t('optOutKeywords')}</Label>
                  <Input
                    value={state.opt_out_keywords}
                    disabled={!canEdit}
                    onChange={(e) => setState({ ...state, opt_out_keywords: e.target.value })}
                    placeholder="STOP, UNSUBSCRIBE"
                    className="bg-muted border-border text-foreground"
                  />
                  <Label className="pt-1 text-xs text-muted-foreground">{t('optOutReply')}</Label>
                  <Textarea
                    value={state.opt_out_reply}
                    disabled={!canEdit}
                    onChange={(e) => setState({ ...state, opt_out_reply: e.target.value })}
                    placeholder={t('optOutReplyPlaceholder')}
                    rows={3}
                    className="bg-muted border-border text-foreground"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">{t('optInKeywords')}</Label>
                  <Input
                    value={state.opt_in_keywords}
                    disabled={!canEdit}
                    onChange={(e) => setState({ ...state, opt_in_keywords: e.target.value })}
                    placeholder="START, SUBSCRIBE"
                    className="bg-muted border-border text-foreground"
                  />
                  <Label className="pt-1 text-xs text-muted-foreground">{t('optInReply')}</Label>
                  <Textarea
                    value={state.opt_in_reply}
                    disabled={!canEdit}
                    onChange={(e) => setState({ ...state, opt_in_reply: e.target.value })}
                    placeholder={t('optInReplyPlaceholder')}
                    rows={3}
                    className="bg-muted border-border text-foreground"
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">{t('hint')}</p>
              {canEdit && (
                <div className="flex justify-end">
                  <Button size="sm" onClick={save} disabled={saving}>
                    {t('save')}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
