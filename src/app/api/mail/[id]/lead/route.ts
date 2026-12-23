// POST /api/mail/:id/lead { name?, phone?, company?, lead_type?, country? }
// Turns an inbox email into a lead: contact + deal in the brand's
// pipeline, same as a website form. Nothing is sent to the sender.
import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { IntakeError, type BrandRow } from '@/lib/leads/intake';
import { createLeadFromEmail, InboxConfigError, type InboxEmailRow } from '@/lib/inbox/sync';

function str(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t ? t.slice(0, max) : undefined;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('agent');
    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    // Read through the member's own client so RLS decides access.
    const { data: email } = await ctx.supabase
      .from('inbox_emails')
      .select('id, account_id, brand_id, from_email, from_name, subject, body_text, contact_id, lead_id')
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (!email) return NextResponse.json({ error: 'Email not found' }, { status: 404 });
    const { data: brand } = await ctx.supabase
      .from('brands')
      .select('id, account_id, name, pipeline_id, owner_profile_id, default_country_code')
      .eq('id', (email as InboxEmailRow).brand_id)
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (!brand) return NextResponse.json({ error: 'Brand not found' }, { status: 404 });

    try {
      const r = await createLeadFromEmail(supabaseAdmin(), brand as BrandRow, email as InboxEmailRow, ctx.userId, {
        name: str(body.name, 120),
        phone: str(body.phone, 40),
        company: str(body.company, 160),
        lead_type: str(body.lead_type, 80),
        country: str(body.country, 80),
      });
      return NextResponse.json({ ok: true, ...r });
    } catch (err) {
      if (err instanceof InboxConfigError) return NextResponse.json({ error: err.message }, { status: 409 });
      if (err instanceof IntakeError) return NextResponse.json({ error: err.message }, { status: err.status });
      throw err;
    }
  } catch (err) {
    return toErrorResponse(err);
  }
}
