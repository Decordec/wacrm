// ============================================================
// Drag-free block editor for campaign emails (Zoho-style "drag and
// drop" templates, kept simple): an email is a list of blocks, rendered
// to table-free, inline-styled HTML that mail clients handle well.
//
// The block list is saved inside the HTML as a comment, so a template
// built here re-opens in the visual editor; hand-written HTML simply
// opens in the HTML tab. Pure: safe in the browser and on the server.
// ============================================================

import { escapeHtml } from './merge-tags';

export type EmailBlock =
  | { type: 'logo'; image: string; link: string; alt: string }
  | { type: 'heading'; text: string; align: 'left' | 'center' }
  | { type: 'text'; text: string; align: 'left' | 'center' }
  | { type: 'image'; src: string; link: string; alt: string }
  | { type: 'button'; label: string; url: string }
  | { type: 'products'; items: { image: string; title: string; price: string; url: string }[] }
  | { type: 'divider' }
  | { type: 'spacer'; size: number }
  | { type: 'signature'; text: string };

export type BlockType = EmailBlock['type'];

export interface EmailTheme {
  brand: string;
  color: string;
  logo: string | null;
  website: string | null;
  /** Background behind a light logo (e.g. Saze Home). */
  logoBg?: string | null;
}

export const BLOCK_LABELS: Record<BlockType, string> = {
  logo: 'Logo',
  heading: 'Heading',
  text: 'Text',
  image: 'Image',
  button: 'Button',
  products: 'Products (2 per row)',
  divider: 'Divider',
  spacer: 'Space',
  signature: 'Sign-off',
};

const MARK = 'wacrm-blocks:';

/** Only web, mail and phone links (or a merge tag like {{website}}); anything else becomes "#". */
export function safeUrl(url: string | null | undefined): string {
  const u = (url ?? '').trim();
  if (!u) return '#';
  if (/^\{\{\s*[a-z_]+\s*\}\}$/i.test(u)) return u;
  if (/^(https?:\/\/|mailto:|tel:)/i.test(u)) return escapeHtml(u);
  return '#';
}

function attr(s: string): string {
  return escapeHtml(s ?? '');
}

