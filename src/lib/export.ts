// CSV and XLSX export contents (docs/ARCHITECTURE.md, Sections 7.2, 8, 10
// and 11; task T8.1). Pure: no React, no database, no native modules.
//
// - Periods: the current salary cycle, a chosen cycle (both from cycle.ts
//   through home.ts, so historical start days apply), an inclusive range of
//   local calendar dates (the Transactions filter's rule), or everything.
// - Rows: live transactions in the period, oldest first (occurredAt, then
//   createdAt, then id), with the six Section 11 columns. Dates are local
//   YYYY-MM-DD; the time of day isn't exported. A refund keeps its stored
//   type, credit, and its category: the six columns carry no refund link.
// - Summary: totals from summarizeSpending (refunds reduce spending and are
//   not income) and per-category income, debits and refunds with checked
//   integer sums. Lending entries are a separate table and never appear.
// - A transaction whose category can't be found stops the export: no
//   substitute name is invented.
//
// These files are reports, not backups: refund links and times of day are
// not kept, so they can't restore the data exactly.

import { summarizeSpending } from './budget';
import { guardFormula, toCsv } from './csv';
import type { CycleRule } from './cycle';
import {
  compareLocalDates,
  isValidLocalDate,
  localDateOf,
  type LocalDate,
} from './dates';
import { selectCycle, type CycleSelection, type SelectedCycle } from './home';
import { formatPaiseDecimal, sumPaise } from './money';
import {
  filterTransactions,
  NO_FILTERS,
  type ListTransaction,
} from './transactionList';

export type ExportFormat = 'csv' | 'xlsx';

export type ExportPeriod =
  | { kind: 'current' }
  | { kind: 'cycle'; selection: CycleSelection }
  | { kind: 'range'; from: LocalDate; to: LocalDate }
  | { kind: 'everything' };

export type ExportCategory = {
  id: string;
  name: string;
  type: 'credit' | 'debit' | 'both';
};

export const EXPORT_COLUMNS = [
  'date',
  'type',
  'amount_rupees',
  'category',
  'payment_mode',
  'note',
] as const;

