// Home summary (docs/ARCHITECTURE.md, Sections 7.4, 7.5, 8.5 and 9; owner
// decisions T4.2 D1–D7). Pure functions: no React and no database imports.
// They only combine the existing helpers: cycles from cycle.ts, totals and
// budgets from budget.ts, lending from lending.ts, ordering and refunded
// totals from transactionList.ts. No new money or calendar arithmetic.
//
// - A transaction belongs to the cycle that contains its occurredAt.
// - Budget amounts have no history and apply to every cycle (Section 7.5),
//   so every cycle, past ones included, is compared with the current
//   budget settings.
// - Lending is the current outstanding position (entries up to now),
//   independent of the selected cycle, and never part of the totals.

import {
  activeBudgetStatuses,
  summarizeSpending,
  type BudgetInput,
  type CategoryBudgetStatus,
  type SpendingSummary,
} from './budget';
import {
  formatCycleLabel,
  getCycle,
  isInCycle,
  startOfLocalDay,
  type Cycle,
  type CycleRule,
} from './cycle';
import { addDays, localDateOf, toPickerDate } from './dates';
import {
  lendingTotals,
  type LendingTotals,
  type PersonLendingAmount,
} from './lending';
import { formatPaise } from './money';
import { sortTransactions, type ListTransaction } from './transactionList';

// ---------------------------------------------------------------------------
// Cycle selection and navigation.
// ---------------------------------------------------------------------------

// 'current' follows the clock; a number is the start of a chosen cycle.
export type CycleSelection = 'current' | number;

export type CyclePeriod = 'past' | 'current' | 'future';

export type CycleLimits = { earliest: Cycle; current: Cycle; latest: Cycle };

export type SelectedCycle = {
  cycle: Cycle;
  period: CyclePeriod;
  // The selections for ‹ and ›, or null at a limit.
  previous: CycleSelection | null;
  next: CycleSelection | null;
};

// From the cycle of the earliest transaction (or the current cycle, if
// that is earlier or there are none) to the cycle containing the later of
// now and the latest transaction, so a tomorrow-dated entry stays reachable.
export function cycleLimits(
  rules: readonly CycleRule[],
  occurredAts: readonly number[],
  now: number,
): CycleLimits {
  const current = getCycle(now, rules);
  let earliestTime = now;
  let latestTime = now;
  for (const time of occurredAts) {
    earliestTime = Math.min(earliestTime, time);
    latestTime = Math.max(latestTime, time);
  }
  return {
    earliest: getCycle(earliestTime, rules),
    current,
    latest: getCycle(latestTime, rules),
  };
}

// Resolves a selection to a cycle inside the limits. A selection outside
// them (for example after the only transaction of an old cycle was deleted)
// becomes the nearest limit.
export function selectCycle(
  rules: readonly CycleRule[],
  occurredAts: readonly number[],
  now: number,
  selection: CycleSelection,
): SelectedCycle {
  const limits = cycleLimits(rules, occurredAts, now);
  const { earliest, current, latest } = limits;
  let cycle = selection === 'current' ? current : getCycle(selection, rules);
  if (cycle.start < earliest.start) {
    cycle = earliest;
  } else if (cycle.start > latest.start) {
    cycle = latest;
  }
  const toSelection = (other: Cycle): CycleSelection =>
    other.start === current.start ? 'current' : other.start;
  return {
    cycle,
    period:
      cycle.start === current.start
        ? 'current'
        : cycle.start < current.start
          ? 'past'
          : 'future',
    previous:
      cycle.start > earliest.start
        ? toSelection(getCycle(cycle.start - 1, rules))
        : null,
    next:
      cycle.start < latest.start
        ? toSelection(getCycle(cycle.end, rules))
        : null,
  };
}

