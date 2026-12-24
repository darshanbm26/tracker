/// <reference types="jest" />

// T8.1: export periods, rows, the CSV file, the summary, file names and
// cache cleanup (src/lib/export.ts). Times are built in local time, so the
// expectations hold in every time zone; the suite is also run with TZ set
// to UTC, Asia/Kolkata and America/New_York. All data is fictional.

import { summarizeSpending } from '../src/lib/budget';
import type { CycleRule } from '../src/lib/cycle';
import {
  buildCsv,
  EXPORT_COLUMNS,
  EXPORT_RETENTION_MS,
  exportFileName,
  exportRows,
  exportSummary,
  formatExportedAt,
  isExportFileName,
  isoDate,
  resolveExportPeriod,
  sortOldestFirst,
  staleExportFiles,
  type ExportCategory,
  type ExportPeriod,
} from '../src/lib/export';
import { MAX_TRANSACTION_PAISE } from '../src/lib/money';
import type { ListTransaction } from '../src/lib/transactionList';

const at = (
  year: number,
  month: number,
  day: number,
  hour = 12,
  minute = 0,
  second = 0,
): number => new Date(year, month - 1, day, hour, minute, second).getTime();

const SEED: CycleRule[] = [
  { id: 'seed', startDay: 1, effectiveFrom: 0, createdAt: 0 },
];
const NOW = at(2026, 12, 24, 10);

let seq = 0;
function tx(
  occurredAt: number,
  fields: Partial<ListTransaction> = {},
): ListTransaction {
  seq += 1;
  return {
    id: `t${String(seq).padStart(3, '0')}`,
    type: 'debit',
    amountPaise: 10000,
    categoryId: 'food',
    occurredAt,
    createdAt: occurredAt,
    note: null,
    paymentMode: 'upi',
    linkedTransactionId: null,
    ...fields,
  };
}

const CATEGORIES: ExportCategory[] = [
  { id: 'food', name: 'Food', type: 'debit' },
  { id: 'rent', name: 'Rent', type: 'debit' },
  { id: 'salary', name: 'Salary', type: 'credit' },
  { id: 'old', name: 'Old hobby', type: 'debit' },
];
const byId = (list: ExportCategory[]) =>
  new Map(list.map((category) => [category.id, category]));

function resolved(
  period: ExportPeriod,
  rows: ListTransaction[],
  rules = SEED,
  now = NOW,
) {
  const result = resolveExportPeriod(period, rules, rows, now);
  if (!result.ok) {
    throw new Error('expected a period');
  }
  return result.period;
}

const ids = (rows: ListTransaction[]) => rows.map((row) => row.id).sort();

