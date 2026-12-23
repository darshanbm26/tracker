/// <reference types="jest" />

import {
  activeBudgetStatuses,
  budgetStatus,
  summarizeSpending,
  type SpendTransaction,
} from '../src/lib/budget';
import { MAX_TRANSACTION_PAISE } from '../src/lib/money';

const MAX_SAFE = Number.MAX_SAFE_INTEGER;

const debit = (categoryId: string, amountPaise: number): SpendTransaction => ({
  type: 'debit',
  amountPaise,
  categoryId,
  linkedTransactionId: null,
});
const credit = (categoryId: string, amountPaise: number): SpendTransaction => ({
  type: 'credit',
  amountPaise,
  categoryId,
  linkedTransactionId: null,
});
// A refund: a credit linked to an original debit (synthetic test data only).
const refund = (
  categoryId: string,
  amountPaise: number,
  linkedTransactionId = 'original-debit',
): SpendTransaction => ({
  type: 'credit',
  amountPaise,
  categoryId,
  linkedTransactionId,
});

describe('summarizeSpending (Section 8.5)', () => {
  it('totals credits, debits, net and spend by category', () => {
    const summary = summarizeSpending([
      credit('salary', 5000000),
      debit('food', 7536),
      debit('food', 12000),
      debit('rent', 1500000),
      debit('travel', 30000),
    ]);
    expect(summary).toEqual({
      creditsPaise: 5000000,
      debitsPaise: 7536 + 12000 + 1500000 + 30000,
      netPaise: 5000000 - (7536 + 12000 + 1500000 + 30000),
      spendByCategory: [
        { categoryId: 'rent', netSpendPaise: 1500000 },
        { categoryId: 'travel', netSpendPaise: 30000 },
        { categoryId: 'food', netSpendPaise: 19536 },
      ],
    });
  });

  it('is all zero and empty for no transactions', () => {
    expect(summarizeSpending([])).toEqual({
      creditsPaise: 0,
      debitsPaise: 0,
      netPaise: 0,
      spendByCategory: [],
    });
  });

  it('a linked refund reduces its category’s spend and the debits, and is not income', () => {
    const summary = summarizeSpending([
      credit('salary', 100000),
      debit('shopping', 50000),
      refund('shopping', 20000),
      debit('food', 40000),
    ]);
    expect(summary.creditsPaise).toBe(100000);
    expect(summary.debitsPaise).toBe(70000);
    expect(summary.netPaise).toBe(30000);
    expect(summary.spendByCategory).toEqual([
      { categoryId: 'food', netSpendPaise: 40000 },
      { categoryId: 'shopping', netSpendPaise: 30000 },
    ]);
  });

  it('a refund applies to its own row’s category', () => {
    const summary = summarizeSpending([
      debit('food', 1000),
      refund('travel', 300),
    ]);
    expect(summary.spendByCategory).toEqual([
      { categoryId: 'food', netSpendPaise: 1000 },
      { categoryId: 'travel', netSpendPaise: -300 },
    ]);
  });

  it('keeps net spend signed when refunds exceed the cycle’s debits', () => {
    // The original debit was in an earlier cycle; the refund lands in this one.
    const summary = summarizeSpending([refund('shopping', 25000)]);
    expect(summary).toEqual({
      creditsPaise: 0,
      debitsPaise: -25000,
      netPaise: 25000,
      spendByCategory: [{ categoryId: 'shopping', netSpendPaise: -25000 }],
    });
  });

  it('a fully refunded category stays listed at zero', () => {
    const summary = summarizeSpending([
      debit('shopping', 5000),
      refund('shopping', 5000),
    ]);
    expect(summary.spendByCategory).toEqual([
      { categoryId: 'shopping', netSpendPaise: 0 },
    ]);
    expect(summary.debitsPaise).toBe(0);
  });

  it('an unlinked credit is income, even in the seeded "Refund" category', () => {
    const summary = summarizeSpending([
      credit('refund-category', 9900),
      debit('food', 100),
    ]);
    expect(summary.creditsPaise).toBe(9900);
    expect(summary.debitsPaise).toBe(100);
    expect(summary.spendByCategory).toEqual([
      { categoryId: 'food', netSpendPaise: 100 },
    ]);
  });

  it('income categories never appear in spend by category', () => {
    const summary = summarizeSpending([
      credit('salary', 100),
      credit('interest', 5),
    ]);
    expect(summary.spendByCategory).toEqual([]);
  });

  it('sorts by net spend descending, then by categoryId', () => {
    const summary = summarizeSpending([
      debit('b', 500),
      debit('c', 900),
      debit('a', 500),
      refund('d', 100),
      debit('e', 900),
    ]);
    expect(summary.spendByCategory.map((row) => row.categoryId)).toEqual([
      'c',
      'e',
      'a',
      'b',
      'd',
    ]);
  });

  it('does not depend on transaction order', () => {
    const transactions = [
      credit('salary', 100),
      debit('food', 40),
      refund('food', 10),
      debit('rent', 40),
    ];
    expect(summarizeSpending([...transactions].reverse())).toEqual(
      summarizeSpending(transactions),
    );
  });

  it('totals are not limited by the transaction maximum', () => {
    const summary = summarizeSpending([
      debit('rent', MAX_TRANSACTION_PAISE),
      debit('rent', MAX_TRANSACTION_PAISE),
    ]);
    expect(summary.debitsPaise).toBe(2 * MAX_TRANSACTION_PAISE);
  });

  it('throws on overflow instead of rounding', () => {
    expect(() =>
      summarizeSpending([debit('a', MAX_SAFE), debit('b', 1)]),
    ).toThrow(RangeError);
    expect(() =>
      summarizeSpending([credit('a', MAX_SAFE), credit('b', 1)]),
    ).toThrow(RangeError);
    // Each total is safe, but credits − debits is not.
    expect(() =>
      summarizeSpending([credit('a', MAX_SAFE), refund('b', MAX_SAFE)]),
    ).toThrow(RangeError);
  });

  it.each([0, -1, 1.5, Number.NaN, Infinity, MAX_SAFE + 1])(
    'throws for amount %p',
    (amountPaise) => {
      expect(() => summarizeSpending([debit('food', amountPaise)])).toThrow(
        RangeError,
      );
    },
  );

  it('throws for an invalid type, category or link', () => {
    const invalidType = {
      ...debit('food', 1),
      type: 'transfer',
    } as unknown as SpendTransaction;
    expect(() => summarizeSpending([invalidType])).toThrow(RangeError);
    expect(() => summarizeSpending([debit('', 1)])).toThrow(RangeError);
    expect(() => summarizeSpending([refund('food', 1, '')])).toThrow(
      RangeError,
    );
  });
});

