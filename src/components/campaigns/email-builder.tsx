'use client';

// Visual editor for campaign emails: add, edit, reorder and remove
// blocks; the HTML is generated (see lib/email/blocks.ts).

import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { brandForLabel } from '@/lib/brand-assets';
import {
  BLOCK_LABELS,
  defaultBlock,
  MERGE_TAGS,
  type BlockType,
  type EmailBlock,
  type EmailTheme,
} from '@/lib/email/blocks';

export function themeFor(brand: { name: string; website: string | null } | undefined): EmailTheme {
  const id = brandForLabel(brand?.name);
  return {
    brand: brand?.name ?? '',
    color: id?.color ?? '#9B7746',
    logo: id?.logo ?? null,
    website: brand?.website ?? null,
    logoBg: id?.chipBg ?? null,
  };
}

const ADDABLE: BlockType[] = ['heading', 'text', 'image', 'button', 'products', 'divider', 'spacer', 'signature', 'logo'];

const smallSelect =
  'h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function EmailBuilder({
  blocks,
  theme,
  onChange,
}: {
  blocks: EmailBlock[];
  theme: EmailTheme;
  onChange: (next: EmailBlock[]) => void;
}) {
  const update = (i: number, b: EmailBlock) => onChange(blocks.map((x, j) => (j === i ? b : x)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= blocks.length) return;
    const next = [...blocks];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const remove = (i: number) => onChange(blocks.filter((_, j) => j !== i));
  const add = (t: BlockType) => onChange([...blocks, defaultBlock(t, theme)]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        Personalise with:
        {MERGE_TAGS.map((m) => (
          <button
            key={m.tag}
            type="button"
            className="rounded border px-1.5 py-0.5 font-mono hover:bg-muted"
            title={`Copy ${m.tag}`}
            onClick={() => void navigator.clipboard?.writeText(m.tag)}
          >
            {m.label}
          </button>
        ))}
        <span>(click to copy, then paste into a text block). Use *stars* for bold.</span>
      </div>

      {blocks.map((b, i) => (
        <div key={i} className="space-y-2 rounded-md border p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{BLOCK_LABELS[b.type]}</span>
            <div className="flex gap-0.5">
              <Button size="icon" variant="ghost" className="size-7" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">
                <ArrowUp className="size-3.5" />
              </Button>
              <Button size="icon" variant="ghost" className="size-7" onClick={() => move(i, 1)} disabled={i === blocks.length - 1} aria-label="Move down">
                <ArrowDown className="size-3.5" />
              </Button>
              <Button size="icon" variant="ghost" className="size-7" onClick={() => remove(i)} aria-label="Remove block">
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          </div>
          <BlockFields block={b} onChange={(nb) => update(i, nb)} />
        </div>
      ))}

      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-1 text-xs text-muted-foreground">Add:</span>
        {ADDABLE.map((t) => (
          <Button key={t} size="sm" variant="outline" className="h-7 text-xs" onClick={() => add(t)}>
            <Plus className="size-3" /> {BLOCK_LABELS[t]}
          </Button>
        ))}
      </div>
    </div>
  );
}

function F({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-[11px] text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function BlockFields({ block: b, onChange }: { block: EmailBlock; onChange: (b: EmailBlock) => void }) {
  switch (b.type) {
    case 'logo':
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          <F label="Logo image URL (blank = brand name)">
            <Input className="h-8 text-xs" value={b.image} onChange={(e) => onChange({ ...b, image: e.target.value })} />
          </F>
          <F label="Link">
            <Input className="h-8 text-xs" value={b.link} onChange={(e) => onChange({ ...b, link: e.target.value })} />
          </F>
        </div>
      );
    case 'heading':
    case 'text':
      return (
        <div className="space-y-2">
          {b.type === 'heading' ? (
            <Input value={b.text} onChange={(e) => onChange({ ...b, text: e.target.value })} />
          ) : (
            <Textarea rows={4} value={b.text} onChange={(e) => onChange({ ...b, text: e.target.value })} />
          )}
          <select className={smallSelect} value={b.align} onChange={(e) => onChange({ ...b, align: e.target.value as 'left' | 'center' })}>
            <option value="left">Left</option>
            <option value="center">Centre</option>
          </select>
        </div>
      );
    case 'image':
      return (
        <div className="grid gap-2 sm:grid-cols-3">
          <F label="Image URL (https://…)">
            <Input className="h-8 text-xs" value={b.src} onChange={(e) => onChange({ ...b, src: e.target.value })} />
          </F>
          <F label="Link when clicked">
            <Input className="h-8 text-xs" value={b.link} onChange={(e) => onChange({ ...b, link: e.target.value })} />
          </F>
          <F label="Description (alt text)">
            <Input className="h-8 text-xs" value={b.alt} onChange={(e) => onChange({ ...b, alt: e.target.value })} />
          </F>
        </div>
      );
    case 'button':
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          <F label="Button text">
            <Input className="h-8 text-xs" value={b.label} onChange={(e) => onChange({ ...b, label: e.target.value })} />
          </F>
          <F label="Link">
            <Input className="h-8 text-xs" value={b.url} onChange={(e) => onChange({ ...b, url: e.target.value })} />
          </F>
        </div>
      );
    case 'products':
      return (
        <div className="space-y-2">
          {b.items.map((p, i) => {
            const set = (k: keyof typeof p, v: string) =>
              onChange({ ...b, items: b.items.map((x, j) => (j === i ? { ...x, [k]: v } : x)) });
            return (
              <div key={i} className="grid gap-2 rounded bg-muted/40 p-2 sm:grid-cols-4">
                <Input className="h-8 text-xs" placeholder="Image URL" value={p.image} onChange={(e) => set('image', e.target.value)} />
                <Input className="h-8 text-xs" placeholder="Title" value={p.title} onChange={(e) => set('title', e.target.value)} />
                <Input className="h-8 text-xs" placeholder="Price (optional)" value={p.price} onChange={(e) => set('price', e.target.value)} />
                <div className="flex gap-1">
                  <Input className="h-8 text-xs" placeholder="Link" value={p.url} onChange={(e) => set('url', e.target.value)} />
                  <Button size="icon" variant="ghost" className="size-8 shrink-0" onClick={() => onChange({ ...b, items: b.items.filter((_, j) => j !== i) })} aria-label="Remove product">
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
          {b.items.length < 8 ? (
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => onChange({ ...b, items: [...b.items, { image: '', title: 'Product name', price: '', url: '' }] })}>
              <Plus className="size-3" /> Product
            </Button>
          ) : null}
        </div>
      );
    case 'spacer':
      return (
        <F label="Height (px)">
          <Input className="h-8 w-24 text-xs" type="number" min={4} max={120} value={b.size} onChange={(e) => onChange({ ...b, size: Number(e.target.value) })} />
        </F>
      );
    case 'signature':
      return <Textarea rows={2} value={b.text} onChange={(e) => onChange({ ...b, text: e.target.value })} />;
    case 'divider':
      return null;
  }
}
