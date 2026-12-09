'use client';

// Per-number WhatsApp Business profile editor in Settings → WhatsApp:
// the photo, about line, description, address, email, websites and
// category customers see when they open this brand's chat.

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ChevronDown, Loader2, Store, Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  PROFILE_LIMITS,
  PROFILE_VERTICALS,
} from '@/lib/whatsapp/business-profile';

interface ProfileState {
  about: string;
  address: string;
  description: string;
  email: string;
  vertical: string;
  website1: string;
  website2: string;
  photo: string | null;
}

const EMPTY: ProfileState = {
  about: '',
  address: '',
  description: '',
  email: '',
  vertical: 'OTHER',
  website1: '',
  website2: '',
  photo: null,
};

export function NumberProfileEditor({ numberId, canEdit }: { numberId: string; canEdit: boolean }) {
  const t = useTranslations('Settings.whatsapp.profile');
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  const [form, setForm] = useState<ProfileState>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || state !== 'idle') return;
    let cancelled = false;
    setState('loading');
    (async () => {
      const res = await fetch(`/api/whatsapp/numbers/${encodeURIComponent(numberId)}/profile`);
      const data = await res.json().catch(() => null);
      if (cancelled) return;
      if (!res.ok || !data?.profile) {
        setState('failed');
        return;
      }
      const p = data.profile as Record<string, unknown>;
      const sites = Array.isArray(p.websites) ? (p.websites as string[]) : [];
      setForm({
        about: (p.about as string) ?? '',
        address: (p.address as string) ?? '',
        description: (p.description as string) ?? '',
        email: (p.email as string) ?? '',
        vertical: (p.vertical as string) || 'OTHER',
        website1: sites[0] ?? '',
        website2: sites[1] ?? '',
        photo: (p.profile_picture_url as string) ?? null,
      });
      setState('ready');
    })();
    return () => {
      cancelled = true;
    };
  }, [open, state, numberId]);

  function errorText(code: string | undefined, detail?: string | null) {
    if (code && t.has(`errors.${code}`)) return t(`errors.${code}`);
    return detail || t('errors.meta_failed');
  }

  async function save() {
    setSaving(true);
    try {
      const res = await fetch(`/api/whatsapp/numbers/${encodeURIComponent(numberId)}/profile`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          about: form.about,
          address: form.address,
          description: form.description,
          email: form.email,
          vertical: form.vertical,
          websites: [form.website1, form.website2],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(errorText(data.error, data.detail));
        return;
      }
      toast.success(t('saved'));
    } finally {
      setSaving(false);
    }
  }

  async function uploadPhoto(file: File) {
    setUploading(true);
    try {
      const body = new FormData();
      body.append('photo', file);
      const res = await fetch(`/api/whatsapp/numbers/${encodeURIComponent(numberId)}/profile`, {
        method: 'POST',
        body,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(errorText(data.error, data.detail));
        return;
      }
      setForm((f) => ({ ...f, photo: data.profile_picture_url ?? URL.createObjectURL(file) }));
      toast.success(t('photoSaved'));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  const field = (key: keyof ProfileState) => ({
    value: (form[key] as string) ?? '',
    disabled: !canEdit,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value })),
    className: 'bg-muted border-border text-foreground',
  });

  return (
    <div className="rounded-md border border-border/70">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground"
        aria-expanded={open}
      >
        <Store className="size-4 text-muted-foreground" />
        <span className="flex-1">{t('title')}</span>
        <ChevronDown className={`size-4 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="space-y-3 border-t border-border/70 p-3">
          {state === 'loading' || state === 'idle' ? (
            <p className="text-xs text-muted-foreground">{t('loading')}</p>
          ) : state === 'failed' ? (
            <p className="text-xs text-muted-foreground">{t('loadFailed')}</p>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <div className="size-16 shrink-0 overflow-hidden rounded-full bg-muted">
                  {form.photo && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={form.photo} alt="" className="size-full object-cover" />
                  )}
                </div>
                {canEdit && (
                  <div className="space-y-1">
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/jpeg,image/png"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void uploadPhoto(f);
                      }}
                    />
                    <Button size="sm" variant="outline" disabled={uploading} onClick={() => fileRef.current?.click()}>
                      {uploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                      {t('changePhoto')}
                    </Button>
                    <p className="text-[11px] text-muted-foreground">{t('photoHint')}</p>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">{t('about')}</Label>
                <Input {...field('about')} maxLength={PROFILE_LIMITS.about} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">{t('description')}</Label>
                <Textarea {...field('description')} rows={3} maxLength={PROFILE_LIMITS.description} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">{t('address')}</Label>
                  <Input {...field('address')} maxLength={PROFILE_LIMITS.address} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">{t('email')}</Label>
                  <Input {...field('email')} type="email" maxLength={PROFILE_LIMITS.email} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">{t('website')}</Label>
                  <Input {...field('website1')} placeholder="https://" maxLength={PROFILE_LIMITS.website} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">{t('website2')}</Label>
                  <Input {...field('website2')} placeholder="https://" maxLength={PROFILE_LIMITS.website} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">{t('category')}</Label>
                  <select
                    value={form.vertical}
                    disabled={!canEdit}
                    onChange={(e) => setForm((f) => ({ ...f, vertical: e.target.value }))}
                    className="h-9 w-full rounded-md border border-border bg-muted px-2 text-sm text-foreground"
                  >
                    {PROFILE_VERTICALS.map((v) => (
                      <option key={v} value={v}>
                        {t(`verticals.${v}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {canEdit && (
                <div className="flex justify-end">
                  <Button size="sm" onClick={save} disabled={saving || !form.about.trim()}>
                    {saving && <Loader2 className="size-4 animate-spin" />}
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
