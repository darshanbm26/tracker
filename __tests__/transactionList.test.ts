/// <reference types="jest" />

import type { LocalDate } from '../src/lib/dates';
import {
  activeFilterCount,
  filterTransactions,
  groupByDay,
  isInvalidRange,
  isRefund,
  matchesFilters,
  NO_FILTERS,
  normalizeQuery,
  refundedTotals,
  sortTransactions,
  type ListTransaction,
  type TransactionFilters,
} from '../src/lib/transactionList';

// Local wall-clock time in the zone the tests run in (TZ=...).
const at = (y: number, m: number, d: number, h = 12, min = 0, s = 0, ms = 0) =>
  new Date(y, m - 1, d, h, min, s, ms).getTime();
const day = (year: number, month: number, d: number): LocalDate => ({
  year,
  month,
  day: d,
});

// Synthetic rows only.
function tx(
  id: string,
  occurredAt: number,
  options: Partial<ListTransaction> = {},
): ListTransaction {
  return {
    id,
    type: 'debit',
    amountPaise: 100,
    categoryId: 'food',
    occurredAt,
    createdAt: occurredAt,
    note: null,
    paymentMode: 'upi',
    linkedTransactionId: null,
    ...options,
  };
}

const filters = (changes: Partial<TransactionFilters>): TransactionFilters => ({
  ...NO_FILTERS,
  ...changes,
});
const ids = (rows: readonly ListTransaction[]) => rows.map((r) => r.id);

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const inZone = (...names: string[]) => (names.includes(zone) ? it : it.skip);

describe('sortTransactions', () => {
  it('orders newest first by occurredAt, then createdAt, then id', () => {
    const t = at(2026, 12, 23);
    const rows = [
      tx('a', t, { createdAt: 5 }),
      tx('c', t, { createdAt: 9 }),
      tx('b', t, { createdAt: 9 }),
      tx('z', t - 1),
      tx('y', t + 1),
    ];
    expect(ids(sortTransactions(rows))).toEqual(['y', 'c', 'b', 'a', 'z']);
    expect(ids(sortTransactions([...rows].reverse()))).toEqual([
      'y',
      'c',
      'b',
      'a',
      'z',
    ]);
  });
});

describe('groupByDay: local calendar days and daily net (D3)', () => {
  it('groups by local date, newest day first, rows in list order', () => {
    const groups = groupByDay([
      tx('old', at(2026, 12, 21)),
      tx('late', at(2026, 12, 23, 23, 59, 59, 999)),
      tx('early', at(2026, 12, 23, 0, 0, 0, 0)),
      tx('mid', at(2026, 12, 22)),
    ]);
    expect(groups.map((g) => g.key)).toEqual([
      '2026-12-23',
      '2026-12-22',
      '2026-12-21',
    ]);
    expect(ids(groups[0].data)).toEqual(['late', 'early']);
    expect(groups[0].date).toEqual(day(2026, 12, 23));
  });

  it('nets ordinary credits plus refunds minus debits, in integer paise', () => {
    const t = at(2026, 12, 23);
    const [group] = groupByDay([
      tx('salary', t, { type: 'credit', amountPaise: 50_000_00 }),
      tx('shoes', t, { amountPaise: 2_499_99 }),
      tx('refund', t, {
        type: 'credit',
        amountPaise: 500_00,
        linkedTransactionId: 'shoes',
      }),
    ]);
    expect(group.netPaise).toBe(50_000_00 - 2_499_99 + 500_00);
  });

  it('keeps a negative day net and handles no rows', () => {
    const [group] = groupByDay([
      tx('a', at(2026, 12, 23), { amountPaise: 1 }),
      tx('b', at(2026, 12, 23), { amountPaise: 2 }),
    ]);
    expect(group.netPaise).toBe(-3);
    expect(groupByDay([])).toEqual([]);
  });

  it('splits at local midnight, across months and years', () => {
    const groups = groupByDay([
      tx('newYear', at(2027, 1, 1, 0, 0, 0, 0)),
      tx('newYearsEve', at(2026, 12, 31, 23, 59, 59, 999)),
    ]);
    expect(groups.map((g) => g.key)).toEqual(['2027-01-01', '2026-12-31']);
  });

  inZone('America/New_York')(
    'America/New_York: 23- and 25-hour days are still one day each',
    () => {
      const groups = groupByDay([
        tx('springEarly', at(2026, 3, 8, 0, 30)),
        tx('springLate', at(2026, 3, 8, 23, 30)),
        tx('fallEarly', at(2026, 11, 1, 0, 30)),
        // 01:30 happens twice on 1 Nov; both instants are that date.
        tx('fallRepeat', new Date(2026, 10, 1, 1, 30).getTime() + 3_600_000),
        tx('fallLate', at(2026, 11, 1, 23, 30)),
      ]);
      expect(groups.map((g) => [g.key, g.data.length])).toEqual([
        ['2026-11-01', 3],
        ['2026-03-08', 2],
      ]);
    },
  );

  inZone('Asia/Kolkata', 'Asia/Calcutta')(
    'Asia/Kolkata: groups by IST, not by UTC date',
    () => {
      // 00:30 IST on 24 Dec is still 23 Dec in UTC.
      const groups = groupByDay([
        tx('a', at(2026, 12, 24, 0, 30)),
        tx('b', at(2026, 12, 23, 23, 30)),
      ]);
      expect(groups.map((g) => g.key)).toEqual(['2026-12-24', '2026-12-23']);
    },
  );
});

