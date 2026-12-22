// ============================================================
// Email campaign runner, called every minute by /api/scheduler/cron.
//
//   1. Scheduled campaigns that are due start sending.
//   2. A campaign that starts sending gets its recipient list built
//      from the audience at that moment (so leads that arrived after
//      scheduling are included).
//   3. Each pass sends a small batch per brand, within the brand's
//      daily limit (mailbox providers cap how much one mailbox sends).
//   4. When nothing is left, the campaign is marked sent.
//
// Recipients are claimed (pending → sending) before the send, so two
// overlapping passes never email the same person twice. A row stuck in
// "sending" (the function died mid-send) is marked failed rather than
// retried, for the same reason.
// ============================================================

import { randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

import { resolveAudience, sanitizeAudience } from './audience';
import { appBaseUrl, renderCampaignEmail } from './render';
import { BRAND_SENDER_COLUMNS, loadBrandSecret, sendBrandEmail, senderProblem, type BrandSender } from './send';

const BATCH_PER_PASS = 40;
const PASS_BUDGET_MS = 150_000;
const STALE_SENDING_MS = 15 * 60_000;

export function newRecipientToken(): string {
  return randomBytes(18).toString('base64url');
}

type CampaignRow = {
  id: string;
  account_id: string;
  brand_id: string;
  subject: string;
  preheader: string | null;
  html: string;
  audience: unknown;
  status: string;
  total_recipients: number;
};

/** Build the recipient rows for a campaign from its audience. Returns how many. */
export async function materializeRecipients(db: SupabaseClient, campaign: CampaignRow): Promise<number> {
  const { data: brand } = await db
    .from('brands')
    .select('id, whatsapp_config_id')
    .eq('id', campaign.brand_id)
    .maybeSingle();
  if (!brand) throw new Error('Brand not found');
  const members = await resolveAudience(db, campaign.account_id, brand as { id: string; whatsapp_config_id: string | null }, sanitizeAudience(campaign.audience));
  for (let i = 0; i < members.length; i += 500) {
    const rows = members.slice(i, i + 500).map((m) => ({
      account_id: campaign.account_id,
      campaign_id: campaign.id,
      contact_id: m.contact_id,
      email: m.email,
      name: m.name,
      token: newRecipientToken(),
    }));
    const { error } = await db.from('email_campaign_recipients').upsert(rows, { onConflict: 'campaign_id,email', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  const { count } = await db
    .from('email_campaign_recipients')
    .select('id', { count: 'exact', head: true })
    .eq('campaign_id', campaign.id);
  await db.from('email_campaigns').update({ total_recipients: count ?? members.length }).eq('id', campaign.id);
  return count ?? members.length;
}

async function sentInLastDay(db: SupabaseClient, brandId: string): Promise<number> {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { data: campaigns } = await db.from('email_campaigns').select('id').eq('brand_id', brandId).gte('updated_at', since);
  const ids = (campaigns ?? []).map((c) => c.id as string);
  if (!ids.length) return 0;
  const { count } = await db
    .from('email_campaign_recipients')
    .select('id', { count: 'exact', head: true })
    .in('campaign_id', ids)
    .in('status', ['sent', 'sending'])
    .gte('sent_at', since);
  return count ?? 0;
}

export interface RunnerSummary {
  started: number;
  sent: number;
  failed: number;
  completed: number;
  errors: string[];
}

export async function runEmailCampaigns(db: SupabaseClient, origin?: string): Promise<RunnerSummary> {
  const t0 = Date.now();
  const summary: RunnerSummary = { started: 0, sent: 0, failed: 0, completed: 0, errors: [] };
  const base = appBaseUrl(origin);
  const nowIso = new Date().toISOString();

  // 1. Due scheduled campaigns start sending.
  const { data: due } = await db
    .from('email_campaigns')
    .update({ status: 'sending', started_at: nowIso, updated_at: nowIso })
    .eq('status', 'scheduled')
    .lte('scheduled_at', nowIso)
    .select('id');
  summary.started = due?.length ?? 0;

  // 2. Stale claims → failed (never resend).
  await db
    .from('email_campaign_recipients')
    .update({ status: 'failed', error: 'Interrupted while sending; not retried to avoid a double send' })
    .eq('status', 'sending')
    .lt('sent_at', new Date(Date.now() - STALE_SENDING_MS).toISOString());

  const { data: sending } = await db
    .from('email_campaigns')
    .select('id, account_id, brand_id, subject, preheader, html, audience, status, total_recipients')
    .eq('status', 'sending')
    .order('started_at', { ascending: true })
    .limit(5);

  for (const campaign of (sending ?? []) as CampaignRow[]) {
    if (Date.now() - t0 > PASS_BUDGET_MS) break;
    try {
      const { count: existing } = await db
        .from('email_campaign_recipients')
        .select('id', { count: 'exact', head: true })
        .eq('campaign_id', campaign.id);
      if (!existing) {
        const n = await materializeRecipients(db, campaign);
        if (n === 0) {
          await db.from('email_campaigns').update({ status: 'sent', completed_at: new Date().toISOString(), last_error: 'No one in the audience' }).eq('id', campaign.id);
          summary.completed++;
          continue;
        }
      }

      const { data: brandRow } = await db.from('brands').select(BRAND_SENDER_COLUMNS).eq('id', campaign.brand_id).maybeSingle();
      const brand = brandRow as BrandSender | null;
      if (!brand) throw new Error('Brand not found');
      const secret = await loadBrandSecret(db, brand.id);
      const problem = senderProblem(brand, !!secret);
      if (problem) {
        await db.from('email_campaigns').update({ status: 'paused', last_error: problem }).eq('id', campaign.id);
        summary.errors.push(`${campaign.id}: ${problem}`);
        continue;
      }

      const room = Math.max(0, brand.email_daily_limit - (await sentInLastDay(db, brand.id)));
      if (room === 0) {
        await db.from('email_campaigns').update({ last_error: `Daily limit of ${brand.email_daily_limit} reached; continues tomorrow` }).eq('id', campaign.id);
        continue;
      }

      const { data: pending } = await db
        .from('email_campaign_recipients')
        .select('id')
        .eq('campaign_id', campaign.id)
        .eq('status', 'pending')
        .order('created_at', { ascending: true })
        .limit(Math.min(BATCH_PER_PASS, room));
      const ids = (pending ?? []).map((r) => r.id as string);

      if (ids.length) {
        const { data: claimed } = await db
          .from('email_campaign_recipients')
          .update({ status: 'sending', sent_at: new Date().toISOString() })
          .in('id', ids)
          .eq('status', 'pending')
          .select('id, email, name, token, contact_id');

        const { data: unsubRows } = await db
          .from('email_unsubscribes')
          .select('email')
          .eq('brand_id', brand.id)
          .in('email', (claimed ?? []).map((r) => r.email as string));
        const unsub = new Set((unsubRows ?? []).map((u) => (u.email as string).toLowerCase()));

        let sent = 0;
        let failed = 0;
        for (const r of claimed ?? []) {
          if (unsub.has((r.email as string).toLowerCase())) {
            await db.from('email_campaign_recipients').update({ status: 'skipped', error: 'Unsubscribed' }).eq('id', r.id);
            continue;
          }
          let company: string | null = null;
          if (r.contact_id) {
            const { data: c } = await db.from('contacts').select('company').eq('id', r.contact_id).maybeSingle();
            company = (c?.company as string | null) ?? null;
          }
          const mail = renderCampaignEmail({
            subject: campaign.subject,
            preheader: campaign.preheader,
            html: campaign.html,
            footer: brand.email_footer,
            data: { name: r.name as string | null, email: r.email as string, company, brand: brand.name, website: brand.website },
            base,
            token: r.token as string,
            track: true,
          });
          try {
            const messageId = await sendBrandEmail(brand, secret!, { to: r.email as string, ...mail });
            await db
              .from('email_campaign_recipients')
              .update({ status: 'sent', sent_at: new Date().toISOString(), provider_message_id: messageId })
              .eq('id', r.id);
            sent++;
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            await db.from('email_campaign_recipients').update({ status: 'failed', error: message.slice(0, 500) }).eq('id', r.id);
            failed++;
            // An auth / connection failure will fail every recipient: stop and say why.
            if (/auth|login|credential|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|535|534|api key/i.test(message)) {
              await db.from('email_campaigns').update({ status: 'paused', last_error: message.slice(0, 500) }).eq('id', campaign.id);
              summary.errors.push(`${campaign.id}: ${message}`);
              break;
            }
          }
          if (Date.now() - t0 > PASS_BUDGET_MS) break;
        }
        if (sent) await db.rpc('email_campaign_bump', { p_campaign_id: campaign.id, p_field: 'sent_count', p_by: sent });
        if (failed) await db.rpc('email_campaign_bump', { p_campaign_id: campaign.id, p_field: 'failed_count', p_by: failed });
        summary.sent += sent;
        summary.failed += failed;
      }

      const { count: left } = await db
        .from('email_campaign_recipients')
        .select('id', { count: 'exact', head: true })
        .eq('campaign_id', campaign.id)
        .in('status', ['pending', 'sending']);
      if (!left) {
        await db
          .from('email_campaigns')
          .update({ status: 'sent', completed_at: new Date().toISOString() })
          .eq('id', campaign.id)
          .eq('status', 'sending');
        summary.completed++;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[email/runner] campaign failed:', campaign.id, message);
      summary.errors.push(`${campaign.id}: ${message}`);
      await db.from('email_campaigns').update({ status: 'failed', last_error: message.slice(0, 500) }).eq('id', campaign.id);
    }
  }
  return summary;
}
