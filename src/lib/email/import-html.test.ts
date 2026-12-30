import { describe, expect, it } from 'vitest';
import {
  cleanImportedHtml,
  ensureHtmlDocument,
  findLocalImageRefs,
  htmlTitle,
  rewriteImageRefs,
} from './import-html';

describe('cleanImportedHtml', () => {
  it('strips scripts, handlers, iframes and javascript links', () => {
    const out = cleanImportedHtml(
      '<p onclick="x()">Hi</p><script>alert(1)</script><iframe src="https://x"></iframe><a href="javascript:evil()">a</a><img src="a.png" onerror=alert(1)>',
    );
    expect(out).not.toMatch(/script|onclick|onerror|iframe|javascript:/i);
    expect(out).toContain('<p>Hi</p>');
    expect(out).toContain('href="#"');
  });
});

describe('htmlTitle', () => {
  it('reads the title', () => {
    expect(htmlTitle('<html><head><title> New  Rugs </title></head></html>')).toBe('New Rugs');
    expect(htmlTitle('<p>x</p>')).toBeNull();
  });
});

describe('image refs', () => {
  const html =
    '<img src="images/hero.png"><img src="https://cdn.x/y.png"><td background="./bg.jpg" style="background:url(\'images/bg2.webp\')"><img src="{{logo}}">';

  it('finds only local image paths', () => {
    expect(findLocalImageRefs(html).sort()).toEqual(['./bg.jpg', 'images/bg2.webp', 'images/hero.png']);
  });

  it('rewrites by path and by file name', () => {
    const urls = new Map([
      ['images/hero.png', 'https://s/hero.png'],
      ['bg.jpg', 'https://s/bg.jpg'],
      ['assets/bg2.webp', 'https://s/bg2.webp'],
    ]);
    const out = rewriteImageRefs(html, urls);
    expect(out).toContain('src="https://s/hero.png"');
    expect(out).toContain('background="https://s/bg.jpg"');
    expect(out).toContain("url('https://s/bg2.webp')");
    expect(out).toContain('src="https://cdn.x/y.png"');
    expect(out).toContain('src="{{logo}}"');
  });
});

describe('ensureHtmlDocument', () => {
  it('wraps plain text and keeps html', () => {
    expect(ensureHtmlDocument('Hello <you>')).toContain('Hello &lt;you&gt;');
    expect(ensureHtmlDocument('<table><tr><td>x</td></tr></table>')).toBe('<table><tr><td>x</td></tr></table>');
  });
});
