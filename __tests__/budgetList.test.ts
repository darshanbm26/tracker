/// <reference types="jest" />

// T6.1: the Budgets screen and form (src/lib/budgetList.ts). All data is
// fictional. budgetStatus and activeBudgetStatuses have their own suite
// (budget.test.ts); these tests check how the Budgets screen uses them,
// including the Section 13 acceptance criterion: "80% and 100% states
// appear at the right thresholds, based on net spend."

import { getCycle, startOfLocalDay, type CycleRule } from '../src/lib/cycle';
import { cycleSummary } from '../src/lib/home';
import {
  budgetAmountErrorMessage,
  budgetCategoryErrorMessage,
  budgetDetail,
  budgetsView,
  checkBudgetAmount,
  checkBudgetCategory,
  eligibleCategories,
  isBudgetArithmeticSafe,
  validateBudgetAmount,
  validateNewBudget,
  type BudgetCategory,
  type BudgetRecord,
  type BudgetTransaction,
} from '../src/lib/budgetList';

const at = (year: number, month: number, day: number, hour = 12): number =>
  new Date(year, month - 1, day, hour).getTime();

const SEED: CycleRule[] = [
  { id: 'seed', startDay: 1, effectiveFrom: 0, createdAt: 0 },
];
const DECEMBER = getCycle(at(2026, 12, 15), SEED);

const category = (
  id: string,
  sortOrder: number,
  extra: Partial<BudgetCategory> = {},
): BudgetCategory => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  type: 'debit',
  color: '#000000',
  icon: 'cart-outline',
  sortOrder,
  isArchived: false,
  ...extra,
});

const CATEGORIES = [
  category('shopping', 1),
  category('food', 0),
  category('travel', 2, { type: 'both' }),
  category('salary', 3, { type: 'credit' }),
  category('old', 4, { isArchived: true }),
];

const budget = (
  id: string,
  categoryId: string,
  rupees: number,
  isActive = true,
): BudgetRecord => ({ id, categoryId, amountPaise: rupees * 100, isActive });

let sequence = 0;
function tx(
  type: 'credit' | 'debit',
  paise: number,
  categoryId: string,
  occurredAt: number,
  linkedTransactionId: string | null = null,
): BudgetTransaction & { id: string } {
  sequence += 1;
  return {
    id: `t${sequence}`,
    type,
    amountPaise: paise,
    categoryId,
    occurredAt,
    linkedTransactionId,
  };
}

// Shopping's status in December with a ₹5,000 budget.
function shopping(transactions: BudgetTransaction[]) {
  const view = budgetsView(
    [budget('b1', 'shopping', 5000)],
    CATEGORIES,
    transactions,
    DECEMBER,
  );
  const status = view.active[0].status;
  if (status === null) {
    throw new Error('expected an active status');
  }
  return status;
}
const spent = (paise: number) =>
  shopping([tx('debit', paise, 'shopping', at(2026, 12, 10))]);

describe('thresholds on a ₹5,000 budget (Section 13 acceptance)', () => {
  it.each([
    [0, 0, 'ok', '0% of ₹5,000 · ₹5,000 left'],
    [399999, 79, 'ok', '79% of ₹5,000 · ₹1,000.01 left'],
    [400000, 80, 'warning', '80% of ₹5,000 · Near budget · ₹1,000 left'],
    [499999, 99, 'warning', '99% of ₹5,000 · Near budget · ₹0.01 left'],
    [500000, 100, 'over', '100% of ₹5,000 · Budget reached'],
    [600000, 120, 'over', '120% of ₹5,000 · Over by ₹1,000'],
  ])('%i paise → %i%%, %s', (paise, percent, state, detail) => {
    const status = paise === 0 ? shopping([]) : spent(paise);
    expect(status.netSpendPaise).toBe(paise);
    expect(status.percent).toBe(percent);
    expect(status.state).toBe(state);
    expect(budgetDetail(status)).toBe(detail);
  });

  it('never shows 80% or 100% before the state changes', () => {
    for (let paise = 399990; paise <= 400010; paise += 1) {
      const status = spent(paise);
      expect(status.percent >= 80).toBe(status.state !== 'ok');
    }
    for (let paise = 499990; paise <= 500010; paise += 1) {
      const status = spent(paise);
      expect(status.percent >= 100).toBe(status.state === 'over');
    }
  });
});

