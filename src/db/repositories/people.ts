// People for lending (docs/ARCHITECTURE.md, Section 7.3).

import { and, asc, eq, isNull } from 'drizzle-orm';

import { lendingEntries, people } from '../schema';
import {
  database,
  inTransaction,
  newId,
  optionalText,
  RepositoryError,
  requireText,
  softDeleteById,
} from './shared';

export type Person = typeof people.$inferSelect;

export type NewPersonInput = {
  name: string;
  // Section 7.3 sets no length limit for a person's note.
  note?: string | null;
};

export type PersonChanges = Partial<NewPersonInput>;

const NAME_MAX = 40;

export function createPerson(input: NewPersonInput): Person {
  const name = requireText(input.name, 'name', NAME_MAX);
  const note = optionalText(input.note, 'note');
  const now = Date.now();
  return database()
    .insert(people)
    .values({
      id: newId(),
      name,
      note,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    })
    .returning()
    .get();
}

export function updatePerson(id: string, changes: PersonChanges): Person {
  const set: Partial<Pick<Person, 'name' | 'note'>> = {};
  if (changes.name !== undefined) {
    set.name = requireText(changes.name, 'name', NAME_MAX);
  }
  if (changes.note !== undefined) {
    set.note = optionalText(changes.note, 'note');
  }
  const updated = database()
    .update(people)
    .set({ ...set, updatedAt: Date.now() })
    .where(and(eq(people.id, id), isNull(people.deletedAt)))
    .returning()
    .get();
  if (updated === undefined) {
    throw new RepositoryError('not_found', 'person not found');
  }
  return updated;
}

// A person with any lending entry (soft-deleted ones included, so history
// and undo stay intact) cannot be deleted. A missing id is `not_found`; an
// already deleted one is a no-op.
export function softDeletePerson(id: string): void {
  inTransaction((tx) => {
    const entry = tx
      .select({ id: lendingEntries.id })
      .from(lendingEntries)
      .where(eq(lendingEntries.personId, id))
      .get();
    if (entry !== undefined) {
      throw new RepositoryError('in_use', 'person has lending entries');
    }
    softDeleteById(tx, people, id);
  });
}

// Live people, by name.
export function listPeople(): Person[] {
  return database()
    .select()
    .from(people)
    .where(isNull(people.deletedAt))
    .orderBy(asc(people.name), asc(people.id))
    .all();
}
