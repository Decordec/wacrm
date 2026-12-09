/**
 * Click-to-chat links and the website chat button for a brand's
 * WhatsApp number. Pure helpers: no network, safe in the browser.
 */

/** Digits only, as wa.me wants them ("+91 95598 36329" → "919559836329"). */
export function waDigits(displayPhone: string | null | undefined): string {
  return (displayPhone ?? '').replace(/\D/g, '');
}

/** https://wa.me/<digits>?text=<prefill>, or null without a usable number. */
export function buildChatLink(displayPhone: string | null | undefined, prefill?: string): string | null {
  const digits = waDigits(displayPhone);
  if (digits.length < 8) return null;
  const text = (prefill ?? '').trim();
  return text ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : `https://wa.me/${digits}`;
}

export type WidgetPosition = 'right' | 'left';

export interface WidgetOptions {
  link: string;
  /** Button background, a #rrggbb colour. */
  color: string;
  position: WidgetPosition;
  /** Small text next to the icon; empty = icon only. */
  label: string;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * A self-contained floating button for any website: one <a> with
 * inline styles and an inline SVG, no script, no third-party request.
 */
export function buildWidgetSnippet(opts: WidgetOptions): string {
  const color = /^#[0-9a-f]{6}$/i.test(opts.color) ? opts.color : '#25D366';
  const side = opts.position === 'left' ? 'left' : 'right';
  const label = opts.label.trim().slice(0, 40);
  const icon =
    '<svg width="26" height="26" viewBox="0 0 32 32" fill="#fff" aria-hidden="true"><path d="M16 3C8.8 3 3 8.7 3 15.8c0 2.5.7 4.9 2 7L3 29l6.4-2c2 1.1 4.3 1.7 6.6 1.7 7.2 0 13-5.7 13-12.8S23.2 3 16 3zm0 23.4c-2.1 0-4.1-.6-5.9-1.7l-.4-.3-3.8 1.2 1.2-3.7-.3-.4a10.4 10.4 0 0 1-1.7-5.7C5.1 9.9 10 5.2 16 5.2s10.9 4.7 10.9 10.6S22 26.4 16 26.4zm6-7.9c-.3-.2-1.9-.9-2.2-1-.3-.1-.5-.2-.7.2l-1 1.2c-.2.2-.4.2-.7.1-.3-.2-1.4-.5-2.6-1.6-1-.9-1.6-1.9-1.8-2.2-.2-.3 0-.5.1-.7l.5-.6.3-.5v-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.2.2 2.1 3.2 5.1 4.5 2.5 1 3 .8 3.6.8.5-.1 1.8-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.2-.3-.3-.6-.4z"/></svg>';
  const style = [
    'position:fixed',
    `${side}:20px`,
    'bottom:20px',
    'z-index:2147483000',
    'display:flex',
    'align-items:center',
    'gap:8px',
    `background:${color}`,
    'color:#fff',
    'border-radius:999px',
    label ? 'padding:10px 16px 10px 12px' : 'padding:12px',
    'box-shadow:0 4px 14px rgba(0,0,0,.25)',
    'font:600 14px/1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif',
    'text-decoration:none',
  ].join(';');
  return (
    `<!-- WhatsApp chat button -->\n` +
    `<a href="${escapeHtml(opts.link)}" target="_blank" rel="noopener" aria-label="${escapeHtml(label || 'Chat on WhatsApp')}" style="${style}">` +
    icon +
    (label ? `<span>${escapeHtml(label)}</span>` : '') +
    `</a>`
  );
}
