// Transactions (docs/ARCHITECTURE.md, Sections 7.2 and 9).
//
// Amounts are positive paise up to MAX_TRANSACTION_PAISE (₹1 crore), on
// create and on update.
//
// Refunds (Section 7.2; owner decisions T3.2 D6–D8): a refund is a credit
// with linked_transaction_id set to a live ordinary debit (one that is not a
// refund itself) and the same category as that debit. Only createRefund
// writes a link: it derives the category from the original, so the
// same-category rule takes precedence over category compatibility for
// linked refunds only. Ordinary creates and updates never write a link and
// keep the normal compatibility check. Inside one database transaction:
//
// - The live refunds of a debit never total more than its amount.
// - A refund's local date is never before its original's local date.
// - A refund's type, category and link cannot be changed; changing the
//   original's category changes every linked refund (deleted ones too).
// - A debit with any linked refund (deleted ones too) cannot become a
//   credit.
// - Deleting a debit with live refunds deletes them with it, only when the
//   caller asks for that; restoring re-checks all of the above.
//
// The one-day future limit (Section 8.4) is checked by the form hooks, not
// here (owner decision T3.2 D13).

import { and, desc, eq, inArray, isNull } from 'drizzle-orm';

import { compareLocalDates, localDateOf } from '../../lib/dates';
import { MAX_TRANSACTION_PAISE, sumPaise } from '../../lib/money';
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
  type Database,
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

export type NewRefundInput = {
  amountPaise: number;
  occurredAt: number;
  note?: string | null;
  paymentMode?: PaymentMode;
};

// The rows one delete changed, and the deleted_at value it gave them: the
// token restoreTransactions needs, so an old undo cannot restore rows that
// were deleted again later.
export type DeletedTransactions = { ids: string[]; deletedAt: number };

const NOTE_MAX = 200;
const ID_MAX = 100;

function requireTransactionAmount(value: unknown): number {
  return requireInteger(value, 'amountPaise', 1, MAX_TRANSACTION_PAISE);
}

