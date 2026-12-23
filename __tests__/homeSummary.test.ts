/// <reference types="jest" />

// T4.2: Home's cycle summary, budget rows and lending (src/lib/home.ts).
// All data is fictional. The underlying helpers have their own suites
// (budget, lending, transactionList); these tests check how Home combines
// them, including the Section 13 acceptance fixture.

import type { BudgetInput } from '../src/lib/budget';
import { getCycle, type Cycle, type CycleRule } from '../src/lib/cycle';
import {
  budgetBarPercent,
  budgetLabel,
  cycleSummary,
  outstandingLending,
  type LendingEntryAt,
} from '../src/lib/home';
import { formatPaise } from '../src/lib/money';
import type { ListTransaction } from '../src/lib/transactionList';

const at = (year: number, month: number, day: number, hour = 12): number =>
  new Date(year, month - 1, day, hour).getTime();

const SEED: CycleRule[] = [
  { id: 'seed', startDay: 1, effectiveFrom: 0, createdAt: 0 },
];
const DECEMBER: Cycle = getCycle(at(2026, 12, 15), SEED);
const JANUARY: Cycle = getCycle(at(2027, 1, 15), SEED);
const NOW = at(2026, 12, 24, 10);

let sequence = 0;
function tx(
  type: 'credit' | 'debit',
  rupees: number,
  categoryId: string,
  occurredAt: number,
  extra: Partial<ListTransaction> = {},
): ListTransaction {
  sequence += 1;
  return {
    id: `t${String(sequence).padStart(3, '0')}`,
    type,
    amountPaise: rupees * 100,
    categoryId,
    occurredAt,
    createdAt: occurredAt,
    note: null,
    paymentMode: 'upi',
    linkedTransactionId: null,
    ...extra,
  };
}

const lend = (
  personId: string,
  direction: LendingEntryAt['direction'],
  rupees: number,
  occurredAt: number,
): LendingEntryAt => ({
  personId,
  direction,
  amountPaise: rupees * 100,
  occurredAt,
});

const budget = (
  categoryId: string,
  rupees: number,
  isActive = true,
): BudgetInput => ({ categoryId, amountPaise: rupees * 100, isActive });

describe('acceptance: totals match a manual sum (Section 13)', () => {
  const salary = tx('credit', 40_000, 'salary', at(2026, 12, 1, 9));
  const rent = tx('debit', 10_000, 'rent', at(2026, 12, 2));
  const shopping = tx('debit', 5_000, 'shopping', at(2026, 12, 5));
  const refund = tx('credit', 1_000, 'shopping', at(2026, 12, 8), {
    linkedTransactionId: shopping.id,
  });
  const transactions = [salary, rent, shopping, refund];
  const lending = [lend('asha', 'lent', 2_000, at(2026, 12, 10))];

  it('credits ₹40,000, net debits ₹14,000, net ₹26,000', () => {
    const { totals } = cycleSummary(DECEMBER, transactions, []);
    expect(formatPaise(totals.creditsPaise)).toBe('₹40,000');
    expect(formatPaise(totals.debitsPaise)).toBe('₹14,000');
    expect(formatPaise(totals.netPaise)).toBe('₹26,000');
  });

  it('Shopping net spend ₹4,000, Rent ₹10,000, largest first', () => {
    const { categories } = cycleSummary(DECEMBER, transactions, []);
    expect(categories).toEqual([
      { categoryId: 'rent', netSpendPaise: 1_000_000, budget: null },
      { categoryId: 'shopping', netSpendPaise: 400_000, budget: null },
    ]);
  });

  it('owed to you ₹2,000; you owe ₹0', () => {
    expect(outstandingLending(lending, NOW)).toEqual({
      lentOutPaise: 200_000,
      borrowedPaise: 0,
    });
  });

  it('lending is excluded from every spending figure', () => {
    // The summary takes transactions only: with the ₹2,000 lent, credits
    // would be ₹42,000 or debits ₹16,000, and a lending category would
    // appear. None of that happens.
    const summary = cycleSummary(DECEMBER, transactions, []);
    expect(summary.totals.creditsPaise).toBe(4_000_000);
    expect(summary.totals.debitsPaise).toBe(1_400_000);
    expect(summary.categories.map((row) => row.categoryId)).toEqual([
      'rent',
      'shopping',
    ]);
    expect(summary.transactionCount).toBe(4);
  });
});

