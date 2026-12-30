// ============================================================
// Reads each brand's mailbox (IMAP) into inbox_emails.
//
// Read-only on the mail server: the INBOX is opened with EXAMINE and
// bodies are fetched with BODY.PEEK, so nothing is deleted, moved or
// marked as read. The first run takes the last INITIAL_DAYS days (at
// most INITIAL_MAX emails); later runs take only new UIDs.
// Runs from /api/scheduler/cron with the service-role client.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';
import { ImapFlow } from 'imapflow';
import { simpleParser, type AddressObject } from 'mailparser';

import { loadBrandSecret } from '@/lib/email/send';
import { ingestLead, type BrandRow } from '@/lib/leads/intake';
import type { ParsedLead } from '@/lib/leads/parse-submission';
import { classifyEmail, extractPhone, makeSnippet, type InboxCategory } from './classify';

const INITIAL_DAYS = 14;
const INITIAL_MAX = 150;
const PER_PASS = 40;
const MIN_INTERVAL_MS = 170_000;
const BODY_MAX = 20_000;

export const INBOX_BRAND_COLUMNS =
  'id, account_id, name, website, pipeline_id, owner_profile_id, default_country_code, email_from_address, smtp_username, has_email_secret, inbox_enabled, imap_host, imap_port, imap_username, inbox_auto_lead, inbox_uidvalidity, inbox_last_uid, inbox_last_sync_at';

export interface InboxBrand extends BrandRow {
  website: string | null;
  email_from_address: string | null;
  smtp_username: string | null;
  has_email_secret: boolean;
  inbox_enabled: boolean;
  imap_host: string | null;
  imap_port: number;
  imap_username: string | null;
  inbox_auto_lead: boolean;
  inbox_uidvalidity: number | string | null;
  inbox_last_uid: number | string | null;
  inbox_last_sync_at: string | null;
}

export interface InboxEmailRow {
  id: string;
  account_id: string;
  brand_id: string;
  from_email: string | null;
  from_name: string | null;
  subject: string | null;
  body_text: string | null;
  contact_id: string | null;
  lead_id: string | null;
}

export class InboxConfigError extends Error {}

export function mailboxUser(brand: Pick<InboxBrand, 'imap_username' | 'smtp_username' | 'email_from_address'>): string | null {
  return brand.imap_username || brand.smtp_username || brand.email_from_address || null;
}

function imapPassword(host: string, secret: string): string {
  // Google shows app passwords in groups of four; IMAP wants them without spaces.
  return /(^|\.)(gmail|googlemail)\.com$/i.test(host) ? secret.replace(/\s+/g, '') : secret;
}

export function ownDomains(brand: Pick<InboxBrand, 'website' | 'email_from_address' | 'imap_username' | 'smtp_username'>): string[] {
  const out = new Set<string>();
  if (brand.website) {
    try {
      out.add(new URL(brand.website).hostname.replace(/^www\./, '').toLowerCase());
    } catch {
      /* ignore */
    }
  }
  for (const e of [brand.email_from_address, brand.imap_username, brand.smtp_username]) {
    const d = e?.split('@')[1];
    if (d) out.add(d.toLowerCase());
  }
  return [...out];
}

function client(brand: InboxBrand, secret: string): ImapFlow {
  const host = brand.imap_host!;
  return new ImapFlow({
    host,
    port: brand.imap_port || 993,
    secure: (brand.imap_port || 993) === 993,
    auth: { user: mailboxUser(brand)!, pass: imapPassword(host, secret) },
    logger: false,
    connectionTimeout: 12_000,
    greetingTimeout: 8_000,
    socketTimeout: 30_000,
  });
}

export function inboxProblem(brand: InboxBrand): string | null {
  if (!brand.imap_host) return 'Enter the IMAP server (for example imap.gmail.com or imap.hostinger.com).';
  if (!mailboxUser(brand)) return 'Enter the mailbox address.';
  if (!brand.has_email_secret) return 'Save the mailbox password first (same as for sending).';
  return null;
}