describe('resolveExportPeriod', () => {
  const nov = tx(at(2026, 11, 30, 23, 59));
  const decFirst = tx(at(2026, 12, 1, 0, 0));
  const decLast = tx(at(2026, 12, 31, 23, 59, 59));
  const jan = tx(at(2027, 1, 1, 0, 0));
  const rows = [jan, decLast, decFirst, nov];

  it('current: the cycle containing now, boundaries half-open', () => {
    const period = resolved({ kind: 'current' }, rows);
    expect(period.label).toBe('Current salary cycle: 1 Dec 2026 – 31 Dec 2026');
    expect(period.slug).toBe('2026-12-01-to-2026-12-31');
    expect(period.key).toBe(`cycle:${at(2026, 12, 1, 0)}:${at(2027, 1, 1, 0)}`);
    expect(ids(period.transactions)).toEqual(ids([decFirst, decLast]));
    expect(period.selected?.period).toBe('current');
  });

  it('cycle: a past cycle by selection', () => {
    const period = resolved(
      { kind: 'cycle', selection: at(2026, 11, 1, 0) },
      rows,
    );
    expect(period.label).toBe('Salary cycle: 1 Nov 2026 – 30 Nov 2026');
    expect(ids(period.transactions)).toEqual(ids([nov]));
    expect(period.selected?.period).toBe('past');
  });

  it('cycle: a future-dated row keeps its cycle reachable', () => {
    const period = resolved(
      { kind: 'cycle', selection: at(2027, 1, 1, 0) },
      rows,
    );
    expect(period.slug).toBe('2027-01-01-to-2027-01-31');
    expect(ids(period.transactions)).toEqual(ids([jan]));
    expect(period.selected?.period).toBe('future');
  });

  it('cycle: historical start days apply to past cycles', () => {
    const rules: CycleRule[] = [
      ...SEED,
      {
        id: 'r15',
        startDay: 15,
        effectiveFrom: at(2026, 6, 1, 0),
        createdAt: at(2026, 6, 1, 0),
      },
    ];
    const march = tx(at(2026, 3, 20));
    const october = tx(at(2026, 10, 1));
    const old = resolved(
      { kind: 'cycle', selection: at(2026, 3, 20) },
      [march, october],
      rules,
    );
    expect(old.slug).toBe('2026-03-01-to-2026-03-31');
    expect(ids(old.transactions)).toEqual(ids([march]));
    const later = resolved(
      { kind: 'cycle', selection: at(2026, 10, 1) },
      [march, october],
      rules,
    );
    expect(later.slug).toBe('2026-09-15-to-2026-10-14');
    expect(ids(later.transactions)).toEqual(ids([october]));
  });

  it('cycle: day 31 clamps in a leap February', () => {
    const rules: CycleRule[] = [
      { id: 'seed', startDay: 31, effectiveFrom: 0, createdAt: 0 },
    ];
    const leap = tx(at(2028, 2, 29));
    const period = resolved(
      { kind: 'current' },
      [leap],
      rules,
      at(2028, 2, 15),
    );
    expect(period.label).toBe(
      'Current salary cycle: 31 Jan 2028 – 28 Feb 2028',
    );
    expect(period.transactions).toEqual([]);
    const next = resolved(
      { kind: 'cycle', selection: at(2028, 2, 29) },
      [leap],
      rules,
      at(2028, 2, 15),
    );
    expect(next.label).toBe('Salary cycle: 29 Feb 2028 – 30 Mar 2028');
    expect(ids(next.transactions)).toEqual(ids([leap]));
  });

  it('range: inclusive local days', () => {
    const period = resolved(
      {
        kind: 'range',
        from: { year: 2026, month: 12, day: 1 },
        to: { year: 2026, month: 12, day: 31 },
      },
      rows,
    );
    expect(period.label).toBe('1 Dec 2026 – 31 Dec 2026');
    expect(period.slug).toBe('2026-12-01-to-2026-12-31');
    expect(period.key).toBe('range:2026-12-01:2026-12-31');
    expect(period.selected).toBeNull();
    expect(ids(period.transactions)).toEqual(ids([decFirst, decLast]));
  });

  it('range: a single day, including a leap day', () => {
    const leap = tx(at(2028, 2, 29, 23, 59));
    const period = resolved(
      {
        kind: 'range',
        from: { year: 2028, month: 2, day: 29 },
        to: { year: 2028, month: 2, day: 29 },
      },
      [leap, tx(at(2028, 3, 1, 0, 0))],
    );
    expect(period.label).toBe('29 Feb 2028');
    expect(ids(period.transactions)).toEqual(ids([leap]));
  });

  it.each([
    [
      { year: 2026, month: 12, day: 2 },
      { year: 2026, month: 12, day: 1 },
    ],
    [
      { year: 2027, month: 2, day: 29 },
      { year: 2027, month: 3, day: 1 },
    ],
    [
      { year: 2026, month: 13, day: 1 },
      { year: 2026, month: 12, day: 1 },
    ],
  ])('range: %j to %j is refused', (from, to) => {
    expect(
      resolveExportPeriod({ kind: 'range', from, to }, SEED, rows, NOW),
    ).toEqual({ ok: false, error: 'invalid_range' });
  });

  it('everything: all rows, including future-dated ones', () => {
    const period = resolved({ kind: 'everything' }, rows);
    expect(period.label).toBe('Everything');
    expect(period.slug).toBe('everything');
    expect(period.key).toBe('everything');
    expect(ids(period.transactions)).toEqual(ids(rows));
  });

  it('an empty period has no rows', () => {
    expect(resolved({ kind: 'current' }, []).transactions).toEqual([]);
  });
});

