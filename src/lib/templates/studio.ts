import type { MessageTemplate, TemplateButton } from '@/types';
import { TEMPLATE_LIMITS } from '@/lib/whatsapp/template-validators';

/**
 * Template studio helpers: the starter library, duplicate naming,
 * list filtering and parsing an AI-drafted template. Pure functions so
 * they can be unit tested without React or a database.
 */

export interface TemplateDraft {
  name: string;
  category: MessageTemplate['category'];
  body_text: string;
  body_samples: string[];
  footer_text: string;
  buttons: TemplateButton[];
}

export interface StarterTemplate extends TemplateDraft {
  /** Stable id; also the i18n key under Settings.templates.starters. */
  key: string;
}

/**
 * Ready-made drafts a team can start from. The text is our own and
 * written for a home-decor / furnishing store; every starter is edited
 * before it is submitted, so it only has to be a good first draft.
 */
export const STARTER_TEMPLATES: readonly StarterTemplate[] = [
  {
    key: 'order_confirmation',
    name: 'order_confirmation',
    category: 'Utility',
    body_text:
      'Hi {{1}}, thank you for your order {{2}}. We have received it and will share tracking details as soon as it ships.',
    body_samples: ['Ayesha', '#1042'],
    footer_text: 'Reply to this message for help',
    buttons: [],
  },
  {
    key: 'shipping_update',
    name: 'shipping_update',
    category: 'Utility',
    body_text:
      'Good news {{1}}! Your order {{2}} is on its way. Expected delivery: {{3}}.',
    body_samples: ['Ayesha', '#1042', '12 Dec'],
    footer_text: '',
    buttons: [{ type: 'URL', text: 'Track order', url: 'https://example.com/track/{{1}}', example: 'https://example.com/track/1042' }],
  },
  {
    key: 'delivery_feedback',
    name: 'delivery_feedback',
    category: 'Marketing',
    body_text:
      'Hi {{1}}, we hope your new {{2}} looks great at home. How would you rate your experience with us?',
    body_samples: ['Ayesha', 'rug'],
    footer_text: '',
    buttons: [
      { type: 'QUICK_REPLY', text: 'Loved it' },
      { type: 'QUICK_REPLY', text: 'It was okay' },
      { type: 'QUICK_REPLY', text: 'Not happy' },
    ],
  },
  {
    key: 'abandoned_cart',
    name: 'cart_reminder',
    category: 'Marketing',
    body_text:
      'Hi {{1}}, you left {{2}} in your cart. It is still available, and we have saved it for you.',
    body_samples: ['Ayesha', 'the handwoven jute rug'],
    footer_text: 'Reply STOP to opt out',
    buttons: [{ type: 'URL', text: 'Complete order', url: 'https://example.com/cart' }],
  },
  {
    key: 'new_collection',
    name: 'new_collection_launch',
    category: 'Marketing',
    body_text:
      'Hi {{1}}, our new {{2}} collection has just arrived. Take a first look before it goes live for everyone.',
    body_samples: ['Ayesha', 'winter'],
    footer_text: 'Reply STOP to opt out',
    buttons: [
      { type: 'URL', text: 'View collection', url: 'https://example.com/new' },
      { type: 'QUICK_REPLY', text: 'Send me the catalogue' },
    ],
  },
  {
    key: 'festive_offer',
    name: 'festive_offer',
    category: 'Marketing',
    body_text:
      'Hi {{1}}, celebrate {{2}} with {{3}} off selected pieces. Use the code below at checkout. Offer ends {{4}}.',
    body_samples: ['Ayesha', 'Eid', '15%', '20 Dec'],
    footer_text: 'Reply STOP to opt out',
    buttons: [{ type: 'COPY_CODE', text: 'Copy code', example: 'FESTIVE15' }],
  },
  {
    key: 'back_in_stock',
    name: 'back_in_stock',
    category: 'Marketing',
    body_text:
      'Hi {{1}}, {{2}} is back in stock. Quantities are limited, so reply now if you would like us to reserve one.',
    body_samples: ['Ayesha', 'the Moroccan wool rug'],
    footer_text: 'Reply STOP to opt out',
    buttons: [{ type: 'QUICK_REPLY', text: 'Reserve one' }],
  },
  {
    key: 'appointment_reminder',
    name: 'visit_reminder',
    category: 'Utility',
    body_text:
      'Hi {{1}}, this is a reminder of your visit on {{2}} at {{3}}. Reply if you need to change the time.',
    body_samples: ['Ayesha', 'Friday 12 Dec', '4:00 PM'],
    footer_text: '',
    buttons: [
      { type: 'QUICK_REPLY', text: 'Confirm' },
      { type: 'QUICK_REPLY', text: 'Reschedule' },
    ],
  },
  {
    key: 'quote_followup',
    name: 'quote_follow_up',
    category: 'Marketing',
    body_text:
      'Hi {{1}}, just following up on the quote for {{2}}. Do you have any questions, or shall we go ahead?',
    body_samples: ['Ayesha', 'the custom curtains'],
    footer_text: '',
    buttons: [
      { type: 'QUICK_REPLY', text: 'Go ahead' },
      { type: 'QUICK_REPLY', text: 'I have a question' },
    ],
  },
  {
    key: 'payment_reminder',
    name: 'payment_reminder',
    category: 'Utility',
    body_text:
      'Hi {{1}}, a friendly reminder that {{2}} is due for order {{3}}. Reply here if you have already paid.',
    body_samples: ['Ayesha', 'PKR 12,500', '#1042'],
    footer_text: '',
    buttons: [],
  },
];

