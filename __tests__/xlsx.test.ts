/// <reference types="jest" />

// T8.1: the .xlsx workbook (src/lib/xlsx.ts). Each workbook is built with
// the mini build the app uses and read back with the full SheetJS build.
// All data is fictional.

import { read, type CellObject, type WorkBook } from 'xlsx';

import {
  exportRows,
  exportSummary,
  type ExportCategory,
} from '../src/lib/export';
import type { ListTransaction } from '../src/lib/transactionList';
import {
  buildWorkbook,
  excelDateSerial,
  rupeesCellValue,
  SPREADSHEET_MAX_PAISE,
  SUMMARY_COLUMNS,
  SUMMARY_NOTE,
} from '../src/lib/xlsx';

const at = (year: number, month: number, day: number, hour = 12): number =>
  new Date(year, month - 1, day, hour).getTime();

const CATEGORIES = new Map<string, ExportCategory>([
  ['food', { id: 'food', name: 'ಊಟ', type: 'debit' }],
  ['salary', { id: 'salary', name: 'Salary', type: 'credit' }],
  ['odd', { id: 'odd', name: '=HYPERLINK("x")', type: 'debit' }],
]);

let seq = 0;
function tx(occurredAt: number, fields: Partial<ListTransaction> = {}) {
  seq += 1;
  return {
    id: `t${seq}`,
    type: 'debit' as const,
    amountPaise: 10000,
    categoryId: 'food',
    occurredAt,
    createdAt: occurredAt,
    note: null,
    paymentMode: 'upi' as const,
    linkedTransactionId: null,
    ...fields,
  };
}

function workbookFor(transactions: ListTransaction[]): WorkBook {
  const rows = exportRows(transactions, CATEGORIES);
  const summary = exportSummary(transactions, CATEGORIES);
  if (!rows.ok || !summary.ok) {
    throw new Error('expected export data');
  }
  const bytes = buildWorkbook({
    periodLabel: 'Salary cycle: 1 Dec 2026 – 31 Dec 2026',
    exportedAt: '2026-12-24 18:30',
    rows: rows.rows,
    summary: summary.summary,
  });
  expect(bytes).toBeInstanceOf(Uint8Array);
  return read(bytes, { type: 'array', cellNF: true });
}

function cell(book: WorkBook, sheet: string, ref: string): CellObject {
  const value = book.Sheets[sheet][ref] as CellObject | undefined;
  if (value === undefined) {
    throw new Error(`no cell ${sheet}!${ref}`);
  }
  return value;
}

function allCells(book: WorkBook): CellObject[] {
  return book.SheetNames.flatMap((name) =>
    Object.entries(book.Sheets[name])
      .filter(([key]) => !key.startsWith('!'))
      .map(([, value]) => value as CellObject),
  );
}

const debit = tx(at(2026, 12, 2), { amountPaise: 120050, note: 'ತರಕಾರಿ' });
const SAMPLE: ListTransaction[] = [
  tx(at(2026, 12, 1), {
    type: 'credit',
    categoryId: 'salary',
    amountPaise: 5_000_000,
    paymentMode: 'bank',
  }),
  debit,
  tx(at(2026, 12, 3), {
    type: 'credit',
    amountPaise: 20000,
    linkedTransactionId: debit.id,
  }),
  tx(at(2026, 12, 4), {
    categoryId: 'odd',
    amountPaise: 1,
    note: '=1+1',
    paymentMode: 'cash',
  }),
];