function requirePaymentMode(value: unknown): PaymentMode {
  return requireOneOf(
    value,
    transactions.paymentMode.enumValues,
    'paymentMode',
  );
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

function findLive(
  tx: Database | DatabaseTransaction,
  id: string,
): Transaction | undefined {
  return tx
    .select()
    .from(transactions)
    .where(and(eq(transactions.id, id), isNull(transactions.deletedAt)))
    .get();
}

// Every refund linked to `originalId`; live ones only unless `all`.
function linkedRefunds(
  tx: DatabaseTransaction,
  originalId: string,
  all: boolean,
): Transaction[] {
  const linked = eq(transactions.linkedTransactionId, originalId);
  return tx
    .select()
    .from(transactions)
    .where(all ? linked : and(linked, isNull(transactions.deletedAt)))
    .all();
}

function isSameOrLaterDay(later: number, earlier: number): boolean {
  return compareLocalDates(localDateOf(later), localDateOf(earlier)) >= 0;
}

const REFUND_LIMIT = 'refunds cannot total more than the original amount';
const REFUND_DATE = 'a refund cannot be dated before its original';

// Checks one live original against its live refunds: their total, dates and
// categories. Throws if anything is inconsistent.
function assertRefundsConsistent(
  tx: DatabaseTransaction,
  original: Transaction,
): void {
  const refunds = linkedRefunds(tx, original.id, false);
  if (refunds.length === 0) {
    return;
  }
  if (original.type !== 'debit' || original.linkedTransactionId !== null) {
    throw new RepositoryError(
      'invalid_input',
      'refunds must belong to an ordinary debit',
      'linkedTransactionId',
    );
  }
  if (sumPaise(refunds.map((r) => r.amountPaise)) > original.amountPaise) {
    throw new RepositoryError('invalid_input', REFUND_LIMIT, 'amountPaise');
  }
  for (const refund of refunds) {
    if (!isSameOrLaterDay(refund.occurredAt, original.occurredAt)) {
      throw new RepositoryError('invalid_input', REFUND_DATE, 'occurredAt');
    }
    if (refund.categoryId !== original.categoryId) {
      throw new RepositoryError(
        'invalid_input',
        'a refund must use its original category',
        'categoryId',
      );
    }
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
      : requirePaymentMode(input.paymentMode);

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

// A refund of the live ordinary debit `originalId`. Its category is always
// the original's (even if archived); the caller cannot choose it.
export function createRefund(
  originalId: string,
  input: NewRefundInput,
): Transaction {
  const linkedId = requireText(originalId, 'linkedTransactionId', ID_MAX);
  const amountPaise = requireTransactionAmount(input.amountPaise);
  const occurredAt = requireTimestamp(input.occurredAt, 'occurredAt');
  const note = optionalText(input.note, 'note', NOTE_MAX);
  const paymentMode =
    input.paymentMode === undefined
      ? 'upi'
      : requirePaymentMode(input.paymentMode);

  return inTransaction((tx) => {
    const original = findLive(tx, linkedId);
    if (original === undefined) {
      throw new RepositoryError(
        'not_found',
        'original transaction not found',
        'linkedTransactionId',
      );
    }
    if (original.type !== 'debit' || original.linkedTransactionId !== null) {
      throw new RepositoryError(
        'invalid_input',
        'only an ordinary debit can be refunded',
        'linkedTransactionId',
      );
    }
    if (!isSameOrLaterDay(occurredAt, original.occurredAt)) {
      throw new RepositoryError('invalid_input', REFUND_DATE, 'occurredAt');
    }
    const refunded = sumPaise(
      linkedRefunds(tx, original.id, false).map((r) => r.amountPaise),
    );
    if (refunded + amountPaise > original.amountPaise) {
      throw new RepositoryError('invalid_input', REFUND_LIMIT, 'amountPaise');
    }
    const now = Date.now();
    return tx
      .insert(transactions)
      .values({
        id: newId(),
        type: 'credit',
        amountPaise,
        categoryId: original.categoryId,
        occurredAt,
        note,
        paymentMode,
        linkedTransactionId: original.id,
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
    set.paymentMode = requirePaymentMode(changes.paymentMode);
  }

  return inTransaction((tx) => {
    const existing = findLive(tx, id);
    if (existing === undefined) {
      throw new RepositoryError('not_found', 'transaction not found');
    }
    const type = set.type ?? existing.type;
    const categoryId = set.categoryId ?? existing.categoryId;
    const now = Date.now();

    if (existing.linkedTransactionId !== null) {
      // A refund: unchanged type and category values are accepted.
      if (type !== existing.type || categoryId !== existing.categoryId) {
        throw new RepositoryError(
          'protected',
          'a refund’s type and category follow its original',
          type !== existing.type ? 'type' : 'categoryId',
        );
      }
    } else {
      const refunds = linkedRefunds(tx, existing.id, true);
      if (refunds.length > 0 && type !== 'debit') {
        throw new RepositoryError(
          'protected',
          'a debit with refunds cannot become a credit',
          'type',
        );
      }
      if (type !== existing.type || categoryId !== existing.categoryId) {
        assertCompatibleCategory(tx, categoryId, type);
      }
      if (categoryId !== existing.categoryId && refunds.length > 0) {
        tx.update(transactions)
          .set({ categoryId, updatedAt: now })
          .where(eq(transactions.linkedTransactionId, existing.id))
          .run();
      }
    }

    const updated = tx
      .update(transactions)
      .set({ ...set, updatedAt: now })
      .where(and(eq(transactions.id, id), isNull(transactions.deletedAt)))
      .returning()
      .get();
    if (updated === undefined) {
      throw new RepositoryError('not_found', 'transaction not found');
    }
    // The edited row is either a refund (check its original) or a possible
    // original (check its own refunds).
    const original =
      updated.linkedTransactionId === null
        ? updated
        : findLive(tx, updated.linkedTransactionId);
    if (original === undefined) {
      throw new RepositoryError(
        'not_found',
        'original transaction not found',
        'linkedTransactionId',
      );
    }
    assertRefundsConsistent(tx, original);
    return updated;
  });
}

// One live transaction, or undefined.
export function getTransaction(id: string): Transaction | undefined {
  return findLive(database(), id);
}

// Every refund linked to a transaction, deleted ones included, oldest first.
export function listLinkedRefunds(originalId: string): Transaction[] {
  return database()
    .select()
    .from(transactions)
    .where(eq(transactions.linkedTransactionId, originalId))
    .orderBy(transactions.occurredAt, transactions.createdAt, transactions.id)
    .all();
}

// Soft-deletes a transaction. A debit with live refunds is deleted together
// with them only when `includeRefunds` is true; otherwise it is `in_use` and
// nothing changes. Returns only the rows this call deleted (none if it was
// already deleted). A missing id is `not_found`.
export function softDeleteTransaction(
  id: string,
  options: { includeRefunds?: boolean } = {},
): DeletedTransactions {
  return inTransaction((tx) => {
    const row = tx
      .select({ id: transactions.id, deletedAt: transactions.deletedAt })
      .from(transactions)
      .where(eq(transactions.id, id))
      .get();
    if (row === undefined) {
      throw new RepositoryError('not_found', 'transaction not found');
    }
    const deletedAt = Date.now();
    if (row.deletedAt !== null) {
      return { ids: [], deletedAt };
    }
    const refundIds = linkedRefunds(tx, id, false).map((r) => r.id);
    if (refundIds.length > 0 && options.includeRefunds !== true) {
      throw new RepositoryError(
        'in_use',
        'this transaction has refunds; delete them together',
      );
    }
    const ids = [id, ...refundIds];
    tx.update(transactions)
      .set({ deletedAt, updatedAt: deletedAt })
      .where(and(inArray(transactions.id, ids), isNull(transactions.deletedAt)))
      .run();
    return { ids, deletedAt };
  });
}

// Undoes one softDeleteTransaction call: restores exactly `ids`, which must
// all still carry that call's `deletedAt`. Ids, created_at and every field
// are kept; deleted_at is cleared and updated_at set. Refund rules are
// checked with the whole group restored; if anything fails, nothing is
// restored.
export function restoreTransactions(
  deleted: DeletedTransactions,
): Transaction[] {
  const ids = deleted.ids;
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    new Set(ids).size !== ids.length
  ) {
    throw new RepositoryError('invalid_input', 'nothing to restore', 'ids');
  }
  const deletedAt = requireTimestamp(deleted.deletedAt, 'deletedAt');

  return inTransaction((tx) => {
    const rows = tx
      .select()
      .from(transactions)
      .where(inArray(transactions.id, ids))
      .all();
    if (
      rows.length !== ids.length ||
      rows.some((row) => row.deletedAt !== deletedAt)
    ) {
      throw new RepositoryError(
        'invalid_input',
        'these transactions can no longer be restored',
        'deletedAt',
      );
    }
    const now = Date.now();
    tx.update(transactions)
      .set({ deletedAt: null, updatedAt: now })
      .where(inArray(transactions.id, ids))
      .run();

    const originals = new Set<string>();
    for (const row of rows) {
      const category = tx
        .select({ id: categories.id })
        .from(categories)
        .where(
          and(eq(categories.id, row.categoryId), isNull(categories.deletedAt)),
        )
        .get();
      if (category === undefined) {
        throw new RepositoryError(
          'not_found',
          'category not found',
          'categoryId',
        );
      }
      originals.add(row.linkedTransactionId ?? row.id);
    }
    for (const originalId of originals) {
      const original = findLive(tx, originalId);
      if (original === undefined) {
        throw new RepositoryError(
          'not_found',
          'original transaction not found',
          'linkedTransactionId',
        );
      }
      assertRefundsConsistent(tx, original);
    }
    return rows.map((row) => ({ ...row, deletedAt: null, updatedAt: now }));
  });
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