export const EXPORT_MIME_TYPES: Record<ExportFormat, string> = {
  csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

// "2026-12-24".
export function isoDate(date: LocalDate): string {
  return `${pad(date.year, 4)}-${pad(date.month)}-${pad(date.day)}`;
}

// "24 Dec 2026".
function longDate(date: LocalDate): string {
  return `${date.day} ${MONTHS[date.month - 1]} ${date.year}`;
}

function dateSpan(first: LocalDate, last: LocalDate): string {
  return compareLocalDates(first, last) === 0
    ? longDate(first)
    : `${longDate(first)} – ${longDate(last)}`;
}

export type ResolvedPeriod<T extends ListTransaction> = {
  // Shown to the user and written to the Summary sheet.
  label: string;
  // Part of the file name: ASCII letters, digits and hyphens.
  slug: string;
  // Identifies the exact period, to notice a change before sharing.
  key: string;
  // The chosen cycle and its neighbours (cycle periods only).
  selected: SelectedCycle | null;
  // The live transactions in the period, in the input order.
  transactions: T[];
};

export type PeriodResult<T extends ListTransaction> =
  | { ok: true; period: ResolvedPeriod<T> }
  | { ok: false; error: 'invalid_range' };

function cyclePeriod<T extends ListTransaction>(
  selected: SelectedCycle,
  current: boolean,
  transactions: readonly T[],
): ResolvedPeriod<T> {
  const { cycle } = selected;
  const first = localDateOf(cycle.start);
  const last = localDateOf(cycle.end - 1);
  return {
    label: `${current ? 'Current salary cycle' : 'Salary cycle'}: ${dateSpan(first, last)}`,
    slug: `${isoDate(first)}-to-${isoDate(last)}`,
    key: `cycle:${cycle.start}:${cycle.end}`,
    selected,
    transactions: transactions.filter(
      (row) => row.occurredAt >= cycle.start && row.occurredAt < cycle.end,
    ),
  };
}

// Resolves a period against the cycle rules and live transactions at
// `now`. An invalid or reversed date range is refused.
export function resolveExportPeriod<T extends ListTransaction>(
  period: ExportPeriod,
  rules: readonly CycleRule[],
  transactions: readonly T[],
  now: number,
): PeriodResult<T> {
  const times = transactions.map((row) => row.occurredAt);
  switch (period.kind) {
    case 'current':
      return {
        ok: true,
        period: cyclePeriod(
          selectCycle(rules, times, now, 'current'),
          true,
          transactions,
        ),
      };
    case 'cycle':
      return {
        ok: true,
        period: cyclePeriod(
          selectCycle(rules, times, now, period.selection),
          false,
          transactions,
        ),
      };
    case 'range': {
      const { from, to } = period;
      if (
        !isValidLocalDate(from) ||
        !isValidLocalDate(to) ||
        compareLocalDates(from, to) > 0
      ) {
        return { ok: false, error: 'invalid_range' };
      }
      return {
        ok: true,
        period: {
          label: dateSpan(from, to),
          slug: `${isoDate(from)}-to-${isoDate(to)}`,
          key: `range:${isoDate(from)}:${isoDate(to)}`,
          selected: null,
          transactions: filterTransactions(transactions, {
            ...NO_FILTERS,
            from,
            to,
          }),
        },
      };
    }
    case 'everything':
      return {
        ok: true,
        period: {
          label: 'Everything',
          slug: 'everything',
          key: 'everything',
          selected: null,
          transactions: [...transactions],
        },
      };
  }
}

// ---------------------------------------------------------------------------
// Rows.
// ---------------------------------------------------------------------------

export type ExportRow = {
  date: LocalDate;
  type: ListTransaction['type'];
  amountPaise: number;
  categoryName: string;
  paymentMode: ListTransaction['paymentMode'];
  note: string;
};

export type ExportFailure = 'missing_category';

export type RowsResult =
  { ok: true; rows: ExportRow[] } | { ok: false; error: ExportFailure };

// Oldest first: occurredAt, then createdAt, then id, all ascending.
export function sortOldestFirst<T extends ListTransaction>(
  rows: readonly T[],
): T[] {
  return [...rows].sort(
    (a, b) =>
      a.occurredAt - b.occurredAt ||
      a.createdAt - b.createdAt ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

export function exportRows(
  transactions: readonly ListTransaction[],
  categoryById: ReadonlyMap<string, ExportCategory>,
): RowsResult {
  const rows: ExportRow[] = [];
  for (const row of sortOldestFirst(transactions)) {
    const category = categoryById.get(row.categoryId);
    if (category === undefined) {
      return { ok: false, error: 'missing_category' };
    }
    rows.push({
      date: localDateOf(row.occurredAt),
      type: row.type,
      amountPaise: row.amountPaise,
      categoryName: category.name,
      paymentMode: row.paymentMode,
      note: row.note ?? '',
    });
  }
  return { ok: true, rows };
}

// The CSV file text (Section 11 columns; formula guard on category and
// note, the only user-entered fields).
export function buildCsv(rows: readonly ExportRow[]): string {
  return toCsv([
    [...EXPORT_COLUMNS],
    ...rows.map((row) => [
      isoDate(row.date),
      row.type,
      formatPaiseDecimal(row.amountPaise),
      guardFormula(row.categoryName),
      row.paymentMode,
      guardFormula(row.note),
    ]),
  ]);
}

// ---------------------------------------------------------------------------
// Summary.
// ---------------------------------------------------------------------------

export type SummaryCategory = {
  categoryId: string;
  // The category name; when two categories in the summary share a name
  // (ignoring case), their type is added, then a number if still needed.
  label: string;
  // Credits without a refund link.
  incomePaise: number;
  debitsPaise: number;
  // Linked refunds.
  refundsPaise: number;
  // debits − refunds, as summarizeSpending gives it.
  netSpendPaise: number;
};

export type ExportSummary = {
  transactionCount: number;
  // Credits excluding linked refunds.
  creditsPaise: number;
  // Debits net of linked refunds.
  debitsPaise: number;
  netPaise: number;
  // By net spend, then income (both highest first), then label, then id.
  categories: SummaryCategory[];
};

export type SummaryResult =
  { ok: true; summary: ExportSummary } | { ok: false; error: ExportFailure };

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function labelsFor(categories: readonly ExportCategory[]): Map<string, string> {
  const byName = new Map<string, ExportCategory[]>();
  for (const category of categories) {
    const key = category.name.toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), category]);
  }
  const labels = new Map<string, string>();
  for (const group of byName.values()) {
    if (group.length === 1) {
      labels.set(group[0].id, group[0].name);
      continue;
    }
    const byType = new Map<string, ExportCategory[]>();
    for (const category of group) {
      byType.set(category.type, [
        ...(byType.get(category.type) ?? []),
        category,
      ]);
    }
    for (const same of byType.values()) {
      const ordered = [...same].sort((a, b) => compareText(a.id, b.id));
      ordered.forEach((category, index) => {
        const typed = `${category.name} (${category.type})`;
        labels.set(
          category.id,
          ordered.length === 1 ? typed : `${typed} (${index + 1})`,
        );
      });
    }
  }
  return labels;
}

