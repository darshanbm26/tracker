// Shared helpers for the repositories: database access, transactions, IDs,
// runtime validation and repository errors. Repositories are the only code
// that touches the database (docs/ARCHITECTURE.md, Section 6).

import { and, eq, isNull } from 'drizzle-orm';
import type { ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import { randomUUID } from 'expo-crypto';

import { openDatabase } from '../client';
import * as schema from '../schema';

export type Database = ExpoSQLiteDatabase<typeof schema>;
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

export type RepositoryErrorCode =
  | 'not_found'
  | 'invalid_input'
  | 'duplicate'
  | 'in_use'
  | 'incompatible_category'
  | 'protected';

// Expected failures, with a stable `code` for hooks and screens to map to a
// user-facing message. Messages name the field only, never the value.
export class RepositoryError extends Error {
  readonly code: RepositoryErrorCode;
  readonly field: string | undefined;

  constructor(code: RepositoryErrorCode, message: string, field?: string) {
    super(message);
    this.name = 'RepositoryError';
    this.code = code;
    this.field = field;
  }
}

export function database(): Database {
  return openDatabase().db;
}

// Runs dependent reads and writes atomically. `BEGIN IMMEDIATE` takes the
// write lock before the first read. The Expo driver is synchronous, so
// `work` must be synchronous too: an async callback would commit before its
// awaited work ran.
export function inTransaction<T>(work: (tx: Transaction) => T): T {
  return database().transaction(work, { behavior: 'immediate' });
}

// UUID v4 (docs/ARCHITECTURE.md, Section 5).
export function newId(): string {
  return randomUUID();
}

function invalid(field: string, rule: string): RepositoryError {
  return new RepositoryError('invalid_input', `${field} ${rule}`, field);
}

// Trimmed text with a length counted in Unicode code points.
export function requireText(
  value: unknown,
  field: string,
  max: number,
): string {
  if (typeof value !== 'string') {
    throw invalid(field, 'must be text');
  }
  const text = value.trim();
  const length = Array.from(text).length;
  if (length < 1 || length > max) {
    throw invalid(field, `must be 1–${max} characters`);
  }
  return text;
}

// Optional text: undefined, null or blank is stored as null.
export function optionalText(
  value: unknown,
  field: string,
  max?: number,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw invalid(field, 'must be text');
  }
  const text = value.trim();
  if (text === '') {
    return null;
  }
  if (max !== undefined && Array.from(text).length > max) {
    throw invalid(field, `must be at most ${max} characters`);
  }
  return text;
}

// A safe integer in [min, max]. Rejects fractions, NaN, Infinity and
// non-numbers, so SQLite's integer-affinity conversion is never relied on.
export function requireInteger(
  value: unknown,
  field: string,
  min: number,
  max: number = Number.MAX_SAFE_INTEGER,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  ) {
    throw invalid(field, 'is not a valid integer in range');
  }
  return value;
}

// Money: positive safe-integer paise. The safe-integer bound is a technical
// limit, not the business maximum (still undecided in Section 7.2).
export function requirePaise(value: unknown, field = 'amountPaise'): number {
  return requireInteger(value, field, 1);
}

// Unix epoch milliseconds.
export function requireTimestamp(value: unknown, field: string): number {
  return requireInteger(value, field, 0);
}

export function requireBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw invalid(field, 'must be true or false');
  }
  return value;
}

export function requireOneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
): T {
  const match = allowed.find((option) => option === value);
  if (match === undefined) {
    throw invalid(field, 'is not an allowed value');
  }
  return match;
}

type SoftDeletableTable =
  | typeof schema.categories
  | typeof schema.transactions
  | typeof schema.people
  | typeof schema.lendingEntries
  | typeof schema.budgets
  | typeof schema.appSettings;

// Soft delete by id. A missing id is `not_found`; a row that is already
// deleted is left unchanged (its original deleted_at is kept).
export function softDeleteById(
  db: Database | Transaction,
  table: SoftDeletableTable,
  id: string,
): void {
  const row = db
    .select({ deletedAt: table.deletedAt })
    .from(table)
    .where(eq(table.id, id))
    .get();
  if (row === undefined) {
    throw new RepositoryError('not_found', 'record not found');
  }
  if (row.deletedAt !== null) {
    return;
  }
  const now = Date.now();
  db.update(table)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(table.id, id), isNull(table.deletedAt)))
    .run();
}
