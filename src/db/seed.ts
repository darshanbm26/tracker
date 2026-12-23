// Default data on first launch only (docs/ARCHITECTURE.md, Sections 7.1 and
// 7.6): the 17 default categories and the initial cycle rule.
//
// Seed-once rule: the app only soft-deletes, so a row that ever existed stays
// in its table. Seeding runs only when categories and cycle_settings both
// have no rows at all (soft-deleted rows included). Deleting, renaming or
// archiving defaults never causes a re-seed. Anything other than "both empty"
// or "both non-empty" is an unexpected state: it is reported as an error and
// nothing is changed or repaired.

import { count } from 'drizzle-orm';

import { categoryColors, type CategoryColor } from '../theme/colors';
import type { CategoryIcon } from './repositories/categories';
import { newId, type Database } from './repositories/shared';
import {
  appSettings,
  budgets,
  categories,
  cycleSettings,
  lendingEntries,
  people,
  transactions,
} from './schema';

export type SeedResult = 'applied' | 'skipped';

const [teal, cyan, blue, violet, purple, pink, orange, amber, brown, slate] =
  categoryColors;

type DefaultCategory = {
  name: string;
  type: 'credit' | 'debit';
  color: CategoryColor;
  icon: CategoryIcon;
};

// In order: the array index is the sort order (0–16).
const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  { name: 'Salary', type: 'credit', color: teal, icon: 'briefcase-outline' },
  { name: 'Scholarship', type: 'credit', color: blue, icon: 'school-outline' },
  {
    name: 'Family support',
    type: 'credit',
    color: pink,
    icon: 'people-outline',
  },
  {
    name: 'Refund',
    type: 'credit',
    color: violet,
    icon: 'return-down-back-outline',
  },
  { name: 'Cashback', type: 'credit', color: amber, icon: 'pricetag-outline' },
  {
    name: 'Other income',
    type: 'credit',
    color: slate,
    icon: 'add-circle-outline',
  },
  { name: 'Rent', type: 'debit', color: brown, icon: 'key-outline' },
  {
    name: 'Food – daily',
    type: 'debit',
    color: orange,
    icon: 'restaurant-outline',
  },
  {
    name: 'Food – outside',
    type: 'debit',
    color: amber,
    icon: 'fast-food-outline',
  },
  { name: 'Groceries', type: 'debit', color: teal, icon: 'cart-outline' },
  { name: 'Family', type: 'debit', color: pink, icon: 'heart-outline' },
  { name: 'Medical', type: 'debit', color: cyan, icon: 'medkit-outline' },
  { name: 'Travel', type: 'debit', color: blue, icon: 'bus-outline' },
  {
    name: 'Shopping',
    type: 'debit',
    color: purple,
    icon: 'bag-handle-outline',
  },
  {
    name: 'Bills & recharge',
    type: 'debit',
    color: violet,
    icon: 'receipt-outline',
  },
  {
    name: 'Small UPI',
    type: 'debit',
    color: cyan,
    icon: 'phone-portrait-outline',
  },
  {
    name: 'Other',
    type: 'debit',
    color: slate,
    icon: 'ellipsis-horizontal-circle-outline',
  },
];

// Section 7.6: start_day 1 (calendar month) in effect from the beginning.
const INITIAL_CYCLE = { startDay: 1, effectiveFrom: 0 };

const UNEXPECTED_STATE =
  'The database is in an unexpected state: its default data is incomplete. Nothing was changed.';

// Seeds the defaults in one immediate transaction; any failure rolls back
// every insert. Must run after migrations, on the foreign-keys-on connection.
export function seedDefaults(db: Database): SeedResult {
  return db.transaction(
    (tx) => {
      // All rows, soft-deleted ones included.
      const rowCount = (table: SeedTable): number =>
        tx.select({ value: count() }).from(table).get()?.value ?? 0;

      const categoryRows = rowCount(categories);
      const cycleRows = rowCount(cycleSettings);
      if (categoryRows > 0 && cycleRows > 0) {
        return 'skipped';
      }
      if (categoryRows > 0 || cycleRows > 0) {
        throw new Error(UNEXPECTED_STATE);
      }
      // Both empty. Any other data here means the database is inconsistent.
      const otherRows = [
        transactions,
        people,
        lendingEntries,
        budgets,
        appSettings,
      ].reduce((total, table) => total + rowCount(table), 0);
      if (otherRows > 0) {
        throw new Error(UNEXPECTED_STATE);
      }

      const now = Date.now();
      const timestamps = { createdAt: now, updatedAt: now, deletedAt: null };
      tx.insert(categories)
        .values(
          DEFAULT_CATEGORIES.map((category, index) => ({
            id: newId(),
            ...category,
            sortOrder: index,
            isArchived: false,
            ...timestamps,
          })),
        )
        .run();
      tx.insert(cycleSettings)
        .values({ id: newId(), ...INITIAL_CYCLE, ...timestamps })
        .run();
      return 'applied';
    },
    { behavior: 'immediate' },
  );
}

type SeedTable =
  | typeof categories
  | typeof cycleSettings
  | typeof transactions
  | typeof people
  | typeof lendingEntries
  | typeof budgets
  | typeof appSettings;
