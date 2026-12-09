import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

import {
  countAudience,
  resolveAudienceContacts,
  type AudienceConfig,
} from './broadcast-audience';
import type { Contact } from '@/types';

const MAX_ROWS = 1000;
const MAX_IN_CLAUSE_CHARS = 8000;

type Row = Record<string, unknown>;

interface Request {
  table: string;
  inValues: number;
  head: boolean;
}

function cappedPostgrest(tables: Record<string, Row[]>) {
  const requests: Request[] = [];

  const db = {
    from(table: string) {
      const filters: ((row: Row) => boolean)[] = [];
      let orderBy: string | null = null;
      let window: [number, number] | null = null;
      let head = false;
      let count = false;
      let inChars = 0;
      let inValues = 0;

      const builder = {
        select(_cols: string, opts?: { count?: string; head?: boolean }) {
          head = Boolean(opts?.head);
          count = opts?.count === 'exact';
          return builder;
        },
        eq(col: string, value: unknown) {
          filters.push((row) => row[col] === value);
          return builder;
        },
        gte(col: string, value: unknown) {
          filters.push((row) => String(row[col] ?? '') >= String(value));
          return builder;
        },
        neq(col: string, value: unknown) {
          filters.push((row) => row[col] !== value);
          return builder;
        },
        ilike(col: string, pattern: string) {
          const needle = pattern.replace(/%/g, '').toLowerCase();
          filters.push((row) =>
            String(row[col] ?? '').toLowerCase().includes(needle),
          );
          return builder;
        },
        in(col: string, values: readonly unknown[]) {
          inValues += values.length;
          inChars += values.reduce<number>(
            (sum, v) => sum + encodeURIComponent(String(v)).length + 1,
            0,
          );
          const allowed = new Set(values);
          filters.push((row) => allowed.has(row[col]));
          return builder;
        },
        order(col: string) {
          orderBy = col;
          return builder;
        },
        range(from: number, to: number) {
          window = [from, to];
          return builder;
        },
        then<R>(resolve: (result: unknown) => R) {
          requests.push({ table, inValues, head });
          if (inChars > MAX_IN_CLAUSE_CHARS) {
            return Promise.resolve(
              resolve({ data: null, count: null, error: { message: 'URI Too Long' } }),
            );
          }
          let rows = (tables[table] ?? []).filter((row) =>
            filters.every((f) => f(row)),
          );
          const total = rows.length;
          if (head) {
            return Promise.resolve(
              resolve({ data: null, count: count ? total : null, error: null }),
            );
          }
          if (orderBy) {
            const key = orderBy;
            rows = [...rows].sort((a, b) =>
              String(a[key]).localeCompare(String(b[key])),
            );
          }
          const [from, to] = window ?? [0, Number.MAX_SAFE_INTEGER];
          const page = rows.slice(from, Math.min(to + 1, from + MAX_ROWS));
          return Promise.resolve(
            resolve({ data: page, count: count ? total : null, error: null }),
          );
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;

  return { db, requests };
}

function uuid(prefix: string, i: number) {
  return `${prefix}${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`;
}

function contacts(n: number): Row[] {
  return Array.from({ length: n }, (_, i) => ({
    id: uuid('c', i),
    phone: `+1555${String(i).padStart(7, '0')}`,
  }));
}

function tagRows(contactRows: Row[], tagId: string, prefix: string): Row[] {
  return contactRows.map((c, i) => ({
    id: uuid(prefix, i),
    contact_id: c.id,
    tag_id: tagId,
  }));
}

const noCsv = async (): Promise<Contact[]> => [];

describe('resolveAudienceContacts', () => {
  it('returns every contact for "all" beyond the 1000-row cap', async () => {
    const { db } = cappedPostgrest({ contacts: contacts(2812) });
    const result = await resolveAudienceContacts(db, { type: 'all' }, noCsv);
    expect(result).toHaveLength(2812);
    expect(new Set(result.map((c) => c.id)).size).toBe(2812);
  });

  it('resolves a tag audience with more than 1000 tag rows', async () => {
    const all = contacts(3000);
    const tagged = all.slice(0, 2812);
    const { db, requests } = cappedPostgrest({
      contacts: all,
      contact_tags: tagRows(tagged, 'tag-big', 't'),
    });

    const result = await resolveAudienceContacts(
      db,
      { type: 'tags', tagIds: ['tag-big'] },
      noCsv,
    );

    expect(result).toHaveLength(2812);
    expect(new Set(result.map((c) => c.id))).toEqual(
      new Set(tagged.map((c) => c.id)),
    );
    for (const r of requests) expect(r.inValues).toBeLessThanOrEqual(100);
  });

  it('resolves a few hundred tagged contacts without an oversized IN clause', async () => {
    const all = contacts(780);
    const { db } = cappedPostgrest({
      contacts: all,
      contact_tags: tagRows(all, 'tag-780', 't'),
    });

    const result = await resolveAudienceContacts(
      db,
      { type: 'tags', tagIds: ['tag-780'] },
      noCsv,
    );

    expect(result).toHaveLength(780);
  });

  it('de-duplicates contacts carrying several selected tags', async () => {
    const all = contacts(1500);
    const { db } = cappedPostgrest({
      contacts: all,
      contact_tags: [
        ...tagRows(all, 'tag-a', 'a'),
        ...tagRows(all.slice(0, 900), 'tag-b', 'b'),
      ],
    });

    const result = await resolveAudienceContacts(
      db,
      { type: 'tags', tagIds: ['tag-a', 'tag-b'] },
      noCsv,
    );

    expect(result).toHaveLength(1500);
  });

  it('applies an exclude list larger than 1000 contacts', async () => {
    const all = contacts(2600);
    const optedOut = all.slice(0, 1700);
    const { db } = cappedPostgrest({
      contacts: all,
      contact_tags: tagRows(optedOut, 'tag-optout', 'x'),
    });

    const result = await resolveAudienceContacts(
      db,
      { type: 'all', excludeTagIds: ['tag-optout'] },
      noCsv,
    );

    const optedOutIds = new Set(optedOut.map((c) => c.id));
    expect(result).toHaveLength(900);
    expect(result.some((c) => optedOutIds.has(c.id))).toBe(false);
  });

  it('subtracts a large exclude list from a large tag audience', async () => {
    const all = contacts(2500);
    const { db } = cappedPostgrest({
      contacts: all,
      contact_tags: [
        ...tagRows(all, 'tag-customers', 'k'),
        ...tagRows(all.slice(1000, 2200), 'tag-optout', 'x'),
      ],
    });

    const result = await resolveAudienceContacts(
      db,
      { type: 'tags', tagIds: ['tag-customers'], excludeTagIds: ['tag-optout'] },
      noCsv,
    );

    expect(result).toHaveLength(1300);
    const excluded = new Set(all.slice(1000, 2200).map((c) => c.id));
    expect(result.some((c) => excluded.has(c.id))).toBe(false);
  });

  it('resolves a custom-field audience beyond the cap', async () => {
    const all = contacts(1800);
    const { db } = cappedPostgrest({
      contacts: all,
      contact_custom_values: all.map((c, i) => ({
        id: uuid('v', i),
        contact_id: c.id,
        custom_field_id: 'field-city',
        value: i % 3 === 0 ? 'Vilnius' : 'Kaunas',
      })),
    });

    const result = await resolveAudienceContacts(
      db,
      {
        type: 'custom_field',
        customField: { fieldId: 'field-city', operator: 'is', value: 'Kaunas' },
      },
      noCsv,
    );

    expect(result).toHaveLength(1200);
  });

  it('applies excludes to CSV-resolved contacts', async () => {
    const all = contacts(3);
    const { db } = cappedPostgrest({
      contacts: all,
      contact_tags: tagRows(all.slice(0, 1), 'tag-optout', 'x'),
    });

    const result = await resolveAudienceContacts(
      db,
      {
        type: 'csv',
        csvContacts: [{ phone: '+1' }],
        excludeTagIds: ['tag-optout'],
      },
      async () => all as unknown as Contact[],
    );

    expect(result.map((c) => c.id)).toEqual([all[1].id, all[2].id]);
  });

  it('returns nothing for an empty tag selection', async () => {
    const { db, requests } = cappedPostgrest({ contacts: contacts(5) });
    expect(
      await resolveAudienceContacts(db, { type: 'tags', tagIds: [] }, noCsv),
    ).toEqual([]);
    expect(requests).toHaveLength(0);
  });

  it('surfaces a query failure instead of resolving an empty audience', async () => {
    const db = {
      from: () => {
        const b: Record<string, unknown> = {};
        for (const m of ['select', 'in', 'order', 'range', 'eq']) b[m] = () => b;
        b.then = (resolve: (r: unknown) => unknown) =>
          Promise.resolve(resolve({ data: null, error: { message: 'denied' } }));
        return b;
      },
    } as unknown as SupabaseClient;

    await expect(
      resolveAudienceContacts(db, { type: 'tags', tagIds: ['t'] }, noCsv),
    ).rejects.toThrow('Failed to fetch contact tags: denied');
  });
});

describe('countAudience', () => {
  it('counts "all" with a head request', async () => {
    const { db, requests } = cappedPostgrest({ contacts: contacts(2812) });
    expect(await countAudience(db, { type: 'all' })).toBe(2812);
    expect(requests).toEqual([{ table: 'contacts', inValues: 0, head: true }]);
  });

  it('subtracts a large exclude list from "all"', async () => {
    const all = contacts(2600);
    const { db } = cappedPostgrest({
      contacts: all,
      contact_tags: tagRows(all.slice(0, 1700), 'tag-optout', 'x'),
    });
    expect(
      await countAudience(db, { type: 'all', excludeTagIds: ['tag-optout'] }),
    ).toBe(900);
  });

  it('counts a tag audience beyond the cap, minus excludes', async () => {
    const all = contacts(2812);
    const { db } = cappedPostgrest({
      contacts: all,
      contact_tags: [
        ...tagRows(all, 'tag-big', 't'),
        ...tagRows(all.slice(0, 1100), 'tag-optout', 'x'),
      ],
    });
    expect(await countAudience(db, { type: 'tags', tagIds: ['tag-big'] })).toBe(
      2812,
    );
    expect(
      await countAudience(db, {
        type: 'tags',
        tagIds: ['tag-big'],
        excludeTagIds: ['tag-optout'],
      }),
    ).toBe(1712);
  });

  it('counts a custom-field audience', async () => {
    const all = contacts(1500);
    const { db } = cappedPostgrest({
      contact_custom_values: all.map((c, i) => ({
        id: uuid('v', i),
        contact_id: c.id,
        custom_field_id: 'f',
        value: 'Gold tier',
      })),
    });
    expect(
      await countAudience(db, {
        type: 'custom_field',
        customField: { fieldId: 'f', operator: 'contains', value: 'gold' },
      }),
    ).toBe(1500);
  });

  it('counts CSV rows without a query', async () => {
    const { db, requests } = cappedPostgrest({});
    const audience: AudienceConfig = {
      type: 'csv',
      csvContacts: [{ phone: '+1' }, { phone: '+2' }],
    };
    expect(await countAudience(db, audience)).toBe(2);
    expect(requests).toHaveLength(0);
  });

  it('returns null for a partially configured audience', async () => {
    const { db } = cappedPostgrest({});
    expect(await countAudience(db, { type: 'tags', tagIds: [] })).toBeNull();
    expect(
      await countAudience(db, {
        type: 'custom_field',
        customField: { fieldId: 'f', operator: 'is', value: '' },
      }),
    ).toBeNull();
    expect(await countAudience(db, { type: 'csv' })).toBeNull();
  });
});

describe('brand-scoped audiences', () => {
  const people = contacts(6);
  // c0-c2 chatted with Decordec, c2-c4 with RMC; c5 never chatted.
  const conversations: Row[] = [
    { id: 'v0', contact_id: people[0].id, whatsapp_config_id: 'dec' },
    { id: 'v1', contact_id: people[1].id, whatsapp_config_id: 'dec' },
    { id: 'v2', contact_id: people[2].id, whatsapp_config_id: 'dec' },
    { id: 'v3', contact_id: people[2].id, whatsapp_config_id: 'rmc' },
    { id: 'v4', contact_id: people[3].id, whatsapp_config_id: 'rmc' },
    { id: 'v5', contact_id: people[4].id, whatsapp_config_id: 'rmc' },
  ];
  const tables = {
    contacts: people,
    conversations,
    contact_tags: tagRows([people[0], people[3]], 'vip', 't'),
  };

  it('limits "all contacts" to the brand', async () => {
    const { db } = cappedPostgrest(tables);
    const audience: AudienceConfig = { type: 'all', brandConfigId: 'rmc' };
    expect(await countAudience(db, audience)).toBe(3);
    const ids = (await resolveAudienceContacts(db, audience, noCsv)).map((c) => c.id).sort();
    expect(ids).toEqual([people[2].id, people[3].id, people[4].id].sort());
  });

  it('intersects tag audiences with the brand', async () => {
    const { db } = cappedPostgrest(tables);
    const audience: AudienceConfig = { type: 'tags', tagIds: ['vip'], brandConfigId: 'dec' };
    expect(await countAudience(db, audience)).toBe(1);
    const ids = (await resolveAudienceContacts(db, audience, noCsv)).map((c) => c.id);
    expect(ids).toEqual([people[0].id]);
  });

  it('keeps every contact when no brand is set', async () => {
    const { db } = cappedPostgrest(tables);
    expect(await countAudience(db, { type: 'all' })).toBe(6);
  });
});

describe('segment, retarget and suppression audiences', () => {
  const people: Row[] = contacts(6);
  const ids = people.map((c) => c.id as string);
  const tables = {
    contacts: people.map((c, i) => ({ ...c, blocked: i === 5 })),
    contact_tags: [
      { id: 't1', contact_id: ids[0], tag_id: 'vip' },
      { id: 't2', contact_id: ids[1], tag_id: 'vip' },
      { id: 't3', contact_id: ids[2], tag_id: 'vip' },
      { id: 't4', contact_id: ids[2], tag_id: 'spam' },
      { id: 't5', contact_id: ids[5], tag_id: 'vip' },
    ],
    conversations: [
      { id: 'v1', contact_id: ids[0], whatsapp_config_id: 'rmc', last_message_at: '2026-12-08T00:00:00Z' },
      { id: 'v2', contact_id: ids[1], whatsapp_config_id: 'rmc', last_message_at: '2025-01-01T00:00:00Z' },
    ],
    contact_opt_outs: [{ id: 'o1', contact_id: ids[1], whatsapp_config_id: 'rmc' }],
    broadcast_recipients: [
      { id: 'r1', broadcast_id: 'b1', contact_id: ids[3], status: 'failed' },
      { id: 'r2', broadcast_id: 'b1', contact_id: ids[4], status: 'read' },
      { id: 'r3', broadcast_id: 'b2', contact_id: ids[0], status: 'failed' },
    ],
  };

  it('segment: tags OR, excluded tags removed', async () => {
    const { db } = cappedPostgrest(tables);
    const audience: AudienceConfig = {
      type: 'segment',
      segment: { tagIds: ['vip'], excludeTagIds: ['spam'] },
    };
    const got = (await resolveAudienceContacts(db, audience, noCsv)).map((c) => c.id).sort();
    expect(got).toEqual([ids[0], ids[1], ids[5]].sort());
    expect(await countAudience(db, audience)).toBe(3);
  });

  it('segment: recent activity narrows to chats since the cutoff', async () => {
    const { db } = cappedPostgrest(tables);
    const got = await resolveAudienceContacts(
      db,
      { type: 'segment', segment: { tagIds: ['vip'], activeWithinDays: 3650 } },
      noCsv,
    );
    expect(got.map((c) => c.id).sort()).toEqual([ids[0], ids[1]].sort());
  });

  it('retarget: only the chosen statuses of that broadcast', async () => {
    const { db } = cappedPostgrest(tables);
    const got = await resolveAudienceContacts(
      db,
      { type: 'retarget', retarget: { broadcastId: 'b1', statuses: ['failed'] } },
      noCsv,
    );
    expect(got.map((c) => c.id)).toEqual([ids[3]]);
  });

  it('suppression: opted out of the sending number and blocked are left out', async () => {
    const { db } = cappedPostgrest(tables);
    const audience: AudienceConfig = {
      type: 'tags',
      tagIds: ['vip'],
      suppressConfigId: 'rmc',
    };
    const got = (await resolveAudienceContacts(db, audience, noCsv)).map((c) => c.id).sort();
    expect(got).toEqual([ids[0], ids[2]].sort());
  });
});
