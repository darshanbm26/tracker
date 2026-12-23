/// <reference types="jest" />

import type { CategoryType } from '../src/lib/categories';
import { localDateOf, type LocalDate } from '../src/lib/dates';
import { MAX_TRANSACTION_PAISE } from '../src/lib/money';
import {
  amountErrorMessage,
  categoryAfterTypeChange,
  categoryErrorMessage,
  checkAmount,
  checkCategory,
  checkNote,
  compatibleCategories,
  dateErrorMessage,
  defaultRefundDate,
  paiseToAmountText,
  transactionChanges,
  type FormContext,
  type ValidTransaction,
  NOTE_HINT,
  NOTE_MAX_LENGTH,
  noteErrorMessage,
  noteLength,
  normalizeNote,
  validateTransactionForm,
  type AmountError,
  type CategoryError,
  type FormCategory,
  type TransactionFormValues,
} from '../src/lib/transactionForm';

function cat(
  id: string,
  type: CategoryType,
  options: { sortOrder?: number; isArchived?: boolean; deleted?: boolean } = {},
): FormCategory {
  return {
    id,
    name: id,
    type,
    sortOrder: options.sortOrder ?? 0,
    isArchived: options.isArchived ?? false,
    deletedAt: options.deleted ? 1 : null,
  };
}

const CATEGORIES: FormCategory[] = [
  cat('food', 'debit', { sortOrder: 2 }),
  cat('salary', 'credit', { sortOrder: 0 }),
  cat('gift', 'both', { sortOrder: 1 }),
  cat('old', 'debit', { sortOrder: 3, isArchived: true }),
  cat('gone', 'debit', { sortOrder: 4, deleted: true }),
  cat('bonus', 'credit', { sortOrder: 5 }),
];

const NOW = new Date(2026, 11, 23, 14, 5, 9, 321).getTime();
const TODAY: LocalDate = localDateOf(NOW);

function form(
  changes: Partial<TransactionFormValues> = {},
): TransactionFormValues {
  return {
    type: 'debit',
    amountText: '120.50',
    categoryId: 'food',
    date: TODAY,
    paymentMode: 'upi',
    note: '',
    ...changes,
  };
}

describe('checkAmount', () => {
  it.each<[string, AmountError]>([
    ['', 'empty'],
    ['   ', 'empty'],
    ['abc', 'invalid_format'],
    ['-5', 'invalid_format'],
    ['.5', 'invalid_format'],
    ['1.234', 'too_many_decimals'],
    ['0', 'not_positive'],
    ['0.00', 'not_positive'],
    ['10000000.01', 'too_large'],
    ['99999999999999999999', 'too_large'],
    ['1,000', 'comma'],
    ['12,50', 'comma'],
  ])('%j → %s', (text, error) => {
    expect(checkAmount(text)).toEqual({ ok: false, error });
  });

  it('accepts amounts up to exactly ₹1 crore, in integer paise', () => {
    expect(checkAmount('10000000')).toEqual({
      ok: true,
      paise: MAX_TRANSACTION_PAISE,
    });
    expect(checkAmount('9999999.99')).toEqual({
      ok: true,
      paise: MAX_TRANSACTION_PAISE - 1,
    });
    expect(checkAmount('0.01')).toEqual({ ok: true, paise: 1 });
    expect(checkAmount(' 120.5 ')).toEqual({ ok: true, paise: 12050 });
  });

  it('has a message for every error', () => {
    expect(amountErrorMessage('comma')).toContain('dot');
    expect(amountErrorMessage('too_large')).toContain('₹1,00,00,000');
    for (const error of [
      'empty',
      'invalid_format',
      'too_many_decimals',
      'not_positive',
    ] as const) {
      expect(amountErrorMessage(error)).not.toBe('');
    }
  });
});

