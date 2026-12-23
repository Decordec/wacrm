// POST /api/brands/:id/inbox-test — log in to the brand's mailbox over
// IMAP and count the INBOX. Reads nothing, changes nothing (admin).
import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import { INBOX_BRAND_COLUMNS, InboxConfigError, testInbox, type InboxBrand } from '@/lib/inbox/sync';

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin');
    const limit = checkRateLimit(`admin:inboxTest:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);
    const { id } = await params;
    const { data } = await ctx.supabase.from('brands').select(INBOX_BRAND_COLUMNS).eq('id', id).eq('account_id', ctx.accountId).maybeSingle();
    if (!data) return NextResponse.json({ error: 'Brand not found' }, { status: 404 });
    try {
      const r = await testInbox(supabaseAdmin(), data as unknown as InboxBrand);
      return NextResponse.json({ ok: true, messages: r.messages });
    } catch (err) {
      if (err instanceof InboxConfigError) return NextResponse.json({ error: err.message }, { status: 502 });
      throw err;
    }
  } catch (err) {
    return toErrorResponse(err);
  }
}
