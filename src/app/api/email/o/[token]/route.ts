// GET /api/email/o/:token — open-tracking pixel for campaign emails.
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { checkRateLimit, getClientIp, RATE_LIMITS } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

function pixel() {
  return new Response(GIF, {
    headers: { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, max-age=0' },
  });
}

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(token)) return pixel();
  if (!checkRateLimit(`emailTrack:${getClientIp(request)}`, RATE_LIMITS.emailTracking).success) return pixel();
  try {
    const db = supabaseAdmin();
    const { data: r } = await db
      .from('email_campaign_recipients')
      .select('id, campaign_id, opened_at, open_count')
      .eq('token', token)
      .maybeSingle();
    if (r) {
      await db
        .from('email_campaign_recipients')
        .update({ opened_at: r.opened_at ?? new Date().toISOString(), open_count: (r.open_count ?? 0) + 1 })
        .eq('id', r.id);
      if (!r.opened_at) await db.rpc('email_campaign_bump', { p_campaign_id: r.campaign_id, p_field: 'opened_count', p_by: 1 });
    }
  } catch (err) {
    console.error('[email/open] failed:', err);
  }
  return pixel();
}
