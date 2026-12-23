// Cycle spending summary and budget status (docs/ARCHITECTURE.md, Sections
// 7.2, 7.5 and 8.5). Lending entries are not transactions and never belong
// here; see lending.ts.
//
// Input contract: pass the live transactions of one cycle (filter them with
// isInCycle from cycle.ts first) and live budgets. Amounts are positive
// safe-integer paise. Totals are not limited by MAX_TRANSACTION_PAISE; they
// are only required to stay safe integers.
//
// Refunds: a refund is a credit with linkedTransactionId set. It reduces the
// net spend of its own row's category, in the cycle where it occurs, and is
// not income. A credit without a link is income, whatever its category
// (including the seeded "Refund" category). Net spend is signed: refunds in a
// cycle can exceed that cycle's debits.

import { sumPaise } from './money';

export type SpendTransaction = {
  type: 'credit' | 'debit';
  amountPaise: number;
  categoryId: string;
  linkedTransactionId: string | null;
};

export type CategorySpend = {
  categoryId: string;
  netSpendPaise: number;
};

export type SpendingSummary = {
  // Credits that are not refunds.
  creditsPaise: number;
  // Debits minus refunds.
  debitsPaise: number;
  // creditsPaise − debitsPaise.
  netPaise: number;
  // Categories with debits or refunds, by net spend descending, then by
  // categoryId.
  spendByCategory: CategorySpend[];
};

export type BudgetState = 'ok' | 'warning' | 'over';

export type BudgetStatus = {
  state: BudgetState;
  // Whole percent of the budget spent, rounded down and never below 0. For
  // display only: `state` is decided from exact integer comparisons.
  percent: number;
  // Budget minus net spend; negative when over budget.
  remainingPaise: number;
};

export type BudgetInput = {
  categoryId: string;
  amountPaise: number;
  isActive: boolean;
};

export type CategoryBudgetStatus = BudgetStatus & {
  categoryId: string;
  budgetPaise: number;
  netSpendPaise: number;
};

function compare<T extends number | string>(a: T, b: T): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function requireCategoryId(value: unknown): string {
  if (typeof value !== 'string' || value === '') {
    throw new RangeError('categoryId is required');
  }
  return value;
}

function requireAmount(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${field} must be positive safe-integer paise`);
  }
  return value;
}

// Totals for one cycle (Section 8.5).
export function summarizeSpending(
  transactions: readonly SpendTransaction[],
): SpendingSummary {
  const credits: number[] = [];
  const debits: number[] = [];
  const byCategory = new Map<string, number[]>();

  for (const transaction of transactions) {
    const amount = requireAmount(transaction.amountPaise, 'amountPaise');
    const categoryId = requireCategoryId(transaction.categoryId);
    const link = transaction.linkedTransactionId;
    if (link !== null && (typeof link !== 'string' || link === '')) {
      throw new RangeError('linkedTransactionId must be null or an id');
    }
    let spend: number;
    if (transaction.type === 'debit') {
      spend = amount;
    } else if (transaction.type === 'credit') {
      if (link === null) {
        credits.push(amount);
        continue;
      }
      spend = -amount;
    } else {
      throw new RangeError('transaction type is not valid');
    }
    debits.push(spend);
    const amounts = byCategory.get(categoryId) ?? [];
    amounts.push(spend);
    byCategory.set(categoryId, amounts);
  }

  const creditsPaise = sumPaise(credits);
  const debitsPaise = sumPaise(debits);
  const spendByCategory = [...byCategory].map(([categoryId, amounts]) => ({
    categoryId,
    netSpendPaise: sumPaise(amounts),
  }));
  spendByCategory.sort(
    (a, b) =>
      compare(b.netSpendPaise, a.netSpendPaise) ||
      compare(a.categoryId, b.categoryId),
  );
  return {
    creditsPaise,
    debitsPaise,
    netPaise: sumPaise([creditsPaise, -debitsPaise]),
    spendByCategory,
  };
}

// Section 7.5: warning at ≥ 80% and over budget at ≥ 100% of the budget.
// The thresholds are compared exactly in BigInt (5 × spend ≥ 4 × budget),
// never through the rounded percentage.
export function budgetStatus(
  netSpendPaise: number,
  budgetPaise: number,
): BudgetStatus {
  if (!Number.isSafeInteger(netSpendPaise)) {
    throw new RangeError('netSpendPaise must be safe-integer paise');
  }
  const budget = requireAmount(budgetPaise, 'budgetPaise');
  const spend = BigInt(netSpendPaise);
  const limit = BigInt(budget);
  const state: BudgetState =
    spend >= limit ? 'over' : spend * 5n >= limit * 4n ? 'warning' : 'ok';
  const percent = spend > 0n ? Number((spend * 100n) / limit) : 0;
  return {
    state,
    percent,
    remainingPaise: sumPaise([budget, -netSpendPaise]),
  };
}

// Status of every active budget against the cycle's spend by category. A
// budgeted category with no spend counts as 0. Output follows the order of
// `budgets`; inactive budgets are left out.
export function activeBudgetStatuses(
  budgets: readonly BudgetInput[],
  spendByCategory: readonly CategorySpend[],
): CategoryBudgetStatus[] {
  const spend = new Map<string, number>();
  for (const entry of spendByCategory) {
    const categoryId = requireCategoryId(entry.categoryId);
    if (spend.has(categoryId)) {
      throw new RangeError('spendByCategory lists a category twice');
    }
    spend.set(categoryId, entry.netSpendPaise);
  }
  const seen = new Set<string>();
  const statuses: CategoryBudgetStatus[] = [];
  for (const budget of budgets) {
    const categoryId = requireCategoryId(budget.categoryId);
    const budgetPaise = requireAmount(budget.amountPaise, 'amountPaise');
    if (typeof budget.isActive !== 'boolean') {
      throw new RangeError('isActive must be true or false');
    }
    if (!budget.isActive) {
      continue;
    }
    if (seen.has(categoryId)) {
      throw new RangeError('a category has more than one active budget');
    }
    seen.add(categoryId);
    const netSpendPaise = spend.get(categoryId) ?? 0;
    statuses.push({
      categoryId,
      budgetPaise,
      netSpendPaise,
      ...budgetStatus(netSpendPaise, budgetPaise),
    });
  }
  return statuses;
}
