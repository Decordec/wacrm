// POST /api/email/audience-count { brand_id, audience } → { count, sample }
// How many people a campaign would reach right now.
import { NextResponse } from 'next/server';

import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { resolveAudience, sanitizeAudience } from '@/lib/email/audience';

export async function POST(request: Request) {
  try {
    const ctx = await getCurrentAccount();
    const body = (await request.json().catch(() => ({}))) as { brand_id?: string; audience?: unknown };
    const { data: brand } = await ctx.supabase
      .from('brands')
      .select('id, whatsapp_config_id')
      .eq('id', body.brand_id ?? '')
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (!brand) return NextResponse.json({ error: 'Brand not found' }, { status: 404 });
    const members = await resolveAudience(ctx.supabase, ctx.accountId, brand, sanitizeAudience(body.audience));
    return NextResponse.json({
      count: members.length,
      sample: members.slice(0, 5).map((m) => ({ email: m.email, name: m.name })),
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
