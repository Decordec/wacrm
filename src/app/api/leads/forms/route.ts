// POST /api/leads/forms — create a lead form for a brand (admin).
// Returns the form key ONCE; only its hash is stored.
import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { generateLeadFormKey } from '@/lib/leads/form-keys';
import { leadFormPatchFromBody } from '@/lib/leads/form-input';

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return NextResponse.json({ error: 'Body must be JSON' }, { status: 400 });
    const parsed = leadFormPatchFromBody(body);
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    if (!parsed.patch.name) return NextResponse.json({ error: 'Name is required' }, { status: 400 });

    const brandId = typeof body.brand_id === 'string' ? body.brand_id : '';
    const { data: brand } = await ctx.supabase.from('brands').select('id').eq('id', brandId).eq('account_id', ctx.accountId).maybeSingle();
    if (!brand) return NextResponse.json({ error: 'Brand not found' }, { status: 404 });

    const key = generateLeadFormKey();
    const { data, error } = await ctx.supabase
      .from('lead_forms')
      .insert({ ...parsed.patch, account_id: ctx.accountId, brand_id: brandId, key_hash: key.hash, key_prefix: key.prefix })
      .select('id')
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ id: data.id, key: key.plaintext }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