describe('net spending', () => {
  const day = at(2026, 12, 10);

  it('₹4,500 minus a linked ₹600 refund = ₹3,900, 78%, normal', () => {
    const debit = tx('debit', 450000, 'shopping', day);
    const status = shopping([
      debit,
      tx('credit', 60000, 'shopping', day, debit.id),
    ]);
    expect([status.netSpendPaise, status.percent, status.state]).toEqual([
      390000,
      78,
      'ok',
    ]);
  });

  it('₹5,500 minus a linked ₹500 refund = ₹5,000, 100%, budget reached', () => {
    const debit = tx('debit', 550000, 'shopping', day);
    const status = shopping([
      debit,
      tx('credit', 50000, 'shopping', day, debit.id),
    ]);
    expect([status.netSpendPaise, status.percent, status.state]).toEqual([
      500000,
      100,
      'over',
    ]);
    expect(budgetDetail(status)).toBe('100% of ₹5,000 · Budget reached');
  });

  it('₹6,000 minus a linked ₹1,100 refund = ₹4,900, 98%, near budget', () => {
    const debit = tx('debit', 600000, 'shopping', day);
    const status = shopping([
      debit,
      tx('credit', 110000, 'shopping', day, debit.id),
    ]);
    expect([status.netSpendPaise, status.percent, status.state]).toEqual([
      490000,
      98,
      'warning',
    ]);
  });

  it('a ₹600 refund after ₹6,000 leaves ₹5,400: still over budget', () => {
    const debit = tx('debit', 600000, 'shopping', day);
    const status = shopping([
      debit,
      tx('credit', 60000, 'shopping', day, debit.id),
    ]);
    expect(status.netSpendPaise).toBe(540000);
    expect(status.state).toBe('over');
    expect(budgetDetail(status)).toBe('108% of ₹5,000 · Over by ₹400');
  });

  it('a refund in a later cycle counts there, and can make spend negative', () => {
    const november = tx('debit', 300000, 'shopping', at(2026, 11, 20));
    const status = shopping([
      november,
      tx('credit', 50000, 'shopping', at(2026, 12, 2), november.id),
    ]);
    expect(status.netSpendPaise).toBe(-50000);
    expect(status.percent).toBe(0);
    expect(status.state).toBe('ok');
    expect(status.remainingPaise).toBe(550000);
    expect(budgetDetail(status)).toBe('0% of ₹5,000 · ₹5,500 left');
  });

  it('ignores unlinked credits, other categories and other cycles', () => {
    const status = shopping([
      tx('debit', 100000, 'shopping', day),
      tx('credit', 90000, 'shopping', day),
      tx('debit', 700000, 'food', day),
      tx('debit', 700000, 'shopping', at(2026, 11, 30, 23)),
      tx('debit', 700000, 'shopping', at(2027, 1, 1, 0)),
    ]);
    expect(status.netSpendPaise).toBe(100000);
  });

  it('uses half-open cycle boundaries', () => {
    const status = shopping([
      tx('debit', 100, 'shopping', DECEMBER.start),
      tx('debit', 10000, 'shopping', DECEMBER.end - 1),
      tx('debit', 1000000, 'shopping', DECEMBER.end),
    ]);
    expect(status.netSpendPaise).toBe(10100);
  });

  it('follows a transition cycle after a start-day change', () => {
    const rules: CycleRule[] = [
      ...SEED,
      {
        id: 'day15',
        startDay: 15,
        effectiveFrom: startOfLocalDay(at(2026, 12, 10)),
        createdAt: 1,
      },
    ];
    // The transition cycle runs from 1 Dec to the first new-rule start.
    const transition = getCycle(at(2026, 12, 10), rules);
    expect(transition.start).toBe(DECEMBER.start);
    expect(transition.end).toBe(startOfLocalDay(at(2026, 12, 15)));
    const view = budgetsView(
      [budget('b1', 'shopping', 5000)],
      CATEGORIES,
      [
        tx('debit', 1000, 'shopping', at(2026, 12, 14)),
        tx('debit', 2000, 'shopping', at(2026, 12, 15)),
      ],
      transition,
    );
    expect(view.active[0].status?.netSpendPaise).toBe(1000);
  });

  it('agrees with Home for the same records and cycle', () => {
    const transactions = [
      tx('debit', 420000, 'shopping', at(2026, 12, 3)),
      tx('debit', 90000, 'food', at(2026, 12, 4)),
    ];
    const budgets = [budget('b1', 'shopping', 5000), budget('b2', 'food', 800)];
    const home = cycleSummary(
      DECEMBER,
      transactions.map((t) => ({
        ...t,
        createdAt: t.occurredAt,
        note: null,
        paymentMode: 'upi' as const,
      })),
      budgets,
    );
    const view = budgetsView(budgets, CATEGORIES, transactions, DECEMBER);
    for (const row of view.active) {
      expect(row.status).toEqual(
        home.categories.find((c) => c.categoryId === row.budget.categoryId)
          ?.budget,
      );
    }
  });
});