describe('budgetStatus (Section 7.5)', () => {
  it.each<[number, string, number, number]>([
    [0, 'ok', 0, 1000],
    [1, 'ok', 0, 999],
    [799, 'ok', 79, 201],
    [800, 'warning', 80, 200],
    [999, 'warning', 99, 1],
    [1000, 'over', 100, 0],
    [1001, 'over', 100, -1],
    [1300, 'over', 130, -300],
  ])(
    'spend %d of 1000 → %s, %d%%, remaining %d',
    (spend, state, percent, remaining) => {
      expect(budgetStatus(spend, 1000)).toEqual({
        state,
        percent,
        remainingPaise: remaining,
      });
    },
  );

  it('decides thresholds exactly, not from the rounded percentage', () => {
    // 79.99%: the display percent is 79 and the state is ok.
    expect(budgetStatus(7999, 10000)).toEqual({
      state: 'ok',
      percent: 79,
      remainingPaise: 2001,
    });
    // 99.99%: the display percent is 99 and the state is warning, not over.
    expect(budgetStatus(9999, 10000).state).toBe('warning');
    // Budget 3: 80% is 2.4 paise, so 2 is ok and 3 is over.
    expect(budgetStatus(2, 3).state).toBe('ok');
    expect(budgetStatus(3, 3).state).toBe('over');
    // Budget 1001: 80% is 800.8 paise.
    expect(budgetStatus(800, 1001).state).toBe('ok');
    expect(budgetStatus(801, 1001).state).toBe('warning');
  });

  it('compares exactly at the edge of safe integers', () => {
    // 5 × spend and 4 × budget exceed the safe range; BigInt keeps them exact.
    const budget = MAX_SAFE;
    const exact80 = (BigInt(budget) * 4n + 4n) / 5n; // ceil(4 × budget / 5)
    expect(budgetStatus(Number(exact80), budget).state).toBe('warning');
    expect(budgetStatus(Number(exact80) - 1, budget).state).toBe('ok');
    expect(budgetStatus(MAX_SAFE - 1, budget).state).toBe('warning');
    expect(budgetStatus(MAX_SAFE, budget)).toEqual({
      state: 'over',
      percent: 100,
      remainingPaise: 0,
    });
  });

  it('treats zero and negative net spend as ok at 0%', () => {
    expect(budgetStatus(0, 5000)).toEqual({
      state: 'ok',
      percent: 0,
      remainingPaise: 5000,
    });
    expect(budgetStatus(-2500, 5000)).toEqual({
      state: 'ok',
      percent: 0,
      remainingPaise: 7500,
    });
  });

  it('budgets are not limited by the transaction maximum', () => {
    expect(budgetStatus(0, MAX_TRANSACTION_PAISE * 3).remainingPaise).toBe(
      MAX_TRANSACTION_PAISE * 3,
    );
  });

  it('throws when remaining would be unsafe', () => {
    expect(() => budgetStatus(-MAX_SAFE, 1)).toThrow(RangeError);
  });

  it.each([0, -1, 1.5, Number.NaN, Infinity, MAX_SAFE + 1])(
    'throws for budget %p',
    (budget) => {
      expect(() => budgetStatus(0, budget)).toThrow(RangeError);
    },
  );

  it.each([1.5, Number.NaN, Infinity, MAX_SAFE + 1])(
    'throws for spend %p',
    (spend) => {
      expect(() => budgetStatus(spend, 1000)).toThrow(RangeError);
    },
  );
});