describe('categories for a new transaction (D6, D8)', () => {
  it('offers live, unarchived, compatible categories in display order', () => {
    expect(compatibleCategories(CATEGORIES, 'debit').map((c) => c.id)).toEqual([
      'gift',
      'food',
    ]);
    expect(compatibleCategories(CATEGORIES, 'credit').map((c) => c.id)).toEqual(
      ['salary', 'gift', 'bonus'],
    );
    expect(compatibleCategories([], 'debit')).toEqual([]);
  });

  it.each<[string | null, 'credit' | 'debit', CategoryError | null]>([
    [null, 'debit', 'missing'],
    ['nope', 'debit', 'not_found'],
    ['gone', 'debit', 'not_found'],
    ['old', 'debit', 'archived'],
    ['salary', 'debit', 'incompatible'],
    ['food', 'credit', 'incompatible'],
    ['food', 'debit', null],
    ['gift', 'debit', null],
    ['gift', 'credit', null],
  ])('checkCategory(%j, %s) → %j', (id, type, expected) => {
    expect(checkCategory(id, type, CATEGORIES)).toBe(expected);
  });

  it('keeps a "both" category and clears others when the type changes', () => {
    expect(categoryAfterTypeChange('gift', 'credit', CATEGORIES)).toBe('gift');
    expect(categoryAfterTypeChange('food', 'credit', CATEGORIES)).toBeNull();
    expect(categoryAfterTypeChange('salary', 'credit', CATEGORIES)).toBe(
      'salary',
    );
    expect(categoryAfterTypeChange(null, 'credit', CATEGORIES)).toBeNull();
  });

  it('has a message for every error', () => {
    expect(categoryErrorMessage('incompatible', 'credit')).toContain('credit');
    for (const error of ['missing', 'not_found', 'archived'] as const) {
      expect(categoryErrorMessage(error, 'debit')).not.toBe('');
    }
  });
});

describe('note (same rules as the repository)', () => {
  it('is trimmed, and empty means no note', () => {
    expect(normalizeNote('  lunch  ')).toBe('lunch');
    expect(normalizeNote('')).toBeNull();
    expect(normalizeNote(' \n ')).toBeNull();
  });

  it('counts code points after trimming', () => {
    expect(noteLength('  abc  ')).toBe(3);
    expect(noteLength('😀')).toBe(1);
    // A family emoji is several code points joined, as the repository counts.
    expect(noteLength('👨‍👩‍👧')).toBe(5);
  });

  it('allows 200 characters, including emoji, and no more', () => {
    expect(checkNote('😀'.repeat(NOTE_MAX_LENGTH))).toBeNull();
    expect(checkNote(`  ${'a'.repeat(NOTE_MAX_LENGTH)}  `)).toBeNull();
    expect(checkNote('😀'.repeat(NOTE_MAX_LENGTH + 1))).toBe('too_long');
    expect(noteErrorMessage('too_long')).toContain('200');
  });

  it('has the Section 10 privacy hint', () => {
    expect(NOTE_HINT).toBe("Don't save PINs or card numbers here.");
  });
});

describe('validateTransactionForm', () => {
  it('turns a complete form into normalized repository input', () => {
    expect(
      validateTransactionForm(
        form({ note: '  Lunch 🍛  ', paymentMode: 'cash' }),
        CATEGORIES,
        NOW,
      ),
    ).toEqual({
      ok: true,
      input: {
        type: 'debit',
        amountPaise: 12050,
        categoryId: 'food',
        occurredAt: NOW,
        note: 'Lunch 🍛',
        paymentMode: 'cash',
      },
    });
  });

  it('stores an earlier date at the same time of day, and no note as null', () => {
    const result = validateTransactionForm(
      form({
        type: 'credit',
        categoryId: 'gift',
        date: { year: 2026, month: 12, day: 22 },
      }),
      CATEGORIES,
      NOW,
    );
    expect(result).toEqual({
      ok: true,
      input: expect.objectContaining({
        type: 'credit',
        categoryId: 'gift',
        occurredAt: new Date(2026, 11, 22, 14, 5, 9, 321).getTime(),
        note: null,
        paymentMode: 'upi',
      }),
    });
  });

  it('reports every problem at once', () => {
    expect(
      validateTransactionForm(
        form({
          amountText: '',
          categoryId: null,
          date: { year: 2026, month: 12, day: 25 },
          note: 'x'.repeat(201),
        }),
        CATEGORIES,
        NOW,
      ),
    ).toEqual({
      ok: false,
      errors: {
        amount: 'empty',
        category: 'missing',
        date: 'too_late',
        note: 'too_long',
      },
    });
  });

  it('rejects a single problem', () => {
    const errors = (changes: Partial<TransactionFormValues>) => {
      const result = validateTransactionForm(form(changes), CATEGORIES, NOW);
      return result.ok ? null : result.errors;
    };
    expect(errors({ amountText: '10000000.01' })).toEqual({
      amount: 'too_large',
    });
    expect(errors({ categoryId: 'old' })).toEqual({ category: 'archived' });
    expect(errors({ categoryId: 'gone' })).toEqual({ category: 'not_found' });
    expect(errors({ type: 'credit' })).toEqual({ category: 'incompatible' });
    expect(errors({ date: { year: 2026, month: 2, day: 29 } })).toEqual({
      date: 'invalid',
    });
    expect(errors({ date: { year: 2026, month: 12, day: 24 } })).toBeNull();
  });

  it('has a message for every date error', () => {
    expect(dateErrorMessage('too_late')).toContain('tomorrow');
    expect(dateErrorMessage('invalid')).not.toBe('');
    expect(dateErrorMessage('too_early')).toContain('1970');
  });
});

