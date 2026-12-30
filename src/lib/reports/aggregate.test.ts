import { describe, expect, it } from 'vitest';
import { countBy, countByMonth, formatMoney, periodStart, summariseDeals, toCsv } from './aggregate';

describe('countBy', () => {
  it('counts, labels blanks and sorts', () => {
    const r = countBy([{ k: 'a' }, { k: 'b' }, { k: 'a' }, { k: '' }], (x) => x.k);
    expect(r.map((x) => [x.key, x.count])).toEqual([['a', 2], ['b', 1], ['Not set', 1]]);
    expect(r[0].share).toBe(0.5);
  });
});

describe('countByMonth', () => {
  it('fills empty months', () => {
    const r = countByMonth([{ d: '2026-10-03' }, { d: '2026-12-01' }, { d: '2026-12-20' }], (x) => x.d);
    expect(r.map((x) => [x.key, x.count])).toEqual([['2026-10', 1], ['2026-11', 0], ['2026-12', 2]]);
  });
  it('crosses a year', () => {
    expect(countByMonth([{ d: '2026-12-01' }, { d: '2027-01-01' }], (x) => x.d).map((x) => x.key)).toEqual(['2026-12', '2027-01']);
  });
});

describe('periodStart', () => {
  it('works for each period', () => {
    const now = new Date('2026-12-30T00:00:00Z');
    expect(periodStart('all', now)).toBeNull();
    expect(periodStart('year', now)).toBe('2026-01-01T00:00:00.000Z');
    expect(periodStart('30d', now)).toBe('2026-11-30T00:00:00.000Z');
  });
});

describe('summariseDeals', () => {
  it('splits open, won and lost in the period', () => {
    const s = summariseDeals(
      [
        { status: 'open', value: 100, currency: 'INR', created_at: '2026-12-01' },
        { status: 'won', value: 500, currency: 'INR', created_at: '2026-10-01', closed_at: '2026-12-10' },
        { status: 'won', value: 900, currency: 'USD', created_at: '2026-01-01', closed_at: '2026-02-01' },
        { status: 'lost', value: 50, created_at: '2026-12-02', closed_at: '2026-12-05' },
      ],
      '2026-11-30',
    );
    expect(s.open).toBe(1);
    expect(s.won).toBe(1);
    expect(s.wonValue).toEqual({ INR: 500 });
    expect(s.lost).toBe(1);
    expect(s.winRate).toBe(0.5);
    expect(s.created).toBe(2);
  });
});

describe('formatMoney and csv', () => {
  it('formats and guards formulas', () => {
    expect(formatMoney({})).toBe('0');
    expect(formatMoney({ INR: 1500 })).toContain('1,500');
    expect(toCsv(['a', 'b'], [['=1+1', 'x,y']])).toBe("a,b\n'=1+1,\"x,y\"");
  });
});
