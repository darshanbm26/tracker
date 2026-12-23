// Category ordering, sections and name rules (docs/ARCHITECTURE.md, Sections
// 7.1, 8.3 and 9). Pure functions: no React and no database imports.
//
// Sections: the Credit section shows `credit` and `both` categories, the
// Debit section shows `debit` and `both` categories. A `both` category is one
// row shown in two places, so there is a single global order (sort_order).

export type CategoryType = 'credit' | 'debit' | 'both';
export type CategorySectionType = 'credit' | 'debit';
export type MoveDirection = 'up' | 'down';

export type OrderableCategory = {
  id: string;
  name: string;
  type: CategoryType;
  sortOrder: number;
  isArchived: boolean;
};

export type CategorySection<T extends OrderableCategory> = {
  type: CategorySectionType;
  active: T[];
  archived: T[];
};

export const NAME_MAX_LENGTH = 30;

function compare<V extends number | string>(a: V, b: V): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// The deterministic display order: sort_order, then name, then id.
export function orderCategories<T extends OrderableCategory>(
  rows: readonly T[],
): T[] {
  return [...rows].sort(
    (a, b) =>
      compare(a.sortOrder, b.sortOrder) ||
      compare(a.name, b.name) ||
      compare(a.id, b.id),
  );
}

export function isInSection(
  type: CategoryType,
  section: CategorySectionType,
): boolean {
  return type === 'both' || type === section;
}

// Credit and Debit sections, each with active categories first and archived
// ones after, both in the deterministic order.
export function categorySections<T extends OrderableCategory>(
  rows: readonly T[],
): [CategorySection<T>, CategorySection<T>] {
  const ordered = orderCategories(rows);
  const section = (type: CategorySectionType): CategorySection<T> => {
    const members = ordered.filter((row) => isInSection(row.type, type));
    return {
      type,
      active: members.filter((row) => !row.isArchived),
      archived: members.filter((row) => row.isArchived),
    };
  };
  return [section('credit'), section('debit')];
}

// Identifies the exact state a reorder is based on: the order of every live
// category with its type and archived flag. The repository compares it
// inside its transaction, so a move computed from an outdated list is
// rejected instead of overwriting a newer order.
export function orderFingerprint(rows: readonly OrderableCategory[]): string {
  return orderCategories(rows)
    .map((row) => `${row.id}:${row.type}:${row.isArchived ? 1 : 0}`)
    .join('|');
}

// Moves an active category one place up or down within a section and
// returns the new global order of all ids, or null when the move is not
// possible (first or last in the section, archived, or not in the section).
//
// The category passes its nearest active neighbour in the section. One of
// the pair is moved in the global order, directly next to the other:
// - if the moved category has the section's own type, it is moved;
// - otherwise, if the neighbour has the section's own type, the neighbour is
//   moved instead;
// - if both are `both`, the moved category is moved.
// A single-type category does not appear in the other section, so in the
// first two cases the other section's order is unchanged. When both are
// `both`, their order changes in both sections.
export function moveInSection(
  rows: readonly OrderableCategory[],
  id: string,
  section: CategorySectionType,
  direction: MoveDirection,
): string[] | null {
  const ordered = orderCategories(rows);
  const visible = ordered.filter(
    (row) => !row.isArchived && isInSection(row.type, section),
  );
  const index = visible.findIndex((row) => row.id === id);
  if (index === -1) {
    return null;
  }
  const neighbour = visible[direction === 'up' ? index - 1 : index + 1];
  if (neighbour === undefined) {
    return null;
  }
  const current = visible[index];
  const moveCurrent = current.type === section || neighbour.type !== section;
  const moving = moveCurrent ? current : neighbour;
  const anchor = moveCurrent ? neighbour : current;
  // Up: the current category ends before the neighbour. Down: after it.
  const before = moveCurrent === (direction === 'up');

  const ids = ordered
    .map((row) => row.id)
    .filter((rowId) => rowId !== moving.id);
  const anchorIndex = ids.indexOf(anchor.id);
  ids.splice(before ? anchorIndex : anchorIndex + 1, 0, moving.id);
  return ids;
}

// Name length as the repository counts it: Unicode code points after
// trimming.
export function nameLength(name: string): number {
  return Array.from(name.trim()).length;
}

// The uniqueness key, matching the database index: SQLite's lower() folds
// ASCII letters only.
export function nameKey(name: string): string {
  return name.trim().replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

// True if another live category (archived ones included) of exactly the
// same type already has this name, case-insensitively.
export function isDuplicateName(
  rows: readonly Pick<OrderableCategory, 'id' | 'name' | 'type'>[],
  name: string,
  type: CategoryType,
  exceptId?: string,
): boolean {
  const key = nameKey(name);
  return rows.some(
    (row) =>
      row.id !== exceptId && row.type === type && nameKey(row.name) === key,
  );
}
