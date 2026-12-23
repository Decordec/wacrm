// Validates lead form settings (name, defaults, allowed origins).
export interface LeadFormPatch {
  name?: string;
  default_channel?: string | null;
  default_lead_type?: string | null;
  allowed_origins?: string[];
  active?: boolean;
}

function str(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

export function normalizeOrigin(raw: string): string | null {
  // "null" is the origin sandboxed scripts send (e.g. a Shopify custom pixel).
  if (raw.trim().toLowerCase() === 'null') return 'null';
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function leadFormPatchFromBody(body: Record<string, unknown>): { patch: LeadFormPatch } | { error: string } {
  const patch: LeadFormPatch = {};
  if ('name' in body) {
    const n = str(body.name, 80);
    if (!n) return { error: 'Name is required' };
    patch.name = n;
  }
  if ('default_channel' in body) patch.default_channel = str(body.default_channel, 80);
  if ('default_lead_type' in body) patch.default_lead_type = str(body.default_lead_type, 80);
  if ('allowed_origins' in body) {
    const list = Array.isArray(body.allowed_origins)
      ? body.allowed_origins
      : typeof body.allowed_origins === 'string'
        ? body.allowed_origins.split(/[\s,]+/)
        : [];
    const out: string[] = [];
    for (const o of list) {
      if (typeof o !== 'string' || !o.trim()) continue;
      const n = normalizeOrigin(o);
      if (!n) return { error: `"${o}" is not a website address (e.g. https://www.decordec.com)` };
      if (!out.includes(n)) out.push(n);
    }
    patch.allowed_origins = out.slice(0, 10);
  }
  if ('active' in body) patch.active = body.active !== false;
  return { patch };
}
