'use client';

// Per-number "grow" tools in Settings → WhatsApp: number health
// (quality rating, daily messaging limit), a click-to-chat link with a
// pre-filled message, its QR code, a website chat button snippet, and
// shortcuts to this brand's welcome / away automations.

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import { ChevronDown, Copy, Download, Megaphone } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { buildChatLink, buildWidgetSnippet, type WidgetPosition } from '@/lib/whatsapp/chat-link';
import type { PhoneHealth } from '@/lib/whatsapp/phone-health';

const QUALITY_CLASSES: Record<PhoneHealth['quality'], string> = {
  GREEN: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  YELLOW: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  RED: 'bg-red-500/15 text-red-700 dark:text-red-400',
  UNKNOWN: 'bg-muted text-muted-foreground',
};

async function copy(text: string, ok: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(ok);
  } catch {
    toast.error(text);
  }
}

export function NumberGrowthTools({ numberId, label }: { numberId: string; label: string }) {
  const t = useTranslations('Settings.whatsapp.grow');
  const [open, setOpen] = useState(false);
  const [health, setHealth] = useState<PhoneHealth | null>(null);
  const [prefill, setPrefill] = useState('');
  const [qr, setQr] = useState<string | null>(null);
  const [color, setColor] = useState('#25D366');
  const [position, setPosition] = useState<WidgetPosition>('right');
  const [buttonLabel, setButtonLabel] = useState('');

  useEffect(() => {
    if (!open || health) return;
    let cancelled = false;
    (async () => {
      const res = await fetch(`/api/whatsapp/health?config_id=${encodeURIComponent(numberId)}`);
      const data = (await res.json().catch(() => null)) as PhoneHealth | null;
      if (!cancelled && data && 'state' in data) setHealth(data);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, health, numberId]);

  const link = useMemo(
    () => buildChatLink(health?.displayPhoneNumber, prefill),
    [health?.displayPhoneNumber, prefill],
  );

  useEffect(() => {
    if (!link) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setQr(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(link, { margin: 1, width: 512, errorCorrectionLevel: 'M' })
      .then((url) => !cancelled && setQr(url))
      .catch(() => !cancelled && setQr(null));
    return () => {
      cancelled = true;
    };
  }, [link]);

  const snippet = link ? buildWidgetSnippet({ link, color, position, label: buttonLabel }) : '';

  return (
    <div className="rounded-md border border-border/70">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground"
        aria-expanded={open}
      >
        <Megaphone className="size-4 text-muted-foreground" />
        <span className="flex-1">{t('title')}</span>
        <ChevronDown className={`size-4 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="space-y-4 border-t border-border/70 p-3">
          {/* Health */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {!health ? (
              <span className="text-muted-foreground">{t('loading')}</span>
            ) : health.state !== 'connected' ? (
              <span className="text-muted-foreground">{t('notConnected')}</span>
            ) : (
              <>
                <span className="font-medium text-foreground">{health.displayPhoneNumber}</span>
                <span className={`rounded px-1.5 py-0.5 ${QUALITY_CLASSES[health.quality]}`}>
                  {t(`quality.${health.quality}`)}
                </span>
                {health.limit && (
                  <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">
                    {health.limit.kind === 'unlimited'
                      ? t('limitUnlimited')
                      : t('limitPerDay', { count: health.limit.perDay })}
                  </span>
                )}
              </>
            )}
          </div>

          {/* Link + QR */}
          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">{t('prefill')}</Label>
              <Input
                value={prefill}
                onChange={(e) => setPrefill(e.target.value)}
                placeholder={t('prefillPlaceholder', { brand: label })}
                maxLength={300}
                className="bg-muted border-border text-foreground"
              />
              <Label className="text-xs text-muted-foreground">{t('link')}</Label>
              <div className="flex gap-2">
                <Input readOnly value={link ?? ''} placeholder={t('noLink')} className="font-mono text-xs" />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!link}
                  onClick={() => link && copy(link, t('copied'))}
                  aria-label={t('copyLink')}
                >
                  <Copy className="size-4" />
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">{t('linkHint')}</p>
            </div>
            {qr && (
              <div className="flex flex-col items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- data: URL, nothing to optimise */}
                <img src={qr} alt={t('qrAlt', { brand: label })} className="size-32 rounded border border-border bg-white p-1" />
                <a
                  href={qr}
                  download={`whatsapp-qr-${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'brand'}.png`}
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                >
                  <Download className="size-3.5" />
                  {t('downloadQr')}
                </a>
              </div>
            )}
          </div>

          {/* Website button */}
          {link && (
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">{t('widget')}</Label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  aria-label={t('widgetColor')}
                  className="h-8 w-10 cursor-pointer rounded border border-border bg-transparent"
                />
                <select
                  value={position}
                  onChange={(e) => setPosition(e.target.value as WidgetPosition)}
                  aria-label={t('widgetPosition')}
                  className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                >
                  <option value="right">{t('positionRight')}</option>
                  <option value="left">{t('positionLeft')}</option>
                </select>
                <Input
                  value={buttonLabel}
                  onChange={(e) => setButtonLabel(e.target.value)}
                  placeholder={t('widgetLabelPlaceholder')}
                  maxLength={40}
                  className="h-8 w-48 text-xs"
                />
              </div>
              <Textarea readOnly value={snippet} rows={4} className="font-mono text-[11px]" />
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">{t('widgetHint')}</p>
                <Button size="sm" variant="outline" onClick={() => copy(snippet, t('copied'))}>
                  <Copy className="size-4" />
                  {t('copyCode')}
                </Button>
              </div>
            </div>
          )}

          {/* Auto messages */}
          <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3 text-xs">
            <span className="text-muted-foreground">{t('autoMessages')}</span>
            <Link href={`/automations/new?template=welcome_message&brand=${numberId}`} className="text-primary hover:underline">
              {t('welcome')}
            </Link>
            <span className="text-muted-foreground">·</span>
            <Link href={`/automations/new?template=out_of_office&brand=${numberId}`} className="text-primary hover:underline">
              {t('away')}
            </Link>
          </div>
          <p className="text-[11px] text-muted-foreground">{t('autoMessagesHint', { brand: label })}</p>
        </div>
      )}
    </div>
  );
}
