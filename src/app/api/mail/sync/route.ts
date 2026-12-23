// POST /api/mail/sync { brand_id? } — check the mailbox now instead of
// waiting for the timer (admin). Read-only on the mail server.
import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import { INBOX_BRAND_COLUMNS, syncBrandInbox, type InboxBrand } from '@/lib/inbox/sync';

export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const limit = checkRateLimit(`admin:mailSync:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);
    const body = (await request.json().catch(() => ({}))) as { brand_id?: string };
    let q = ctx.supabase.from('brands').select(INBOX_BRAND_COLUMNS).eq('account_id', ctx.accountId).eq('inbox_enabled', true);
    if (body.brand_id) q = q.eq('id', body.brand_id);
    const { data } = await q;
    const brands = (data ?? []) as unknown as InboxBrand[];
    if (!brands.length) return NextResponse.json({ error: 'No brand has its email inbox switched on' }, { status: 400 });
    const admin = supabaseAdmin();
    const deadline = Date.now() + 50_000;
    const results = [];
    for (const b of brands) {
      if (Date.now() > deadline) break;
      results.push(await syncBrandInbox(admin, b, Math.min(deadline, Date.now() + 25_000)));
    }
    return NextResponse.json({ ok: true, results });
  } catch (err) {
    return toErrorResponse(err);
  }
}