describe('exportRows and buildCsv', () => {
  it('oldest first: occurredAt, then createdAt, then id', () => {
    const time = at(2026, 12, 5);
    const b = tx(time, { id: 'b', createdAt: 5 });
    const a = tx(time, { id: 'a', createdAt: 5 });
    const early = tx(time, { id: 'z', createdAt: 1 });
    const first = tx(at(2026, 12, 4), { id: 'y' });
    expect(sortOldestFirst([b, a, early, first]).map((row) => row.id)).toEqual([
      'y',
      'z',
      'a',
      'b',
    ]);
  });

  it('the Section 11 columns with exact amounts', () => {
    const rows = [
      tx(at(2026, 12, 2, 23, 59), {
        amountPaise: 1,
        note: 'chai',
        paymentMode: 'cash',
      }),
      tx(at(2026, 12, 1, 0, 1), {
        type: 'credit',
        categoryId: 'salary',
        amountPaise: 5_000_000,
        paymentMode: 'bank',
      }),
      tx(at(2026, 12, 3), {
        amountPaise: MAX_TRANSACTION_PAISE,
        categoryId: 'old',
        note: 'big, "quoted"\nline',
      }),
    ];
    const result = exportRows(rows, byId(CATEGORIES));
    if (!result.ok) {
      throw new Error('expected rows');
    }
    expect(buildCsv(result.rows)).toBe(
      '\uFEFF' +
        'date,type,amount_rupees,category,payment_mode,note\r\n' +
        '2026-12-01,credit,50000.00,Salary,bank,\r\n' +
        '2026-12-02,debit,0.01,Food,cash,chai\r\n' +
        '2026-12-03,debit,10000000.00,Old hobby,upi,"big, ""quoted""\nline"\r\n',
    );
    expect(EXPORT_COLUMNS.join(',')).toBe(
      'date,type,amount_rupees,category,payment_mode,note',
    );
  });

  it('a refund keeps its stored type and category', () => {
    const debit = tx(at(2026, 12, 1), { amountPaise: 50000 });
    const refund = tx(at(2026, 12, 2), {
      type: 'credit',
      amountPaise: 20000,
      linkedTransactionId: debit.id,
    });
    const result = exportRows([refund, debit], byId(CATEGORIES));
    expect(result.ok && result.rows.map((row) => row.type)).toEqual([
      'debit',
      'credit',
    ]);
    expect(result.ok && result.rows[1].categoryName).toBe('Food');
  });

  it('guards formula-like category names and notes, nothing else', () => {
    const result = exportRows(
      [tx(at(2026, 12, 1), { categoryId: 'bad', note: '=1+1' })],
      byId([...CATEGORIES, { id: 'bad', name: '@cmd', type: 'debit' }]),
    );
    if (!result.ok) {
      throw new Error('expected rows');
    }
    expect(buildCsv(result.rows).split('\r\n')[1]).toBe(
      "2026-12-01,debit,100.00,'@cmd,upi,'=1+1",
    );
    // The row itself keeps the stored values.
    expect(result.rows[0].note).toBe('=1+1');
  });

  it('keeps Unicode text unchanged', () => {
    const result = exportRows(
      [tx(at(2026, 12, 1), { categoryId: 'kn', note: 'ಮಾರುಕಟ್ಟೆ ತರಕಾರಿ' })],
      byId([{ id: 'kn', name: 'ಊಟ', type: 'debit' }]),
    );
    expect(result.ok && buildCsv(result.rows).split('\r\n')[1]).toBe(
      '2026-12-01,debit,100.00,ಊಟ,upi,ಮಾರುಕಟ್ಟೆ ತರಕಾರಿ',
    );
  });

  it('archived categories still export by name', () => {
    const result = exportRows(
      [tx(at(2026, 12, 1), { categoryId: 'old' })],
      byId(CATEGORIES),
    );
    expect(result.ok && result.rows[0].categoryName).toBe('Old hobby');
  });

  it('refuses a transaction whose category is missing', () => {
    expect(
      exportRows(
        [tx(at(2026, 12, 1), { categoryId: 'gone' })],
        byId(CATEGORIES),
      ),
    ).toEqual({ ok: false, error: 'missing_category' });
    expect(
      exportSummary(
        [tx(at(2026, 12, 1), { categoryId: 'gone' })],
        byId(CATEGORIES),
      ),
    ).toEqual({ ok: false, error: 'missing_category' });
  });

  it('an empty export is the header alone', () => {
    expect(buildCsv([])).toBe(
      '\uFEFFdate,type,amount_rupees,category,payment_mode,note\r\n',
    );
  });

  it('dates are the local calendar day', () => {
    expect(isoDate({ year: 2026, month: 1, day: 5 })).toBe('2026-01-05');
    const result = exportRows(
      [tx(at(2026, 12, 31, 23, 59, 59)), tx(at(2027, 1, 1, 0, 0, 0))],
      byId(CATEGORIES),
    );
    expect(result.ok && result.rows.map((row) => isoDate(row.date))).toEqual([
      '2026-12-31',
      '2027-01-01',
    ]);
  });
});

