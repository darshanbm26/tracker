// Categories (docs/ARCHITECTURE.md, Sections 7.1 and 8.3).

import type Ionicons from '@expo/vector-icons/Ionicons';
import { and, asc, eq, isNull, max, ne, or, sql } from 'drizzle-orm';
import type { ComponentProps } from 'react';

import { orderCategories, orderFingerprint } from '../../lib/categories';
import { categoryColors, type CategoryColor } from '../../theme/colors';
import { budgets, categories, transactions } from '../schema';
import {
  database,
  inTransaction,
  newId,
  RepositoryError,
  requireBoolean,
  requireInteger,
  requireOneOf,
  requireText,
  softDeleteById,
  type Transaction,
} from './shared';

export type Category = typeof categories.$inferSelect;
export type CategoryType = Category['type'];
// Icon names from the app's single icon set (Ionicons). Checked by
// TypeScript; at runtime only "non-empty text" is checked.
export type CategoryIcon = ComponentProps<typeof Ionicons>['name'];

export type NewCategoryInput = {
  name: string;
  type: CategoryType;
  color: CategoryColor;
  icon: CategoryIcon;
};

export type CategoryChanges = Partial<
  NewCategoryInput & { sortOrder: number; isArchived: boolean }
>;

const NAME_MAX = 30;
const ICON_MAX = 100;

function requireIcon(value: unknown): string {
  return requireText(value, 'icon', ICON_MAX);
}

function requireColor(value: unknown): CategoryColor {
  return requireOneOf(value, categoryColors, 'color');
}

// Case-insensitive name per type among live categories, using the same
// ASCII-only lower() as the database index.
function assertNameAvailable(
  tx: Transaction,
  name: string,
  type: CategoryType,
  exceptId?: string,
): void {
  const clash = tx
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(
        sql`lower(${categories.name}) = lower(${name})`,
        eq(categories.type, type),
        isNull(categories.deletedAt),
        exceptId === undefined ? undefined : ne(categories.id, exceptId),
      ),
    )
    .get();
  if (clash !== undefined) {
    throw new RepositoryError(
      'duplicate',
      'a category with this name and type already exists',
      'name',
    );
  }
}

// A category can become type T only if every transaction (soft-deleted ones
// included) is compatible with T and, for `credit`, no budget uses it. A
// linked refund is stored as a credit but belongs with its original debit
// (Section 7.2), so it counts as a debit here.
function assertTypeChangeKeepsReferences(
  tx: Transaction,
  id: string,
  newType: CategoryType,
): void {
  if (newType === 'both') {
    return;
  }
  const effectiveType = sql`case when ${transactions.linkedTransactionId} is null then ${transactions.type} else 'debit' end`;
  const incompatibleTransaction = tx
    .select({ id: transactions.id })
    .from(transactions)
    .where(and(eq(transactions.categoryId, id), ne(effectiveType, newType)))
    .get();
  const budget =
    newType === 'credit'
      ? tx
          .select({ id: budgets.id })
          .from(budgets)
          .where(eq(budgets.categoryId, id))
          .get()
      : undefined;
  if (incompatibleTransaction !== undefined || budget !== undefined) {
    throw new RepositoryError(
      'incompatible_category',
      'existing records are not compatible with this category type',
      'type',
    );
  }
}

export function createCategory(input: NewCategoryInput): Category {
  const name = requireText(input.name, 'name', NAME_MAX);
  const type = requireOneOf(input.type, categories.type.enumValues, 'type');
  const color = requireColor(input.color);
  const icon = requireIcon(input.icon);

  return inTransaction((tx) => {
    assertNameAvailable(tx, name, type);
    const last = tx
      .select({ value: max(categories.sortOrder) })
      .from(categories)
      .where(isNull(categories.deletedAt))
      .get()?.value;
    const now = Date.now();
    return tx
      .insert(categories)
      .values({
        id: newId(),
        name,
        type,
        color,
        icon,
        sortOrder: (last ?? -1) + 1,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })
      .returning()
      .get();
  });
}

