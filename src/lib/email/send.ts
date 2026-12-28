// ============================================================
// Email sending per brand: SMTP (the brand's own mailbox, e.g.
// info@rmccollections.com on Hostinger) or Resend. Each brand has its
// own sender and credentials; nothing is shared between brands.
// Server-only: credentials come from brand_email_secrets.
// ============================================================

import nodemailer from 'nodemailer';
import type { SupabaseClient } from '@supabase/supabase-js';

import { decrypt } from '@/lib/whatsapp/encryption';

export interface BrandSender {
  id: string;
  name: string;
  email_provider: 'smtp' | 'resend' | null;
  email_from_name: string | null;
  email_from_address: string | null;
  email_reply_to: string | null;
  smtp_host: string | null;
  smtp_port: number | null;
  smtp_secure: boolean;
  smtp_username: string | null;
  email_daily_limit: number;
  email_footer: string | null;
  website: string | null;
}

export const BRAND_SENDER_COLUMNS =
  'id, name, website, email_provider, email_from_name, email_from_address, email_reply_to, smtp_host, smtp_port, smtp_secure, smtp_username, email_daily_limit, email_footer';

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** One-click unsubscribe URL (List-Unsubscribe header). */
  unsubscribeUrl?: string;
}

export class EmailConfigError extends Error {}

/**
 * One Resend key for the whole CRM (Vercel env RESEND_API_KEY). Brands that
 * send with Resend use it, so each brand's saved secret stays its mailbox
 * password, which the Email inbox still needs for IMAP.
 */
export function accountResendKey(): string | null {
  const key = process.env.RESEND_API_KEY?.trim();
  return key ? key : null;
}

export async function loadBrandSecret(db: SupabaseClient, brandId: string): Promise<string | null> {
  const { data } = await db
    .from('brand_email_secrets')
    .select('secret_encrypted')
    .eq('brand_id', brandId)
    .maybeSingle();
  if (!data?.secret_encrypted) return null;
  return decrypt(data.secret_encrypted as string);
}

function fromHeader(brand: BrandSender): string {
  const address = brand.email_from_address!;
  const name = (brand.email_from_name || brand.name).replace(/["\r\n]/g, '');
  return `"${name}" <${address}>`;
}

export function senderProblem(brand: BrandSender, hasSecret: boolean): string | null {
  if (!brand.email_provider) return 'Choose how this brand sends email in Settings → Brands & lead forms.';
  if (!brand.email_from_address) return 'Add a From address for this brand.';
  if (brand.email_provider === 'resend') {
    if (!accountResendKey() && !hasSecret) {
      return 'Add the Resend API key to the CRM (RESEND_API_KEY in Vercel).';
    }
  } else if (!hasSecret) {
    return 'Add the mailbox password for this brand.';
  }
  if (brand.email_provider === 'smtp' && (!brand.smtp_host || !brand.smtp_port)) {
    return 'Add the SMTP server and port for this brand.';
  }
  return null;
}

/** Sends one email. Returns the provider's message id. */
export async function sendBrandEmail(
  brand: BrandSender,
  secret: string,
  mail: OutgoingEmail,
): Promise<string | null> {
  const problem = senderProblem(brand, !!secret);
  if (problem) throw new EmailConfigError(problem);

  const headers: Record<string, string> = {};
  if (mail.unsubscribeUrl) {
    headers['List-Unsubscribe'] = `<${mail.unsubscribeUrl}>`;
    headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  }

  if (brand.email_provider === 'resend') {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accountResendKey() ?? secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: fromHeader(brand),
        to: [mail.to],
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        reply_to: brand.email_reply_to || undefined,
        headers,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (!res.ok) throw new Error(body.message || body.name || `Resend error ${res.status}`);
    return body.id ?? null;
  }

  // Google shows app passwords in four groups ("abcd efgh ijkl mnop");
  // people paste them with the spaces, so drop whitespace for Gmail.
  const isGmail = /(^|\.)(gmail|googlemail)\.com$/i.test(brand.smtp_host ?? '');
  const pass = isGmail ? secret.replace(/\s+/g, '') : secret;
  const transport = nodemailer.createTransport({
    host: brand.smtp_host!,
    port: brand.smtp_port!,
    secure: brand.smtp_secure,
    auth: { user: brand.smtp_username || brand.email_from_address!, pass },
    connectionTimeout: 15_000,
    socketTimeout: 30_000,
  });
  const info = await transport.sendMail({
    from: fromHeader(brand),
    to: mail.to,
    replyTo: brand.email_reply_to || undefined,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    headers,
  });
  transport.close();
  return info.messageId ?? null;
}
