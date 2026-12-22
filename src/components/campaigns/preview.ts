// Browser-side preview of a campaign email with sample merge data.
import { mergeTags } from '@/lib/email/merge-tags';
import type { CampaignStatus } from '@/lib/leads/types';

export function previewHtml(html: string, brand: string): string {
  const body = mergeTags(
    html,
    { name: 'Priya Sharma', email: 'priya@example.com', company: 'Sample Interiors', brand, website: '' },
    { unsubscribe_url: '#' },
    true,
  );
  const footer = `<div style="margin-top:32px;padding-top:16px;border-top:1px solid #e5e5e5;font:12px/1.5 Arial,sans-serif;color:#888;text-align:center">You received this email from ${brand}. <a href="#" style="color:#888">Unsubscribe</a></div>`;
  return /<\/body>/i.test(body)
    ? body.replace(/<\/body>/i, `${footer}</body>`)
    : `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:12px;background:#fff">${body}${footer}</body></html>`;
}

export const STATUS_LABEL: Record<CampaignStatus, { label: string; cls: string }> = {
  draft: { label: 'Draft', cls: 'bg-muted text-muted-foreground' },
  scheduled: { label: 'Scheduled', cls: 'bg-sky-500/10 text-sky-700 dark:text-sky-400' },
  sending: { label: 'Sending', cls: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  sent: { label: 'Sent', cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' },
  paused: { label: 'Paused', cls: 'bg-orange-500/10 text-orange-700 dark:text-orange-400' },
  cancelled: { label: 'Cancelled', cls: 'bg-muted text-muted-foreground' },
  failed: { label: 'Failed', cls: 'bg-destructive/10 text-destructive' },
};
