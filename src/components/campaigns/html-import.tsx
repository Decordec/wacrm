'use client';

import { useRef, useState } from 'react';
import { unzipSync } from 'fflate';
import { toast } from 'sonner';
import { Loader2, Upload } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  IMPORT_HTML_MAX_BYTES,
  cleanImportedHtml,
  findLocalImageRefs,
  htmlTitle,
  imageMime,
  isImageName,
  refKey,
  rewriteImageRefs,
} from '@/lib/email/import-html';
import { MEDIA_MAX_BYTES_BY_KIND, uploadAccountMedia } from '@/lib/storage/upload-media';

export interface ImportedHtml {
  html: string;
  title: string | null;
  /** Image paths in the HTML that had no matching file. */
  missing: string[];
}

const decoder = new TextDecoder('utf-8');

/**
 * Reads an uploaded email design and hands back clean HTML. Accepts:
 *  - one .html / .htm file,
 *  - an .html file plus its image files (select them together),
 *  - a .zip with the .html and an images folder (what most email
 *    designers and tools such as Zoho, Mailchimp or Stripo export).
 * Local images are uploaded to the CRM's public media storage and their
 * paths swapped for the new links, so the email shows them everywhere.
 */
export async function readHtmlUpload(files: File[]): Promise<ImportedHtml> {
  let htmlText: string | null = null;
  const images: { key: string; file: File }[] = [];

  for (const f of files) {
    const name = f.name.toLowerCase();
    if (name.endsWith('.zip')) {
      const entries = unzipSync(new Uint8Array(await f.arrayBuffer()));
      const paths = Object.keys(entries).filter((p) => !p.startsWith('__MACOSX/') && !p.endsWith('/'));
      const htmlPath =
        paths.find((p) => /(^|\/)index\.html?$/i.test(p)) ?? paths.find((p) => /\.html?$/i.test(p));
      if (!htmlPath) throw new Error('No .html file found inside the zip.');
      htmlText = decoder.decode(entries[htmlPath]);
      const base = htmlPath.includes('/') ? htmlPath.slice(0, htmlPath.lastIndexOf('/') + 1) : '';
      for (const p of paths) {
        if (!isImageName(p)) continue;
        const rel = base && p.startsWith(base) ? p.slice(base.length) : p;
        const fileName = p.split('/').pop() as string;
        const bytes = entries[p];
        images.push({ key: refKey(rel), file: new File([bytes.slice().buffer as ArrayBuffer], fileName, { type: imageMime(fileName) }) });
      }
    } else if (/\.html?$/.test(name)) {
      htmlText = await f.text();
    } else if (isImageName(name)) {
      images.push({ key: refKey(f.name), file: f });
    }
  }

  if (htmlText == null) throw new Error('Choose an .html file or a .zip that contains one.');
  if (new Blob([htmlText]).size > IMPORT_HTML_MAX_BYTES) {
    throw new Error('This HTML is over 500 KB. Most inboxes cut emails above ~100 KB, so please slim it down.');
  }

  let html = cleanImportedHtml(htmlText);
  const refs = findLocalImageRefs(html);
  const wanted = new Set(refs.map((r) => refKey(r).split('/').pop() as string));
  const urls = new Map<string, string>();
  for (const img of images) {
    const fileName = img.key.split('/').pop() as string;
    if (!wanted.has(fileName)) continue;
    if (img.file.size > MEDIA_MAX_BYTES_BY_KIND.image) {
      throw new Error(`${img.file.name} is over 5 MB. Please compress it and try again.`);
    }
    const { publicUrl } = await uploadAccountMedia('chat-media', img.file);
    urls.set(img.key, publicUrl);
  }
  html = rewriteImageRefs(html, urls);
  const missing = findLocalImageRefs(html);
  return { html, title: htmlTitle(htmlText), missing };
}

export function HtmlImportButton({
  onImported,
  label = 'Upload HTML / ZIP',
  variant = 'outline',
  size = 'sm',
  className,
}: {
  onImported: (r: ImportedHtml) => void | Promise<void>;
  label?: string;
  variant?: 'outline' | 'default' | 'secondary' | 'ghost';
  size?: 'sm' | 'default';
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function handle(list: FileList | null) {
    const files = list ? Array.from(list) : [];
    if (ref.current) ref.current.value = '';
    if (!files.length) return;
    setBusy(true);
    try {
      const r = await readHtmlUpload(files);
      await onImported(r);
      if (r.missing.length) {
        toast.warning(
          `Imported, but ${r.missing.length} image${r.missing.length > 1 ? 's were' : ' was'} not found (${r.missing.slice(0, 3).join(', ')}). Upload a .zip with the images, or select the images together with the .html file.`,
          { duration: 10000 },
        );
      } else {
        toast.success('HTML imported');
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read the file');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input
        ref={ref}
        type="file"
        multiple
        accept=".html,.htm,.zip,image/png,image/jpeg,image/gif,image/webp"
        className="hidden"
        onChange={(e) => void handle(e.target.files)}
      />
      <Button type="button" variant={variant} size={size} className={className} disabled={busy} onClick={() => ref.current?.click()}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} {label}
      </Button>
    </>
  );
}