describe('editing (T3.2 D1, Section 5 of the approval)', () => {
  const stored = new Date(2026, 11, 20, 7, 41, 3, 77).getTime();
  const existing = { occurredAt: stored, categoryId: 'old' };

  it('turns paise back into editable amount text without floating point', () => {
    expect(paiseToAmountText(12050)).toBe('120.50');
    expect(paiseToAmountText(12000)).toBe('120');
    expect(paiseToAmountText(5)).toBe('0.05');
    expect(paiseToAmountText(100)).toBe('1');
    expect(paiseToAmountText(MAX_TRANSACTION_PAISE)).toBe('10000000');
    for (const paise of [1, 99, 101, 12345, MAX_TRANSACTION_PAISE - 1]) {
      expect(checkAmount(paiseToAmountText(paise))).toEqual({
        ok: true,
        paise,
      });
    }
    expect(() => paiseToAmountText(0)).toThrow(RangeError);
    expect(() => paiseToAmountText(1.5)).toThrow(RangeError);
  });

  it('keeps occurredAt exactly when the date is unchanged', () => {
    const result = validateTransactionForm(
      form({ categoryId: 'food', date: { year: 2026, month: 12, day: 20 } }),
      CATEGORIES,
      NOW,
      { existing: { occurredAt: stored, categoryId: 'food' } },
    );
    expect(result.ok && result.input.occurredAt).toBe(stored);
  });

  it('keeps the original time of day when the date changes', () => {
    const result = validateTransactionForm(
      form({ categoryId: 'food', date: { year: 2026, month: 12, day: 2 } }),
      CATEGORIES,
      NOW,
      { existing: { occurredAt: stored, categoryId: 'food' } },
    );
    expect(result.ok && result.input.occurredAt).toBe(
      new Date(2026, 11, 2, 7, 41, 3, 77).getTime(),
    );
  });

  it('lets the row keep its archived category, but offers no other archived one', () => {
    expect(checkCategory('old', 'debit', CATEGORIES, 'old')).toBeNull();
    expect(checkCategory('old', 'debit', CATEGORIES)).toBe('archived');
    expect(checkCategory('old', 'debit', CATEGORIES, 'food')).toBe('archived');
    expect(checkCategory('old', 'credit', CATEGORIES, 'old')).toBe(
      'incompatible',
    );
    expect(
      compatibleCategories(CATEGORIES, 'debit', 'old').map((c) => c.id),
    ).toEqual(['gift', 'food', 'old']);
    expect(
      compatibleCategories(CATEGORIES, 'credit', 'old').map((c) => c.id),
    ).toEqual(['salary', 'gift', 'bonus']);
    expect(
      compatibleCategories(CATEGORIES, 'debit', 'gone').map((c) => c.id),
    ).toEqual(['gift', 'food']);
    expect(
      categoryAfterTypeChange('old', 'credit', CATEGORIES, 'old'),
    ).toBeNull();
    const result = validateTransactionForm(
      form({ categoryId: 'old' }),
      CATEGORIES,
      NOW,
      { existing },
    );
    expect(result.ok).toBe(true);
  });

  it('lists only the fields that changed', () => {
    const base: ValidTransaction = {
      type: 'debit',
      amountPaise: 100,
      categoryId: 'food',
      occurredAt: stored,
      note: null,
      paymentMode: 'upi',
    };
    expect(transactionChanges(base, base)).toEqual({});
    expect(
      transactionChanges(
        {
          type: 'credit',
          amountPaise: 200,
          categoryId: 'gift',
          occurredAt: stored + 1,
          note: 'x',
          paymentMode: 'cash',
        },
        base,
      ),
    ).toEqual({
      type: 'credit',
      amountPaise: 200,
      categoryId: 'gift',
      occurredAt: stored + 1,
      note: 'x',
      paymentMode: 'cash',
    });
    expect(
      transactionChanges({ ...base, note: null }, { ...base, note: null }),
    ).toEqual({});
  });
});

