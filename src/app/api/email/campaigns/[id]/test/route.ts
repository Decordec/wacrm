// POST /api/email/campaigns/:id/test { to } — send the campaign as it
// stands to one address (a member's own), without tracking.
import { NextResponse } from 'next/server';

import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { appBaseUrl, renderCampaignEmail } from '@/lib/email/render';
import { BRAND_SENDER_COLUMNS, loadBrandSecret, sendBrandEmail, type BrandSender } from '@/lib/email/send';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await getCurrentAccount();
    if (ctx.role === 'viewer') return NextResponse.json({ error: 'Viewers cannot send' }, { status: 403 });
    const limit = checkRateLimit(`email:test:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);
    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as { to?: string };
    const to = (body.to ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return NextResponse.json({ error: 'Enter a valid email address' }, { status: 400 });

    // Agents may only test-send to a team member's address, so a test
    // can't be used to mail anyone from the brand's mailbox. Admins
    // can send a test anywhere.
    if (ctx.role !== 'admin' && ctx.role !== 'owner') {
      const { data: member } = await ctx.supabase
        .from('profiles')
        .select('id')
        .eq('account_id', ctx.accountId)
        .ilike('email', to.replace(/[%_\\]/g, (ch) => `\\${ch}`))
        .limit(1);
      if (!member?.length) {
        return NextResponse.json({ error: 'Send tests to a team member’s own email address' }, { status: 403 });
      }
    }

    const { data: c } = await ctx.supabase
      .from('email_campaigns')
      .select('brand_id, subject, preheader, html')
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (!c) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    const { data: b } = await ctx.supabase.from('brands').select(BRAND_SENDER_COLUMNS).eq('id', c.brand_id).maybeSingle();
    if (!b) return NextResponse.json({ error: 'Brand not found' }, { status: 404 });
    const brand = b as unknown as BrandSender;
    const secret = (await loadBrandSecret(supabaseAdmin(), brand.id)) ?? '';

    const mail = renderCampaignEmail({
      subject: `[Test] ${c.subject}`,
      preheader: c.preheader as string | null,
      html: c.html as string,
      footer: brand.email_footer,
      data: { name: 'Test Recipient', email: to, company: 'Test Company', brand: brand.name, website: brand.website },
      base: appBaseUrl(new URL(request.url).origin),
      token: 'test-preview-token-0000',
      track: false,
    });
    try {
      await sendBrandEmail(brand, secret, { to, ...mail });
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : 'Sending failed' }, { status: 502 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
