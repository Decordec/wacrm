import { describe, expect, it } from 'vitest';
import type { Broadcast } from '@/types';
import { broadcastsReportCsv, rate, summarizeBroadcasts } from './report';

const now = new Date('2026-12-09T00:00:00Z');
function b(partial: Partial<Broadcast>): Broadcast {
  return {
    id: 'x',
    user_id: 'u',
    name: 'Promo',
    template_name: 'promo',
    template_language: 'en',
    status: 'sent',
    total_recipients: 10,
    sent_count: 10,
    delivered_count: 8,
    read_count: 5,
    replied_count: 2,
    failed_count: 0,
    created_at: '2026-12-05T00:00:00Z',
    ...partial,
  };
}

describe('summarizeBroadcasts', () => {
  it('adds up broadcasts in the range and skips drafts', () => {
    const list = [
      b({}),
      b({ created_at: '2026-10-01T00:00:00Z' }),
      b({ status: 'draft' }),
    ];
    expect(summarizeBroadcasts(list, 7, now)).toMatchObject({ campaigns: 1, sent: 10, read: 5 });
    expect(summarizeBroadcasts(list, 0, now)).toMatchObject({ campaigns: 2, sent: 20, replied: 4 });
  });
});

describe('rate', () => {
  it('rounds to one decimal and guards zero', () => {
    expect(rate(1, 3)).toBe(33.3);
    expect(rate(1, 0)).toBe(0);
  });
});

describe('broadcastsReportCsv', () => {
  it('quotes every field and includes rates', () => {
    const csv = broadcastsReportCsv([b({ name: 'Say "hi"' })], 0, () => 'RMC', now);
    const [, row] = csv.split('\r\n');
    expect(row.startsWith('"Say ""hi""","RMC"')).toBe(true);
    expect(row.endsWith('"50","20"')).toBe(true);
  });
});
