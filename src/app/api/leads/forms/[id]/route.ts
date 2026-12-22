// PATCH /api/leads/forms/:id — edit a lead form; `{ rotate_key: true }`
// issues a new key (returned once) and the old one stops working.
// DELETE /api/leads/forms/:id — delete a lead form (its leads stay).
import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { generateLeadFormKey } from '@/lib/leads/form-keys';
import { leadFormPatchFromBody } from '@/lib/leads/form-input';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin');
    const { id } = await params;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return NextResponse.json({ error: 'Body must be JSON' }, { status: 400 });
    const parsed = leadFormPatchFromBody(body);
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const patch: Record<string, unknown> = { ...parsed.patch };
    let plaintext: string | undefined;
    if (body.rotate_key === true) {
      const key = generateLeadFormKey();
      patch.key_hash = key.hash;
      patch.key_prefix = key.prefix;
      plaintext = key.plaintext;
    }
    const { data, error } = await ctx.supabase
      .from('lead_forms')
      .update(patch)
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .select('id');
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    if (!data?.length) return NextResponse.json({ error: 'Form not found' }, { status: 404 });
    return NextResponse.json({ ok: true, ...(plaintext ? { key: plaintext } : {}) });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin');
    const { id } = await params;
    const { error } = await ctx.supabase.from('lead_forms').delete().eq('id', id).eq('account_id', ctx.accountId);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