describe('exportSummary', () => {
  it('matches a hand calculation with refunds', () => {
    const groceries = tx(at(2026, 12, 2), { amountPaise: 120000 });
    const rows = [
      tx(at(2026, 12, 1), {
        type: 'credit',
        categoryId: 'salary',
        amountPaise: 5_000_000,
      }),
      tx(at(2026, 12, 1), { categoryId: 'rent', amountPaise: 1_500_000 }),
      groceries,
      tx(at(2026, 12, 3), { amountPaise: 30050 }),
      tx(at(2026, 12, 4), {
        type: 'credit',
        amountPaise: 20000,
        linkedTransactionId: groceries.id,
      }),
      // An unlinked credit in a spending category counts as income.
      tx(at(2026, 12, 5), { type: 'credit', amountPaise: 5000 }),
    ];
    const result = exportSummary(rows, byId(CATEGORIES));
    if (!result.ok) {
      throw new Error('expected a summary');
    }
    // Credits: 50,000.00 + 50.00. Debits: 15,000.00 + 1,200.00 + 300.50
    // − 200.00 refund = 16,300.50. Net: 50,050.00 − 16,300.50.
    expect(result.summary).toEqual({
      transactionCount: 6,
      creditsPaise: 5_005_000,
      debitsPaise: 1_630_050,
      netPaise: 3_374_950,
      categories: [
        {
          categoryId: 'rent',
          label: 'Rent',
          incomePaise: 0,
          debitsPaise: 1_500_000,
          refundsPaise: 0,
          netSpendPaise: 1_500_000,
        },
        {
          categoryId: 'food',
          label: 'Food',
          incomePaise: 5000,
          debitsPaise: 150050,
          refundsPaise: 20000,
          netSpendPaise: 130050,
        },
        {
          categoryId: 'salary',
          label: 'Salary',
          incomePaise: 5_000_000,
          debitsPaise: 0,
          refundsPaise: 0,
          netSpendPaise: 0,
        },
      ],
    });
    const check = summarizeSpending(rows);
    expect(result.summary.creditsPaise).toBe(check.creditsPaise);
    expect(result.summary.debitsPaise).toBe(check.debitsPaise);
    expect(result.summary.netPaise).toBe(check.netPaise);
  });

  it('a refund larger than its debits gives negative net spend', () => {
    const result = exportSummary(
      [
        tx(at(2026, 12, 1), { amountPaise: 1000 }),
        tx(at(2026, 12, 2), {
          type: 'credit',
          amountPaise: 3000,
          linkedTransactionId: 'earlier-debit',
        }),
      ],
      byId(CATEGORIES),
    );
    expect(result.ok && result.summary.categories[0].netSpendPaise).toBe(-2000);
    expect(result.ok && result.summary.debitsPaise).toBe(-2000);
  });

  it('keeps categories that share a name apart', () => {
    const categories: ExportCategory[] = [
      { id: 'c-b', name: 'Misc', type: 'debit' },
      { id: 'c-a', name: 'misc', type: 'debit' },
      { id: 'c-c', name: 'Misc', type: 'credit' },
      { id: 'c-d', name: 'Travel', type: 'both' },
    ];
    const result = exportSummary(
      [
        tx(at(2026, 12, 1), { categoryId: 'c-a', amountPaise: 300 }),
        tx(at(2026, 12, 1), { categoryId: 'c-b', amountPaise: 300 }),
        tx(at(2026, 12, 1), {
          categoryId: 'c-c',
          type: 'credit',
          amountPaise: 100,
        }),
        tx(at(2026, 12, 1), { categoryId: 'c-d', amountPaise: 50 }),
      ],
      byId(categories),
    );
    if (!result.ok) {
      throw new Error('expected a summary');
    }
    expect(
      result.summary.categories.map((row) => [row.categoryId, row.label]),
    ).toEqual([
      // Equal spending: by label (case-sensitive), so "Misc" before "misc".
      ['c-b', 'Misc (debit) (2)'],
      ['c-a', 'misc (debit) (1)'],
      ['c-d', 'Travel'],
      ['c-c', 'Misc (credit)'],
    ]);
  });

  it('an empty period has zero totals', () => {
    expect(exportSummary([], byId(CATEGORIES))).toEqual({
      ok: true,
      summary: {
        transactionCount: 0,
        creditsPaise: 0,
        debitsPaise: 0,
        netPaise: 0,
        categories: [],
      },
    });
  });

  it('refuses sums beyond safe integers', () => {
    const rows = [
      tx(at(2026, 12, 1), { amountPaise: Number.MAX_SAFE_INTEGER }),
      tx(at(2026, 12, 1), { amountPaise: Number.MAX_SAFE_INTEGER }),
    ];
    expect(() => exportSummary(rows, byId(CATEGORIES))).toThrow(RangeError);
  });
});

