// ============================================================
// POST /api/account/members/:userId/reset-link
//
// Makes a one-time "set a new password" link for a teammate who is
// locked out, for the admin to send them (WhatsApp, chat…). Needed
// because password-reset emails go through Supabase's built-in mailer,
// which only delivers to the project's own team.
//
// Rules: admin+; the teammate must be in your account; never for
// yourself (use Forgot password) or the owner; only the owner can
// make one for another admin. The link goes through /auth/callback
// (token_hash → verifyOtp) and lands on /reset-password.
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  try {
    const ctx = await requireRole('admin');
    const limit = checkRateLimit(`admin:resetLink:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { userId } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(userId)) {
      return NextResponse.json({ error: 'Member not found' }, { status: 404 });
    }
    if (userId === ctx.userId) {
      return NextResponse.json({ error: 'For your own login, use Forgot password on the sign-in page.' }, { status: 400 });
    }

    const { data: member } = await ctx.supabase
      .from('profiles')
      .select('user_id, account_role')
      .eq('account_id', ctx.accountId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!member) return NextResponse.json({ error: 'Member not found' }, { status: 404 });
    if (member.account_role === 'owner') {
      return NextResponse.json({ error: "The owner's password can only be reset by the owner." }, { status: 403 });
    }
    if (member.account_role === 'admin' && ctx.role !== 'owner') {
      return NextResponse.json({ error: 'Only the owner can make a reset link for an admin.' }, { status: 403 });
    }

    const admin = supabaseAdmin();
    const { data: userRes, error: userErr } = await admin.auth.admin.getUserById(userId);
    const email = userRes?.user?.email;
    if (userErr || !email) {
      return NextResponse.json({ error: 'This member has no email login.' }, { status: 400 });
    }

    const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: 'recovery', email });
    const tokenHash = link?.properties?.hashed_token;
    if (linkErr || !tokenHash) {
      console.error('[reset-link] generateLink failed:', linkErr?.message);
      return NextResponse.json({ error: 'Could not make the link. Please try again.' }, { status: 500 });
    }

    const origin = new URL(request.url).origin;
    const url = `${origin}/auth/callback?token_hash=${encodeURIComponent(tokenHash)}&type=recovery&next=${encodeURIComponent('/reset-password')}`;
    console.info('[reset-link] admin', ctx.userId, 'made a reset link for', userId);
    return NextResponse.json({ url, email });
  } catch (err) {
    return toErrorResponse(err);
  }
}