/** Text with line breaks and *bold*; everything else escaped. */
function richText(s: string): string {
  return escapeHtml(s ?? '')
    .replace(/\*([^*\n]+)\*/g, '<strong>$1</strong>')
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export function defaultBlock(type: BlockType, theme: EmailTheme): EmailBlock {
  const site = theme.website ?? '';
  switch (type) {
    case 'logo':
      return { type, image: theme.logo ?? '', link: site, alt: theme.brand };
    case 'heading':
      return { type, text: 'A new heading', align: 'center' };
    case 'text':
      return { type, text: 'Hi {{first_name|there}},\n\nWrite your message here.', align: 'left' };
    case 'image':
      return { type, src: '', link: site, alt: '' };
    case 'button':
      return { type, label: 'Explore the collection', url: site };
    case 'products':
      return {
        type,
        items: [
          { image: '', title: 'Product name', price: '', url: site },
          { image: '', title: 'Product name', price: '', url: site },
        ],
      };
    case 'divider':
      return { type };
    case 'spacer':
      return { type, size: 24 };
    case 'signature':
      return { type, text: `Warm regards,\nTeam ${theme.brand}` };
  }
}

function renderBlock(b: EmailBlock, theme: EmailTheme): string {
  switch (b.type) {
    case 'logo': {
      const inner = b.image
        ? `<img src="${safeUrl(b.image)}" alt="${attr(b.alt || theme.brand)}" style="max-height:56px;max-width:220px;border:0;${
            theme.logoBg && b.image === theme.logo ? `background:${attr(theme.logoBg)};padding:8px 14px;border-radius:6px;` : ''
          }">`
        : `<span style="font:600 22px/1.2 Georgia,serif;color:#2b2b2b;letter-spacing:.04em">${attr(theme.brand)}</span>`;
      return `<div style="padding:24px 24px 16px;text-align:center;border-bottom:1px solid #eee"><a href="${safeUrl(b.link)}" style="text-decoration:none">${inner}</a></div>`;
    }
    case 'heading':
      return `<h1 style="margin:24px 24px 8px;font:600 26px/1.3 Georgia,'Times New Roman',serif;color:#1f1f1f;text-align:${b.align === 'left' ? 'left' : 'center'}">${attr(b.text)}</h1>`;
    case 'text':
      return `<div style="padding:8px 24px;text-align:${b.align === 'center' ? 'center' : 'left'}">${richText(b.text)}</div>`;
    case 'image': {
      if (!b.src) return '';
      const img = `<img src="${safeUrl(b.src)}" alt="${attr(b.alt)}" style="display:block;width:100%;max-width:600px;height:auto;border:0">`;
      return `<div style="padding:8px 0">${b.link ? `<a href="${safeUrl(b.link)}">${img}</a>` : img}</div>`;
    }
    case 'button':
      return `<p style="text-align:center;margin:24px 0"><a href="${safeUrl(b.url)}" style="background:${attr(theme.color)};color:#fff;padding:12px 26px;border-radius:6px;text-decoration:none;font-family:Arial,sans-serif;font-size:15px;display:inline-block">${attr(b.label)}</a></p>`;
    case 'products': {
      const cell = (p: { image: string; title: string; price: string; url: string }) =>
        `<div style="display:inline-block;vertical-align:top;width:48%;max-width:270px;margin:0 1% 16px;text-align:center">` +
        (p.image ? `<a href="${safeUrl(p.url)}"><img src="${safeUrl(p.image)}" alt="${attr(p.title)}" style="width:100%;height:auto;border:0;border-radius:4px"></a>` : '') +
        `<div style="font:600 15px/1.4 Georgia,serif;margin-top:8px"><a href="${safeUrl(p.url)}" style="color:#1f1f1f;text-decoration:none">${attr(p.title)}</a></div>` +
        (p.price ? `<div style="font:14px Arial,sans-serif;color:${attr(theme.color)};margin-top:2px">${attr(p.price)}</div>` : '') +
        `</div>`;
      return `<div style="padding:8px 14px;text-align:center;font-size:0">${b.items.slice(0, 8).map(cell).join('')}</div>`;
    }
    case 'divider':
      return `<div style="padding:8px 24px"><div style="border-top:1px solid #e5e5e5"></div></div>`;
    case 'spacer':
      return `<div style="height:${Math.min(Math.max(Number(b.size) || 0, 4), 120)}px;line-height:1px">&nbsp;</div>`;
    case 'signature':
      return `<div style="padding:8px 24px 24px">${richText(b.text)}</div>`;
  }
}

function encodeBlocks(blocks: EmailBlock[]): string {
  const json = JSON.stringify(blocks);
  // Base64 of UTF-8 so the comment can't be closed early by the content.
  const b64 =
    typeof Buffer !== 'undefined'
      ? Buffer.from(json, 'utf8').toString('base64')
      : btoa(Array.from(new TextEncoder().encode(json), (c) => String.fromCharCode(c)).join(''));
  return `<!--${MARK}${b64}-->`;
}

export function renderBlocks(blocks: EmailBlock[], theme: EmailTheme): string {
  return `${encodeBlocks(blocks)}\n<div style="max-width:600px;margin:0 auto;font:16px/1.6 Georgia,'Times New Roman',serif;color:#2b2b2b;background:#fff">\n${blocks
    .map((b) => renderBlock(b, theme))
    .filter(Boolean)
    .join('\n')}\n</div>`;
}

/** The block list saved in a template's HTML, or null for hand-written HTML. */
export function parseBlocks(html: string): EmailBlock[] | null {
  const m = html.match(/<!--wacrm-blocks:([A-Za-z0-9+/=]+)-->/);
  if (!m) return null;
  try {
    const json =
      typeof Buffer !== 'undefined'
        ? Buffer.from(m[1], 'base64').toString('utf8')
        : new TextDecoder().decode(Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0)));
    const v = JSON.parse(json);
    return Array.isArray(v) ? (v as EmailBlock[]) : null;
  } catch {
    return null;
  }
}

// ---- starter layouts ---------------------------------------------------------

export interface StarterLayout {
  key: string;
  name: string;
  description: string;
  subject: (brand: string) => string;
  blocks: (theme: EmailTheme) => EmailBlock[];
}

