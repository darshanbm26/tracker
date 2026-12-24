// The .xlsx export workbook (docs/ARCHITECTURE.md, Section 11; task T8.1),
// built with SheetJS CE (mini build). No React, no database.
//
// Exactly two sheets:
// - Summary: the period, the transaction count, when it was exported, the
//   cycle-style totals and a table by category (see export.ts).
// - Transactions: the six Section 11 columns, oldest first.
// Amounts are numeric cells formatted 0.00, dates are real date cells
// formatted yyyy-mm-dd, and all text (category names, notes, labels) is
// written as string cells, which spreadsheets don't evaluate as formulas.
// No macros, charts or styles beyond number formats.

import {
  utils,
  write,
  type CellObject,
  type WorkSheet,
} from 'xlsx/dist/xlsx.mini.min';

import { formatPaiseDecimal } from './money';
import { EXPORT_COLUMNS, type ExportRow, type ExportSummary } from './export';
import type { LocalDate } from './dates';

// Spreadsheets keep 15 significant digits, so a two-decimal rupee amount is
// exact only up to 9,999,999,999,999.99 rupees. Larger amounts are refused
// instead of being rounded.
export const SPREADSHEET_MAX_PAISE = 999_999_999_999_999;

// The numeric cell value for an amount: the nearest number to the exact
// decimal, checked to read back as the same two-decimal text.
export function rupeesCellValue(paise: number): number {
  if (!Number.isSafeInteger(paise) || Math.abs(paise) > SPREADSHEET_MAX_PAISE) {
    throw new RangeError('amount is too large for a spreadsheet');
  }
  const text = formatPaiseDecimal(paise);
  const value = Number(text);
  if (value.toFixed(2) !== text) {
    throw new RangeError('amount is too large for a spreadsheet');
  }
  return value;
}

const DAY_MS = 86_400_000;
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);

// The spreadsheet date serial for a calendar date: whole days since
// 30 Dec 1899. Computed from the date's parts, so no time zone applies.
export function excelDateSerial(date: LocalDate): number {
  return (Date.UTC(date.year, date.month - 1, date.day) - EXCEL_EPOCH) / DAY_MS;
}

const text = (value: string): CellObject => ({ t: 's', v: value });
const amount = (paise: number): CellObject => ({
  t: 'n',
  v: rupeesCellValue(paise),
  z: '0.00',
});
const count = (value: number): CellObject => ({ t: 'n', v: value, z: '0' });
const day = (date: LocalDate): CellObject => ({
  t: 'n',
  v: excelDateSerial(date),
  z: 'yyyy-mm-dd',
});

// A sheet from rows of cells; null leaves a cell empty.
function sheet(
  rows: readonly (readonly (CellObject | null)[])[],
  widths: readonly number[],
): WorkSheet {
  const ws: WorkSheet = {};
  let lastColumn = 0;
  rows.forEach((row, r) => {
    row.forEach((cell, c) => {
      if (cell !== null) {
        ws[utils.encode_cell({ r, c })] = cell;
        lastColumn = Math.max(lastColumn, c);
      }
    });
  });
  ws['!ref'] = utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: Math.max(rows.length - 1, 0), c: lastColumn },
  });
  ws['!cols'] = widths.map((wch) => ({ wch }));
  return ws;
}

export type WorkbookInput = {
  periodLabel: string;
  exportedAt: string;
  rows: readonly ExportRow[];
  summary: ExportSummary;
};

export const SUMMARY_COLUMNS = [
  'category',
  'income_rupees',
  'debits_rupees',
  'refunds_rupees',
  'net_spend_rupees',
] as const;

export const SUMMARY_NOTE =
  'Lending is not included. Linked refunds reduce their category’s spending and are not income.';

function summarySheet({
  periodLabel,
  exportedAt,
  summary,
}: WorkbookInput): WorkSheet {
  return sheet(
    [
      [text('Period'), text(periodLabel)],
      [text('Transactions'), count(summary.transactionCount)],
      [text('Exported'), text(exportedAt)],
      [],
      [text('Credits (excluding refunds)'), amount(summary.creditsPaise)],
      [text('Debits (net of refunds)'), amount(summary.debitsPaise)],
      [text('Net'), amount(summary.netPaise)],
      [],
      SUMMARY_COLUMNS.map(text),
      ...summary.categories.map((row) => [
        text(row.label),
        amount(row.incomePaise),
        amount(row.debitsPaise),
        amount(row.refundsPaise),
        amount(row.netSpendPaise),
      ]),
      [],
      [text(SUMMARY_NOTE)],
    ],
    [28, 16, 16, 16, 18],
  );
}

function transactionsSheet({ rows }: WorkbookInput): WorkSheet {
  return sheet(
    [
      EXPORT_COLUMNS.map(text),
      ...rows.map((row) => [
        day(row.date),
        text(row.type),
        amount(row.amountPaise),
        text(row.categoryName),
        text(row.paymentMode),
        row.note === '' ? null : text(row.note),
      ]),
    ],
    [12, 8, 14, 24, 12, 40],
  );
}

// The .xlsx file bytes. Throws RangeError if an amount can't be stored
// exactly.
export function buildWorkbook(input: WorkbookInput): Uint8Array {
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, summarySheet(input), 'Summary');
  utils.book_append_sheet(workbook, transactionsSheet(input), 'Transactions');
  const data: ArrayBuffer = write(workbook, {
    type: 'array',
    bookType: 'xlsx',
    bookSST: true,
    compression: true,
  });
  return new Uint8Array(data);
}