describe('search and filters (D14, D11)', () => {
  const t = at(2026, 12, 23);
  const rows = [
    tx('lunch', t, { note: 'Lunch with team', categoryId: 'food' }),
    tx('cash', t, { note: 'Tea', paymentMode: 'cash', categoryId: 'food' }),
    tx('salary', t, { type: 'credit', categoryId: 'salary', note: null }),
    tx('refund', t, {
      type: 'credit',
      categoryId: 'food',
      linkedTransactionId: 'lunch',
      note: 'lunch refund',
    }),
    tx('archived', at(2025, 1, 5), {
      categoryId: 'old',
      paymentMode: 'card',
      note: 'ÉCOLE fees',
    }),
  ];

  it('matches notes case-insensitively, ignoring surrounding spaces', () => {
    expect(
      ids(filterTransactions(rows, filters({ query: '  LUNCH ' }))),
    ).toEqual(['lunch', 'refund']);
    expect(ids(filterTransactions(rows, filters({ query: 'école' })))).toEqual([
      'archived',
    ]);
    expect(normalizeQuery('  Mixed Case ')).toBe('mixed case');
  });

  it('never matches a missing note, and an empty search matches all', () => {
    expect(matchesFilters(rows[2], filters({ query: 'a' }))).toBe(false);
    expect(filterTransactions(rows, filters({ query: '   ' }))).toHaveLength(5);
    expect(filterTransactions(rows, NO_FILTERS)).toHaveLength(5);
  });

  it('filters by stored type: refunds are credits', () => {
    expect(ids(filterTransactions(rows, filters({ type: 'credit' })))).toEqual([
      'salary',
      'refund',
    ]);
    expect(ids(filterTransactions(rows, filters({ type: 'debit' })))).toEqual([
      'lunch',
      'cash',
      'archived',
    ]);
    expect(isRefund(rows[3])).toBe(true);
    expect(isRefund(rows[0])).toBe(false);
  });

  it('filters by one category, archived ones included', () => {
    expect(
      ids(filterTransactions(rows, filters({ categoryId: 'old' }))),
    ).toEqual(['archived']);
    expect(
      ids(filterTransactions(rows, filters({ categoryId: 'food' }))),
    ).toEqual(['lunch', 'cash', 'refund']);
  });

  it('filters by one payment mode', () => {
    expect(
      ids(filterTransactions(rows, filters({ paymentMode: 'cash' }))),
    ).toEqual(['cash']);
  });

  it('combines every active filter with AND', () => {
    const all = filters({
      query: 'lunch',
      type: 'credit',
      categoryId: 'food',
      paymentMode: 'upi',
      from: day(2026, 12, 23),
      to: day(2026, 12, 23),
    });
    expect(ids(filterTransactions(rows, all))).toEqual(['refund']);
    expect(filterTransactions(rows, { ...all, paymentMode: 'cash' })).toEqual(
      [],
    );
    expect(
      filterTransactions(rows, { ...all, type: 'debit' }).map((r) => r.id),
    ).toEqual(['lunch']);
  });

  it('counts active filters, with the date range as one', () => {
    expect(activeFilterCount(NO_FILTERS)).toBe(0);
    expect(activeFilterCount(filters({ query: '  ' }))).toBe(0);
    expect(
      activeFilterCount(
        filters({
          query: 'x',
          type: 'debit',
          categoryId: 'food',
          paymentMode: 'upi',
          from: day(2026, 1, 1),
          to: day(2026, 2, 1),
        }),
      ),
    ).toBe(5);
    expect(activeFilterCount(filters({ to: day(2026, 2, 1) }))).toBe(1);
  });
});

