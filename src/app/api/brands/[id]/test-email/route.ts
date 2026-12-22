// POST /api/brands/:id/test-email { to } — check a brand's sending setup
// by sending one plain test email to a member's own address.
import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { BRAND_SENDER_COLUMNS, loadBrandSecret, sendBrandEmail, type BrandSender } from '@/lib/email/send';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin');
    const limit = checkRateLimit(`admin:testEmail:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);
    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as { to?: string };
    const to = (body.to ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return NextResponse.json({ error: 'Enter a valid email address' }, { status: 400 });

    const { data } = await ctx.supabase.from('brands').select(BRAND_SENDER_COLUMNS).eq('id', id).eq('account_id', ctx.accountId).maybeSingle();
    if (!data) return NextResponse.json({ error: 'Brand not found' }, { status: 404 });
    const brand = data as unknown as BrandSender;
    const secret = (await loadBrandSecret(supabaseAdmin(), id)) ?? '';
    try {
      await sendBrandEmail(brand, secret, {
        to,
        subject: `Test email from ${brand.name}`,
        html: `<p>This is a test email from <b>${brand.name}</b>, sent by Decordec CRM to check the sending setup.</p>`,
        text: `This is a test email from ${brand.name}, sent by Decordec CRM to check the sending setup.`,
      });
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : 'Sending failed' }, { status: 502 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
