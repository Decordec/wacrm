'use client';

// Template studio add-ons for the template manager: a starter library,
// an AI draft dialog (uses the account's own AI key) and a live
// WhatsApp-style preview of the template being edited.

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ExternalLink, Loader2, Phone, Reply, Copy, Sparkles } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { TemplateButton } from '@/types';
import {
  STARTER_TEMPLATES,
  previewText,
  type TemplateDraft,
} from '@/lib/templates/studio';

export function StarterLibraryDialog({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (draft: TemplateDraft) => void;
}) {
  const t = useTranslations('Settings.templates.studio');
  const tc = useTranslations('Settings.templates');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-popover border-border sm:max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-popover-foreground">{t('libraryTitle')}</DialogTitle>
          <DialogDescription className="text-muted-foreground">{t('libraryDesc')}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {STARTER_TEMPLATES.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => {
                onPick(s);
                onOpenChange(false);
              }}
              className="text-left rounded-lg border border-border p-3 hover:border-primary hover:bg-primary/5 transition-colors space-y-1.5"
            >
              <div className="flex items-center gap-2">
                <span className="font-medium text-sm text-foreground">
                  {t(`starters.${s.key}`)}
                </span>
                <Badge variant="outline" className="text-[10px]">
                  {tc(`categoryLabels.${s.category}`)}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground line-clamp-3">
                {previewText(s.body_text, s.body_samples)}
              </p>
            </button>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground">{t('libraryHint')}</p>
      </DialogContent>
    </Dialog>
  );
}

export function AiDraftDialog({
  open,
  onOpenChange,
  onDraft,
  brandLabel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDraft: (draft: TemplateDraft, language: string) => void;
  brandLabel: string | null;
}) {
  const t = useTranslations('Settings.templates.studio');
  const tc = useTranslations('Settings.templates');
  const [brief, setBrief] = useState('');
  const [category, setCategory] = useState<'Marketing' | 'Utility'>('Marketing');
  const [language, setLanguage] = useState('en_US');
  const [busy, setBusy] = useState(false);

  async function generate() {
    if (!brief.trim()) return;
    setBusy(true);
    try {
      const res = await fetch('/api/whatsapp/templates/ai-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brief, category, language, brand: brandLabel ?? undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.draft) {
        toast.error(
          data.code === 'ai_not_configured' ? t('aiNotConfigured') : data.error || t('aiFailed'),
        );
        return;
      }
      onDraft(data.draft as TemplateDraft, language);
      onOpenChange(false);
      setBrief('');
    } catch {
      toast.error(t('aiFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-popover border-border sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-popover-foreground">{t('aiTitle')}</DialogTitle>
          <DialogDescription className="text-muted-foreground">
            {brandLabel ? t('aiDescBrand', { brand: brandLabel }) : t('aiDesc')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-muted-foreground">{t('aiBrief')}</Label>
            <Textarea
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              placeholder={t('aiBriefPlaceholder')}
              maxLength={1000}
              rows={4}
              className="bg-muted border-border text-foreground"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-muted-foreground">{tc('category')}</Label>
              <Select value={category} onValueChange={(v) => setCategory(v === 'Utility' ? 'Utility' : 'Marketing')}>
                <SelectTrigger className="w-full bg-muted border-border text-foreground">
                  <SelectValue>{(v: string) => tc(`categoryLabels.${v}`)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Marketing">{tc('categoryLabels.Marketing')}</SelectItem>
                  <SelectItem value="Utility">{tc('categoryLabels.Utility')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-muted-foreground">{tc('language')}</Label>
              <Select value={language} onValueChange={(v) => setLanguage(v ?? 'en_US')}>
                <SelectTrigger className="w-full bg-muted border-border text-foreground">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {['en_US', 'en_GB', 'ur', 'ar', 'hi', 'es', 'pt_BR', 'ko'].map((code) => (
                    <SelectItem key={code} value={code}>
                      {code}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">{t('aiHint')}</p>
        </div>
        <DialogFooter className="bg-popover border-border">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tc('cancel')}
          </Button>
          <Button onClick={generate} disabled={busy || !brief.trim()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
            {busy ? t('aiWorking') : t('aiGenerate')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const buttonIcon: Record<TemplateButton['type'], typeof Reply> = {
  QUICK_REPLY: Reply,
  URL: ExternalLink,
  PHONE_NUMBER: Phone,
  COPY_CODE: Copy,
};

export function TemplatePreview({
  headerFormat,
  headerText,
  headerSample,
  headerMediaUrl,
  body,
  bodySamples,
  footer,
  buttons,
}: {
  headerFormat: string;
  headerText: string;
  headerSample: string;
  headerMediaUrl: string;
  body: string;
  bodySamples: string[];
  footer: string;
  buttons: TemplateButton[];
}) {
  const t = useTranslations('Settings.templates.studio');
  const hasContent = body.trim() || headerText.trim() || footer.trim();
  return (
    <div className="space-y-2">
      <Label className="text-muted-foreground">{t('preview')}</Label>
      <div className="rounded-lg bg-[#e5ddd5] dark:bg-[#0b141a] p-4">
        <div className="max-w-[85%] rounded-lg rounded-tl-none bg-white dark:bg-[#202c33] shadow-sm overflow-hidden">
          {headerFormat === 'image' && headerMediaUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={headerMediaUrl} alt="" className="w-full max-h-40 object-cover" />
          )}
          {(headerFormat === 'image' && !headerMediaUrl) ||
          headerFormat === 'video' ||
          headerFormat === 'document' ? (
            <div className="h-24 bg-black/10 dark:bg-white/10 flex items-center justify-center text-xs text-black/50 dark:text-white/50 uppercase">
              {headerFormat}
            </div>
          ) : null}
          <div className="px-3 py-2 space-y-1 text-[13px] text-[#111b21] dark:text-[#e9edef]">
            {headerFormat === 'text' && headerText.trim() && (
              <p className="font-semibold">{previewText(headerText, [headerSample])}</p>
            )}
            {hasContent ? (
              <p className="whitespace-pre-wrap break-words">{previewText(body, bodySamples)}</p>
            ) : (
              <p className="text-black/40 dark:text-white/40 italic">{t('previewEmpty')}</p>
            )}
            {footer.trim() && (
              <p className="text-[11px] text-black/45 dark:text-white/45">{footer}</p>
            )}
          </div>
          {buttons.length > 0 && (
            <div className="border-t border-black/10 dark:border-white/10 divide-y divide-black/10 dark:divide-white/10">
              {buttons.map((b, i) => {
                const Icon = buttonIcon[b.type];
                return (
                  <div
                    key={i}
                    className="flex items-center justify-center gap-1.5 py-2 text-[13px] text-[#008069] dark:text-[#53bdeb]"
                  >
                    <Icon className="size-3.5" />
                    {b.text || '…'}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
