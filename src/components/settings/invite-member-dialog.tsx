'use client';

// ============================================================
// InviteMemberDialog
//
// Two-step modal:
//   1. Form  — role + expiry + optional label → POST creates the invite.
//   2. Result — the share URL, returned ONCE. Copy-to-clipboard, plus a
//              "Send via WhatsApp" deep link that pre-fills wa.me with
//              a friendly message containing the URL.
//
// The plaintext token is server-stored only as a SHA-256 hash, so once
// the result step is dismissed the link is gone forever — the dialog
// shouts this in copy.
// ============================================================

import { useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2, Copy, Loader2, Mail, MessageCircle, Sparkles, TriangleAlert } from 'lucide-react';

import { Button, buttonVariants } from '@/components/ui/button';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/hooks/use-auth';
import { ALL_BRANDS, useBrand } from '@/hooks/use-brand';
import {
  cleanInviteEmail,
  cleanInvitePhone,
  inviteMessage,
  inviteSubject,
  mailtoInviteUrl,
  whatsappInviteUrl,
} from '@/lib/auth/invite-contact';

type InviteRole = 'admin' | 'agent' | 'viewer';

interface InviteMemberDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after a successful create so the parent re-fetches the
   *  pending-invitations list. */
  onCreated: () => void;
  /** Brand mailboxes and whether each can send right now. */
  senders?: { id: string; name: string; from: string | null; ready: boolean; problem: string | null }[];
  /** Prefill (used by Resend on a pending invite). */
  draft?: InviteDraft | null;
}

export interface InviteDraft {
  role: InviteRole;
  name: string;
  email: string;
  phone: string;
}

const EXPIRY_OPTIONS = [
  { value: '1', labelKey: 'days1' },
  { value: '7', labelKey: 'days7' },
  { value: '30', labelKey: 'days30' },
];

// Server caps label at 80 chars (see src/app/api/account/invitations/route.ts).
// Mirror it on the client so we short-circuit before the round-trip
// rather than letting the user submit and bounce off a 400.
const MAX_LABEL_LEN = 80;

interface CreatedInvite {
  url: string;
  role: InviteRole;
  expiresInDays: number;
  /** Snapshotted at creation time so a later account rename can't
   *  retroactively change the wa.me message text on the result step. */
  accountName: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  emailStatus: 'sent' | 'failed' | 'skipped';
  emailError: string | null;
  sentFrom: string | null;
}