describe('activeBudgetStatuses', () => {
  it('reports each active budget against its category’s net spend', () => {
    const { spendByCategory } = summarizeSpending([
      debit('food', 8000),
      debit('shopping', 12000),
      refund('shopping', 1000),
    ]);
    const statuses = activeBudgetStatuses(
      [
        { categoryId: 'food', amountPaise: 10000, isActive: true },
        { categoryId: 'shopping', amountPaise: 10000, isActive: true },
        { categoryId: 'travel', amountPaise: 5000, isActive: true },
        { categoryId: 'rent', amountPaise: 100, isActive: false },
      ],
      spendByCategory,
    );
    expect(statuses).toEqual([
      {
        categoryId: 'food',
        budgetPaise: 10000,
        netSpendPaise: 8000,
        state: 'warning',
        percent: 80,
        remainingPaise: 2000,
      },
      {
        categoryId: 'shopping',
        budgetPaise: 10000,
        netSpendPaise: 11000,
        state: 'over',
        percent: 110,
        remainingPaise: -1000,
      },
      {
        categoryId: 'travel',
        budgetPaise: 5000,
        netSpendPaise: 0,
        state: 'ok',
        percent: 0,
        remainingPaise: 5000,
      },
    ]);
  });

  it('a refund can move a category back below a threshold', () => {
    const before = summarizeSpending([
      debit('shopping', 10000),
    ]).spendByCategory;
    const after = summarizeSpending([
      debit('shopping', 10000),
      refund('shopping', 2500),
    ]).spendByCategory;
    const budgets = [
      { categoryId: 'shopping', amountPaise: 10000, isActive: true },
    ];
    expect(activeBudgetStatuses(budgets, before)[0].state).toBe('over');
    expect(activeBudgetStatuses(budgets, after)[0].state).toBe('ok');
  });

  it('returns nothing without active budgets', () => {
    expect(
      activeBudgetStatuses([], [{ categoryId: 'food', netSpendPaise: 1 }]),
    ).toEqual([]);
    expect(
      activeBudgetStatuses(
        [{ categoryId: 'food', amountPaise: 1, isActive: false }],
        [],
      ),
    ).toEqual([]);
  });

  it('throws for more than one active budget per category', () => {
    expect(() =>
      activeBudgetStatuses(
        [
          { categoryId: 'food', amountPaise: 1, isActive: true },
          { categoryId: 'food', amountPaise: 2, isActive: true },
        ],
        [],
      ),
    ).toThrow(RangeError);
    // An inactive duplicate is fine.
    expect(
      activeBudgetStatuses(
        [
          { categoryId: 'food', amountPaise: 1, isActive: false },
          { categoryId: 'food', amountPaise: 2, isActive: true },
        ],
        [],
      ),
    ).toHaveLength(1);
  });

  it('throws for invalid budgets or spend rows', () => {
    expect(() =>
      activeBudgetStatuses(
        [{ categoryId: 'food', amountPaise: 0, isActive: true }],
        [],
      ),
    ).toThrow(RangeError);
    expect(() =>
      activeBudgetStatuses(
        [{ categoryId: '', amountPaise: 1, isActive: true }],
        [],
      ),
    ).toThrow(RangeError);
    const notBoolean = {
      categoryId: 'food',
      amountPaise: 1,
      isActive: 1,
    } as unknown as {
      categoryId: string;
      amountPaise: number;
      isActive: boolean;
    };
    expect(() => activeBudgetStatuses([notBoolean], [])).toThrow(RangeError);
    expect(() =>
      activeBudgetStatuses(
        [],
        [
          { categoryId: 'food', netSpendPaise: 1 },
          { categoryId: 'food', netSpendPaise: 2 },
        ],
      ),
    ).toThrow(RangeError);
    expect(() =>
      activeBudgetStatuses(
        [{ categoryId: 'food', amountPaise: 1, isActive: true }],
        [{ categoryId: 'food', netSpendPaise: 1.5 }],
      ),
    ).toThrow(RangeError);
  });
});
