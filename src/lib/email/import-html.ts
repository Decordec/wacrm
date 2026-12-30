/**
 * Helpers for importing a ready-made HTML email (an .html file, or a .zip
 * with the .html and its images) into an email template or campaign.
 *
 * Pure string functions so they can be unit-tested; the upload of images
 * lives in the component that calls these.
 */

/** Largest HTML we accept. Gmail clips messages over ~102 KB anyway. */
export const IMPORT_HTML_MAX_BYTES = 500 * 1024;

const IMAGE_EXT = /\.(png|jpe?g|gif|webp)$/i;

export function isImageName(name: string): boolean {
  return IMAGE_EXT.test(name);
}

export function imageMime(name: string): string {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'webp') return 'image/webp';
  return 'image/png';
}

/**
 * Remove what email clients strip anyway and what could run code in the
 * CRM's own previews: <script>, inline on* handlers, javascript: links,
 * <iframe>/<object>/<embed> and <base>.
 */
export function cleanImportedHtml(raw: string): string {
  let html = raw.replace(/^\uFEFF/, '');
  html = html.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '');
  html = html.replace(/<script\b[^>]*\/?>/gi, '');
  html = html.replace(/<(iframe|object|embed)\b[\s\S]*?<\/\1\s*>/gi, '');
  html = html.replace(/<(iframe|object|embed|base)\b[^>]*\/?>/gi, '');
  html = html.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  html = html.replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1=$2#$2');
  return html.trim();
}

/** The <title> of the document, if any, for naming the template. */
export function htmlTitle(html: string): string | null {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const t = m?.[1]?.replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, 200) : null;
}

function isLocalRef(ref: string): boolean {
  const r = ref.trim();
  if (!r || r.startsWith('#')) return false;
  return !/^(https?:|data:|cid:|mailto:|tel:|\/\/|\{\{)/i.test(r);
}

const REF_PATTERNS: RegExp[] = [
  /(\bsrc\s*=\s*)(["'])([^"']+)\2/gi,
  /(\bbackground\s*=\s*)(["'])([^"']+)\2/gi,
  /(url\(\s*)(["']?)([^"')]+)\2(\s*\))/gi,
];

/** Relative image paths (e.g. images/hero.png) used by the HTML. */
export function findLocalImageRefs(html: string): string[] {
  const out = new Set<string>();
  for (const re of REF_PATTERNS) {
    for (const m of html.matchAll(re)) {
      const ref = m[3];
      if (isLocalRef(ref) && isImageName(ref.split(/[?#]/)[0])) out.add(ref);
    }
  }
  return [...out];
}

/** Normalised key for matching a reference to an uploaded file. */
export function refKey(ref: string): string {
  const clean = ref.split(/[?#]/)[0].replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  let decoded = clean;
  try {
    decoded = decodeURIComponent(clean);
  } catch {
    /* keep as is */
  }
  return decoded.toLowerCase();
}

/**
 * Swap relative image paths for uploaded URLs. `urls` is keyed by the
 * file's path inside the zip (or its bare name); a reference matches on
 * its full relative path first, then on its file name.
 */
export function rewriteImageRefs(html: string, urls: Map<string, string>): string {
  const byName = new Map<string, string>();
  for (const [k, v] of urls) byName.set(k.split('/').pop() as string, v);
  const lookup = (ref: string) => {
    if (!isLocalRef(ref)) return null;
    const key = refKey(ref);
    return urls.get(key) ?? byName.get(key.split('/').pop() as string) ?? null;
  };
  let out = html;
  for (const re of REF_PATTERNS) {
    out = out.replace(re, (whole, pre: string, q: string, ref: string, post?: string) => {
      const url = lookup(ref);
      if (!url) return whole;
      return typeof post === 'string' ? `${pre}${q}${url}${q}${post}` : `${pre}${q}${url}${q}`;
    });
  }
  return out;
}

/** Wrap plain text pasted by mistake, or a body fragment, so it renders. */
export function ensureHtmlDocument(html: string): string {
  if (/<html[\s>]/i.test(html) || /<body[\s>]/i.test(html) || /<table[\s>]/i.test(html) || /<div[\s>]/i.test(html)) {
    return html;
  }
  const esc = html.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;white-space:pre-wrap">${esc}</div>`;
}