describe('cycleSummary', () => {
  it('an empty cycle is all zero', () => {
    expect(cycleSummary(DECEMBER, [], [])).toEqual({
      totals: {
        creditsPaise: 0,
        debitsPaise: 0,
        netPaise: 0,
        spendByCategory: [],
      },
      categories: [],
      transactionCount: 0,
      recent: [],
    });
  });

  it('uses each transaction’s cycle: start included, end excluded', () => {
    const first = tx('debit', 100, 'food', DECEMBER.start);
    const last = tx('debit', 200, 'food', DECEMBER.end - 1);
    const next = tx('debit', 400, 'food', DECEMBER.end);
    const before = tx('debit', 800, 'food', DECEMBER.start - 1);
    const summary = cycleSummary(DECEMBER, [first, last, next, before], []);
    expect(summary.totals.debitsPaise).toBe(30_000);
    expect(summary.recent.map((row) => row.id)).toEqual([last.id, first.id]);
  });

  it('partial and multiple refunds reduce their own category', () => {
    const phone = tx('debit', 3_000, 'shopping', at(2026, 12, 3));
    const r1 = tx('credit', 500, 'shopping', at(2026, 12, 4), {
      linkedTransactionId: phone.id,
    });
    const r2 = tx('credit', 700, 'shopping', at(2026, 12, 6), {
      linkedTransactionId: phone.id,
    });
    const { totals, categories } = cycleSummary(DECEMBER, [phone, r1, r2], []);
    expect(totals.creditsPaise).toBe(0);
    expect(totals.debitsPaise).toBe(180_000);
    expect(totals.netPaise).toBe(-180_000);
    expect(categories[0].netSpendPaise).toBe(180_000);
  });

  it('a refund in a later cycle counts there, and can make spend negative', () => {
    const jacket = tx('debit', 2_000, 'shopping', at(2026, 12, 28));
    const refund = tx('credit', 2_000, 'shopping', at(2027, 1, 3), {
      linkedTransactionId: jacket.id,
    });
    const food = tx('debit', 300, 'food', at(2027, 1, 4));
    const rows = [jacket, refund, food];
    expect(cycleSummary(DECEMBER, rows, []).totals.debitsPaise).toBe(200_000);
    const january = cycleSummary(JANUARY, rows, []);
    expect(january.totals.debitsPaise).toBe(-170_000);
    expect(january.totals.creditsPaise).toBe(0);
    expect(january.totals.netPaise).toBe(170_000);
    expect(january.categories).toEqual([
      { categoryId: 'food', netSpendPaise: 30_000, budget: null },
      { categoryId: 'shopping', netSpendPaise: -200_000, budget: null },
    ]);
  });

  it('an unlinked credit in the Refund category is income', () => {
    const credit = tx('credit', 250, 'refund-category', at(2026, 12, 9));
    const { totals, categories } = cycleSummary(DECEMBER, [credit], []);
    expect(totals.creditsPaise).toBe(25_000);
    expect(categories).toEqual([]);
  });

  it('equal spend is ordered by category id', () => {
    const rows = [
      tx('debit', 100, 'b-cat', at(2026, 12, 3)),
      tx('debit', 100, 'a-cat', at(2026, 12, 4)),
      tx('debit', 50, 'c-cat', at(2026, 12, 5)),
    ];
    expect(
      cycleSummary(DECEMBER, rows, []).categories.map((row) => row.categoryId),
    ).toEqual(['a-cat', 'b-cat', 'c-cat']);
  });

  it('recent: the five newest, ordered like the Transactions list', () => {
    const day = at(2026, 12, 20);
    const rows = [
      tx('debit', 1, 'food', at(2026, 12, 2)),
      tx('debit', 1, 'food', day, { id: 'x-b', createdAt: day }),
      tx('debit', 1, 'food', day, { id: 'x-a', createdAt: day }),
      tx('debit', 1, 'food', day, { id: 'x-c', createdAt: day + 5 }),
      tx('debit', 1, 'food', at(2026, 12, 21)),
      tx('debit', 1, 'food', at(2026, 12, 1)),
      tx('debit', 1, 'food', at(2026, 12, 19)),
      tx('debit', 1, 'food', at(2027, 1, 2)),
    ];
    const { recent, transactionCount } = cycleSummary(DECEMBER, rows, []);
    expect(transactionCount).toBe(7);
    expect(recent.map((row) => row.id)).toEqual([
      rows[4].id,
      'x-c',
      'x-b',
      'x-a',
      rows[6].id,
    ]);
  });
});

