// Budgets (docs/ARCHITECTURE.md, Section 7.5). Budget percentages are pure
// logic in src/lib/budget.ts (T1.3), not here.

import { and, asc, eq, isNull, ne } from 'drizzle-orm';

import { budgets, categories } from '../schema';
import {
  database,
  inTransaction,
  newId,
  RepositoryError,
  requireBoolean,
  requirePaise,
  requireText,
  softDeleteById,
  type Transaction,
} from './shared';

export type Budget = typeof budgets.$inferSelect;

export type NewBudgetInput = {
  categoryId: string;
  amountPaise: number;
  isActive?: boolean;
};

// The category is fixed once a budget is created.
export type BudgetChanges = Partial<Omit<NewBudgetInput, 'categoryId'>>;

const ID_MAX = 100;

// One active, live budget per category.
function assertNoOtherActiveBudget(
  tx: Transaction,
  categoryId: string,
  exceptId?: string,
): void {
  const active = tx
    .select({ id: budgets.id })
    .from(budgets)
    .where(
      and(
        eq(budgets.categoryId, categoryId),
        eq(budgets.isActive, true),
        isNull(budgets.deletedAt),
        exceptId === undefined ? undefined : ne(budgets.id, exceptId),
      ),
    )
    .get();
  if (active !== undefined) {
    throw new RepositoryError(
      'duplicate',
      'this category already has an active budget',
      'categoryId',
    );
  }
}

export function createBudget(input: NewBudgetInput): Budget {
  const categoryId = requireText(input.categoryId, 'categoryId', ID_MAX);
  const amountPaise = requirePaise(input.amountPaise);
  const isActive =
    input.isActive === undefined
      ? true
      : requireBoolean(input.isActive, 'isActive');

  return inTransaction((tx) => {
    // Section 7.5: debit or both categories only.
    const category = tx
      .select({ type: categories.type })
      .from(categories)
      .where(and(eq(categories.id, categoryId), isNull(categories.deletedAt)))
      .get();
    if (category === undefined) {
      throw new RepositoryError(
        'not_found',
        'category not found',
        'categoryId',
      );
    }
    if (category.type === 'credit') {
      throw new RepositoryError(
        'incompatible_category',
        'budgets need a debit or both category',
        'categoryId',
      );
    }
    if (isActive) {
      assertNoOtherActiveBudget(tx, categoryId);
    }
    const now = Date.now();
    return tx
      .insert(budgets)
      .values({
        id: newId(),
        categoryId,
        amountPaise,
        isActive,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })
      .returning()
      .get();
  });
}

export function updateBudget(id: string, changes: BudgetChanges): Budget {
  const set: Partial<Pick<Budget, 'amountPaise' | 'isActive'>> = {};
  if (changes.amountPaise !== undefined) {
    set.amountPaise = requirePaise(changes.amountPaise);
  }
  if (changes.isActive !== undefined) {
    set.isActive = requireBoolean(changes.isActive, 'isActive');
  }

  return inTransaction((tx) => {
    const existing = tx
      .select({ categoryId: budgets.categoryId, isActive: budgets.isActive })
      .from(budgets)
      .where(and(eq(budgets.id, id), isNull(budgets.deletedAt)))
      .get();
    if (existing === undefined) {
      throw new RepositoryError('not_found', 'budget not found');
    }
    if (set.isActive === true && !existing.isActive) {
      assertNoOtherActiveBudget(tx, existing.categoryId, id);
    }
    const updated = tx
      .update(budgets)
      .set({ ...set, updatedAt: Date.now() })
      .where(and(eq(budgets.id, id), isNull(budgets.deletedAt)))
      .returning()
      .get();
    if (updated === undefined) {
      throw new RepositoryError('not_found', 'budget not found');
    }
    return updated;
  });
}

// A missing id is `not_found`; an already deleted one is a no-op.
export function softDeleteBudget(id: string): void {
  softDeleteById(database(), budgets, id);
}

// Live budgets, oldest first.
export function listBudgets(): Budget[] {
  return database()
    .select()
    .from(budgets)
    .where(isNull(budgets.deletedAt))
    .orderBy(asc(budgets.createdAt), asc(budgets.id))
    .all();
}
