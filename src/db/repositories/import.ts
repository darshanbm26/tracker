// Import from template (docs/ARCHITECTURE.md, Section 11; task T8.3): the
// confirmed write. The file was read and checked by src/lib/csvImport.ts
// and shown as a preview; this runs once, after the confirmation.
//
// One BEGIN IMMEDIATE transaction:
// - Reads the live categories and transactions again and rebuilds the plan
//   with them and the clock now. If the plan has errors or its fingerprint
//   differs from the preview's (categories matched differently, duplicates
//   or totals changed), nothing is written: RepositoryError 'invalid_input'
//   on field 'plan', so the caller can show a fresh preview.
// - Checks that the totals of all live transactions stay safe integers.
// - Inserts the new categories (appended to the order) and then the
//   transactions, 50 rows per statement, with the shared validators and the
//   category compatibility rule. Every transaction is an ordinary one:
//   linked_transaction_id and deleted_at are null.
// - Before the commit: no broken reference, and exactly the expected number
//   of new live rows. Any error rolls back everything, new categories
//   included. Existing rows are never changed or deleted.

import { count, isNull, sql } from 'drizzle-orm';

import { canImport, planImport, type ImportFile } from '../../lib/csvImport';
import { MAX_TRANSACTION_PAISE, sumPaise } from '../../lib/money';
import { categoryColors } from '../../theme/colors';
import { categories, transactions } from '../schema';
import {
  inTransaction,
  newId,
  optionalText,
  RepositoryError,
  requireInteger,
  requireOneOf,
  requireText,
  requireTimestamp,
} from './shared';

export type ImportResult = { transactions: number; categories: number };

// Rows per INSERT, well under SQLite's limit on bound parameters.
const CHUNK = 50;
const NAME_MAX = 30;
const NOTE_MAX = 200;
const ICON_MAX = 100;
const ROW_TYPES = ['credit', 'debit'] as const;

function chunks<T>(rows: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += CHUNK) {
    out.push(rows.slice(i, i + CHUNK));
  }
  return out;
}

export function importTransactions(
  file: ImportFile,
  expectedFingerprint: string,
  now: number,
): ImportResult {
  requireTimestamp(now, 'now');
  return inTransaction((tx) => {
    const liveCategories = tx
      .select()
      .from(categories)
      .where(isNull(categories.deletedAt))
      .all();
    const liveTransactions = tx
      .select()
      .from(transactions)
      .where(isNull(transactions.deletedAt))
      .all();
    const plan = planImport(file, liveCategories, liveTransactions, now);
    if (!canImport(plan) || plan.fingerprint !== expectedFingerprint) {
      throw new RepositoryError(
        'invalid_input',
        'the import has changed since the preview',
        'plan',
      );
    }
    // Reports add up live amounts; they must stay safe integers.
    sumPaise([
      ...liveTransactions.map((row) => row.amountPaise),
      ...plan.transactions.map((row) => row.amountPaise),
    ]);

    // New categories, after every live one.
    const lastOrder = liveCategories.reduce(
      (last, row) => Math.max(last, row.sortOrder),
      -1,
    );
    const newRows = plan.newCategories.map((category, index) => ({
      id: newId(),
      name: requireText(category.name, 'name', NAME_MAX),
      type: requireOneOf(category.type, ROW_TYPES, 'type'),
      color: requireOneOf(category.color, categoryColors, 'color'),
      icon: requireText(category.icon, 'icon', ICON_MAX),
      sortOrder: requireInteger(lastOrder + 1 + index, 'sortOrder', 0),
      isArchived: false,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }));
    for (const part of chunks(newRows)) {
      tx.insert(categories).values(part).run();
    }

    const typeById = new Map<string, string>(
      liveCategories.map((row) => [row.id, row.type]),
    );
    for (const row of newRows) {
      typeById.set(row.id, row.type);
    }
    const rows = plan.transactions.map((row) => {
      const categoryId =
        row.category.kind === 'existing'
          ? row.category.id
          : newRows[row.category.index].id;
      const type = requireOneOf(row.type, ROW_TYPES, 'type');
      const categoryType = typeById.get(categoryId);
      if (categoryType !== 'both' && categoryType !== type) {
        throw new RepositoryError(
          'incompatible_category',
          'category type does not match the transaction type',
          'categoryId',
        );
      }
      return {
        id: newId(),
        type,
        amountPaise: requireInteger(
          row.amountPaise,
          'amountPaise',
          1,
          MAX_TRANSACTION_PAISE,
        ),
        categoryId,
        occurredAt: requireTimestamp(row.occurredAt, 'occurredAt'),
        note: optionalText(row.note, 'note', NOTE_MAX),
        paymentMode: requireOneOf(
          row.paymentMode,
          transactions.paymentMode.enumValues,
          'paymentMode',
        ),
        linkedTransactionId: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
    });
    for (const part of chunks(rows)) {
      tx.insert(transactions).values(part).run();
    }

    // Before the commit.
    if (tx.all(sql`PRAGMA foreign_key_check`).length > 0) {
      throw new Error('import left a broken reference');
    }
    const categoryCount =
      tx
        .select({ n: count() })
        .from(categories)
        .where(isNull(categories.deletedAt))
        .get()?.n ?? 0;
    const transactionCount =
      tx
        .select({ n: count() })
        .from(transactions)
        .where(isNull(transactions.deletedAt))
        .get()?.n ?? 0;
    if (
      categoryCount !== liveCategories.length + newRows.length ||
      transactionCount !== liveTransactions.length + rows.length
    ) {
      throw new Error('import row count mismatch');
    }
    return { transactions: rows.length, categories: newRows.length };
  });
}
