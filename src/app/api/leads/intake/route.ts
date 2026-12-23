// ============================================================
// POST /api/leads/intake?key=lf_…  — public website lead intake.
//
// Each website posts its form submissions here with its own lead form
// key (query `key` or header `x-lead-form-key`). Accepts JSON,
// form-urlencoded and multipart bodies, so a PHP handler, an Elementor
// "Webhook" action and a Shopify custom pixel can all post as they are.
//
// Browser posts are only accepted from the form's allowed origins.
// The visitor is never messaged: this only records the lead.
// ============================================================

import { NextResponse } from 'next/server';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import { hashLeadFormKey, looksLikeLeadFormKey } from '@/lib/leads/form-keys';
import { parseSubmission } from '@/lib/leads/parse-submission';
import { ingestLead, IntakeError, type BrandRow, type LeadFormRow } from '@/lib/leads/intake';
import { checkRateLimit, getClientIp, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 64 * 1024;

function corsHeaders(origin: string | null): Record<string, string> {
  if (!origin) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Lead-Form-Key',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(body: unknown, status: number, origin: string | null) {
  return NextResponse.json(body, { status, headers: corsHeaders(origin) });
}

export function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request.headers.get('origin')) });
}

async function readBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new IntakeError('Submission is too large', 413);
  const type = (request.headers.get('content-type') ?? '').toLowerCase();
  if (type.includes('multipart/form-data')) {
    const form = await new Request(request.url, {
      method: 'POST',
      headers: { 'content-type': request.headers.get('content-type') ?? '' },
      body: text,
    }).formData();
    const out: Record<string, string> = {};
    for (const [k, v] of form.entries()) if (typeof v === 'string') out[k] = v;
    return out;
  }
  const trimmed = text.trim();
  if (type.includes('json') || trimmed.startsWith('{')) {
    try {
      return JSON.parse(trimmed || '{}');
    } catch {
      throw new IntakeError('Body is not valid JSON', 400);
    }
  }
  return Object.fromEntries(new URLSearchParams(text));
}

function originAllowed(origin: string | null, allowed: string[]): boolean {
  if (!origin) return true; // server-to-server post (PHP, Elementor)
  if (!allowed.length) return false;
  // Sandboxed scripts such as a Shopify custom pixel send the opaque origin
  // "null"; a form accepts them only when its list holds "null".
  if (origin === 'null') return allowed.includes('null');
  const o = origin.toLowerCase().replace(/\/$/, '');
  return allowed.some((a) => a.toLowerCase().replace(/\/$/, '') === o);
}

export async function POST(request: Request) {
  const origin = request.headers.get('origin');
  const limit = checkRateLimit(`leadIntake:${getClientIp(request)}`, RATE_LIMITS.leadIntake);
  if (!limit.success) return rateLimitResponse(limit);

  const url = new URL(request.url);
  const key = request.headers.get('x-lead-form-key') ?? url.searchParams.get('key');
  if (!looksLikeLeadFormKey(key)) return json({ ok: false, error: 'Unknown form' }, 401, origin);

  try {
    const db = supabaseAdmin();
    const { data: form } = await db
      .from('lead_forms')
      .select('id, account_id, brand_id, name, default_channel, default_lead_type, allowed_origins, active')
      .eq('key_hash', hashLeadFormKey(key))
      .maybeSingle();
    if (!form || !form.active) return json({ ok: false, error: 'Unknown form' }, 401, origin);
    if (!originAllowed(origin, (form.allowed_origins as string[]) ?? [])) {
      console.warn(`[api/leads/intake] origin not allowed for form ${form.id}: ${(origin ?? "").slice(0, 120)}`);
      return json({ ok: false, error: 'Origin not allowed' }, 403, origin);
    }

    const { data: brand } = await db
      .from('brands')
      .select('id, account_id, name, pipeline_id, owner_profile_id, default_country_code')
      .eq('id', form.brand_id)
      .eq('account_id', form.account_id)
      .maybeSingle();
    if (!brand) return json({ ok: false, error: 'Unknown form' }, 401, origin);

    const body = await readBody(request);
    const parsed = parseSubmission(body);
    if (parsed.spam) return json({ ok: true }, 200, origin);
    // Channel can also come in the URL (?channel=Quote), so one site can
    // post several forms with one key.
    const channel = url.searchParams.get('channel');
    if (channel && !parsed.lead_channel) parsed.lead_channel = channel.slice(0, 80);
    const type = url.searchParams.get('type');
    if (type && !parsed.lead_type) parsed.lead_type = type.slice(0, 80);

    const result = await ingestLead(db, form as LeadFormRow, brand as BrandRow, parsed);
    return json({ ok: true, lead_id: result.leadId, duplicate: result.duplicate }, 201, origin);
  } catch (err) {
    if (err instanceof IntakeError) return json({ ok: false, error: err.message }, err.status, origin);
    console.error('[api/leads/intake] failed:', err);
    return json({ ok: false, error: 'Could not save the lead' }, 500, origin);
  }
}
