// The Budgets screen and its form (docs/ARCHITECTURE.md, Sections 7.5, 8.5
// and 9; owner decisions T6.1 D2–D8). Pure: no React, no database.
//
// Progress comes only from summarizeSpending and activeBudgetStatuses
// (budget.ts), on the cycle's transactions chosen with isInCycle (cycle.ts):
// the same functions Home uses, so both screens agree. States are decided by
// budgetStatus's exact comparisons, never by the rounded percentage.

import {
  activeBudgetStatuses,
  summarizeSpending,
  type CategoryBudgetStatus,
  type SpendTransaction,
} from './budget';
import { isInCycle, type Cycle } from './cycle';
import { budgetLabel } from './home';
import { formatPaise, parseRupeesToPaise, sumPaise } from './money';
import { amountErrorMessage } from './transactionForm';

export type BudgetRecord = {
  id: string;
  categoryId: string;
  amountPaise: number;
  isActive: boolean;
};

export type BudgetCategory = {
  id: string;
  name: string;
  type: 'credit' | 'debit' | 'both';
  color: string;
  icon: string;
  sortOrder: number;
  isArchived: boolean;
};

export type BudgetTransaction = SpendTransaction & { occurredAt: number };

export type BudgetRowData = {
  budget: BudgetRecord;
  // Undefined only if the category could not be found.
  category: BudgetCategory | undefined;
  // This cycle's progress; null for a budget that is off.
  status: CategoryBudgetStatus | null;
};

export type BudgetsView = { active: BudgetRowData[]; off: BudgetRowData[] };

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Category sort order, then name, then id (D5). A missing category goes
// last.
function compareRows(a: BudgetRowData, b: BudgetRowData): number {
  const orderA = a.category?.sortOrder ?? Number.MAX_SAFE_INTEGER;
  const orderB = b.category?.sortOrder ?? Number.MAX_SAFE_INTEGER;
  return (
    (orderA < orderB ? -1 : orderA > orderB ? 1 : 0) ||
    compareText(a.category?.name ?? '', b.category?.name ?? '') ||
    compareText(a.budget.id, b.budget.id)
  );
}

// Every live budget with this cycle's progress: active ones first, then
// those turned off (D5). Pass live budgets, categories (archived included)
// and transactions; throws RangeError if a figure can't be represented
// safely, so the screen shows an error instead of a wrong amount.
export function budgetsView(
  budgets: readonly BudgetRecord[],
  categories: readonly BudgetCategory[],
  transactions: readonly BudgetTransaction[],
  cycle: Cycle,
): BudgetsView {
  const inCycle = transactions.filter((t) => isInCycle(t.occurredAt, cycle));
  const { spendByCategory } = summarizeSpending(inCycle);
  const statusById = new Map(
    activeBudgetStatuses(budgets, spendByCategory).map((s) => [
      s.categoryId,
      s,
    ]),
  );
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const rows = budgets
    .map((budget) => ({
      budget,
      category: categoryById.get(budget.categoryId),
      status: budget.isActive
        ? (statusById.get(budget.categoryId) ?? null)
        : null,
    }))
    .sort(compareRows);
  return {
    active: rows.filter((row) => row.budget.isActive),
    off: rows.filter((row) => !row.budget.isActive),
  };
}

// Home's label ("80% of ₹5,000 · Near budget", "… · Budget reached",
// "… · Over by ₹1,000"), plus what is left while under the budget.
export function budgetDetail(status: CategoryBudgetStatus): string {
  const label = budgetLabel(status);
  return status.remainingPaise > 0
    ? `${label} · ${formatPaise(status.remainingPaise)} left`
    : label;
}

// ---- The form ---------------------------------------------------------------

// Categories a new budget can use (D2, D8): live, not archived, debit or
// both, and without any live budget (an off one included: it is turned back
// on instead). In category order.
export function eligibleCategories<T extends BudgetCategory>(
  categories: readonly T[],
  budgets: readonly Pick<BudgetRecord, 'categoryId'>[],
): T[] {
  const budgeted = new Set(budgets.map((b) => b.categoryId));
  return categories
    .filter((c) => !c.isArchived && c.type !== 'credit' && !budgeted.has(c.id))
    .sort(
      (a, b) =>
        a.sortOrder - b.sortOrder ||
        compareText(a.name, b.name) ||
        compareText(a.id, b.id),
    );
}