export function exportSummary(
  transactions: readonly ListTransaction[],
  categoryById: ReadonlyMap<string, ExportCategory>,
): SummaryResult {
  const groups = new Map<
    string,
    { income: number[]; debits: number[]; refunds: number[] }
  >();
  for (const row of transactions) {
    if (!categoryById.has(row.categoryId)) {
      return { ok: false, error: 'missing_category' };
    }
    const group = groups.get(row.categoryId) ?? {
      income: [],
      debits: [],
      refunds: [],
    };
    if (row.type === 'debit') {
      group.debits.push(row.amountPaise);
    } else if (row.linkedTransactionId === null) {
      group.income.push(row.amountPaise);
    } else {
      group.refunds.push(row.amountPaise);
    }
    groups.set(row.categoryId, group);
  }

  const totals = summarizeSpending(transactions);
  const netById = new Map(
    totals.spendByCategory.map((row) => [row.categoryId, row.netSpendPaise]),
  );
  const used = [...groups.keys()].map(
    (id) => categoryById.get(id) as ExportCategory,
  );
  const labels = labelsFor(used);

  const categories: SummaryCategory[] = [...groups].map(
    ([categoryId, group]) => {
      const debitsPaise = sumPaise(group.debits);
      const refundsPaise = sumPaise(group.refunds);
      const netSpendPaise = sumPaise([debitsPaise, -refundsPaise]);
      if (netSpendPaise !== (netById.get(categoryId) ?? 0)) {
        throw new Error('export summary disagrees with summarizeSpending');
      }
      return {
        categoryId,
        label: labels.get(categoryId) as string,
        incomePaise: sumPaise(group.income),
        debitsPaise,
        refundsPaise,
        netSpendPaise,
      };
    },
  );
  if (
    sumPaise(categories.map((row) => row.incomePaise)) !== totals.creditsPaise
  ) {
    throw new Error('export summary disagrees with summarizeSpending');
  }
  categories.sort(
    (a, b) =>
      b.netSpendPaise - a.netSpendPaise ||
      b.incomePaise - a.incomePaise ||
      compareText(a.label, b.label) ||
      compareText(a.categoryId, b.categoryId),
  );
  return {
    ok: true,
    summary: {
      transactionCount: transactions.length,
      creditsPaise: totals.creditsPaise,
      debitsPaise: totals.debitsPaise,
      netPaise: totals.netPaise,
      categories,
    },
  };
}

// ---------------------------------------------------------------------------
// Files.
// ---------------------------------------------------------------------------

// "2026-12-24 18:30", local time.
export function formatExportedAt(now: number): string {
  const date = new Date(now);
  return `${isoDate(localDateOf(now))} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// "tracker-2026-11-10-to-2026-12-09-20261224-183005.csv"; `attempt` adds a
// suffix ("-2", "-3", …) when a name is already taken.
export function exportFileName(
  format: ExportFormat,
  slug: string,
  now: number,
  attempt = 0,
): string {
  const date = new Date(now);
  const stamp =
    `${pad(date.getFullYear(), 4)}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  const suffix = attempt > 0 ? `-${attempt + 1}` : '';
  return `tracker-${slug}-${stamp}${suffix}.${format}`;
}

const EXPORT_FILE = /^tracker-[a-z0-9-]+\.(csv|xlsx)$/;

export function isExportFileName(name: string): boolean {
  return EXPORT_FILE.test(name);
}

// Exports are kept for at least this long after they were written, so an
// app that received one has time to read it.
export const EXPORT_RETENTION_MS = 24 * 60 * 60 * 1000;

export type CachedFile = { name: string; modifiedAt: number | null };

// The files to remove: Tracker's own export files written at least
// EXPORT_RETENTION_MS ago, except those in `keep` (in use). A file with an
// unknown or future time is kept.
export function staleExportFiles(
  files: readonly CachedFile[],
  now: number,
  keep: ReadonlySet<string>,
): string[] {
  return files
    .filter(
      (file) =>
        isExportFileName(file.name) &&
        !keep.has(file.name) &&
        file.modifiedAt !== null &&
        file.modifiedAt <= now &&
        now - file.modifiedAt >= EXPORT_RETENTION_MS,
    )
    .map((file) => file.name);
}
