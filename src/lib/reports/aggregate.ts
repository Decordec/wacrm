// Pure helpers behind the Reports page, kept here so they can be tested.

export type Period = '30d' | '90d' | 'year' | 'all';

export const PERIODS: { value: Period; label: string }[] = [
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: 'year', label: 'This year' },
  { value: 'all', label: 'All time' },
];

/** Start of the period as an ISO string, or null for all time. */
export function periodStart(p: Period, now = new Date()): string | null {
  if (p === 'all') return null;
  if (p === 'year') return new Date(Date.UTC(now.getUTCFullYear(), 0, 1)).toISOString();
  const days = p === '30d' ? 30 : 90;
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

export function inPeriod(iso: string | null | undefined, start: string | null): boolean {
  if (!start) return true;
  return !!iso && iso >= start;
}

export interface CountRow {
  key: string;
  count: number;
  share: number;
}

/** Count rows by a key, biggest first. Empty keys become `emptyLabel`. */
export function countBy<T>(rows: T[], keyOf: (r: T) => string | null | undefined, emptyLabel = 'Not set'): CountRow[] {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = (keyOf(r) ?? '').toString().trim() || emptyLabel;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  const total = rows.length || 1;
  return [...m.entries()]
    .map(([key, count]) => ({ key, count, share: count / total }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/** Count rows per calendar month (YYYY-MM), oldest first, gaps filled. */
export function countByMonth<T>(rows: T[], dateOf: (r: T) => string | null | undefined): CountRow[] {
  const m = new Map<string, number>();
  for (const r of rows) {
    const d = dateOf(r);
    if (!d) continue;
    const k = d.slice(0, 7);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  const keys = [...m.keys()].sort();
  if (!keys.length) return [];
  const out: CountRow[] = [];
  let [y, mo] = keys[0].split('-').map(Number);
  const last = keys[keys.length - 1];
  const total = rows.length || 1;
  for (let guard = 0; guard < 600; guard++) {
    const k = `${y}-${String(mo).padStart(2, '0')}`;
    out.push({ key: k, count: m.get(k) ?? 0, share: (m.get(k) ?? 0) / total });
    if (k === last) break;
    mo += 1;
    if (mo > 12) {
      mo = 1;
      y += 1;
    }
  }
  return out;
}

export interface DealLite {
  status?: string | null;
  value?: number | null;
  currency?: string | null;
  created_at: string;
  closed_at?: string | null;
  updated_at?: string | null;
}

export interface MoneyByCurrency {
  [currency: string]: number;
}

export interface DealSummary {
  open: number;
  openValue: MoneyByCurrency;
  won: number;
  wonValue: MoneyByCurrency;
  lost: number;
  /** Won ÷ (won + lost) for deals closed in the period; null when none closed. */
  winRate: number | null;
  created: number;
}

function add(m: MoneyByCurrency, cur: string | null | undefined, v: number | null | undefined) {
  const k = (cur || 'INR').toUpperCase();
  m[k] = (m[k] ?? 0) + (Number(v) || 0);
}

export function summariseDeals(deals: DealLite[], start: string | null): DealSummary {
  const s: DealSummary = { open: 0, openValue: {}, won: 0, wonValue: {}, lost: 0, winRate: null, created: 0 };
  for (const d of deals) {
    const status = d.status ?? 'open';
    const closed = d.closed_at ?? d.updated_at ?? d.created_at;
    if (inPeriod(d.created_at, start)) s.created += 1;
    if (status === 'open') {
      s.open += 1;
      add(s.openValue, d.currency, d.value);
    } else if (status === 'won' && inPeriod(closed, start)) {
      s.won += 1;
      add(s.wonValue, d.currency, d.value);
    } else if (status === 'lost' && inPeriod(closed, start)) {
      s.lost += 1;
    }
  }
  s.winRate = s.won + s.lost ? s.won / (s.won + s.lost) : null;
  return s;
}

export function formatMoney(m: MoneyByCurrency): string {
  const parts = Object.entries(m).filter(([, v]) => v);
  if (!parts.length) return '0';
  return parts
    .map(([cur, v]) => {
      try {
        return new Intl.NumberFormat('en-IN', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(v);
      } catch {
        return `${cur} ${Math.round(v).toLocaleString('en-IN')}`;
      }
    })
    .join(' + ');
}

export function pct(n: number | null): string {
  return n == null ? '—' : `${Math.round(n * 100)}%`;
}

export function toCsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\n');
}
