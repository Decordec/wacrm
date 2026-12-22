// Merge tags for campaign emails. Pure: safe in the browser (previews) and on the server.

export interface MergeData {
  name?: string | null;
  email: string;
  company?: string | null;
  brand: string;
  website?: string | null;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function mergeTags(template: string, data: MergeData, extra: Record<string, string>, html: boolean): string {
  const first = (data.name ?? '').trim().split(/\s+/)[0] ?? '';
  const values: Record<string, string> = {
    name: data.name ?? '',
    first_name: first,
    email: data.email,
    company: data.company ?? '',
    brand: data.brand,
    website: data.website ?? '',
    ...extra,
  };
  return template.replace(/\{\{\s*([a-z_]+)(?:\s*\|\s*([^}]*))?\s*\}\}/gi, (_m, key: string, fallback?: string) => {
    const raw = values[key.toLowerCase()] || (fallback ?? '').trim();
    // URLs are inserted as-is (they're ours); everything else is escaped in HTML.
    if (!html || key.toLowerCase().endsWith('_url')) return raw;
    return escapeHtml(raw);
  });
}

