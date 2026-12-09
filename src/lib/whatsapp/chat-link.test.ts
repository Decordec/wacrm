import { describe, expect, it } from 'vitest';
import { buildChatLink, buildWidgetSnippet, waDigits } from './chat-link';

describe('chat links', () => {
  it('keeps digits only', () => {
    expect(waDigits('+91 95598-36329')).toBe('919559836329');
  });
  it('builds wa.me links with an encoded prefill', () => {
    expect(buildChatLink('+91 95598 36329')).toBe('https://wa.me/919559836329');
    expect(buildChatLink('+91 95598 36329', ' Hi! I want a rug & cushion ')).toBe(
      'https://wa.me/919559836329?text=Hi!%20I%20want%20a%20rug%20%26%20cushion',
    );
  });
  it('refuses a missing number', () => {
    expect(buildChatLink(null)).toBeNull();
    expect(buildChatLink('123')).toBeNull();
  });
});

describe('buildWidgetSnippet', () => {
  it('escapes the label and link and falls back to a safe colour', () => {
    const html = buildWidgetSnippet({
      link: 'https://wa.me/91?text=a"b',
      color: 'red;background:url(x)',
      position: 'left',
      label: '<b>Chat</b>',
    });
    expect(html).toContain('href="https://wa.me/91?text=a&quot;b"');
    expect(html).toContain('&lt;b&gt;Chat&lt;/b&gt;');
    expect(html).toContain('background:#25D366');
    expect(html).toContain('left:20px');
    expect(html).not.toContain('<script');
  });
});
