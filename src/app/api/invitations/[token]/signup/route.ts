// ============================================================
// POST /api/invitations/:token/signup { fullName, email, password }
//
// Creates the login for someone who opened a valid invite link, with
// the email already confirmed. Why: the project sends auth emails
// through Supabase's built-in mailer, which only delivers to the
// project's own team, so a new teammate's "confirm your email"
// message never arrives and they could never sign in. Holding an
// unused, unexpired invite link is the proof we need instead.
//
// Guards:
//   - per-IP rate limit (same budget as the invite peek);
//   - the invite must exist, be unused and unexpired;
//   - when the invite was sent to an email, only that email can use it;
//   - an email that already has a login gets 409 → "sign in instead".
// The invite itself is still redeemed by /join/:token after sign-in.
// ============================================================

import { NextResponse } from 'next/server';

import { cleanInviteEmail } from '@/lib/auth/invite-contact';
import { hashInviteToken } from '@/lib/auth/invitations';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { checkRateLimit, getClientIp, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const MIN_PASSWORD = 8;
const MAX_PASSWORD = 72; // bcrypt limit

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const ip = getClientIp(request);
  const limit = checkRateLimit(`invite-signup:${ip}`, RATE_LIMITS.invitationRedeem);
  if (!limit.success) return rateLimitResponse(limit);

  const { token } = await params;
  if (!token || token.length > 200) {
    return NextResponse.json({ error: 'This invite link is not valid.' }, { status: 404 });
  }

  const body = (await request.json().catch(() => null)) as
    | { fullName?: unknown; email?: unknown; password?: unknown }
    | null;
  const email = cleanInviteEmail(body?.email);
  if (!email) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
  const password = typeof body?.password === 'string' ? body.password : '';
  if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) {
    return NextResponse.json(
      { error: `Use a password of ${MIN_PASSWORD} to ${MAX_PASSWORD} characters.` },
      { status: 400 },
    );
  }
  const fullName = typeof body?.fullName === 'string' ? body.fullName.trim().slice(0, 120) : '';

  const db = supabaseAdmin();
  const { data: invite, error: inviteErr } = await db
    .from('account_invitations')
    .select('id, expires_at, accepted_at, invitee_email')
    .eq('token_hash', hashInviteToken(token))
    .maybeSingle();
  if (inviteErr) {
    console.error('[invite signup] lookup failed:', inviteErr.message);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
  if (!invite || invite.accepted_at || new Date(invite.expires_at as string).getTime() <= Date.now()) {
    return NextResponse.json(
      { error: 'This invite link has expired or was already used. Ask for a new one.' },
      { status: 410 },
    );
  }
  if (invite.invitee_email && invite.invitee_email !== email) {
    return NextResponse.json(
      { error: 'This invite was sent to a different email address. Use that email, or ask for a new invite.' },
      { status: 403 },
    );
  }

  const { error: createErr } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: fullName ? { full_name: fullName } : undefined,
  });
  if (createErr) {
    const msg = createErr.message || '';
    if (/already|registered|exists/i.test(msg) || createErr.status === 422) {
      return NextResponse.json(
        { error: 'This email already has a login. Sign in instead to join.', code: 'exists' },
        { status: 409 },
      );
    }
    console.error('[invite signup] createUser failed:', msg);
    return NextResponse.json({ error: 'Could not create the login. Please try again.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true }, { status: 201 });
}