/** Log in and count the INBOX, without reading anything. */
export async function testInbox(db: SupabaseClient, brand: InboxBrand): Promise<{ messages: number }> {
  const problem = inboxProblem(brand);
  if (problem) throw new InboxConfigError(problem);
  const secret = await loadBrandSecret(db, brand.id);
  if (!secret) throw new InboxConfigError('Save the mailbox password first (same as for sending).');
  const c = client(brand, secret);
  try {
    await c.connect();
    const status = await c.status('INBOX', { messages: true });
    return { messages: status ? status.messages ?? 0 : 0 };
  } catch (err) {
    throw new InboxConfigError(imapErrorText(err));
  } finally {
    await c.logout().catch(() => c.close());
  }
}

function imapErrorText(err: unknown): string {
  const e = err as { authenticationFailed?: boolean; responseText?: string; message?: string; code?: string };
  if (e?.authenticationFailed) {
    return `The mail server refused the login${e.responseText ? ` (${e.responseText})` : ''}. For Google Workspace use an app password made while signed in as this mailbox.`;
  }
  if (e?.code === 'ENOTFOUND') return 'IMAP server not found. Check the host name.';
  if (e?.code === 'ETIMEDOUT' || e?.code === 'ECONNREFUSED') return 'Could not reach the IMAP server. Check the host and port.';
  return (e?.responseText || e?.message || 'IMAP error').slice(0, 300);
}

function addresses(a: AddressObject | AddressObject[] | undefined): { address: string; name: string }[] {
  if (!a) return [];
  const list = Array.isArray(a) ? a : [a];
  return list.flatMap((x) => x.value.map((v) => ({ address: (v.address ?? '').toLowerCase(), name: v.name ?? '' }))).filter((v) => v.address);
}

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function isKnownContact(db: SupabaseClient, accountId: string, email: string | null): Promise<string | null> {
  if (!email) return null;
  const { data } = await db
    .from('contacts')
    .select('id')
    .eq('account_id', accountId)
    .ilike('email', email.replace(/[%_\\]/g, (c) => `\\${c}`))
    .limit(1);
  return (data?.[0]?.id as string) ?? null;
}

export interface SyncResult {
  brand: string;
  fetched: number;
  inserted: number;
  leads: number;
  error?: string;
}

