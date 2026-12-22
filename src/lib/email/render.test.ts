import { describe, expect, it } from 'vitest';

import { mergeTags } from './merge-tags';
import { renderCampaignEmail, rewriteLinks, signUrl, verifyUrlSignature } from './render';

const data = { name: 'Priya Sharma', email: 'p@example.com', company: '<Acme>', brand: 'Saze Home', website: 'https://sazehome.com' };

describe('mergeTags', () => {
  it('fills tags, fallbacks and escapes HTML', () => {
    expect(mergeTags('Hi {{first_name}} from {{ company }}', data, {}, true)).toBe('Hi Priya from &lt;Acme&gt;');
    expect(mergeTags('Hi {{first_name|there}}', { ...data, name: '' }, {}, false)).toBe('Hi there');
    expect(mergeTags('{{unknown}}x', data, {}, true)).toBe('x');
  });
});

describe('renderCampaignEmail', () => {
  it('adds footer, unsubscribe, pixel and tracked links', () => {
    const out = renderCampaignEmail({
      subject: 'Hello {{first_name}}',
      preheader: 'New in',
      html: '<p>See <a href="https://sazehome.com/rugs?a=1&amp;b=2">rugs</a> or <a href="mailto:x@y.z">mail</a></p>',
      footer: 'Saze Home, Delhi',
      data,
      base: 'https://crm.example.com',
      token: 'tok_abcdefghijklmnop',
      track: true,
    });
    expect(out.subject).toBe('Hello Priya');
    expect(out.unsubscribeUrl).toBe('https://crm.example.com/api/email/u/tok_abcdefghijklmnop');
    expect(out.html).toContain('/api/email/o/tok_abcdefghijklmnop');
    expect(out.html).toContain('/api/email/c/tok_abcdefghijklmnop?u=');
    expect(out.html).toContain('mailto:x@y.z');
    expect(out.html).toContain('Saze Home, Delhi');
    expect(out.html).toContain('Unsubscribe');
    expect(out.text).toContain('Unsubscribe: https://crm.example.com/api/email/u/');
  });

  it('skips tracking for test sends', () => {
    const out = renderCampaignEmail({ subject: 's', html: '<a href="https://a.b/">x</a>', data, base: 'https://c', token: 't'.repeat(20), track: false });
    expect(out.html).not.toContain('/api/email/o/');
    expect(out.html).toContain('href="https://a.b/"');
  });
});

describe('link signing', () => {
  it('verifies only the signed url for that token', () => {
    const sig = signUrl('tok1', 'https://a.b/x');
    expect(verifyUrlSignature('tok1', 'https://a.b/x', sig)).toBe(true);
    expect(verifyUrlSignature('tok1', 'https://evil.example/', sig)).toBe(false);
    expect(verifyUrlSignature('tok2', 'https://a.b/x', sig)).toBe(false);
  });
  it('rewrites decoded urls', () => {
    const html = rewriteLinks('<a href="https://a.b/?x=1&amp;y=2">l</a>', (u) => `T(${u})`, '');
    expect(html).toBe('<a href="T(https://a.b/?x=1&amp;y=2)">l</a>');
  });
});
