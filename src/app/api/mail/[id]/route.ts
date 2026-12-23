// PATCH /api/mail/:id { category?, status? } — sort an inbox email (agent).
import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { INBOX_CATEGORIES, type InboxCategory } from '@/lib/inbox/classify';

const STATUSES = ['new', 'done', 'archived'] as const;

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('agent');
    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as { category?: string; status?: string };
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString(), handled_by: ctx.userId };
    if (body.category !== undefined) {
      if (!INBOX_CATEGORIES.includes(body.category as InboxCategory)) {
        return NextResponse.json({ error: 'Unknown category' }, { status: 400 });
      }
      patch.category = body.category;
      patch.category_source = 'manual';
      patch.category_reason = null;
    }
    if (body.status !== undefined) {
      if (!STATUSES.includes(body.status as (typeof STATUSES)[number])) {
        return NextResponse.json({ error: 'Unknown status' }, { status: 400 });
      }
      patch.status = body.status;
    }
    const { data, error } = await ctx.supabase
      .from('inbox_emails')
      .update(patch)
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .select('id')
      .maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    if (!data) return NextResponse.json({ error: 'Email not found' }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
