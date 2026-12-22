// POST /api/email/campaigns/:id/send { when: 'now' | 'schedule', scheduled_at? }
//
// Admin only: this emails real people. The campaign must be a draft (or
// paused / scheduled) with a subject, content and a brand that can send.
// The scheduler (every minute) does the actual sending.
import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { BRAND_SENDER_COLUMNS, loadBrandSecret, senderProblem, type BrandSender } from '@/lib/email/send';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin');
    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as { when?: string; scheduled_at?: string };

    const { data: c } = await ctx.supabase
      .from('email_campaigns')
      .select('id, brand_id, status, subject, html')
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (!c) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    if (!['draft', 'paused', 'scheduled'].includes(c.status as string)) {
      return NextResponse.json({ error: `This campaign is ${c.status}` }, { status: 409 });
    }
    if (!(c.subject as string)?.trim() || !(c.html as string)?.trim()) {
      return NextResponse.json({ error: 'Add a subject and content first' }, { status: 400 });
    }

    const { data: brand } = await ctx.supabase.from('brands').select(BRAND_SENDER_COLUMNS).eq('id', c.brand_id).maybeSingle();
    const secret = await loadBrandSecret(supabaseAdmin(), c.brand_id as string);
    const problem = brand ? senderProblem(brand as unknown as BrandSender, !!secret) : 'Brand not found';
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });

    const now = new Date();
    let patch: Record<string, unknown>;
    if (body.when === 'schedule') {
      const at = body.scheduled_at ? new Date(body.scheduled_at) : null;
      if (!at || Number.isNaN(at.getTime()) || at.getTime() < now.getTime() - 60_000) {
        return NextResponse.json({ error: 'Pick a time in the future' }, { status: 400 });
      }
      patch = { status: 'scheduled', scheduled_at: at.toISOString(), last_error: null };
    } else {
      patch = { status: 'sending', started_at: now.toISOString(), last_error: null };
    }
    const { error } = await ctx.supabase.from('email_campaigns').update({ ...patch, updated_at: now.toISOString() }).eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true, status: patch.status });
  } catch (err) {
    return toErrorResponse(err);
  }
}