describe('buildWorkbook', () => {
  const book = workbookFor(SAMPLE);

  it('has exactly two sheets, Summary then Transactions', () => {
    expect(book.SheetNames).toEqual(['Summary', 'Transactions']);
  });

  it('has no formulas anywhere', () => {
    for (const value of allCells(book)) {
      expect(value.f).toBeUndefined();
      expect(['s', 'n']).toContain(value.t);
    }
  });

  it('Transactions: header, then rows oldest first with typed cells', () => {
    const header = ['A1', 'B1', 'C1', 'D1', 'E1', 'F1'].map(
      (ref) => cell(book, 'Transactions', ref).v,
    );
    expect(header).toEqual([
      'date',
      'type',
      'amount_rupees',
      'category',
      'payment_mode',
      'note',
    ]);
    const date = cell(book, 'Transactions', 'A2');
    expect(date.t).toBe('n');
    expect(date.v).toBe(46357); // 1 Dec 2026
    expect(date.z).toBe('yyyy-mm-dd');
    expect(date.w).toBe('2026-12-01');

    const salary = cell(book, 'Transactions', 'C2');
    expect(salary).toMatchObject({
      t: 'n',
      v: 50000,
      z: '0.00',
      w: '50000.00',
    });
    expect(cell(book, 'Transactions', 'C3')).toMatchObject({
      t: 'n',
      v: 1200.5,
      w: '1200.50',
    });
    expect(cell(book, 'Transactions', 'C5')).toMatchObject({
      v: 0.01,
      w: '0.01',
    });
    expect(cell(book, 'Transactions', 'B4').v).toBe('credit');
    expect(cell(book, 'Transactions', 'D3')).toMatchObject({ t: 's', v: 'ಊಟ' });
    expect(cell(book, 'Transactions', 'F3').v).toBe('ತರಕಾರಿ');
    // An empty note is an empty cell.
    expect(book.Sheets.Transactions.F2).toBeUndefined();
  });

  it('formula-like text stays text', () => {
    expect(cell(book, 'Transactions', 'D5')).toMatchObject({
      t: 's',
      v: '=HYPERLINK("x")',
    });
    expect(cell(book, 'Transactions', 'F5')).toMatchObject({
      t: 's',
      v: '=1+1',
    });
  });

  it('Summary: period, count, time, totals and the category table', () => {
    const v = (ref: string) => cell(book, 'Summary', ref).v;
    expect([v('A1'), v('B1')]).toEqual([
      'Period',
      'Salary cycle: 1 Dec 2026 – 31 Dec 2026',
    ]);
    expect([v('A2'), v('B2')]).toEqual(['Transactions', 4]);
    expect([v('A3'), v('B3')]).toEqual(['Exported', '2026-12-24 18:30']);
    // Credits exclude the refund; debits are net of it.
    expect([v('A5'), v('B5')]).toEqual(['Credits (excluding refunds)', 50000]);
    expect([v('A6'), v('B6')]).toEqual(['Debits (net of refunds)', 1000.51]);
    expect([v('A7'), v('B7')]).toEqual(['Net', 48999.49]);
    expect(cell(book, 'Summary', 'B6').z).toBe('0.00');
    expect(['A9', 'B9', 'C9', 'D9', 'E9'].map(v)).toEqual([...SUMMARY_COLUMNS]);
    expect(['A10', 'B10', 'C10', 'D10', 'E10'].map(v)).toEqual([
      'ಊಟ',
      0,
      1200.5,
      200,
      1000.5,
    ]);
    expect(['A11', 'B11', 'C11', 'D11', 'E11'].map(v)).toEqual([
      '=HYPERLINK("x")',
      0,
      0.01,
      0,
      0.01,
    ]);
    expect(['A12', 'B12', 'E12'].map(v)).toEqual(['Salary', 50000, 0]);
    expect(v('A14')).toBe(SUMMARY_NOTE);
  });

  it('an empty period still has both sheets and headers', () => {
    const empty = workbookFor([]);
    expect(empty.SheetNames).toEqual(['Summary', 'Transactions']);
    expect(cell(empty, 'Summary', 'B2').v).toBe(0);
    expect(cell(empty, 'Transactions', 'A1').v).toBe('date');
    expect(empty.Sheets.Transactions.A2).toBeUndefined();
  });
});

describe('excelDateSerial', () => {
  it.each([
    [{ year: 1899, month: 12, day: 31 }, 1],
    [{ year: 1970, month: 1, day: 2 }, 25570],
    [{ year: 2026, month: 12, day: 1 }, 46357],
    [{ year: 2028, month: 2, day: 29 }, 46812],
    [{ year: 2028, month: 3, day: 1 }, 46813],
  ])('%j → %d', (date, serial) => {
    expect(excelDateSerial(date)).toBe(serial);
  });
});

describe('rupeesCellValue', () => {
  it.each([
    [1, 0.01],
    [10, 0.1],
    [120050, 1200.5],
    [-2000, -20],
    [1_000_000_000, 10_000_000],
    [SPREADSHEET_MAX_PAISE, 9_999_999_999_999.99],
  ])('%d paise → %d', (paise, value) => {
    expect(rupeesCellValue(paise)).toBe(value);
  });

  it.each([
    SPREADSHEET_MAX_PAISE + 1,
    -(SPREADSHEET_MAX_PAISE + 1),
    Number.MAX_SAFE_INTEGER,
    0.5,
    Number.NaN,
  ])('refuses %d instead of rounding', (paise) => {
    expect(() => rupeesCellValue(paise)).toThrow(RangeError);
  });

  it('a workbook with an amount it can’t keep exactly is refused', () => {
    const rows = exportRows(
      [tx(at(2026, 12, 1), { amountPaise: SPREADSHEET_MAX_PAISE + 1 })],
      CATEGORIES,
    );
    const summary = exportSummary([], CATEGORIES);
    if (!rows.ok || !summary.ok) {
      throw new Error('expected export data');
    }
    expect(() =>
      buildWorkbook({
        periodLabel: 'x',
        exportedAt: 'y',
        rows: rows.rows,
        summary: summary.summary,
      }),
    ).toThrow(RangeError);
  });
});