describe('files', () => {
  const when = at(2026, 12, 24, 18, 30, 5);

  it('formats the export time in local time', () => {
    expect(formatExportedAt(when)).toBe('2026-12-24 18:30');
  });

  it('names files after the period and time', () => {
    expect(exportFileName('csv', '2026-12-01-to-2026-12-31', when)).toBe(
      'tracker-2026-12-01-to-2026-12-31-20261224-183005.csv',
    );
    expect(exportFileName('xlsx', 'everything', when, 2)).toBe(
      'tracker-everything-20261224-183005-3.xlsx',
    );
  });

  it('recognises only its own export names', () => {
    expect(isExportFileName(exportFileName('csv', 'everything', when))).toBe(
      true,
    );
    expect(isExportFileName('tracker-everything-1.xlsx')).toBe(true);
    expect(isExportFileName('tracker.db')).toBe(false);
    expect(isExportFileName('tracker-../x.csv')).toBe(false);
    expect(isExportFileName('other-everything.csv')).toBe(false);
    expect(isExportFileName('tracker-everything.csv.tmp')).toBe(false);
  });

  it('cleans up only old exports that are not in use', () => {
    const now = at(2026, 12, 24, 12);
    const files = [
      { name: 'tracker-a.csv', modifiedAt: now - EXPORT_RETENTION_MS },
      { name: 'tracker-b.xlsx', modifiedAt: now - EXPORT_RETENTION_MS - 1 },
      { name: 'tracker-c.csv', modifiedAt: now - EXPORT_RETENTION_MS + 1 },
      { name: 'tracker-d.csv', modifiedAt: now - 3 * EXPORT_RETENTION_MS },
      { name: 'tracker-e.csv', modifiedAt: null },
      { name: 'tracker-f.csv', modifiedAt: now + 60_000 },
      { name: 'notes.txt', modifiedAt: 0 },
    ];
    expect(staleExportFiles(files, now, new Set(['tracker-d.csv']))).toEqual([
      'tracker-a.csv',
      'tracker-b.xlsx',
    ]);
    expect(EXPORT_RETENTION_MS).toBe(86_400_000);
  });
});
