import type { RetargetStatus, SegmentFilter } from '@/lib/broadcast-audience';

/**
 * A saved audience (migration 064). `filter` is applied live every time
 * the segment is used, so its contacts change as tags, fields and chat
 * activity change.
 */
export interface ContactSegment {
  id: string;
  account_id: string;
  user_id: string | null;
  /** Brand it belongs to; null = every brand. */
  whatsapp_config_id: string | null;
  name: string;
  filter: SegmentFilter;
  created_at: string;
  updated_at: string;
}

/**
 * Retargetable recipient statuses, in funnel order. A recipient's status
 * is the furthest step reached, so "delivered" means delivered but not
 * read, "read" means read but no reply.
 */
export const RETARGET_STATUSES: RetargetStatus[] = ['failed', 'sent', 'delivered', 'read', 'replied'];

export function isRetargetStatus(value: unknown): value is RetargetStatus {
  return typeof value === 'string' && (RETARGET_STATUSES as string[]).includes(value);
}

/** Drop empty parts so a saved filter stays minimal and comparable. */
export function cleanSegmentFilter(filter: SegmentFilter): SegmentFilter {
  const out: SegmentFilter = {};
  if (filter.tagIds?.length) out.tagIds = [...new Set(filter.tagIds)];
  if (filter.excludeTagIds?.length) out.excludeTagIds = [...new Set(filter.excludeTagIds)];
  if (filter.customField?.fieldId && filter.customField.value.trim()) {
    out.customField = { ...filter.customField, value: filter.customField.value.trim() };
  }
  if (filter.activeWithinDays && filter.activeWithinDays > 0) {
    out.activeWithinDays = Math.min(Math.floor(filter.activeWithinDays), 3650);
  }
  return out;
}

export function isEmptySegmentFilter(filter: SegmentFilter): boolean {
  return Object.keys(cleanSegmentFilter(filter)).length === 0;
}
