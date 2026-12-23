/// <reference types="jest" />

import {
  categorySections,
  isDuplicateName,
  isInSection,
  moveInSection,
  nameKey,
  nameLength,
  NAME_MAX_LENGTH,
  orderCategories,
  orderFingerprint,
  type CategorySectionType,
  type CategoryType,
  type OrderableCategory,
} from '../src/lib/categories';

let next = 0;
function cat(
  id: string,
  type: CategoryType,
  options: { sortOrder?: number; name?: string; isArchived?: boolean } = {},
): OrderableCategory {
  return {
    id,
    name: options.name ?? id,
    type,
    sortOrder: options.sortOrder ?? next++,
    isArchived: options.isArchived ?? false,
  };
}

// Applies a new id order to rows (as the repository does) for follow-up
// checks.
function applyOrder(
  rows: readonly OrderableCategory[],
  ids: readonly string[],
): OrderableCategory[] {
  return ids.map((id, index) => {
    const row = rows.find((candidate) => candidate.id === id);
    if (row === undefined) {
      throw new Error(`missing ${id}`);
    }
    return { ...row, sortOrder: index };
  });
}

const sectionIds = (
  rows: readonly OrderableCategory[],
  section: CategorySectionType,
  part: 'active' | 'archived' = 'active',
) =>
  categorySections(rows)[section === 'credit' ? 0 : 1][part].map(
    (row) => row.id,
  );

beforeEach(() => {
  next = 0;
});

describe('orderCategories', () => {
  it('orders by sortOrder, then name, then id', () => {
    const rows = [
      cat('c', 'debit', { sortOrder: 2, name: 'B' }),
      cat('b', 'debit', { sortOrder: 1, name: 'Z' }),
      cat('a2', 'debit', { sortOrder: 2, name: 'A' }),
      cat('a1', 'debit', { sortOrder: 2, name: 'A' }),
      cat('d', 'credit', { sortOrder: 0, name: 'Q' }),
    ];
    expect(orderCategories(rows).map((row) => row.id)).toEqual([
      'd',
      'b',
      'a1',
      'a2',
      'c',
    ]);
  });

  it('does not change the input array', () => {
    const rows = Object.freeze([
      cat('b', 'debit', { sortOrder: 1 }),
      cat('a', 'debit', { sortOrder: 0 }),
    ]);
    orderCategories(rows);
    expect(rows.map((row) => row.id)).toEqual(['b', 'a']);
  });
});

describe('categorySections', () => {
  it('shows credit and both under Credit, debit and both under Debit', () => {
    const rows = [
      cat('salary', 'credit'),
      cat('rent', 'debit'),
      cat('refund', 'both'),
      cat('food', 'debit'),
    ];
    expect(sectionIds(rows, 'credit')).toEqual(['salary', 'refund']);
    expect(sectionIds(rows, 'debit')).toEqual(['rent', 'refund', 'food']);
  });

  it('a both category is the same row object in both sections', () => {
    const rows = [cat('refund', 'both')];
    const [credit, debit] = categorySections(rows);
    expect(credit.active[0]).toBe(debit.active[0]);
  });

  it('lists archived categories after active ones, in order', () => {
    const rows = [
      cat('old1', 'debit', { isArchived: true }),
      cat('rent', 'debit'),
      cat('old2', 'both', { isArchived: true }),
      cat('food', 'debit'),
    ];
    expect(sectionIds(rows, 'debit')).toEqual(['rent', 'food']);
    expect(sectionIds(rows, 'debit', 'archived')).toEqual(['old1', 'old2']);
    expect(sectionIds(rows, 'credit', 'archived')).toEqual(['old2']);
  });

  it('isInSection', () => {
    expect(isInSection('both', 'credit')).toBe(true);
    expect(isInSection('both', 'debit')).toBe(true);
    expect(isInSection('credit', 'debit')).toBe(false);
    expect(isInSection('debit', 'debit')).toBe(true);
  });
});

