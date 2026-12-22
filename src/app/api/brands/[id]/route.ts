// PATCH /api/brands/:id — edit a brand (admin). `email_secret` (SMTP
// password or Resend API key) is encrypted and stored server-side in
// brand_email_secrets; it is never sent back to the browser.
// DELETE /api/brands/:id — remove a brand (admin).
import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { brandPatchFromBody } from '@/lib/leads/brand-input';
import { encrypt } from '@/lib/whatsapp/encryption';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin');
    const { id } = await params;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return NextResponse.json({ error: 'Body must be JSON' }, { status: 400 });

    const { data: brand } = await ctx.supabase
      .from('brands')
      .select('id')
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (!brand) return NextResponse.json({ error: 'Brand not found' }, { status: 404 });

    const parsed = brandPatchFromBody(body);
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const patch: Record<string, unknown> = { ...parsed.patch, updated_at: new Date().toISOString() };

    if (typeof body.email_secret === 'string') {
      const secret = body.email_secret.trim();
      const admin = supabaseAdmin();
      if (secret) {
        const { error } = await admin
          .from('brand_email_secrets')
          .upsert({ brand_id: id, secret_encrypted: encrypt(secret), updated_at: new Date().toISOString() });
        if (error) return NextResponse.json({ error: 'Could not save the password' }, { status: 500 });
        patch.has_email_secret = true;
      } else {
        await admin.from('brand_email_secrets').delete().eq('brand_id', id);
        patch.has_email_secret = false;
      }
    }

    const { error } = await ctx.supabase.from('brands').update(patch).eq('id', id).eq('account_id', ctx.accountId);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin');
    const { id } = await params;
    const { error } = await ctx.supabase.from('brands').delete().eq('id', id).eq('account_id', ctx.accountId);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