export const STARTER_LAYOUTS: StarterLayout[] = [
  {
    key: 'welcome',
    name: 'Welcome',
    description: 'Thank a new lead and introduce the brand.',
    subject: (b) => `Welcome to ${b}`,
    blocks: (t) => [
      defaultBlock('logo', t),
      { type: 'heading', text: `Welcome to ${t.brand}`, align: 'center' },
      {
        type: 'text',
        text: `Hi {{first_name|there}},\n\nThank you for getting in touch with ${t.brand}. Here is what we make and how we can help with your next project.`,
        align: 'left',
      },
      { type: 'button', label: 'See our collections', url: t.website ?? '' },
      defaultBlock('signature', t),
    ],
  },
  {
    key: 'launch',
    name: 'New collection',
    description: 'Big image, short story, products and a button.',
    subject: (b) => `New from ${b}: the latest collection`,
    blocks: (t) => [
      defaultBlock('logo', t),
      { type: 'image', src: '', link: t.website ?? '', alt: 'New collection' },
      { type: 'heading', text: 'Just arrived', align: 'center' },
      { type: 'text', text: 'Hi {{first_name|there}},\n\nOur newest designs are here. A first look at the pieces we love most:', align: 'center' },
      defaultBlock('products', t),
      { type: 'button', label: 'Shop the collection', url: t.website ?? '' },
      defaultBlock('signature', t),
    ],
  },
  {
    key: 'offer',
    name: 'Offer / discount',
    description: 'Headline offer, code, deadline, button.',
    subject: (b) => `A special offer from ${b}`,
    blocks: (t) => [
      defaultBlock('logo', t),
      { type: 'heading', text: 'FLAT 15% OFF', align: 'center' },
      { type: 'text', text: 'Hi {{first_name|there}},\n\nUse code *WELCOME15* at checkout. Valid until the end of the month.', align: 'center' },
      { type: 'button', label: 'Claim the offer', url: t.website ?? '' },
      { type: 'divider' },
      { type: 'text', text: 'Terms apply. One use per customer.', align: 'center' },
    ],
  },
  {
    key: 'newsletter',
    name: 'Newsletter',
    description: 'Several short stories with images.',
    subject: (b) => `${b} news`,
    blocks: (t) => [
      defaultBlock('logo', t),
      { type: 'heading', text: 'This month', align: 'left' },
      { type: 'text', text: 'Hi {{first_name|there}},\n\nA short round-up of what is new.', align: 'left' },
      { type: 'image', src: '', link: t.website ?? '', alt: '' },
      { type: 'text', text: '*Story one*\nA few lines about it.', align: 'left' },
      { type: 'divider' },
      { type: 'image', src: '', link: t.website ?? '', alt: '' },
      { type: 'text', text: '*Story two*\nA few lines about it.', align: 'left' },
      { type: 'button', label: 'Read more', url: t.website ?? '' },
      defaultBlock('signature', t),
    ],
  },
  {
    key: 'event',
    name: 'Trade show invite',
    description: 'Invite buyers to a fair or showroom visit.',
    subject: (b) => `Meet ${b} at the show`,
    blocks: (t) => [
      defaultBlock('logo', t),
      { type: 'heading', text: 'Visit us at the fair', align: 'center' },
      { type: 'text', text: '*Hall / Stand:* —\n*Dates:* —\n*City:* —', align: 'center' },
      { type: 'text', text: 'Hi {{first_name|there}},\n\nWe would love to show you our new range in person. Reply to book a time.', align: 'left' },
      { type: 'button', label: 'Book a meeting', url: t.website ?? '' },
      defaultBlock('signature', t),
    ],
  },
  {
    key: 'plain',
    name: 'Plain letter',
    description: 'Looks like a personal email. Good for B2B follow-ups.',
    subject: (b) => `Following up from ${b}`,
    blocks: (t) => [
      { type: 'text', text: 'Hi {{first_name|there}},\n\nWrite your message here.', align: 'left' },
      defaultBlock('signature', t),
    ],
  },
];

export const MERGE_TAGS: { tag: string; label: string }[] = [
  { tag: '{{first_name|there}}', label: 'First name' },
  { tag: '{{name}}', label: 'Full name' },
  { tag: '{{company}}', label: 'Company' },
  { tag: '{{email}}', label: 'Email' },
  { tag: '{{brand}}', label: 'Brand' },
  { tag: '{{website}}', label: 'Website' },
];