describe('date range: inclusive local calendar days', () => {
  const rows = [
    tx('before', at(2026, 12, 21, 23, 59, 59, 999)),
    tx('start', at(2026, 12, 22, 0, 0, 0, 0)),
    tx('end', at(2026, 12, 23, 23, 59, 59, 999)),
    tx('after', at(2026, 12, 24, 0, 0, 0, 0)),
  ];

  it('includes both whole end days and nothing outside them', () => {
    const range = filters({ from: day(2026, 12, 22), to: day(2026, 12, 23) });
    expect(ids(filterTransactions(rows, range))).toEqual(['start', 'end']);
  });

  it('allows a one-day range and open ends', () => {
    expect(
      ids(
        filterTransactions(
          rows,
          filters({ from: day(2026, 12, 24), to: day(2026, 12, 24) }),
        ),
      ),
    ).toEqual(['after']);
    expect(
      ids(filterTransactions(rows, filters({ from: day(2026, 12, 23) }))),
    ).toEqual(['end', 'after']);
    expect(
      ids(filterTransactions(rows, filters({ to: day(2026, 12, 21) }))),
    ).toEqual(['before']);
  });

  it('returns nothing for a range with no transactions or From after To', () => {
    expect(
      filterTransactions(
        rows,
        filters({ from: day(2027, 1, 1), to: day(2027, 1, 31) }),
      ),
    ).toEqual([]);
    const backwards = filters({
      from: day(2026, 12, 23),
      to: day(2026, 12, 22),
    });
    expect(isInvalidRange(backwards)).toBe(true);
    expect(filterTransactions(rows, backwards)).toEqual([]);
    expect(isInvalidRange(filters({ from: day(2026, 12, 23) }))).toBe(false);
  });

  inZone('America/New_York')(
    'America/New_York: the range covers the whole 23-hour day',
    () => {
      const dstRows = [
        tx('a', at(2026, 3, 8, 0, 0)),
        tx('b', at(2026, 3, 8, 23, 59, 59, 999)),
        tx('c', at(2026, 3, 9, 0, 0)),
      ];
      expect(
        ids(
          filterTransactions(
            dstRows,
            filters({ from: day(2026, 3, 8), to: day(2026, 3, 8) }),
          ),
        ),
      ).toEqual(['a', 'b']);
    },
  );
});

describe('refundedTotals (D5)', () => {
  it('sums every live refund per original, from all rows', () => {
    const t = at(2026, 12, 23);
    const totals = refundedTotals([
      tx('shoes', t, { amountPaise: 3000 }),
      tx('r1', t, {
        type: 'credit',
        amountPaise: 1000,
        linkedTransactionId: 'shoes',
      }),
      tx('r2', t, {
        type: 'credit',
        amountPaise: 250,
        linkedTransactionId: 'shoes',
      }),
      tx('salary', t, { type: 'credit', amountPaise: 9000 }),
    ]);
    expect([...totals]).toEqual([['shoes', 1250]]);
    expect(refundedTotals([]).size).toBe(0);
  });
});