describe('the list', () => {
  it('is empty without budgets', () => {
    expect(budgetsView([], CATEGORIES, [], DECEMBER)).toEqual({
      active: [],
      off: [],
    });
  });

  it('lists active budgets first, then off ones, by category order, name and id', () => {
    const view = budgetsView(
      [
        budget('b3', 'travel', 100),
        budget('b2', 'shopping', 100, false),
        budget('b1', 'food', 100),
        budget('b4', 'old', 100),
        budget('b0', 'gone', 100),
      ],
      CATEGORIES,
      [],
      DECEMBER,
    );
    expect(view.active.map((r) => r.budget.id)).toEqual([
      'b1',
      'b3',
      'b4',
      'b0',
    ]);
    expect(view.off.map((r) => r.budget.id)).toEqual(['b2']);
    expect(view.off[0].status).toBeNull();
    // An archived category's budget stays listed and counted (D8).
    expect(view.active[2].category?.isArchived).toBe(true);
    expect(view.active[2].status?.netSpendPaise).toBe(0);
    expect(view.active[3].category).toBeUndefined();
  });

  it('shows zero spending for a budgeted category without transactions', () => {
    const status = shopping([]);
    expect([
      status.netSpendPaise,
      status.percent,
      status.remainingPaise,
    ]).toEqual([0, 0, 500000]);
  });

  it('throws instead of showing a wrong figure', () => {
    expect(() =>
      budgetsView(
        [budget('b1', 'shopping', 5000)],
        CATEGORIES,
        [
          tx('debit', Number.MAX_SAFE_INTEGER, 'shopping', at(2026, 12, 2)),
          tx('debit', 1, 'shopping', at(2026, 12, 3)),
        ],
        DECEMBER,
      ),
    ).toThrow(RangeError);
  });
});

