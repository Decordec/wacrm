'use client';

// Per-number "auto-close quiet conversations" setting (migration 065).
// The scheduler closes open / pending threads after N quiet hours.

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Timer } from 'lucide-react';
import { useTranslations } from 'next-intl';

const OPTIONS = [null, 12, 24, 48, 72, 168] as const;

export function NumberAutoResolve({ numberId, canEdit }: { numberId: string; canEdit: boolean }) {
  const t = useTranslations('Settings.whatsapp.autoResolve');
  const [hours, setHours] = useState<number | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'migration' | 'error'>('loading');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch(`/api/whatsapp/numbers/${encodeURIComponent(numberId)}/inbox-settings`);
      const data = await res.json().catch(() => null);
      if (cancelled) return;
      if (res.status === 409) return setState('migration');
      if (!res.ok || !data) return setState('error');
      setHours(data.auto_resolve_hours ?? null);
      setState('ready');
    })();
    return () => {
      cancelled = true;
    };
  }, [numberId]);

  async function change(value: string) {
    const next = value === '' ? null : Number(value);
    const prev = hours;
    setHours(next);
    const res = await fetch(`/api/whatsapp/numbers/${encodeURIComponent(numberId)}/inbox-settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ auto_resolve_hours: next }),
    });
    if (!res.ok) {
      setHours(prev);
      toast.error(t('saveFailed'));
      return;
    }
    toast.success(t('saved'));
  }

  if (state === 'error') return null;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-border/70 px-3 py-2 text-sm">
      <Timer className="size-4 text-muted-foreground" />
      <span className="flex-1 text-foreground">{t('title')}</span>
      {state === 'migration' ? (
        <span className="text-xs text-muted-foreground">{t('needsMigration')}</span>
      ) : (
        <select
          value={hours === null ? '' : String(hours)}
          disabled={!canEdit || state !== 'ready'}
          onChange={(e) => void change(e.target.value)}
          className="h-8 rounded-md border border-border bg-muted px-2 text-xs text-foreground"
          aria-label={t('title')}
        >
          {OPTIONS.map((o) => (
            <option key={String(o)} value={o === null ? '' : String(o)}>
              {o === null ? t('off') : o % 24 === 0 ? t('days', { count: o / 24 }) : t('hours', { count: o })}
            </option>
          ))}
          {hours !== null && !OPTIONS.includes(hours as (typeof OPTIONS)[number]) && (
            <option value={String(hours)}>{t('hours', { count: hours })}</option>
          )}
        </select>
      )}
    </div>
  );
}