describe('refunds (T3.2 D6, D7)', () => {
  const originalDate: LocalDate = { year: 2026, month: 12, day: 20 };
  const refund: FormContext = {
    refund: { categoryId: 'food', originalDate, maxPaise: 5000 },
  };
  const values = (changes: Partial<TransactionFormValues> = {}) =>
    form({ type: 'debit', categoryId: null, amountText: '50', ...changes });

  it('is always a credit in the original category, whatever the form holds', () => {
    const result = validateTransactionForm(values(), CATEGORIES, NOW, refund);
    expect(result).toEqual({
      ok: true,
      input: expect.objectContaining({
        type: 'credit',
        categoryId: 'food',
        amountPaise: 5000,
        occurredAt: NOW,
      }),
    });
  });

  it('accepts an archived original category', () => {
    const archived: FormContext = {
      refund: { categoryId: 'old', originalDate, maxPaise: 5000 },
    };
    expect(
      validateTransactionForm(values(), CATEGORIES, NOW, archived).ok,
    ).toBe(true);
  });

  it('allows up to the refundable amount and no more', () => {
    const over = validateTransactionForm(
      values({ amountText: '50.01' }),
      CATEGORIES,
      NOW,
      refund,
    );
    expect(over).toEqual({ ok: false, errors: { amount: 'above_refundable' } });
    expect(amountErrorMessage('above_refundable', refund)).toContain('₹50');
    expect(
      amountErrorMessage('above_refundable', {
        refund: { categoryId: 'food', originalDate, maxPaise: 0 },
      }),
    ).toBe('This expense is already fully refunded.');
  });

  it('cannot be dated before its original, but may be the same day', () => {
    const before = validateTransactionForm(
      values({ date: { year: 2026, month: 12, day: 19 } }),
      CATEGORIES,
      NOW,
      refund,
    );
    expect(before).toEqual({ ok: false, errors: { date: 'before_original' } });
    expect(
      validateTransactionForm(
        values({ date: originalDate }),
        CATEGORIES,
        NOW,
        refund,
      ).ok,
    ).toBe(true);
    expect(dateErrorMessage('before_original')).toContain('before');
  });

  it('still applies the one-day future limit', () => {
    const late = validateTransactionForm(
      values({ date: { year: 2026, month: 12, day: 25 } }),
      CATEGORIES,
      NOW,
      refund,
    );
    expect(late).toEqual({ ok: false, errors: { date: 'too_late' } });
  });

  it('defaults to today, or to an original dated tomorrow', () => {
    expect(defaultRefundDate(originalDate, NOW)).toEqual(TODAY);
    const tomorrow = { year: 2026, month: 12, day: 24 };
    expect(defaultRefundDate(tomorrow, NOW)).toEqual(tomorrow);
    expect(defaultRefundDate(TODAY, NOW)).toEqual(TODAY);
  });
});

describe('a debit with refunds (T3.2 D6, D7)', () => {
  const refunded: FormContext = {
    refunded: {
      minPaise: 3000,
      latestDate: { year: 2026, month: 12, day: 21 },
    },
  };

  it('cannot go below its refunded total', () => {
    expect(
      validateTransactionForm(
        form({ amountText: '29.99', date: { year: 2026, month: 12, day: 20 } }),
        CATEGORIES,
        NOW,
        refunded,
      ),
    ).toEqual({ ok: false, errors: { amount: 'below_refunded' } });
    expect(
      validateTransactionForm(
        form({ amountText: '30', date: { year: 2026, month: 12, day: 20 } }),
        CATEGORIES,
        NOW,
        refunded,
      ).ok,
    ).toBe(true);
    expect(amountErrorMessage('below_refunded', refunded)).toContain('₹30');
  });

  it('cannot be dated after its earliest refund', () => {
    expect(
      validateTransactionForm(
        form({ date: { year: 2026, month: 12, day: 22 } }),
        CATEGORIES,
        NOW,
        refunded,
      ),
    ).toEqual({ ok: false, errors: { date: 'after_refund' } });
    expect(
      validateTransactionForm(
        form({ date: { year: 2026, month: 12, day: 21 } }),
        CATEGORIES,
        NOW,
        refunded,
      ).ok,
    ).toBe(true);
    expect(dateErrorMessage('after_refund')).toContain('after');
  });
});
