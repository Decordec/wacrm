// POST /api/brands — create a brand (admin). Listing is a plain RLS
// read from the browser (`brands` table).
import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { brandPatchFromBody } from '@/lib/leads/brand-input';

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const parsed = brandPatchFromBody(body ?? {});
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    if (!parsed.patch.name) return NextResponse.json({ error: 'Name is required' }, { status: 400 });
    const { data, error } = await ctx.supabase
      .from('brands')
      .insert({ ...parsed.patch, account_id: ctx.accountId })
      .select('id')
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ id: data.id }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
