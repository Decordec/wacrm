// ============================================================
// Campaign rendering: merge tags, brand footer with an unsubscribe
// link, open pixel and click tracking.
//
// Merge tags: {{name}} {{first_name}} {{email}} {{company}} {{brand}}
// {{website}} {{unsubscribe_url}}. Unknown tags render empty.
// Click links are signed so the redirect endpoint can't be used to
// send people to arbitrary sites.
// ============================================================

import { createHmac, timingSafeEqual } from 'node:crypto';

import { escapeHtml, mergeTags, type MergeData } from './merge-tags';

export type { MergeData };

export function appBaseUrl(fallbackOrigin?: string): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, '');
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercel) return `https://${vercel.replace(/\/$/, '')}`;
  return (fallbackOrigin ?? 'http://localhost:3000').replace(/\/$/, '');
}

function signingKey(): Buffer {
  const base = process.env.ENCRYPTION_KEY ?? process.env.AUTOMATION_CRON_SECRET ?? 'wacrm-email';
  return createHmac('sha256', base).update('email-click-v1').digest();
}

export function signUrl(token: string, url: string): string {
  return createHmac('sha256', signingKey()).update(`${token}\n${url}`).digest('base64url').slice(0, 22);
}

export function verifyUrlSignature(token: string, url: string, sig: string): boolean {
  const want = Buffer.from(signUrl(token, url));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

export function trackingUrls(base: string, token: string) {
  return {
    open: `${base}/api/email/o/${token}`,
    unsubscribe: `${base}/api/email/u/${token}`,
    click: (url: string) => `${base}/api/email/c/${token}?u=${encodeURIComponent(url)}&s=${signUrl(token, url)}`,
  };
}

/** Rewrite http(s) links for click tracking; leaves mailto:, tel:, anchors and the unsubscribe link alone. */
export function rewriteLinks(html: string, wrap: (url: string) => string, skip: string): string {
  return html.replace(/(<a\b[^>]*?\bhref\s*=\s*)(["'])(https?:\/\/[^"']+)\2/gi, (m, pre: string, q: string, url: string) => {
    const decoded = url.replace(/&amp;/g, '&');
    if (decoded === skip) return m;
    return `${pre}${q}${wrap(decoded).replace(/&/g, '&amp;')}${q}`;
  });
}

export function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<(br|\/p|\/div|\/h[1-6]|\/li|\/tr)\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface RenderInput {
  subject: string;
  preheader?: string | null;
  html: string;
  footer?: string | null;
  data: MergeData;
  base: string;
  token: string;
  /** Test sends skip tracking. */
  track: boolean;
}

export function renderCampaignEmail(input: RenderInput): { subject: string; html: string; text: string; unsubscribeUrl: string } {
  const urls = trackingUrls(input.base, input.token);
  const extra = { unsubscribe_url: urls.unsubscribe };
  let body = mergeTags(input.html, input.data, extra, true);

  const footerText = input.footer ? mergeTags(input.footer, input.data, extra, true).replace(/\n/g, '<br>') : '';
  const hasUnsub = /\{\{\s*unsubscribe_url/i.test(input.html) || body.includes(urls.unsubscribe);
  const footer = `<div style="margin-top:32px;padding-top:16px;border-top:1px solid #e5e5e5;font:12px/1.5 Arial,sans-serif;color:#888;text-align:center">${footerText}${
    hasUnsub ? '' : `${footerText ? '<br>' : ''}You received this email from ${escapeHtml(input.data.brand)}. <a href="${urls.unsubscribe}" style="color:#888">Unsubscribe</a>`
  }</div>`;

  const pre = input.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(mergeTags(input.preheader, input.data, extra, false))}</div>`
    : '';

  if (input.track) body = rewriteLinks(body, urls.click, urls.unsubscribe);
  const pixel = input.track ? `<img src="${urls.open}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">` : '';

  const html = /<\/body>/i.test(body)
    ? body
        .replace(/<body\b[^>]*>/i, (m) => `${m}${pre}`)
        .replace(/<\/body>/i, `${footer}${pixel}</body>`)
    : `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#ffffff">${pre}${body}${footer}${pixel}</body></html>`;

  return {
    subject: mergeTags(input.subject, input.data, extra, false),
    html,
    text: htmlToText(`${body}<br>${footerText}<br>Unsubscribe: ${urls.unsubscribe}`),
    unsubscribeUrl: urls.unsubscribe,
  };
}