export function InviteMemberDialog({
  open,
  onOpenChange,
  onCreated,
  senders = [],
  draft = null,
}: InviteMemberDialogProps) {
  const t = useTranslations('Settings.invite');
  const tRoles = useTranslations('Settings.roles');
  const { account } = useAuth();
  const { crmBrands, crmBrandId } = useBrand();
  const [email, setEmail] = useState(draft?.email ?? '');
  const [phone, setPhone] = useState(draft?.phone ?? '');
  const [sendFrom, setSendFrom] = useState<string>('');
  // Prefer a mailbox that can actually send; then the brand picked in
  // the header; then the first brand.
  const firstReady = senders.find((x) => x.ready)?.id;
  const defaultSendFrom =
    firstReady ?? (crmBrandId !== ALL_BRANDS ? crmBrandId : (crmBrands[0]?.id ?? ''));
  const sendFromId = sendFrom || defaultSendFrom;
  const senderInfo = senders.find((x) => x.id === sendFromId) ?? null;
  // Unknown status (older server) counts as sendable; the server reports failures.
  const senderReady = senderInfo ? senderInfo.ready : true;
  const [role, setRole] = useState<InviteRole>(draft?.role ?? 'agent');
  const [expiry, setExpiry] = useState<string>('7');
  const [label, setLabel] = useState(draft?.name ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<CreatedInvite | null>(null);

  function reset() {
    setRole(draft?.role ?? 'agent');
    setExpiry('7');
    setLabel(draft?.name ?? '');
    setEmail(draft?.email ?? '');
    setPhone(draft?.phone ?? '');
    setSendFrom('');
    setResult(null);
    setSubmitting(false);
  }

  async function handleCreate() {
    // Mirror the server's max-length check so we don't ship an
    // obviously-too-long label across the wire just to bounce off
    // a 400. The Input also has a `maxLength={MAX_LABEL_LEN}` cap
    // but a paste can land an over-limit string into state before
    // the limit kicks in on the next keystroke — this is the safety
    // net for that path.
    const trimmedLabel = label.trim();
    if (trimmedLabel.length > MAX_LABEL_LEN) {
      toast.error(t('labelTooLong', { max: MAX_LABEL_LEN }));
      return;
    }
    const cleanEmail = email.trim() ? cleanInviteEmail(email) : null;
    if (email.trim() && !cleanEmail) {
      toast.error(t('emailInvalid'));
      return;
    }
    const cleanPhone = phone.trim() ? cleanInvitePhone(phone) : null;
    if (phone.trim() && !cleanPhone) {
      toast.error(t('phoneInvalid'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/account/invitations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role,
          expiresInDays: Number(expiry),
          label: trimmedLabel || undefined,
          email: cleanEmail ?? undefined,
          phone: cleanPhone ?? undefined,
          sendFromBrandId: cleanEmail && sendFromId && senderReady ? sendFromId : undefined,
        }),
      });

      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || t('createFailed'));
        return;
      }

      const data = (await res.json()) as {
        url: string;
        expiresInDays: number;
        email: string | null;
        phone: string | null;
        emailStatus: 'sent' | 'failed' | 'skipped';
        emailError: string | null;
      };

      setResult({
        url: data.url,
        role,
        expiresInDays: data.expiresInDays,
        // Snapshot the account name into the result so the wa.me
        // share message has team context. Falls back to a generic
        // string if `account` hasn't loaded yet (shouldn't happen
        // — the dialog requires admin+ which requires a loaded
        // profile — but stay safe).
        accountName: account?.name ?? t('fallbackAccountName'),
        name: trimmedLabel || null,
        email: data.email,
        phone: data.phone,
        emailStatus: data.emailStatus,
        emailError: data.emailError,
        sentFrom: crmBrands.find((b) => b.id === sendFromId)?.name ?? null,
      });
      if (data.emailStatus === 'sent') toast.success(t('emailSentToast', { email: data.email ?? '' }));
      onCreated();
    } catch (err) {
      console.error('[InviteMemberDialog] create error:', err);
      toast.error(t('networkError'));
    } finally {
      setSubmitting(false);
    }
  }

  async function copyToClipboard() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.url);
      toast.success(t('copied'));
    } catch {
      // Most likely "not in a secure context" — happens on http://
      // local IPs. Surface the link in the toast so the admin can
      // hand-copy it.
      toast.error(t('clipboardBlocked'));
    }
  }

  function shareMessage(r: CreatedInvite): string {
    // The team name tells the recipient which team they're joining
    // before they click through.
    return inviteMessage({
      teamName: r.sentFrom ?? r.accountName,
      inviteeName: r.name,
      roleLabel: tRoles(r.role),
      days: r.expiresInDays,
      url: r.url,
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Reset state when the dialog closes — both for cancel and
        // for dismissal after a successful create. The plaintext URL
        // is intentionally NOT preserved across opens.
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="bg-popover border-border sm:max-w-md">
        {result ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-popover-foreground">
                <Sparkles className="size-4 text-primary" />
                {t('inviteCreated')}
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                {t.rich('inviteCreatedDesc', {
                  role: tRoles(result.role),
                  days: result.expiresInDays,
                  bold: (chunks: React.ReactNode) => <strong>{chunks}</strong>
                })}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-2">
              <Label className="text-muted-foreground">{t('inviteLink')}</Label>
              <div className="flex gap-2">
                <Input
                  readOnly
                  value={result.url}
                  className="bg-muted border-border text-foreground font-mono text-xs"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button
                  type="button"
                  onClick={copyToClipboard}
                  className="bg-primary hover:bg-primary/90 text-primary-foreground shrink-0"
                >
                  <Copy className="size-4" />
                  {t('copy')}
                </Button>
              </div>

              {/* Higher-contrast amber than the original 10% / amber-200.
                  Reviewed against slate-900 to meet WCAG AAA for body
                  text (target ratio 7:1). Border bumped to /50, bg to
                  /15, foreground promoted to amber-100 for the strong
                  intro, amber-200 for the body. */}
              <div className="rounded-md border border-amber-500/50 bg-amber-500/15 px-3 py-2 text-xs text-amber-200">
                <strong className="font-semibold text-amber-100">
                  {t('saveLinkNow')}
                </strong>{' '}
                {t('saveLinkHint')}
              </div>

              {/* Anchor styled with `buttonVariants` rather than wrapping
                  in <Button asChild>. The wacrm Button is the Base UI
                  ButtonPrimitive — it has no Radix-style asChild slot.
                  Direct anchor preserves right-click "Open in new tab"
                  behaviour too. */}
              {result.email && result.emailStatus === 'sent' && (
                <div className="flex items-start gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-foreground">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                  <span>{t('emailSent', { email: result.email, brand: result.sentFrom ?? '' })}</span>
                </div>
              )}
              {result.email && result.emailStatus === 'failed' && (
                <div className="flex items-start gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-xs text-foreground">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
                  <span>{t('emailFailed', { reason: result.emailError ?? '' })}</span>
                </div>
              )}

              <div className="grid gap-2">
                {result.phone && (
                  <a
                    href={whatsappInviteUrl(result.phone, shareMessage(result))}
                    target="_blank"
                    rel="noreferrer noopener"
                    className={buttonVariants({ className: 'w-full' })}
                  >
                    <MessageCircle className="size-4" />
                    {t('sendWhatsAppTo', { phone: `+${result.phone}` })}
                  </a>
                )}
                {result.email && (
                  <a
                    href={mailtoInviteUrl(result.email, inviteSubject(result.sentFrom ?? result.accountName), shareMessage(result))}
                    className={buttonVariants({
                      variant: result.emailStatus === 'sent' ? 'outline' : 'default',
                      className: 'w-full',
                    })}
                  >
                    <Mail className="size-4" />
                    {result.emailStatus === 'sent' ? t('emailAgainFromApp') : t('emailFromApp', { email: result.email })}
                  </a>
                )}
                {!result.phone && (
                  <a
                    href={whatsappInviteUrl(null, shareMessage(result))}
                    target="_blank"
                    rel="noreferrer noopener"
                    className={buttonVariants({
                      variant: 'outline',
                      className: 'w-full border-border text-muted-foreground hover:bg-muted',
                    })}
                  >
                    <MessageCircle className="size-4" />
                    {t('sendViaWhatsApp')}
                  </a>
                )}
              </div>
            </div>

            <DialogFooter className="bg-popover border-border">
              <Button
                onClick={() => onOpenChange(false)}
                className="bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                {t('done')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="text-popover-foreground">{t('dialogTitle')}</DialogTitle>
              <DialogDescription className="text-muted-foreground">
                {t('dialogDesc')}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label className="text-muted-foreground">{t('nameLabel')}</Label>
                <Input
                  placeholder={t('labelPlaceholder')}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  maxLength={MAX_LABEL_LEN}
                  className="bg-muted border-border text-foreground placeholder:text-muted-foreground"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-muted-foreground">{t('emailLabel')}</Label>
                  <Input
                    type="email"
                    inputMode="email"
                    autoComplete="off"
                    placeholder="name@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="bg-muted border-border text-foreground placeholder:text-muted-foreground"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-muted-foreground">{t('phoneLabel')}</Label>
                  <Input
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    placeholder="+91 98100 12345"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="bg-muted border-border text-foreground placeholder:text-muted-foreground"
                  />
                </div>
              </div>
              <p className="-mt-2 text-xs text-muted-foreground">{t('contactHint')}</p>

              {email.trim() && crmBrands.length > 0 && (
                <div className="space-y-2">
                  <Label className="text-muted-foreground">{t('sendFromLabel')}</Label>
                  <Select value={sendFromId} onValueChange={(v) => v && setSendFrom(v)}>
                    <SelectTrigger className="w-full bg-muted border-border text-foreground">
                      <SelectValue>{crmBrands.find((b) => b.id === sendFromId)?.name ?? ''}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {crmBrands.map((b) => {
                        const info = senders.find((x) => x.id === b.id);
                        return (
                          <SelectItem key={b.id} value={b.id}>
                            {b.name}
                            {info?.from ? ` (${info.from})` : ''}
                            {info && !info.ready ? ' · not set up' : ''}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  {senderReady ? (
                    <p className="text-xs text-muted-foreground">{t('sendFromHint')}</p>
                  ) : (
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      This mailbox isn&apos;t set up yet ({senderInfo?.problem}). After you create the invite, you&apos;ll get a button to send it from your own email app.
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <Label className="text-muted-foreground">{t('roleLabel')}</Label>
                <Select
                  value={role}
                  onValueChange={(v) => v && setRole(v as InviteRole)}
                >
                  <SelectTrigger className="w-full bg-muted border-border text-foreground">
                    <SelectValue>{tRoles(role)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin">{tRoles('admin')}</SelectItem>
                    <SelectItem value="agent">{tRoles('agent')}</SelectItem>
                    <SelectItem value="viewer">{tRoles('viewer')}</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {tRoles(`${role}Hint` as 'adminHint' | 'agentHint' | 'viewerHint')}
                </p>
              </div>

              <div className="space-y-2">
                <Label className="text-muted-foreground">{t('validForLabel')}</Label>
                <Select
                  value={expiry}
                  onValueChange={(v) => v && setExpiry(v)}
                >
                  <SelectTrigger className="w-full bg-muted border-border text-foreground">
                    <SelectValue>
                      {t((EXPIRY_OPTIONS.find((o) => o.value === expiry)?.labelKey ?? 'days7') as Parameters<typeof t>[0])}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {EXPIRY_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {t(opt.labelKey as Parameters<typeof t>[0])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

            </div>

            <DialogFooter className="bg-popover border-border">
              <Button
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="border-border text-muted-foreground hover:bg-muted"
              >
                {t('cancel')}
              </Button>
              <Button
                onClick={handleCreate}
                disabled={submitting}
                className="bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                {submitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {t('creating')}
                  </>
                ) : (
                  t('createInvite')
                )}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
