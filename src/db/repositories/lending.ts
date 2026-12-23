// Lending entries (docs/ARCHITECTURE.md, Section 7.4). Balances are pure
// logic in src/lib/lending.ts (T1.3), not here.

import { and, desc, eq, isNull } from 'drizzle-orm';

import { lendingEntries, people } from '../schema';
import {
  database,
  inTransaction,
  newId,
  optionalText,
  RepositoryError,
  requireOneOf,
  requirePaise,
  requireText,
  requireTimestamp,
  softDeleteById,
} from './shared';

export type LendingEntry = typeof lendingEntries.$inferSelect;
export type LendingDirection = LendingEntry['direction'];

export type NewLendingEntryInput = {
  personId: string;
  direction: LendingDirection;
  amountPaise: number;
  occurredAt: number;
  note?: string | null;
};

// The person is fixed once an entry is created.
export type LendingEntryChanges = Partial<
  Omit<NewLendingEntryInput, 'personId'>
>;

const NOTE_MAX = 200;
const ID_MAX = 100;

export function createLendingEntry(input: NewLendingEntryInput): LendingEntry {
  const personId = requireText(input.personId, 'personId', ID_MAX);
  const direction = requireOneOf(
    input.direction,
    lendingEntries.direction.enumValues,
    'direction',
  );
  const amountPaise = requirePaise(input.amountPaise);
  const occurredAt = requireTimestamp(input.occurredAt, 'occurredAt');
  const note = optionalText(input.note, 'note', NOTE_MAX);

  return inTransaction((tx) => {
    const person = tx
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.id, personId), isNull(people.deletedAt)))
      .get();
    if (person === undefined) {
      throw new RepositoryError('not_found', 'person not found', 'personId');
    }
    const now = Date.now();
    return tx
      .insert(lendingEntries)
      .values({
        id: newId(),
        personId,
        direction,
        amountPaise,
        occurredAt,
        note,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })
      .returning()
      .get();
  });
}

export function updateLendingEntry(
  id: string,
  changes: LendingEntryChanges,
): LendingEntry {
  const set: Partial<
    Pick<LendingEntry, 'direction' | 'amountPaise' | 'occurredAt' | 'note'>
  > = {};
  if (changes.direction !== undefined) {
    set.direction = requireOneOf(
      changes.direction,
      lendingEntries.direction.enumValues,
      'direction',
    );
  }
  if (changes.amountPaise !== undefined) {
    set.amountPaise = requirePaise(changes.amountPaise);
  }
  if (changes.occurredAt !== undefined) {
    set.occurredAt = requireTimestamp(changes.occurredAt, 'occurredAt');
  }
  if (changes.note !== undefined) {
    set.note = optionalText(changes.note, 'note', NOTE_MAX);
  }
  const updated = database()
    .update(lendingEntries)
    .set({ ...set, updatedAt: Date.now() })
    .where(and(eq(lendingEntries.id, id), isNull(lendingEntries.deletedAt)))
    .returning()
    .get();
  if (updated === undefined) {
    throw new RepositoryError('not_found', 'lending entry not found');
  }
  return updated;
}

// A missing id is `not_found`; an already deleted one is a no-op.
export function softDeleteLendingEntry(id: string): void {
  softDeleteById(database(), lendingEntries, id);
}

// Live lending entries, newest first.
export function listLendingEntries(): LendingEntry[] {
  return database()
    .select()
    .from(lendingEntries)
    .where(isNull(lendingEntries.deletedAt))
    .orderBy(
      desc(lendingEntries.occurredAt),
      desc(lendingEntries.createdAt),
      desc(lendingEntries.id),
    )
    .all();
}