describe('budgets on Home', () => {
  const spend = (rupees: number, categoryId = 'food') =>
    tx('debit', rupees, categoryId, at(2026, 12, 12));

  it('a budgeted category without spend is listed at 0%', () => {
    const { categories } = cycleSummary(
      DECEMBER,
      [spend(100, 'travel')],
      [budget('food', 5_000)],
    );
    expect(categories.map((row) => row.categoryId)).toEqual(['travel', 'food']);
    const food = categories[1].budget;
    expect(food).not.toBeNull();
    if (food !== null) {
      expect(food.netSpendPaise).toBe(0);
      expect(budgetLabel(food)).toBe('0% of ₹5,000');
      expect(budgetBarPercent(food)).toBe(0);
    }
  });

  it('inactive budgets are left out', () => {
    const { categories } = cycleSummary(
      DECEMBER,
      [],
      [budget('food', 5_000, false)],
    );
    expect(categories).toEqual([]);
  });

  it.each<[string, number, string, number]>([
    ['below 80%', 3_999.99, '79% of ₹5,000', 79],
    ['exactly 80%', 4_000, '80% of ₹5,000 · Near budget', 80],
    ['99%', 4_999.99, '99% of ₹5,000 · Near budget', 99],
    ['exactly 100%', 5_000, '100% of ₹5,000 · Budget reached', 100],
    ['over', 6_000, '120% of ₹5,000 · Over by ₹1,000', 100],
    ['far over', 15_000, '300% of ₹5,000 · Over by ₹10,000', 100],
  ])('%s', (_name, rupees, label, bar) => {
    const row = tx('debit', 1, 'food', at(2026, 12, 12), {
      amountPaise: Math.round(rupees * 100),
    });
    const [food] = cycleSummary(
      DECEMBER,
      [row],
      [budget('food', 5_000)],
    ).categories;
    expect(food.budget).not.toBeNull();
    if (food.budget !== null) {
      expect(budgetLabel(food.budget)).toBe(label);
      expect(budgetBarPercent(food.budget)).toBe(bar);
    }
  });

  it('negative net spend shows 0% and an empty bar', () => {
    const original = tx('debit', 900, 'food', at(2026, 11, 28));
    const refund = tx('credit', 900, 'food', at(2026, 12, 2), {
      linkedTransactionId: original.id,
    });
    const [food] = cycleSummary(
      DECEMBER,
      [original, refund],
      [budget('food', 5_000)],
    ).categories;
    expect(food.netSpendPaise).toBe(-90_000);
    expect(food.budget?.state).toBe('ok');
    if (food.budget !== null) {
      expect(budgetLabel(food.budget)).toBe('0% of ₹5,000');
      expect(budgetBarPercent(food.budget)).toBe(0);
    }
  });

  it('past cycles use the current budget settings (Section 7.5)', () => {
    const budgets = [budget('food', 1_000)];
    const rows = [
      tx('debit', 1_200, 'food', at(2026, 10, 5)),
      tx('debit', 300, 'food', at(2026, 12, 5)),
    ];
    const october = cycleSummary(
      getCycle(at(2026, 10, 5), SEED),
      rows,
      budgets,
    );
    const december = cycleSummary(DECEMBER, rows, budgets);
    expect(october.categories[0].budget?.budgetPaise).toBe(100_000);
    expect(october.categories[0].budget?.state).toBe('over');
    expect(december.categories[0].budget?.budgetPaise).toBe(100_000);
    expect(december.categories[0].budget?.state).toBe('ok');
  });
});

describe('outstandingLending (current outstanding)', () => {
  it('nets each person before summing, and keeps both totals', () => {
    const entries = [
      lend('asha', 'lent', 1_500, at(2026, 9, 1)),
      lend('asha', 'received_back', 450, at(2026, 10, 1)),
      lend('asha', 'received_back', 400, at(2026, 11, 1)),
      lend('ravi', 'borrowed', 1_000, at(2026, 12, 1)),
      lend('ravi', 'paid_back', 300, at(2026, 12, 2)),
      lend('meera', 'lent', 200, at(2026, 12, 3)),
      lend('meera', 'borrowed', 200, at(2026, 12, 4)),
    ];
    expect(outstandingLending(entries, NOW)).toEqual({
      lentOutPaise: 65_000,
      borrowedPaise: 70_000,
    });
  });

  it('leaves out future-dated entries, but counts one dated exactly now', () => {
    const entries = [
      lend('asha', 'lent', 1_000, at(2026, 12, 1)),
      lend('asha', 'received_back', 1_000, NOW + 1),
      lend('ravi', 'borrowed', 500, NOW),
    ];
    expect(outstandingLending(entries, NOW)).toEqual({
      lentOutPaise: 100_000,
      borrowedPaise: 50_000,
    });
    expect(outstandingLending(entries, NOW + 1)).toEqual({
      lentOutPaise: 0,
      borrowedPaise: 50_000,
    });
  });

  it('does not depend on the selected cycle', () => {
    // It takes no cycle: entries from earlier cycles still count.
    const entries = [lend('asha', 'lent', 700, at(2025, 3, 1))];
    expect(outstandingLending(entries, NOW).lentOutPaise).toBe(70_000);
  });

  it('no entries: both zero', () => {
    expect(outstandingLending([], NOW)).toEqual({
      lentOutPaise: 0,
      borrowedPaise: 0,
    });
  });
});
