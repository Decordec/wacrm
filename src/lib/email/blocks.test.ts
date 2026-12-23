import { describe, expect, it } from 'vitest';

import { parseBlocks, renderBlocks, safeUrl, STARTER_LAYOUTS, type EmailBlock } from './blocks';

const theme = { brand: 'Saze Home', color: '#0E2A18', logo: null, website: 'https://sazehome.com' };

describe('email blocks', () => {
  it('round-trips the block list through the HTML', () => {
    const blocks: EmailBlock[] = [
      { type: 'heading', text: 'Hello — नमस्ते', align: 'center' },
      { type: 'button', label: 'Go', url: 'https://sazehome.com' },
    ];
    expect(parseBlocks(renderBlocks(blocks, theme))).toEqual(blocks);
  });
  it('escapes text so a template cannot inject markup', () => {
    const html = renderBlocks([{ type: 'text', text: '<script>alert(1)</script> *bold*', align: 'left' }], theme);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('<strong>bold</strong>');
  });
  it('only allows web, mail, phone links and merge tags', () => {
    expect(safeUrl('javascript:alert(1)')).toBe('#');
    expect(safeUrl('data:text/html,x')).toBe('#');
    expect(safeUrl('https://a.com/?q="x"')).toBe('https://a.com/?q=&quot;x&quot;');
    expect(safeUrl('{{website}}')).toBe('{{website}}');
    expect(safeUrl('mailto:info@sazehome.com')).toBe('mailto:info@sazehome.com');
  });
  it('keeps merge tags in text', () => {
    expect(renderBlocks([{ type: 'text', text: 'Hi {{first_name|there}}', align: 'left' }], theme)).toContain('{{first_name|there}}');
  });
  it('renders every starter layout', () => {
    for (const l of STARTER_LAYOUTS) {
      const html = renderBlocks(l.blocks(theme), theme);
      expect(parseBlocks(html)?.length).toBeGreaterThan(0);
      expect(l.subject('Saze Home')).toContain('Saze Home');
    }
  });
  it('returns null for hand-written HTML', () => {
    expect(parseBlocks('<p>hi</p>')).toBeNull();
  });
});