export type BudgetCategoryError =
  'missing' | 'not_found' | 'archived' | 'credit' | 'has_budget';

export function checkBudgetCategory(
  categoryId: string | null,
  categories: readonly BudgetCategory[],
  budgets: readonly Pick<BudgetRecord, 'categoryId'>[],
): BudgetCategoryError | null {
  if (categoryId === null) {
    return 'missing';
  }
  const category = categories.find((c) => c.id === categoryId);
  if (category === undefined) {
    return 'not_found';
  }
  if (category.isArchived) {
    return 'archived';
  }
  if (category.type === 'credit') {
    return 'credit';
  }
  return budgets.some((b) => b.categoryId === categoryId) ? 'has_budget' : null;
}

export function budgetCategoryErrorMessage(error: BudgetCategoryError): string {
  switch (error) {
    case 'missing':
      return 'Choose a category.';
    case 'not_found':
      return 'That category no longer exists. Choose another.';
    case 'archived':
      return 'That category was archived. Choose another.';
    case 'credit':
      return 'Budgets are for spending categories. Choose another.';
    case 'has_budget':
      return 'That category already has a budget. Edit it from the Budgets list instead.';
  }
}

// 'unsafe': valid, but with this budget some cycle's figures could leave
// the safe-integer range (D4).
export type BudgetAmountError =
  | 'empty'
  | 'invalid_format'
  | 'comma'
  | 'too_many_decimals'
  | 'not_positive'
  | 'too_large'
  | 'unsafe';

// No business maximum (D4): only parseRupeesToPaise's safe-integer bound.
// As in the Add form, a comma gets its own message.
export function checkBudgetAmount(
  text: string,
): { ok: true; paise: number } | { ok: false; error: BudgetAmountError } {
  const result = parseRupeesToPaise(text);
  if (!result.ok && result.error === 'invalid_format' && text.includes(',')) {
    return { ok: false, error: 'comma' };
  }
  return result;
}

export function budgetAmountErrorMessage(error: BudgetAmountError): string {
  switch (error) {
    case 'too_large':
      return 'That amount is too large.';
    case 'unsafe':
      return 'With this amount, the budget’s figures would be too large to calculate. Enter a smaller amount.';
    default:
      return amountErrorMessage(error);
  }
}

// True if every figure for this budget stays a safe integer in any cycle:
// the budget plus every live amount of the category's transactions. Net
// spend and "remaining" in any cycle are bounded by that sum (D4).
export function isBudgetArithmeticSafe(
  amountPaise: number,
  categoryId: string,
  transactions: readonly BudgetTransaction[],
): boolean {
  try {
    sumPaise([
      amountPaise,
      ...transactions
        .filter((t) => t.categoryId === categoryId)
        .map((t) => t.amountPaise),
    ]);
    return true;
  } catch {
    return false;
  }
}

export type BudgetFormErrors = {
  category?: BudgetCategoryError;
  amount?: BudgetAmountError;
};

export type BudgetCheck =
  | { ok: true; categoryId: string; amountPaise: number }
  | { ok: false; errors: BudgetFormErrors };

// A new budget: the category must be eligible right now (D2).
export function validateNewBudget(
  values: { categoryId: string | null; amountText: string },
  categories: readonly BudgetCategory[],
  budgets: readonly BudgetRecord[],
  transactions: readonly BudgetTransaction[],
): BudgetCheck {
  return finish(
    values.categoryId,
    checkBudgetCategory(values.categoryId, categories, budgets),
    values.amountText,
    transactions,
  );
}

// A changed amount for an existing budget, whose category is fixed.
export function validateBudgetAmount(
  categoryId: string,
  amountText: string,
  transactions: readonly BudgetTransaction[],
): BudgetCheck {
  return finish(categoryId, null, amountText, transactions);
}

function finish(
  categoryId: string | null,
  categoryError: BudgetCategoryError | null,
  amountText: string,
  transactions: readonly BudgetTransaction[],
): BudgetCheck {
  const errors: BudgetFormErrors = {};
  if (categoryError !== null) {
    errors.category = categoryError;
  }
  const amount = checkBudgetAmount(amountText);
  if (!amount.ok) {
    errors.amount = amount.error;
  } else if (
    categoryId !== null &&
    !isBudgetArithmeticSafe(amount.paise, categoryId, transactions)
  ) {
    errors.amount = 'unsafe';
  }
  if (categoryId === null || !amount.ok || Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, categoryId, amountPaise: amount.paise };
}
