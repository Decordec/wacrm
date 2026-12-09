'use client';

// Saved segments (migration 064): named, reusable audience filters —
// tags, excluded tags, a custom field condition and recent chat
// activity. Evaluated live each time they're used (broadcast audience,
// counts here), so membership follows the contacts' current data.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Layers, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { ALL_BRANDS, inBrand, useBrand } from '@/hooks/use-brand';
import { countAudience, type SegmentFilter } from '@/lib/broadcast-audience';
import {
  cleanSegmentFilter,
  isEmptySegmentFilter,
  type ContactSegment,
} from '@/lib/segments';
import type { CustomField, Tag } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface Draft {
  id?: string;
  name: string;
  filter: SegmentFilter;
}

export function SegmentsManager({
  open,
  onOpenChange,
  tags,
  initialTagIds,
  canEdit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tags: Tag[];
  /** Pre-fill a new segment with the contacts page's current tag filter. */
  initialTagIds?: string[];
  canEdit: boolean;
}) {
  const t = useTranslations('Segments');
  const supabase = useMemo(() => createClient(), []);
  const { user, accountId } = useAuth();
  const { brandId, brand, multiBrand, labelFor } = useBrand();

  const [segments, setSegments] = useState<ContactSegment[]>([]);
  const [counts, setCounts] = useState<Record<string, number | null>>({});
  const [loading, setLoading] = useState(false);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [fields, setFields] = useState<CustomField[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftCount, setDraftCount] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const brandConfigId = brandId !== ALL_BRANDS ? brandId : null;

  const countFor = useCallback(
    async (filter: SegmentFilter, segBrand: string | null) => {
      try {
        return await countAudience(supabase, {
          type: 'segment',
          segment: filter,
          brandConfigId: segBrand,
        });
      } catch {
        return null;
      }
    },
    [supabase],
  );

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.from('contact_segments').select('*').order('name');
    setLoading(false);
    if (error) {
      setNeedsMigration(true);
      return;
    }
    const rows = (data as ContactSegment[]) ?? [];
    setSegments(rows);
    // Live counts, one per visible segment.
    for (const seg of rows) {
      void countFor(seg.filter, seg.whatsapp_config_id).then((n) =>
        setCounts((c) => ({ ...c, [seg.id]: n })),
      );
    }
  }, [supabase, countFor]);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    void (async () => {
      const { data } = await supabase.from('custom_fields').select('*').order('field_name');
      setFields((data as CustomField[]) ?? []);
    })();
  }, [open, load, supabase]);

  // Live count while editing (debounced).
  useEffect(() => {
    if (!draft) return;
    const filter = cleanSegmentFilter(draft.filter);
    const handle = setTimeout(() => {
      void countFor(filter, brandConfigId).then(setDraftCount);
    }, 400);
    return () => clearTimeout(handle);
  }, [draft, countFor, brandConfigId]);

  const visible = segments.filter((s) => inBrand(s.whatsapp_config_id, brandId));
  const brandTags = tags.filter((tag) => inBrand(tag.whatsapp_config_id, brandId));

  function startNew() {
    setDraftCount(null);
    setDraft({ name: '', filter: { tagIds: initialTagIds?.length ? [...initialTagIds] : [] } });
  }

  async function save() {
    if (!draft || !user || !accountId) return;
    const name = draft.name.trim();
    if (!name) {
      toast.error(t('nameRequired'));
      return;
    }
    const filter = cleanSegmentFilter(draft.filter);
    if (isEmptySegmentFilter(filter)) {
      toast.error(t('filterRequired'));
      return;
    }
    setSaving(true);
    const { error } = draft.id
      ? await supabase
          .from('contact_segments')
          .update({ name, filter, updated_at: new Date().toISOString() })
          .eq('id', draft.id)
      : await supabase.from('contact_segments').insert({
          account_id: accountId,
          user_id: user.id,
          name,
          filter,
          whatsapp_config_id: brandConfigId,
        });
    setSaving(false);
    if (error) {
      toast.error(t('saveFailed'));
      return;
    }
    toast.success(t('saved'));
    setDraft(null);
    void load();
  }

  async function remove(seg: ContactSegment) {
    if (!window.confirm(t('deleteConfirm', { name: seg.name }))) return;
    const { error } = await supabase.from('contact_segments').delete().eq('id', seg.id);
    if (error) {
      toast.error(t('deleteFailed'));
      return;
    }
    void load();
  }

  function toggleTag(key: 'tagIds' | 'excludeTagIds', id: string) {
    if (!draft) return;
    const list = draft.filter[key] ?? [];
    setDraft({
      ...draft,
      filter: {
        ...draft.filter,
        [key]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id],
      },
    });
  }

  const tagName = (id: string) => tags.find((tag) => tag.id === id)?.name ?? '?';
  const describe = (f: SegmentFilter) => {
    const parts: string[] = [];
    if (f.tagIds?.length) parts.push(t('descTags', { tags: f.tagIds.map(tagName).join(', ') }));
    if (f.excludeTagIds?.length)
      parts.push(t('descExclude', { tags: f.excludeTagIds.map(tagName).join(', ') }));
    if (f.customField?.fieldId) {
      const field = fields.find((x) => x.id === f.customField!.fieldId)?.field_name ?? '?';
      parts.push(`${field} ${t(`op.${f.customField.operator}`)} "${f.customField.value}"`);
    }
    if (f.activeWithinDays) parts.push(t('descActive', { days: f.activeWithinDays }));
    return parts.join(' · ');
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) setDraft(null); onOpenChange(o); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Layers className="size-4 text-primary" />
            {draft ? (draft.id ? t('editTitle') : t('newTitle')) : t('title')}
          </DialogTitle>
        </DialogHeader>

        {needsMigration ? (
          <p className="text-sm text-muted-foreground">{t('migrationNeeded')}</p>
        ) : draft ? (
          <div className="max-h-[65vh] space-y-4 overflow-y-auto">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">{t('name')}</Label>
              <Input
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder={t('namePlaceholder')}
                maxLength={80}
              />
              {multiBrand && !draft.id && (
                <p className="text-xs text-muted-foreground">
                  {brand ? t('forBrand', { brand: brand.label }) : t('forAllBrands')}
                </p>
              )}
            </div>

            {(['tagIds', 'excludeTagIds'] as const).map((key) => (
              <div key={key} className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  {key === 'tagIds' ? t('withTags') : t('withoutTags')}
                </Label>
                {brandTags.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{t('noTags')}</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {brandTags.map((tag) => {
                      const on = draft.filter[key]?.includes(tag.id);
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() => toggleTag(key, tag.id)}
                          className="rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
                          style={
                            on
                              ? { backgroundColor: tag.color + '25', color: tag.color, borderColor: tag.color }
                              : undefined
                          }
                        >
                          {tag.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}

            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">{t('fieldCondition')}</Label>
              <div className="flex flex-wrap gap-2">
                <select
                  value={draft.filter.customField?.fieldId ?? ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      filter: {
                        ...draft.filter,
                        customField: e.target.value
                          ? {
                              fieldId: e.target.value,
                              operator: draft.filter.customField?.operator ?? 'is',
                              value: draft.filter.customField?.value ?? '',
                            }
                          : null,
                      },
                    })
                  }
                  className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                  aria-label={t('fieldCondition')}
                >
                  <option value="">{t('noField')}</option>
                  {fields.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.field_name}
                    </option>
                  ))}
                </select>
                {draft.filter.customField?.fieldId && (
                  <>
                    <select
                      value={draft.filter.customField.operator}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          filter: {
                            ...draft.filter,
                            customField: {
                              ...draft.filter.customField!,
                              operator: e.target.value as 'is' | 'is_not' | 'contains',
                            },
                          },
                        })
                      }
                      className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                      aria-label={t('operator')}
                    >
                      {(['is', 'is_not', 'contains'] as const).map((op) => (
                        <option key={op} value={op}>
                          {t(`op.${op}`)}
                        </option>
                      ))}
                    </select>
                    <Input
                      value={draft.filter.customField.value}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          filter: {
                            ...draft.filter,
                            customField: { ...draft.filter.customField!, value: e.target.value },
                          },
                        })
                      }
                      placeholder={t('value')}
                      className="h-9 w-44"
                    />
                  </>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">{t('activeWithin')}</Label>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={0}
                  max={3650}
                  value={draft.filter.activeWithinDays ?? ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      filter: {
                        ...draft.filter,
                        activeWithinDays: e.target.value ? Number(e.target.value) : null,
                      },
                    })
                  }
                  className="h-9 w-24"
                  aria-label={t('activeWithin')}
                />
                <span className="text-xs text-muted-foreground">{t('days')}</span>
              </div>
            </div>

            <p className="text-sm text-foreground">
              {draftCount === null ? t('counting') : t('matches', { count: draftCount })}
            </p>
          </div>
        ) : loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : visible.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
            {t('empty')}
          </p>
        ) : (
          <ul className="max-h-[60vh] space-y-2 overflow-y-auto">
            {visible.map((seg) => (
              <li key={seg.id} className="flex items-start gap-3 rounded-lg border border-border p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">
                    {seg.name}
                    {multiBrand && seg.whatsapp_config_id && brandId === ALL_BRANDS && (
                      <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">
                        · {labelFor(seg.whatsapp_config_id)}
                      </span>
                    )}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{describe(seg.filter)}</p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {counts[seg.id] == null ? '…' : t('contactsCount', { count: counts[seg.id]! })}
                </span>
                {canEdit && (
                  <div className="flex shrink-0 gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => {
                        setDraftCount(null);
                        setDraft({ id: seg.id, name: seg.name, filter: seg.filter });
                      }}
                      aria-label={t('edit')}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => remove(seg)}
                      aria-label={t('delete')}
                      className="text-red-400 hover:bg-red-500/10"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {!needsMigration && (
          <DialogFooter>
            {draft ? (
              <>
                <Button variant="ghost" onClick={() => setDraft(null)} disabled={saving}>
                  {t('cancel')}
                </Button>
                <Button onClick={save} disabled={saving}>
                  {saving && <Loader2 className="size-4 animate-spin" />}
                  {t('save')}
                </Button>
              </>
            ) : (
              canEdit && (
                <Button onClick={startNew}>
                  <Plus className="size-4" />
                  {t('new')}
                </Button>
              )
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
