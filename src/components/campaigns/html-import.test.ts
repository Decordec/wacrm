import { describe, expect, it, vi } from 'vitest';
import { zipSync, strToU8 } from 'fflate';

vi.mock('@/lib/storage/upload-media', () => ({
  MEDIA_MAX_BYTES_BY_KIND: { image: 5 * 1024 * 1024 },
  uploadAccountMedia: vi.fn(async (_b: string, f: File) => ({ publicUrl: `https://cdn.test/${f.name}`, path: f.name })),
}));

import { readHtmlUpload } from './html-import';

describe('readHtmlUpload', () => {
  it('reads a zip export and relinks its images', async () => {
    const zip = zipSync({
      'design/index.html': strToU8('<html><head><title>Winter Sale</title></head><body><img src="images/hero.png"><img src="images/gone.png"><script>x()</script></body></html>'),
      'design/images/hero.png': new Uint8Array([137, 80, 78, 71]),
      '__MACOSX/design/._index.html': strToU8('junk'),
    });
    const file = new File([zip.slice().buffer as ArrayBuffer], 'design.zip', { type: 'application/zip' });
    const r = await readHtmlUpload([file]);
    expect(r.title).toBe('Winter Sale');
    expect(r.html).toContain('src="https://cdn.test/hero.png"');
    expect(r.html).not.toContain('<script');
    expect(r.missing).toEqual(['images/gone.png']);
  });

  it('pairs a loose html file with selected images', async () => {
    const html = new File(['<img src="logo.jpg">'], 'mail.html', { type: 'text/html' });
    const img = new File([new Uint8Array([1, 2])], 'logo.jpg', { type: 'image/jpeg' });
    const r = await readHtmlUpload([html, img]);
    expect(r.html).toBe('<img src="https://cdn.test/logo.jpg">');
    expect(r.missing).toEqual([]);
  });

  it('rejects uploads without html', async () => {
    await expect(readHtmlUpload([new File(['x'], 'a.png')])).rejects.toThrow(/\.html/);
  });
});