/** Turn any text into a valid Meta template name (a-z, 0-9, _). */
export function toTemplateName(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 480);
}

/**
 * A name for a copy that doesn't clash with `taken`: `x_copy`, then
 * `x_copy_2`, `x_copy_3`, … A name that is free already is kept when
 * `keepIfFree` is set (used when copying to another brand's WABA).
 */
export function copyName(
  name: string,
  taken: Iterable<string>,
  keepIfFree = false,
): string {
  const used = new Set(taken);
  const base = toTemplateName(name) || 'template';
  if (keepIfFree && !used.has(base)) return base;
  const stem = base.replace(/_copy(_\d+)?$/, '');
  let candidate = `${stem}_copy`;
  for (let n = 2; used.has(candidate); n++) candidate = `${stem}_copy_${n}`;
  return candidate;
}

/** Draft fields to prefill the editor when duplicating a template. */
export function draftFromTemplate(template: MessageTemplate): TemplateDraft {
  return {
    name: template.name,
    category: template.category,
    body_text: template.body_text,
    body_samples: template.sample_values?.body ?? [],
    footer_text: template.footer_text ?? '',
    buttons: template.buttons ?? [],
  };
}

export interface TemplateListFilter {
  search: string;
  status: string; // 'all' or a MessageTemplateStatus
  category: string; // 'all' or a category
  wabaId: string | null; // null = every brand
}

export function filterTemplates(
  templates: MessageTemplate[],
  filter: TemplateListFilter,
): MessageTemplate[] {
  const q = filter.search.trim().toLowerCase();
  return templates.filter((tpl) => {
    if (filter.status !== 'all' && (tpl.status || 'DRAFT') !== filter.status) return false;
    if (filter.category !== 'all' && tpl.category !== filter.category) return false;
    // Templates with no waba_id predate multi-number; show them everywhere.
    if (filter.wabaId && tpl.waba_id && tpl.waba_id !== filter.wabaId) return false;
    if (!q) return true;
    return (
      tpl.name.toLowerCase().includes(q) ||
      tpl.body_text.toLowerCase().includes(q)
    );
  });
}

const CATEGORIES: MessageTemplate['category'][] = ['Marketing', 'Utility'];

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

/**
 * Parse the model's JSON reply into a draft. Tolerates code fences and
 * surrounding prose, clamps lengths to Meta's limits, keeps only quick
 * reply / URL buttons with text, and renumbers nothing: the body's own
 * {{n}} placeholders decide how many samples are kept. Returns null
 * when no usable body came back.
 */
export function parseAiTemplateDraft(
  raw: string,
  fallbackCategory: MessageTemplate['category'] = 'Marketing',
): TemplateDraft | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!obj || typeof obj !== 'object') return null;

  const body = str(obj.body_text ?? obj.body, TEMPLATE_LIMITS.bodyMaxLength);
  if (!body) return null;

  const varCount = new Set(body.match(/\{\{\d+\}\}/g) ?? []).size;
  const rawSamples = Array.isArray(obj.body_samples ?? obj.samples)
    ? ((obj.body_samples ?? obj.samples) as unknown[])
    : [];
  const body_samples = Array.from({ length: varCount }, (_, i) =>
    str(rawSamples[i], 200),
  );

  const category = CATEGORIES.find(
    (c) => c.toLowerCase() === String(obj.category ?? '').toLowerCase(),
  ) ?? (fallbackCategory === 'Authentication' ? 'Marketing' : fallbackCategory);

  const buttons: TemplateButton[] = [];
  if (Array.isArray(obj.buttons)) {
    for (const b of obj.buttons as Record<string, unknown>[]) {
      if (!b || typeof b !== 'object') continue;
      const text = str(b.text, TEMPLATE_LIMITS.buttonTextMaxLength);
      if (!text) continue;
      const type = String(b.type ?? '').toUpperCase();
      if (type === 'URL') {
        const url = str(b.url, 2000);
        if (/^https:\/\//.test(url) && buttons.filter((x) => x.type === 'URL').length < TEMPLATE_LIMITS.maxUrlButtons) {
          buttons.push({ type: 'URL', text, url });
        }
      } else {
        buttons.push({ type: 'QUICK_REPLY', text });
      }
      if (buttons.length >= 3) break;
    }
  }

  return {
    name: toTemplateName(str(obj.name, 120)) || 'ai_draft',
    category,
    body_text: body,
    body_samples,
    footer_text: str(obj.footer_text ?? obj.footer, TEMPLATE_LIMITS.footerMaxLength),
    buttons,
  };
}

/** Replace {{n}} with the matching sample (or leave the placeholder). */
export function previewText(text: string, samples: string[]): string {
  return text.replace(/\{\{(\d+)\}\}/g, (m, n: string) => {
    const v = samples[Number(n) - 1];
    return v && v.trim() ? v : m;
  });
}
