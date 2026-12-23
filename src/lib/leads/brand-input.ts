// Validates the brand settings a member edits (Settings → Brands & lead forms).

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface BrandPatch {
  name?: string;
  website?: string | null;
  pipeline_id?: string | null;
  whatsapp_config_id?: string | null;
  owner_profile_id?: string | null;
  default_country_code?: string;
  email_provider?: 'smtp' | 'resend' | null;
  email_from_name?: string | null;
  email_from_address?: string | null;
  email_reply_to?: string | null;
  smtp_host?: string | null;
  smtp_port?: number | null;
  smtp_secure?: boolean;
  smtp_username?: string | null;
  email_daily_limit?: number;
  email_footer?: string | null;
  inbox_enabled?: boolean;
  inbox_auto_lead?: boolean;
  imap_host?: string | null;
  imap_port?: number;
  imap_username?: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function str(v: unknown, max: number): string | null {
  if (v == null) return null;
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

export function brandPatchFromBody(body: Record<string, unknown>): { patch: BrandPatch } | { error: string } {
  const patch: BrandPatch = {};
  if ('name' in body) {
    const n = str(body.name, 80);
    if (!n) return { error: 'Name is required' };
    patch.name = n;
  }
  if ('website' in body) {
    const w = str(body.website, 200);
    if (w && !/^https?:\/\//i.test(w)) return { error: 'Website must start with https://' };
    patch.website = w;
  }
  for (const k of ['pipeline_id', 'whatsapp_config_id', 'owner_profile_id'] as const) {
    if (k in body) {
      const v = str(body[k], 40);
      if (v && !UUID.test(v)) return { error: `Invalid ${k}` };
      patch[k] = v;
    }
  }
  if ('default_country_code' in body) {
    const cc = String(body.default_country_code ?? '').replace(/\D/g, '');
    if (!/^[0-9]{1,4}$/.test(cc)) return { error: 'Country code must be 1–4 digits' };
    patch.default_country_code = cc;
  }
  if ('email_provider' in body) {
    const p = body.email_provider;
    if (p !== null && p !== 'smtp' && p !== 'resend' && p !== '') return { error: 'Provider must be smtp or resend' };
    patch.email_provider = p === '' ? null : (p as 'smtp' | 'resend' | null);
  }
  for (const k of ['email_from_address', 'email_reply_to'] as const) {
    if (k in body) {
      const v = str(body[k], 200);
      if (v && !EMAIL.test(v)) return { error: `${k === 'email_reply_to' ? 'Reply-to' : 'From'} address is not a valid email` };
      patch[k] = v ? v.toLowerCase() : null;
    }
  }
  if ('email_from_name' in body) patch.email_from_name = str(body.email_from_name, 80);
  if ('smtp_host' in body) {
    const h = str(body.smtp_host, 200);
    if (h && !/^[a-z0-9.-]+$/i.test(h)) return { error: 'SMTP server is not a valid host name' };
    patch.smtp_host = h;
  }
  if ('smtp_port' in body) {
    const p = body.smtp_port == null || body.smtp_port === '' ? null : Number(body.smtp_port);
    if (p != null && (!Number.isInteger(p) || p < 1 || p > 65535)) return { error: 'SMTP port must be a number' };
    patch.smtp_port = p;
  }
  if ('smtp_secure' in body) patch.smtp_secure = body.smtp_secure !== false;
  if ('smtp_username' in body) patch.smtp_username = str(body.smtp_username, 200);
  if ('email_daily_limit' in body) {
    const n = Number(body.email_daily_limit);
    if (!Number.isInteger(n) || n < 1 || n > 100000) return { error: 'Daily limit must be between 1 and 100000' };
    patch.email_daily_limit = n;
  }
  if ('email_footer' in body) patch.email_footer = str(body.email_footer, 1000);
  if ('inbox_enabled' in body) patch.inbox_enabled = body.inbox_enabled === true;
  if ('inbox_auto_lead' in body) patch.inbox_auto_lead = body.inbox_auto_lead === true;
  if ('imap_host' in body) {
    const h = str(body.imap_host, 200);
    if (h && !/^[a-z0-9.-]+$/i.test(h)) return { error: 'IMAP server is not a valid host name' };
    // A mail server name, not an address on Vercel's own network.
    if (h && (/^[0-9.]+$/.test(h) || /^(localhost|.*\.local|.*\.internal)$/i.test(h) || !h.includes('.'))) {
      return { error: 'Enter the mail provider’s IMAP host name, e.g. imap.gmail.com' };
    }
    patch.imap_host = h;
  }
  if ('imap_port' in body) {
    const p = body.imap_port == null || body.imap_port === '' ? 993 : Number(body.imap_port);
    if (p !== 993 && p !== 143) return { error: 'IMAP port must be 993 (SSL) or 143' };
    patch.imap_port = p;
  }
  if ('imap_username' in body) {
    const v = str(body.imap_username, 200);
    if (v && !EMAIL.test(v)) return { error: 'Mailbox address is not a valid email' };
    patch.imap_username = v ? v.toLowerCase() : null;
  }
  return { patch };
}