// The Section 8.2 label, with years added when the cycle isn't entirely in
// the current year: "1 Dec – 31 Dec", "1 Nov – 30 Nov 2025" or
// "10 Dec 2026 – 9 Jan 2027".
export function cycleTitle(cycle: Cycle, now: number): string {
  const label = formatCycleLabel(cycle);
  const startYear = localDateOf(cycle.start).year;
  const endYear = localDateOf(cycle.end - 1).year;
  if (startYear === endYear && endYear === localDateOf(now).year) {
    return label;
  }
  if (startYear === endYear) {
    return `${label} ${endYear}`;
  }
  const [first, last] = label.split(' – ');
  return `${first} ${startYear} – ${last} ${endYear}`;
}

// The first instant of the next local day (days may be 23 or 25 hours).
export function nextLocalMidnight(now: number): number {
  const tomorrow = addDays(localDateOf(now), 1);
  return startOfLocalDay(toPickerDate(tomorrow).getTime());
}

// ---------------------------------------------------------------------------
// The selected cycle's summary.
// ---------------------------------------------------------------------------

function compare<T extends number | string>(a: T, b: T): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export type CategoryRow = {
  categoryId: string;
  // Debits minus refunds in this cycle; 0 for a budgeted category with none.
  netSpendPaise: number;
  // The active budget's status, or null when the category has none.
  budget: CategoryBudgetStatus | null;
};

export type CycleSummary<T extends ListTransaction> = {
  totals: SpendingSummary;
  // Categories with spending or refunds, then budgeted categories without
  // any, all by net spend descending, then by categoryId.
  categories: CategoryRow[];
  transactionCount: number;
  // The newest five, in the Transactions list order.
  recent: T[];
};

export function cycleSummary<T extends ListTransaction>(
  cycle: Cycle,
  transactions: readonly T[],
  budgets: readonly BudgetInput[],
): CycleSummary<T> {
  const inCycle = transactions.filter((transaction) =>
    isInCycle(transaction.occurredAt, cycle),
  );
  const totals = summarizeSpending(inCycle);
  const statuses = activeBudgetStatuses(budgets, totals.spendByCategory);
  const statusById = new Map(
    statuses.map((status) => [status.categoryId, status]),
  );
  const categories: CategoryRow[] = totals.spendByCategory.map((spend) => ({
    ...spend,
    budget: statusById.get(spend.categoryId) ?? null,
  }));
  const withSpend = new Set(categories.map((row) => row.categoryId));
  for (const status of statuses) {
    if (!withSpend.has(status.categoryId)) {
      categories.push({
        categoryId: status.categoryId,
        netSpendPaise: 0,
        budget: status,
      });
    }
  }
  categories.sort(
    (a, b) =>
      compare(b.netSpendPaise, a.netSpendPaise) ||
      compare(a.categoryId, b.categoryId),
  );
  return {
    totals,
    categories,
    transactionCount: inCycle.length,
    recent: sortTransactions(inCycle).slice(0, 5),
  };
}

// ---------------------------------------------------------------------------
// Budgets and lending.
// ---------------------------------------------------------------------------

// The width of a progress bar, in percent: the actual percentage, capped at
// 100 so the bar stays inside its track.
export function budgetBarPercent(status: CategoryBudgetStatus): number {
  return Math.min(status.percent, 100);
}

// "64% of ₹5,000", "85% of ₹5,000 · Near budget", "100% of ₹5,000 ·
// Budget reached" or "120% of ₹5,000 · Over by ₹1,000". The state comes
// from budgetStatus's exact comparisons, not from the rounded percentage.
export function budgetLabel(status: CategoryBudgetStatus): string {
  const base = `${status.percent}% of ${formatPaise(status.budgetPaise)}`;
  if (status.state === 'warning') {
    return `${base} · Near budget`;
  }
  if (status.state === 'over') {
    return status.remainingPaise === 0
      ? `${base} · Budget reached`
      : `${base} · Over by ${formatPaise(-status.remainingPaise)}`;
  }
  return base;
}

export type LendingEntryAt = PersonLendingAmount & { occurredAt: number };

// Current outstanding lending (owner decision T4.2 D6): live entries up to
// `now`, netted per person. Future-dated entries are left out.
export function outstandingLending(
  entries: readonly LendingEntryAt[],
  now: number,
): LendingTotals {
  return lendingTotals(entries.filter((entry) => entry.occurredAt <= now));
}
