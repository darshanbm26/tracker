// The Transactions list: search, filters, grouping by day and daily totals
// (docs/ARCHITECTURE.md, Sections 7.2 and 9; owner decisions T3.2 D2–D5,
// D11 and D14). Pure functions: no React and no database imports.
//
// Every active filter must match (AND). Search looks at the note only,
// ignoring case. The date range is inclusive at both ends, in local
// calendar days: a transaction matches when its local date is on or after
// `from` and on or before `to` (that is, before the start of the day after
// `to`). The type filter uses the stored type, so refunds are credits.

import { compareLocalDates, localDateOf, type LocalDate } from './dates';
import { sumPaise } from './money';
import type { PaymentMode, TransactionType } from './transactionForm';

export type ListTransaction = {
  id: string;
  type: TransactionType;
  amountPaise: number;
  categoryId: string;
  occurredAt: number;
  createdAt: number;
  note: string | null;
  paymentMode: PaymentMode;
  linkedTransactionId: string | null;
};

export type TransactionFilters = {
  query: string;
  type: TransactionType | null;
  categoryId: string | null;
  paymentMode: PaymentMode | null;
  from: LocalDate | null;
  to: LocalDate | null;
};

export const NO_FILTERS: TransactionFilters = {
  query: '',
  type: null,
  categoryId: null,
  paymentMode: null,
  from: null,
  to: null,
};

export type DayGroup<T extends ListTransaction> = {
  // "YYYY-MM-DD", unique per group.
  key: string;
  date: LocalDate;
  // Credits (refunds included) minus debits, for the rows in the group.
  netPaise: number;
  data: T[];
};

// Lower-cased and trimmed; an empty result means "no search".
export function normalizeQuery(query: string): string {
  return query.trim().toLowerCase();
}

// The number of active filters, search included.
export function activeFilterCount(filters: TransactionFilters): number {
  return [
    normalizeQuery(filters.query) !== '',
    filters.type !== null,
    filters.categoryId !== null,
    filters.paymentMode !== null,
    filters.from !== null || filters.to !== null,
  ].filter(Boolean).length;
}

// True when both ends are set and `from` is after `to`.
export function isInvalidRange(filters: TransactionFilters): boolean {
  return (
    filters.from !== null &&
    filters.to !== null &&
    compareLocalDates(filters.from, filters.to) > 0
  );
}

export function matchesFilters(
  transaction: ListTransaction,
  filters: TransactionFilters,
): boolean {
  const query = normalizeQuery(filters.query);
  if (query !== '' && !(transaction.note ?? '').toLowerCase().includes(query)) {
    return false;
  }
  if (filters.type !== null && transaction.type !== filters.type) {
    return false;
  }
  if (
    filters.categoryId !== null &&
    transaction.categoryId !== filters.categoryId
  ) {
    return false;
  }
  if (
    filters.paymentMode !== null &&
    transaction.paymentMode !== filters.paymentMode
  ) {
    return false;
  }
  if (filters.from !== null || filters.to !== null) {
    const day = localDateOf(transaction.occurredAt);
    if (filters.from !== null && compareLocalDates(day, filters.from) < 0) {
      return false;
    }
    if (filters.to !== null && compareLocalDates(day, filters.to) > 0) {
      return false;
    }
  }
  return true;
}

// The rows matching every active filter; none for an invalid date range.
export function filterTransactions<T extends ListTransaction>(
  rows: readonly T[],
  filters: TransactionFilters,
): T[] {
  if (isInvalidRange(filters)) {
    return [];
  }
  return rows.filter((row) => matchesFilters(row, filters));
}

// Newest first: by occurred_at, then created_at, then id (all descending),
// the transaction repository's order.
export function sortTransactions<T extends ListTransaction>(
  rows: readonly T[],
): T[] {
  return [...rows].sort(
    (a, b) =>
      b.occurredAt - a.occurredAt ||
      b.createdAt - a.createdAt ||
      (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
  );
}

function dayKey(date: LocalDate): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.year}-${pad(date.month)}-${pad(date.day)}`;
}

// The rows grouped by local calendar date, newest day first, with each
// day's net: ordinary credits plus refunds minus debits.
export function groupByDay<T extends ListTransaction>(
  rows: readonly T[],
): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  for (const row of sortTransactions(rows)) {
    const date = localDateOf(row.occurredAt);
    const key = dayKey(date);
    const last = groups.at(-1);
    if (last !== undefined && last.key === key) {
      last.data.push(row);
    } else {
      groups.push({ key, date, netPaise: 0, data: [row] });
    }
  }
  for (const group of groups) {
    group.netPaise = sumPaise(
      group.data.map((row) =>
        row.type === 'credit' ? row.amountPaise : -row.amountPaise,
      ),
    );
  }
  return groups;
}

export function isRefund(transaction: ListTransaction): boolean {
  return transaction.linkedTransactionId !== null;
}

// The live refunded total of each original, from all live rows (not only
// the filtered ones).
export function refundedTotals(
  rows: readonly ListTransaction[],
): Map<string, number> {
  const amounts = new Map<string, number[]>();
  for (const row of rows) {
    if (row.linkedTransactionId !== null) {
      const list = amounts.get(row.linkedTransactionId) ?? [];
      list.push(row.amountPaise);
      amounts.set(row.linkedTransactionId, list);
    }
  }
  return new Map(
    [...amounts].map(([id, list]) => [id, sumPaise(list)] as const),
  );
}
