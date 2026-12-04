import { describe, expect, it } from 'vitest';

import { categoryRows, countByStatus, latestRecords, statusGroup, type MyRecord } from '../dashboard-api';

describe('categoryRows', () => {
  it('ranks categories largest first, with share of the total and bars scaled to the largest', () => {
    const rows = categoryRows({
      total: 265,
      counts: { monuments: 223, festivals: 20, deities: 17, persons: 5, guthis: 0, rituals: 0 },
    });
    expect(rows.map((r) => r.category)).toEqual(['monuments', 'festivals', 'deities', 'persons', 'guthis', 'rituals']);
    expect(rows[0].barPercent).toBe(100);
    expect(Math.round(rows[0].share)).toBe(84);
    expect(rows[1].barPercent).toBeCloseTo((20 / 223) * 100);
    expect(rows.at(-1)).toMatchObject({ count: 0, share: 0, barPercent: 0 });
  });

  it('treats missing categories as empty and never divides by zero', () => {
    const rows = categoryRows({ total: 0, counts: {} });
    expect(rows.every((r) => r.count === 0 && r.share === 0 && r.barPercent === 0)).toBe(true);
  });
});

function rec(status: string, updated_at = '2026-12-01T00:00:00Z', name = status): MyRecord {
  return { entity_id: name, name, category: 'other', status, created_at: updated_at, updated_at };
}

describe('record status grouping', () => {
  it('folds merged into accepted and ignores superseded or unknown states', () => {
    expect(statusGroup('merged')).toBe('accepted');
    expect(statusGroup('superseded')).toBeNull();
    expect(statusGroup('something-new')).toBeNull();
  });

  it('counts records per group', () => {
    const counts = countByStatus([
      rec('pending_review'),
      rec('pending_review'),
      rec('accepted'),
      rec('merged'),
      rec('pending_revision'),
      rec('draft'),
      rec('superseded'),
    ]);
    expect(counts).toEqual({ pending: 2, revise: 1, accepted: 2, draft: 1, rejected: 0 });
  });

  it('lists the most recently updated records first', () => {
    const out = latestRecords(
      [rec('draft', '2026-11-01T00:00:00Z', 'old'), rec('draft', '2026-12-03T00:00:00Z', 'new'), rec('draft', '2026-11-20T00:00:00Z', 'mid')],
      2,
    );
    expect(out.map((r) => r.name)).toEqual(['new', 'mid']);
  });
});