describe('the form', () => {
  it('offers live, unarchived debit and both categories without a budget (D2)', () => {
    const choices = eligibleCategories(CATEGORIES, [
      budget('b1', 'shopping', 100, false),
    ]);
    expect(choices.map((c) => c.id)).toEqual(['food', 'travel']);
  });

  it('explains why a category can’t be used', () => {
    const budgets = [budget('b1', 'shopping', 100, false)];
    expect(checkBudgetCategory(null, CATEGORIES, budgets)).toBe('missing');
    expect(checkBudgetCategory('gone', CATEGORIES, budgets)).toBe('not_found');
    expect(checkBudgetCategory('old', CATEGORIES, budgets)).toBe('archived');
    expect(checkBudgetCategory('salary', CATEGORIES, budgets)).toBe('credit');
    // An off budget blocks a second one (D2).
    expect(checkBudgetCategory('shopping', CATEGORIES, budgets)).toBe(
      'has_budget',
    );
    expect(checkBudgetCategory('food', CATEGORIES, budgets)).toBeNull();
    // A soft-deleted budget isn't in the live list, so it doesn't block.
    expect(checkBudgetCategory('shopping', CATEGORIES, [])).toBeNull();
    for (const error of [
      'missing',
      'not_found',
      'archived',
      'credit',
      'has_budget',
    ] as const) {
      expect(budgetCategoryErrorMessage(error)).toMatch(/\.$/);
    }
  });

  it('parses the amount with no business maximum (D4)', () => {
    expect(checkBudgetAmount('')).toEqual({ ok: false, error: 'empty' });
    expect(checkBudgetAmount('0')).toEqual({
      ok: false,
      error: 'not_positive',
    });
    expect(checkBudgetAmount('5,000')).toEqual({ ok: false, error: 'comma' });
    expect(checkBudgetAmount('1.234')).toEqual({
      ok: false,
      error: 'too_many_decimals',
    });
    expect(checkBudgetAmount('abc')).toEqual({
      ok: false,
      error: 'invalid_format',
    });
    expect(checkBudgetAmount('10000.20')).toEqual({ ok: true, paise: 1000020 });
    // Above the ₹1 crore transaction maximum: fine for a budget.
    expect(checkBudgetAmount('20000000')).toEqual({
      ok: true,
      paise: 2000000000,
    });
    expect(checkBudgetAmount('90071992547409.92')).toEqual({
      ok: false,
      error: 'too_large',
    });
    expect(budgetAmountErrorMessage('too_large')).not.toContain('crore');
    expect(budgetAmountErrorMessage('comma')).toContain('dot');
    expect(budgetAmountErrorMessage('unsafe')).toContain('too large');
  });

  it('validates a new budget', () => {
    expect(
      validateNewBudget(
        { categoryId: 'food', amountText: '5000' },
        CATEGORIES,
        [],
        [],
      ),
    ).toEqual({ ok: true, categoryId: 'food', amountPaise: 500000 });
    expect(
      validateNewBudget(
        { categoryId: null, amountText: '' },
        CATEGORIES,
        [],
        [],
      ),
    ).toEqual({ ok: false, errors: { category: 'missing', amount: 'empty' } });
    expect(
      validateNewBudget(
        { categoryId: 'food', amountText: '1' },
        CATEGORIES,
        [budget('b1', 'food', 100)],
        [],
      ),
    ).toEqual({ ok: false, errors: { category: 'has_budget' } });
  });

  it('validates a changed amount for a fixed category', () => {
    expect(validateBudgetAmount('old', '250.50', [])).toEqual({
      ok: true,
      categoryId: 'old',
      amountPaise: 25050,
    });
    expect(validateBudgetAmount('old', '-1', [])).toEqual({
      ok: false,
      errors: { amount: 'invalid_format' },
    });
  });

  it('rejects an amount whose figures could become unsafe in some cycle', () => {
    const big = tx(
      'debit',
      Number.MAX_SAFE_INTEGER - 100,
      'food',
      at(2026, 12, 2),
    );
    expect(isBudgetArithmeticSafe(100, 'food', [big])).toBe(true);
    expect(isBudgetArithmeticSafe(101, 'food', [big])).toBe(false);
    // Other categories don't count.
    expect(isBudgetArithmeticSafe(101, 'travel', [big])).toBe(true);
    expect(validateBudgetAmount('food', '1.01', [big])).toEqual({
      ok: false,
      errors: { amount: 'unsafe' },
    });
  });
});
