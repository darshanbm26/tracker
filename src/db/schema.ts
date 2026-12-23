// Database schema for every table in docs/ARCHITECTURE.md, Section 7.
//
// SQLite enforces structural rules here: NOT NULL, allowed values, positive
// integer paise, 0/1 flags, foreign keys and "one live row" uniqueness.
// Business rules (text lengths, the maximum amount, category-type
// compatibility, refund category matching, budget category type) are
// enforced by later repository and validation code, not by SQLite.

import { sql, type SQL } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';

const categoryTypes = ['credit', 'debit', 'both'] as const;
const transactionTypes = ['credit', 'debit'] as const;
const paymentModes = ['upi', 'cash', 'card', 'bank', 'other'] as const;
const lendingDirections = [
  'lent',
  'received_back',
  'borrowed',
  'paid_back',
] as const;

// Columns shared by every table (Section 7 conventions).
// Values are Unix epoch milliseconds; deleted_at marks a soft delete.
const timestamps = {
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  deletedAt: integer('deleted_at'),
};

// `column IN ('a', 'b', ...)` from a fixed list of string constants.
function isOneOf(column: AnySQLiteColumn, values: readonly string[]): SQL {
  return sql`${column} IN (${sql.raw(values.map((v) => `'${v}'`).join(', '))})`;
}

// Money is stored as a positive integer number of paise (Section 3, D4).
// typeof() guards against SQLite storing a REAL or TEXT value.
function isPositivePaise(column: AnySQLiteColumn): SQL {
  return sql`typeof(${column}) = 'integer' AND ${column} > 0`;
}

export const categories = sqliteTable(
  'categories',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    type: text('type', { enum: categoryTypes }).notNull(),
    color: text('color').notNull(),
    icon: text('icon').notNull(),
    sortOrder: integer('sort_order').notNull(),
    isArchived: integer('is_archived', { mode: 'boolean' }).notNull(),
    ...timestamps,
  },
  (t) => [
    check('categories_type_check', isOneOf(t.type, categoryTypes)),
    check('categories_is_archived_check', sql`${t.isArchived} IN (0, 1)`),
    // Case-insensitive name per type among non-deleted rows. Archived rows
    // still count. SQLite's lower() folds ASCII letters only.
    uniqueIndex('categories_live_name_type_unique')
      .on(sql`lower(${t.name})`, t.type)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export const transactions = sqliteTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    type: text('type', { enum: transactionTypes }).notNull(),
    amountPaise: integer('amount_paise').notNull(),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    occurredAt: integer('occurred_at').notNull(),
    note: text('note'),
    paymentMode: text('payment_mode', { enum: paymentModes })
      .notNull()
      .default('upi'),
    // Refund: a credit linked to the original debit (Section 7.2).
    linkedTransactionId: text('linked_transaction_id').references(
      (): AnySQLiteColumn => transactions.id,
      { onDelete: 'restrict' },
    ),
    ...timestamps,
  },
  (t) => [
    check('transactions_type_check', isOneOf(t.type, transactionTypes)),
    check('transactions_amount_paise_check', isPositivePaise(t.amountPaise)),
    check(
      'transactions_payment_mode_check',
      isOneOf(t.paymentMode, paymentModes),
    ),
    check(
      'transactions_refund_link_check',
      sql`${t.linkedTransactionId} IS NULL OR (${t.type} = 'credit' AND ${t.linkedTransactionId} <> ${t.id})`,
    ),
    index('transactions_occurred_at_idx').on(t.occurredAt),
    index('transactions_category_id_idx').on(t.categoryId),
    index('transactions_linked_transaction_id_idx').on(t.linkedTransactionId),
  ],
);

export const people = sqliteTable('people', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  note: text('note'),
  ...timestamps,
});

export const lendingEntries = sqliteTable(
  'lending_entries',
  {
    id: text('id').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'restrict' }),
    direction: text('direction', { enum: lendingDirections }).notNull(),
    amountPaise: integer('amount_paise').notNull(),
    occurredAt: integer('occurred_at').notNull(),
    note: text('note'),
    ...timestamps,
  },
  (t) => [
    check(
      'lending_entries_direction_check',
      isOneOf(t.direction, lendingDirections),
    ),
    check('lending_entries_amount_paise_check', isPositivePaise(t.amountPaise)),
    index('lending_entries_person_occurred_at_idx').on(
      t.personId,
      t.occurredAt,
    ),
  ],
);

export const budgets = sqliteTable(
  'budgets',
  {
    id: text('id').primaryKey(),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    amountPaise: integer('amount_paise').notNull(),
    isActive: integer('is_active', { mode: 'boolean' }).notNull(),
    ...timestamps,
  },
  (t) => [
    check('budgets_amount_paise_check', isPositivePaise(t.amountPaise)),
    check('budgets_is_active_check', sql`${t.isActive} IN (0, 1)`),
    // One active, non-deleted budget per category.
    uniqueIndex('budgets_active_category_unique')
      .on(t.categoryId)
      .where(sql`${t.isActive} = 1 AND ${t.deletedAt} IS NULL`),
  ],
);

export const cycleSettings = sqliteTable(
  'cycle_settings',
  {
    id: text('id').primaryKey(),
    startDay: integer('start_day').notNull(),
    effectiveFrom: integer('effective_from').notNull(),
    ...timestamps,
  },
  (t) => [
    check(
      'cycle_settings_start_day_check',
      sql`${t.startDay} BETWEEN 1 AND 31`,
    ),
    check('cycle_settings_effective_from_check', sql`${t.effectiveFrom} >= 0`),
    index('cycle_settings_effective_from_idx').on(t.effectiveFrom),
  ],
);

// Key-value settings (Section 7.7). An unset setting has no row.
export const appSettings = sqliteTable(
  'app_settings',
  {
    id: text('id').primaryKey(),
    key: text('key').notNull(),
    value: text('value').notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('app_settings_live_key_unique')
      .on(t.key)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);