export async function syncBrandInbox(db: SupabaseClient, brand: InboxBrand, deadline: number): Promise<SyncResult> {
  const result: SyncResult = { brand: brand.name, fetched: 0, inserted: 0, leads: 0 };
  const problem = inboxProblem(brand);
  if (problem) {
    result.error = problem;
    await db.from('brands').update({ inbox_last_error: problem, inbox_last_sync_at: new Date().toISOString() }).eq('id', brand.id);
    return result;
  }
  const secret = await loadBrandSecret(db, brand.id);
  if (!secret) {
    result.error = 'No mailbox password saved';
    return result;
  }

  const c = client(brand, secret);
  let lastUid = brand.inbox_last_uid == null ? null : Number(brand.inbox_last_uid);
  let uidValidity = brand.inbox_uidvalidity == null ? null : Number(brand.inbox_uidvalidity);
  const own = ownDomains(brand);
  try {
    await c.connect();
    const lock = await c.getMailboxLock('INBOX', { readOnly: true });
    try {
      const box = c.mailbox;
      const serverValidity = box && typeof box === 'object' ? Number(box.uidValidity) : null;
      if (serverValidity != null && uidValidity != null && serverValidity !== uidValidity) {
        lastUid = null; // mailbox was rebuilt: UIDs mean something else now
      }
      uidValidity = serverValidity;

      let uids: number[];
      if (lastUid == null) {
        const since = new Date(Date.now() - INITIAL_DAYS * 86_400_000);
        const found = (await c.search({ since }, { uid: true })) || [];
        uids = found.slice(-INITIAL_MAX);
        if (!uids.length) {
          // Nothing recent: start after the newest email so the next run only takes new mail.
          const next = box && typeof box === 'object' ? Number(box.uidNext) : 1;
          lastUid = Math.max(0, next - 1);
        }
      } else {
        const found = (await c.search({ uid: `${lastUid + 1}:*` }, { uid: true })) || [];
        uids = found.filter((u) => u > lastUid!);
      }
      uids.sort((a, b) => a - b);
      uids = uids.slice(0, PER_PASS);

      for (const uid of uids) {
        if (Date.now() > deadline) break;
        const msg = await c.fetchOne(String(uid), { uid: true, source: true, internalDate: true }, { uid: true });
        if (!msg || !msg.source) {
          lastUid = uid;
          continue;
        }
        result.fetched++;
        const parsed = await simpleParser(msg.source, { skipImageLinks: true, skipTextToHtml: true });
        const from = addresses(parsed.from)[0] ?? null;
        const text = (parsed.text || (parsed.html ? htmlToText(parsed.html) : '') || '').slice(0, BODY_MAX);
        const headers: Record<string, string> = {};
        for (const k of ['list-unsubscribe', 'precedence', 'auto-submitted']) {
          const v = parsed.headers.get(k);
          if (v != null) headers[k] = typeof v === 'string' ? v : JSON.stringify(v);
        }
        // mailparser folds every List-* header into one "list" object
        // ({ unsubscribe: … }), so "list-unsubscribe" is never set above.
        // Without this every newsletter skipped the newsletter rule.
        const list = parsed.headers.get('list') as { unsubscribe?: unknown } | undefined;
        if (!headers['list-unsubscribe'] && list && typeof list === 'object' && list.unsubscribe) {
          headers['list-unsubscribe'] = JSON.stringify(list.unsubscribe);
        }
        const contactId = await isKnownContact(db, brand.account_id, from?.address ?? null);
        const cls = classifyEmail({
          fromEmail: from?.address ?? null,
          fromName: from?.name ?? null,
          subject: parsed.subject ?? null,
          text,
          headers,
          ownDomains: own,
          knownContact: contactId != null,
        });
        const receivedAt = parsed.date ?? (msg.internalDate instanceof Date ? msg.internalDate : new Date());
        const row = {
          account_id: brand.account_id,
          brand_id: brand.id,
          message_id: (parsed.messageId || `uid-${uidValidity ?? 0}-${uid}`).slice(0, 500),
          imap_uid: uid,
          in_reply_to: typeof parsed.inReplyTo === 'string' ? parsed.inReplyTo.slice(0, 500) : null,
          from_email: from?.address ?? null,
          from_name: from?.name || null,
          to_emails: addresses(parsed.to).map((a) => a.address).slice(0, 50),
          cc_emails: addresses(parsed.cc).map((a) => a.address).slice(0, 50),
          subject: (parsed.subject ?? '').slice(0, 500) || null,
          snippet: makeSnippet(text),
          body_text: text,
          attachment_names: (parsed.attachments ?? [])
            .filter((a) => a.contentDisposition !== 'inline')
            .map((a) => a.filename || 'attachment')
            .slice(0, 30),
          received_at: receivedAt.toISOString(),
          category: cls.category,
          category_reason: cls.reason,
          contact_id: contactId,
        };
        const { data: inserted, error } = await db
          .from('inbox_emails')
          .upsert(row, { onConflict: 'brand_id,message_id', ignoreDuplicates: true })
          .select('id, account_id, brand_id, from_email, from_name, subject, body_text, contact_id, lead_id');
        if (error) throw new Error(`Could not save email: ${error.message}`);
        lastUid = uid;
        const saved = inserted?.[0] as InboxEmailRow | undefined;
        if (saved) {
          result.inserted++;
          if (brand.inbox_auto_lead && cls.category === 'lead' && saved.from_email) {
            try {
              await createLeadFromEmail(db, brand, saved, null);
              result.leads++;
            } catch (err) {
              console.error('[inbox] auto lead failed:', err instanceof Error ? err.message : err);
            }
          }
        }
      }
    } finally {
      lock.release();
    }
    await db
      .from('brands')
      .update({
        inbox_last_uid: lastUid,
        inbox_uidvalidity: uidValidity,
        inbox_last_sync_at: new Date().toISOString(),
        inbox_last_error: null,
      })
      .eq('id', brand.id);
  } catch (err) {
    result.error = err instanceof Error && !(err as { authenticationFailed?: boolean }).authenticationFailed && !(err as { code?: string }).code
      ? err.message.slice(0, 300)
      : imapErrorText(err);
    await db
      .from('brands')
      .update({
        // Keep what was saved so far; the next run carries on from there.
        ...(lastUid != null ? { inbox_last_uid: lastUid, inbox_uidvalidity: uidValidity } : {}),
        inbox_last_sync_at: new Date().toISOString(),
        inbox_last_error: result.error,
      })
      .eq('id', brand.id);
  } finally {
    await c.logout().catch(() => c.close());
  }
  return result;
}

