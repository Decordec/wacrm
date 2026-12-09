import { describe, expect, it } from 'vitest';
import type { MessageTemplate } from '@/types';
import { TEMPLATE_LIMITS, extractVariableIndices } from '@/lib/whatsapp/template-validators';
import {
  STARTER_TEMPLATES,
  copyName,
  filterTemplates,
  parseAiTemplateDraft,
  previewText,
  toTemplateName,
} from './studio';

const tpl = (p: Partial<MessageTemplate>): MessageTemplate => ({
  id: p.name ?? 'x',
  user_id: 'u',
  name: 'x',
  category: 'Marketing',
  body_text: '',
  created_at: '',
  ...p,
});

describe('starter library', () => {
  it('every starter is a valid template draft', () => {
    const keys = new Set<string>();
    for (const s of STARTER_TEMPLATES) {
      expect(keys.has(s.key)).toBe(false);
      keys.add(s.key);
      expect(TEMPLATE_LIMITS.nameRegex.test(s.name)).toBe(true);
      expect(s.body_text.length).toBeLessThanOrEqual(TEMPLATE_LIMITS.bodyMaxLength);
      expect(s.footer_text.length).toBeLessThanOrEqual(TEMPLATE_LIMITS.footerMaxLength);
      expect(s.body_samples).toHaveLength(extractVariableIndices(s.body_text).length);
      for (const b of s.buttons) {
        expect(b.text.length).toBeLessThanOrEqual(TEMPLATE_LIMITS.buttonTextMaxLength);
      }
    }
  });
});

describe('toTemplateName / copyName', () => {
  it('normalizes to Meta names', () => {
    expect(toTemplateName('  Eid Sale – 20% Off! ')).toBe('eid_sale_20_off');
    expect(toTemplateName('Café')).toBe('cafe');
  });
  it('picks the next free copy name', () => {
    expect(copyName('promo', ['promo'])).toBe('promo_copy');
    expect(copyName('promo', ['promo', 'promo_copy'])).toBe('promo_copy_2');
    expect(copyName('promo_copy', ['promo_copy', 'promo_copy_2'])).toBe('promo_copy_3');
  });
  it('keeps the name when free and asked to', () => {
    expect(copyName('promo', [], true)).toBe('promo');
    expect(copyName('promo', ['promo'], true)).toBe('promo_copy');
  });
});

describe('filterTemplates', () => {
  const list = [
    tpl({ name: 'a', status: 'APPROVED', waba_id: 'w1', body_text: 'Hello rugs' }),
    tpl({ name: 'b', status: 'REJECTED', waba_id: 'w2', category: 'Utility' }),
    tpl({ name: 'c', waba_id: null }),
  ];
  const all = { search: '', status: 'all', category: 'all', wabaId: null };
  it('filters by brand, keeping legacy rows', () => {
    expect(filterTemplates(list, { ...all, wabaId: 'w1' }).map((t) => t.name)).toEqual(['a', 'c']);
  });
  it('filters by status (missing = DRAFT), category and search', () => {
    expect(filterTemplates(list, { ...all, status: 'DRAFT' }).map((t) => t.name)).toEqual(['c']);
    expect(filterTemplates(list, { ...all, category: 'Utility' }).map((t) => t.name)).toEqual(['b']);
    expect(filterTemplates(list, { ...all, search: 'RUGS' }).map((t) => t.name)).toEqual(['a']);
  });
});

describe('parseAiTemplateDraft', () => {
  it('parses fenced JSON and clamps it', () => {
    const raw = 'Here you go:\n```json\n' + JSON.stringify({
      name: 'Winter Sale',
      category: 'marketing',
      body_text: 'Hi {{1}}, {{2}} off today.',
      body_samples: ['Sara', '20%', 'extra'],
      footer_text: 'x'.repeat(100),
      buttons: [
        { type: 'URL', text: 'Shop', url: 'https://shop.example' },
        { type: 'URL', text: 'Bad', url: 'javascript:alert(1)' },
        { type: 'QUICK_REPLY', text: 'Stop' },
        { type: 'QUICK_REPLY', text: '' },
      ],
    }) + '\n```';
    const d = parseAiTemplateDraft(raw)!;
    expect(d.name).toBe('winter_sale');
    expect(d.category).toBe('Marketing');
    expect(d.body_samples).toEqual(['Sara', '20%']);
    expect(d.footer_text).toHaveLength(TEMPLATE_LIMITS.footerMaxLength);
    expect(d.buttons).toEqual([
      { type: 'URL', text: 'Shop', url: 'https://shop.example' },
      { type: 'QUICK_REPLY', text: 'Stop' },
    ]);
  });
  it('returns null without a body', () => {
    expect(parseAiTemplateDraft('no json')).toBeNull();
    expect(parseAiTemplateDraft('{"name":"x"}')).toBeNull();
  });
  it('never returns Authentication', () => {
    expect(parseAiTemplateDraft('{"body_text":"Hi","category":"Authentication"}', 'Authentication')!.category).toBe('Marketing');
  });
});

describe('previewText', () => {
  it('fills samples and leaves gaps visible', () => {
    expect(previewText('Hi {{1}}, order {{2}}', ['Sara', ''])).toBe('Hi Sara, order {{2}}');
  });
});