export function updateCategory(id: string, changes: CategoryChanges): Category {
  const set: Partial<
    Pick<
      Category,
      'name' | 'type' | 'color' | 'icon' | 'sortOrder' | 'isArchived'
    >
  > = {};
  if (changes.name !== undefined) {
    set.name = requireText(changes.name, 'name', NAME_MAX);
  }
  if (changes.type !== undefined) {
    set.type = requireOneOf(changes.type, categories.type.enumValues, 'type');
  }
  if (changes.color !== undefined) {
    set.color = requireColor(changes.color);
  }
  if (changes.icon !== undefined) {
    set.icon = requireIcon(changes.icon);
  }
  if (changes.sortOrder !== undefined) {
    set.sortOrder = requireInteger(changes.sortOrder, 'sortOrder', 0);
  }
  if (changes.isArchived !== undefined) {
    set.isArchived = requireBoolean(changes.isArchived, 'isArchived');
  }

  return inTransaction((tx) => {
    const existing = tx
      .select()
      .from(categories)
      .where(and(eq(categories.id, id), isNull(categories.deletedAt)))
      .get();
    if (existing === undefined) {
      throw new RepositoryError('not_found', 'category not found');
    }
    const name = set.name ?? existing.name;
    const type = set.type ?? existing.type;
    if (name !== existing.name || type !== existing.type) {
      assertNameAvailable(tx, name, type, id);
    }
    if (type !== existing.type) {
      assertTypeChangeKeepsReferences(tx, id, type);
    }
    const updated = tx
      .update(categories)
      .set({ ...set, updatedAt: Date.now() })
      .where(and(eq(categories.id, id), isNull(categories.deletedAt)))
      .returning()
      .get();
    if (updated === undefined) {
      throw new RepositoryError('not_found', 'category not found');
    }
    return updated;
  });
}

// Section 8.3: a category used by any transaction or budget (soft-deleted
// ones included, so history and undo stay intact) cannot be deleted; archive
// it instead. A missing id is `not_found`; an already deleted one is a no-op.
export function softDeleteCategory(id: string): void {
  inTransaction((tx) => {
    const reference = tx
      .select({ id: categories.id })
      .from(categories)
      .where(
        and(
          eq(categories.id, id),
          or(
            sql`exists (select 1 from ${transactions} where ${transactions.categoryId} = ${categories.id})`,
            sql`exists (select 1 from ${budgets} where ${budgets.categoryId} = ${categories.id})`,
          ),
        ),
      )
      .get();
    if (reference !== undefined) {
      throw new RepositoryError('in_use', 'category is in use; archive it');
    }
    softDeleteById(tx, categories, id);
  });
}

// Live categories (archived ones included, for history), in sort order.
export function listCategories(): Category[] {
  return database()
    .select()
    .from(categories)
    .where(isNull(categories.deletedAt))
    .orderBy(asc(categories.sortOrder), asc(categories.name))
    .all();
}

// Ids of categories used by any transaction or budget, soft-deleted ones and
// inactive budgets included: the same rule softDeleteCategory enforces. For
// display only; softDeleteCategory remains the final check.
export function listCategoryIdsInUse(): string[] {
  const db = database();
  const ids = new Set<string>();
  for (const row of db
    .selectDistinct({ id: transactions.categoryId })
    .from(transactions)
    .all()) {
    ids.add(row.id);
  }
  for (const row of db
    .selectDistinct({ id: budgets.categoryId })
    .from(budgets)
    .all()) {
    ids.add(row.id);
  }
  return [...ids];
}

// Sets the order of all live categories (archived ones included) in one
// transaction: `orderedIds` must list every live category id exactly once.
// `expectedFingerprint` is orderFingerprint() of the list the new order was
// computed from; if the live categories no longer match it (another change
// to the order, a type or the archived state), nothing is written and an
// `invalid_input` error on `order` is thrown, so the caller can reload.
// Only rows whose sort_order changes are written. Returns the live
// categories in their new order.
export function reorderCategories(
  expectedFingerprint: string,
  orderedIds: readonly string[],
): Category[] {
  return inTransaction((tx) => {
    const live = tx
      .select()
      .from(categories)
      .where(isNull(categories.deletedAt))
      .all();
    if (orderFingerprint(live) !== expectedFingerprint) {
      throw new RepositoryError(
        'invalid_input',
        'the category order has changed',
        'order',
      );
    }
    const byId = new Map(live.map((row) => [row.id, row]));
    if (
      orderedIds.length !== live.length ||
      new Set(orderedIds).size !== orderedIds.length ||
      orderedIds.some((id) => !byId.has(id))
    ) {
      throw new RepositoryError(
        'invalid_input',
        'the new order must list every category once',
        'order',
      );
    }
    const now = Date.now();
    orderedIds.forEach((id, index) => {
      if (byId.get(id)?.sortOrder !== index) {
        tx.update(categories)
          .set({ sortOrder: index, updatedAt: now })
          .where(and(eq(categories.id, id), isNull(categories.deletedAt)))
          .run();
      }
    });
    return orderCategories(
      tx.select().from(categories).where(isNull(categories.deletedAt)).all(),
    );
  });
}