describe('moveInSection', () => {
  it('moves a single-type category within its section', () => {
    const rows = [cat('a', 'debit'), cat('b', 'debit'), cat('c', 'debit')];
    expect(moveInSection(rows, 'b', 'debit', 'up')).toEqual(['b', 'a', 'c']);
    expect(moveInSection(rows, 'b', 'debit', 'down')).toEqual(['a', 'c', 'b']);
  });

  it('returns null at the section edges and for unknown, archived or other-section ids', () => {
    const rows = [
      cat('a', 'debit'),
      cat('x', 'credit'),
      cat('b', 'debit'),
      cat('old', 'debit', { isArchived: true }),
    ];
    expect(moveInSection(rows, 'a', 'debit', 'up')).toBeNull();
    expect(moveInSection(rows, 'b', 'debit', 'down')).toBeNull();
    expect(moveInSection(rows, 'x', 'credit', 'up')).toBeNull();
    expect(moveInSection(rows, 'x', 'credit', 'down')).toBeNull();
    expect(moveInSection(rows, 'old', 'debit', 'up')).toBeNull();
    expect(moveInSection(rows, 'x', 'debit', 'up')).toBeNull();
    expect(moveInSection(rows, 'missing', 'debit', 'up')).toBeNull();
  });

  it('skips other-section and archived rows to reach the nearest active neighbour', () => {
    const rows = [
      cat('a', 'debit'),
      cat('x', 'credit'),
      cat('old', 'debit', { isArchived: true }),
      cat('b', 'debit'),
    ];
    const order = moveInSection(rows, 'b', 'debit', 'up');
    expect(order).toEqual(['b', 'a', 'x', 'old']);
    const after = applyOrder(rows, order ?? []);
    expect(sectionIds(after, 'debit')).toEqual(['b', 'a']);
    expect(sectionIds(after, 'debit', 'archived')).toEqual(['old']);
    expect(sectionIds(after, 'credit')).toEqual(['x']);
  });

  it('moving a single-type category past a both category keeps the other section unchanged', () => {
    const rows = [
      cat('d1', 'debit'),
      cat('both', 'both'),
      cat('d2', 'debit'),
      cat('salary', 'credit'),
      cat('c1', 'credit'),
    ];
    const creditBefore = sectionIds(rows, 'credit');
    for (const [id, direction] of [
      ['d1', 'down'],
      ['d2', 'up'],
    ] as const) {
      const order = moveInSection(rows, id, 'debit', direction);
      expect(order).not.toBeNull();
      const after = applyOrder(rows, order ?? []);
      expect(sectionIds(after, 'credit')).toEqual(creditBefore);
    }
    const after = applyOrder(
      rows,
      moveInSection(rows, 'd2', 'debit', 'up') ?? [],
    );
    expect(sectionIds(after, 'debit')).toEqual(['d1', 'd2', 'both']);
  });

  it('moving a both category past a single-type one moves the neighbour, so the other section is unchanged', () => {
    // Global: c1, d1, both, d2, c2. Credit: c1, both, c2. Debit: d1, both, d2.
    const rows = [
      cat('c1', 'credit'),
      cat('d1', 'debit'),
      cat('both', 'both'),
      cat('d2', 'debit'),
      cat('c2', 'credit'),
    ];
    for (const [section, direction, expected, other] of [
      ['credit', 'up', ['both', 'c1', 'c2'], 'debit'],
      ['credit', 'down', ['c1', 'c2', 'both'], 'debit'],
      ['debit', 'up', ['both', 'd1', 'd2'], 'credit'],
      ['debit', 'down', ['d1', 'd2', 'both'], 'credit'],
    ] as const) {
      const order = moveInSection(rows, 'both', section, direction);
      expect(order).not.toBeNull();
      const after = applyOrder(rows, order ?? []);
      expect(sectionIds(after, section)).toEqual(expected);
      expect(sectionIds(after, other)).toEqual(sectionIds(rows, other));
    }
  });

  it('two both categories swap in both sections', () => {
    const rows = [
      cat('b1', 'both'),
      cat('d1', 'debit'),
      cat('b2', 'both'),
      cat('c1', 'credit'),
    ];
    const order = moveInSection(rows, 'b2', 'credit', 'up');
    const after = applyOrder(rows, order ?? []);
    expect(sectionIds(after, 'credit')).toEqual(['b2', 'b1', 'c1']);
    expect(sectionIds(after, 'debit')[0]).toBe('b2');
    expect(sectionIds(after, 'debit').indexOf('b2')).toBeLessThan(
      sectionIds(after, 'debit').indexOf('b1'),
    );
  });

  it('keeps archived categories in their relative order', () => {
    const rows = [
      cat('a', 'debit'),
      cat('old1', 'debit', { isArchived: true }),
      cat('b', 'debit'),
      cat('old2', 'debit', { isArchived: true }),
      cat('c', 'debit'),
    ];
    for (const [id, direction] of [
      ['a', 'down'],
      ['b', 'up'],
      ['b', 'down'],
      ['c', 'up'],
    ] as const) {
      const after = applyOrder(
        rows,
        moveInSection(rows, id, 'debit', direction) ?? [],
      );
      expect(sectionIds(after, 'debit', 'archived')).toEqual(['old1', 'old2']);
    }
  });

  it('returns every id exactly once', () => {
    const rows = [
      cat('a', 'credit'),
      cat('b', 'both'),
      cat('c', 'debit', { isArchived: true }),
      cat('d', 'both'),
      cat('e', 'debit'),
    ];
    for (const row of rows) {
      for (const section of ['credit', 'debit'] as const) {
        for (const direction of ['up', 'down'] as const) {
          const order = moveInSection(rows, row.id, section, direction);
          if (order !== null) {
            expect([...order].sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
          }
        }
      }
    }
  });

  it('uses the deterministic order when sortOrder values tie', () => {
    const rows = [
      cat('z', 'debit', { sortOrder: 0, name: 'Same' }),
      cat('y', 'debit', { sortOrder: 0, name: 'Same' }),
      cat('x', 'debit', { sortOrder: 0, name: 'Alpha' }),
    ];
    // Order: x (Alpha), y, z (Same, by id).
    expect(moveInSection(rows, 'z', 'debit', 'up')).toEqual(['x', 'z', 'y']);
    expect(moveInSection(rows, 'x', 'debit', 'up')).toBeNull();
  });

  it('moving down then up restores the section order', () => {
    const rows = [
      cat('a', 'debit'),
      cat('x', 'credit'),
      cat('b', 'debit'),
      cat('c', 'debit'),
    ];
    const down = applyOrder(
      rows,
      moveInSection(rows, 'a', 'debit', 'down') ?? [],
    );
    const back = applyOrder(
      down,
      moveInSection(down, 'a', 'debit', 'up') ?? [],
    );
    expect(sectionIds(back, 'debit')).toEqual(sectionIds(rows, 'debit'));
    expect(sectionIds(back, 'credit')).toEqual(sectionIds(rows, 'credit'));
  });
});

describe('orderFingerprint', () => {
  const rows = [cat('a', 'credit'), cat('b', 'debit')];

  it('is stable for the same state in any input order', () => {
    expect(orderFingerprint([...rows].reverse())).toBe(orderFingerprint(rows));
  });

  it('changes when the order, a type, the archived state or the set of ids changes', () => {
    const base = orderFingerprint(rows);
    expect(orderFingerprint(applyOrder(rows, ['b', 'a']))).not.toBe(base);
    expect(orderFingerprint([{ ...rows[0], type: 'both' }, rows[1]])).not.toBe(
      base,
    );
    expect(
      orderFingerprint([{ ...rows[0], isArchived: true }, rows[1]]),
    ).not.toBe(base);
    expect(orderFingerprint([rows[0]])).not.toBe(base);
  });

  it('does not change for a rename that keeps the order', () => {
    expect(orderFingerprint([{ ...rows[0], name: 'Renamed' }, rows[1]])).toBe(
      orderFingerprint(rows),
    );
  });
});

describe('name rules (Section 7.1, matching the repository)', () => {
  it('counts code points after trimming', () => {
    expect(nameLength('  Rent  ')).toBe(4);
    expect(nameLength('')).toBe(0);
    expect(nameLength('   ')).toBe(0);
    expect(nameLength('Food – daily')).toBe(12);
    expect(nameLength('😀'.repeat(30))).toBe(30);
    expect(nameLength('a'.repeat(31))).toBe(31);
    expect(NAME_MAX_LENGTH).toBe(30);
  });

  it('folds ASCII letters only, like SQLite lower()', () => {
    expect(nameKey('  Food – DAILY ')).toBe('food – daily');
    expect(nameKey('ÉCOLE')).toBe('École');
  });

  it('detects duplicates of the exact type, case-insensitively, archived included', () => {
    const rows = [
      { id: '1', name: 'Rent', type: 'debit' as const },
      { id: '2', name: 'Refund', type: 'credit' as const },
      { id: '3', name: 'Gifts', type: 'both' as const },
    ];
    expect(isDuplicateName(rows, ' rent ', 'debit')).toBe(true);
    expect(isDuplicateName(rows, 'RENT', 'debit')).toBe(true);
    expect(isDuplicateName(rows, 'Rent', 'credit')).toBe(false);
    expect(isDuplicateName(rows, 'Rent', 'both')).toBe(false);
    expect(isDuplicateName(rows, 'Refund', 'both')).toBe(false);
    expect(isDuplicateName(rows, 'gifts', 'both')).toBe(true);
    // The category being edited does not clash with itself.
    expect(isDuplicateName(rows, 'Rent', 'debit', '1')).toBe(false);
  });

  it('non-ASCII letters are not folded (same as the database index)', () => {
    const rows = [{ id: '1', name: 'École', type: 'debit' as const }];
    expect(isDuplicateName(rows, 'école', 'debit')).toBe(false);
    expect(isDuplicateName(rows, 'éCOLE', 'debit')).toBe(false);
    expect(isDuplicateName(rows, 'ÉCOLE', 'debit')).toBe(true);
  });
});
