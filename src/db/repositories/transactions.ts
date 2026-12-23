// Transactions (docs/ARCHITECTURE.md, Section 7.2).
//
// Refunds are deferred to T3.2: this API never writes linked_transaction_id,
// so ordinary creates leave it null and ordinary updates keep any existing
// link unchanged. Refund-specific rules are not implemented here.
//
// Amounts are positive paise up to MAX_TRANSACTION_PAISE (₹1 crore), on
// create and on update.

import { and, desc, eq, isNull } from 'drizzle-orm';

import { MAX_TRANSACTION_PAISE } from '../../lib/money';
import { categories, transactions } from '../schema';
import {
  database,
  inTransaction,
  newId,
  RepositoryError,
  optionalText,
  requireInteger,
  requireOneOf,
  requireText,
  requireTimestamp,
  softDeleteById,
  type Transaction as DatabaseTransaction,
} from './shared';

export type Transaction = typeof transactions.$inferSelect;
export type TransactionType = Transaction['type'];
export type PaymentMode = Transaction['paymentMode'];

export type NewTransactionInput = {
  type: TransactionType;
  amountPaise: number;
  categoryId: string;
  occurredAt: number;
  note?: string | null;
  paymentMode?: PaymentMode;
};

export type TransactionChanges = Partial<NewTransactionInput>;

const NOTE_MAX = 200;
const ID_MAX = 100;

function requireTransactionAmount(value: unknown): number {
  return requireInteger(value, 'amountPaise', 1, MAX_TRANSACTION_PAISE);
}

// The category must exist and not be deleted (archived is fine, for
// history), and its type must be `both` or the transaction's type.
function assertCompatibleCategory(
  tx: DatabaseTransaction,
  categoryId: string,
  type: TransactionType,
): void {
  const category = tx
    .select({ type: categories.type })
    .from(categories)
    .where(and(eq(categories.id, categoryId), isNull(categories.deletedAt)))
    .get();
  if (category === undefined) {
    throw new RepositoryError('not_found', 'category not found', 'categoryId');
  }
  if (category.type !== 'both' && category.type !== type) {
    throw new RepositoryError(
      'incompatible_category',
      'category type does not match the transaction type',
      'categoryId',
    );
  }
}

export function createTransaction(input: NewTransactionInput): Transaction {
  const type = requireOneOf(input.type, transactions.type.enumValues, 'type');
  const amountPaise = requireTransactionAmount(input.amountPaise);
  const categoryId = requireText(input.categoryId, 'categoryId', ID_MAX);
  const occurredAt = requireTimestamp(input.occurredAt, 'occurredAt');
  const note = optionalText(input.note, 'note', NOTE_MAX);
  const paymentMode =
    input.paymentMode === undefined
      ? 'upi'
      : requireOneOf(
          input.paymentMode,
          transactions.paymentMode.enumValues,
          'paymentMode',
        );

  return inTransaction((tx) => {
    assertCompatibleCategory(tx, categoryId, type);
    const now = Date.now();
    return tx
      .insert(transactions)
      .values({
        id: newId(),
        type,
        amountPaise,
        categoryId,
        occurredAt,
        note,
        paymentMode,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })
      .returning()
      .get();
  });
}

export function updateTransaction(
  id: string,
  changes: TransactionChanges,
): Transaction {
  const set: Partial<
    Pick<
      Transaction,
      | 'type'
      | 'amountPaise'
      | 'categoryId'
      | 'occurredAt'
      | 'note'
      | 'paymentMode'
    >
  > = {};
  if (changes.type !== undefined) {
    set.type = requireOneOf(changes.type, transactions.type.enumValues, 'type');
  }
  if (changes.amountPaise !== undefined) {
    set.amountPaise = requireTransactionAmount(changes.amountPaise);
  }
  if (changes.categoryId !== undefined) {
    set.categoryId = requireText(changes.categoryId, 'categoryId', ID_MAX);
  }
  if (changes.occurredAt !== undefined) {
    set.occurredAt = requireTimestamp(changes.occurredAt, 'occurredAt');
  }
  if (changes.note !== undefined) {
    set.note = optionalText(changes.note, 'note', NOTE_MAX);
  }
  if (changes.paymentMode !== undefined) {
    set.paymentMode = requireOneOf(
      changes.paymentMode,
      transactions.paymentMode.enumValues,
      'paymentMode',
    );
  }

  return inTransaction((tx) => {
    const existing = tx
      .select({ type: transactions.type, categoryId: transactions.categoryId })
      .from(transactions)
      .where(and(eq(transactions.id, id), isNull(transactions.deletedAt)))
      .get();
    if (existing === undefined) {
      throw new RepositoryError('not_found', 'transaction not found');
    }
    if (set.type !== undefined || set.categoryId !== undefined) {
      assertCompatibleCategory(
        tx,
        set.categoryId ?? existing.categoryId,
        set.type ?? existing.type,
      );
    }
    const updated = tx
      .update(transactions)
      .set({ ...set, updatedAt: Date.now() })
      .where(and(eq(transactions.id, id), isNull(transactions.deletedAt)))
      .returning()
      .get();
    if (updated === undefined) {
      throw new RepositoryError('not_found', 'transaction not found');
    }
    return updated;
  });
}

// A missing id is `not_found`; an already deleted one is a no-op.
export function softDeleteTransaction(id: string): void {
  softDeleteById(database(), transactions, id);
}

// Live transactions, newest first.
export function listTransactions(): Transaction[] {
  return database()
    .select()
    .from(transactions)
    .where(isNull(transactions.deletedAt))
    .orderBy(
      desc(transactions.occurredAt),
      desc(transactions.createdAt),
      desc(transactions.id),
    )
    .all();
}