/** Every brand with the inbox switched on, at most once every ~3 minutes. */
export async function runInboxSync(db: SupabaseClient, budgetMs = 60_000): Promise<SyncResult[]> {
  const { data } = await db.from('brands').select(INBOX_BRAND_COLUMNS).eq('inbox_enabled', true);
  const deadline = Date.now() + budgetMs;
  const out: SyncResult[] = [];
  for (const b of (data ?? []) as unknown as InboxBrand[]) {
    if (Date.now() > deadline) break;
    if (b.inbox_last_sync_at && Date.now() - new Date(b.inbox_last_sync_at).getTime() < MIN_INTERVAL_MS) continue;
    out.push(await syncBrandInbox(db, b, Math.min(deadline, Date.now() + 25_000)));
  }
  return out;
}

/** Turn one inbox email into a lead (contact + deal in the brand's pipeline). */
export async function createLeadFromEmail(
  db: SupabaseClient,
  brand: BrandRow,
  email: InboxEmailRow,
  handledBy: string | null,
  overrides: Partial<Pick<ParsedLead, 'name' | 'phone' | 'company' | 'lead_type' | 'country'>> = {},
): Promise<{ leadId: string; contactId: string | null; dealId: string | null; duplicate: boolean }> {
  if (email.lead_id) throw new InboxConfigError('This email is already a lead.');
  if (!email.from_email) throw new InboxConfigError('This email has no sender address.');
  const body = (email.body_text ?? '').slice(0, 4000);
  const lead: ParsedLead = {
    name: overrides.name ?? email.from_name ?? null,
    email: email.from_email,
    phone: overrides.phone ?? extractPhone(body),
    company: overrides.company ?? null,
    country: overrides.country ?? null,
    city: null,
    message: `${email.subject ? `Subject: ${email.subject}\n\n` : ''}${body}`.slice(0, 5000),
    lead_channel: 'Email',
    lead_type: overrides.lead_type ?? null,
    page_url: null,
    referrer: null,
    utm_source: null,
    utm_medium: null,
    utm_campaign: null,
    extra: email.subject ? { email_subject: email.subject.slice(0, 300) } : {},
    spam: false,
  };
  const r = await ingestLead(db, null, brand, lead, { source: 'Email' });
  await db
    .from('inbox_emails')
    .update({
      lead_id: r.leadId,
      contact_id: r.contactId,
      category: 'lead' satisfies InboxCategory,
      category_source: handledBy ? 'manual' : 'auto',
      status: 'done',
      handled_by: handledBy,
      updated_at: new Date().toISOString(),
    })
    .eq('id', email.id);
  return r;
}
