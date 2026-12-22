// ============================================================
// /api/email/u/:token — unsubscribe from one brand's emails.
//   GET  shows a confirmation page with a button (link scanners in
//        mail servers follow GET links, so GET alone never unsubscribes).
//   POST unsubscribes: the page's button, and mail apps' one-click
//        unsubscribe (List-Unsubscribe-Post, RFC 8058).
// ============================================================

import { supabaseAdmin } from '@/lib/flows/admin-client';

export const dynamic = 'force-dynamic';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function page(title: string, body: string, status = 200) {
  return new Response(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:16px/1.5 -apple-system,Segoe UI,Arial,sans-serif;background:#f6f5f2;color:#222;margin:0;padding:48px 16px}main{max-width:440px;margin:0 auto;background:#fff;border-radius:12px;padding:32px;box-shadow:0 1px 3px rgba(0,0,0,.08)}h1{font-size:20px;margin:0 0 12px}button{background:#222;color:#fff;border:0;border-radius:8px;padding:10px 18px;font-size:15px;cursor:pointer}</style></head>
<body><main>${body}</main></body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  );
}

async function lookup(token: string) {
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(token)) return null;
  const db = supabaseAdmin();
  const { data: r } = await db
    .from('email_campaign_recipients')
    .select('id, account_id, campaign_id, contact_id, email, unsubscribed_at, email_campaigns(brand_id, brands(name))')
    .eq('token', token)
    .maybeSingle();
  if (!r) return null;
  const campaign = r.email_campaigns as unknown as { brand_id: string; brands: { name: string } | null } | null;
  return { db, r, brandId: campaign?.brand_id ?? null, brandName: campaign?.brands?.name ?? 'this sender' };
}

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await lookup(token);
  if (!found) return page('Link not found', '<h1>Link not found</h1><p>This unsubscribe link is not valid.</p>', 404);
  if (found.r.unsubscribed_at) {
    return page('Unsubscribed', `<h1>You're unsubscribed</h1><p>${esc(found.r.email as string)} won't get marketing emails from ${esc(found.brandName)}.</p>`);
  }
  return page(
    'Unsubscribe',
    `<h1>Unsubscribe from ${esc(found.brandName)}?</h1><p>${esc(found.r.email as string)} will stop getting marketing emails from ${esc(found.brandName)}.</p>
<form method="post"><button type="submit">Unsubscribe</button></form>`,
  );
}

export async function POST(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await lookup(token);
  if (!found || !found.brandId) return page('Link not found', '<h1>Link not found</h1>', 404);
  const { db, r, brandId, brandName } = found;
  if (!r.unsubscribed_at) {
    await db.from('email_unsubscribes').upsert(
      {
        account_id: r.account_id,
        brand_id: brandId,
        email: (r.email as string).toLowerCase(),
        contact_id: r.contact_id,
        reason: 'link',
        campaign_id: r.campaign_id,
      },
      { onConflict: 'brand_id,email', ignoreDuplicates: true },
    );
    await db.from('email_campaign_recipients').update({ unsubscribed_at: new Date().toISOString() }).eq('id', r.id);
    await db.rpc('email_campaign_bump', { p_campaign_id: r.campaign_id, p_field: 'unsubscribed_count', p_by: 1 });
  }
  return page('Unsubscribed', `<h1>You're unsubscribed</h1><p>${esc(r.email as string)} won't get marketing emails from ${esc(brandName)} any more.</p>`);
}
