// GET /api/email/c/:token?u=<url>&s=<sig> — click tracking redirect.
// Only redirects to URLs signed when the email was rendered.
import { NextResponse } from 'next/server';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import { verifyUrlSignature } from '@/lib/email/render';
import { checkRateLimit, getClientIp, RATE_LIMITS } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const url = new URL(request.url);
  const target = url.searchParams.get('u') ?? '';
  const sig = url.searchParams.get('s') ?? '';
  if (!/^https?:\/\//i.test(target) || !/^[A-Za-z0-9_-]{16,40}$/.test(token) || !verifyUrlSignature(token, target, sig)) {
    return new NextResponse('Link not found', { status: 404 });
  }
  if (checkRateLimit(`emailTrack:${getClientIp(request)}`, RATE_LIMITS.emailTracking).success) {
    try {
      const db = supabaseAdmin();
      const { data: r } = await db
        .from('email_campaign_recipients')
        .select('id, campaign_id, clicked_at, click_count, opened_at')
        .eq('token', token)
        .maybeSingle();
      if (r) {
        const now = new Date().toISOString();
        await db
          .from('email_campaign_recipients')
          .update({ clicked_at: r.clicked_at ?? now, click_count: (r.click_count ?? 0) + 1, opened_at: r.opened_at ?? now })
          .eq('id', r.id);
        if (!r.clicked_at) await db.rpc('email_campaign_bump', { p_campaign_id: r.campaign_id, p_field: 'clicked_count', p_by: 1 });
        if (!r.opened_at) await db.rpc('email_campaign_bump', { p_campaign_id: r.campaign_id, p_field: 'opened_count', p_by: 1 });
      }
    } catch (err) {
      console.error('[email/click] failed:', err);
    }
  }
  return NextResponse.redirect(target, 302);
}
