/// <reference types="jest" />

import {
  lendingBalance,
  lendingTotals,
  type LendingAmount,
  type LendingDirection,
  type PersonLendingAmount,
} from '../src/lib/lending';
import { MAX_TRANSACTION_PAISE } from '../src/lib/money';

const entry = (
  direction: LendingDirection,
  amountPaise: number,
): LendingAmount => ({
  direction,
  amountPaise,
});
const forPerson = (
  personId: string,
  direction: LendingDirection,
  amountPaise: number,
): PersonLendingAmount => ({ personId, direction, amountPaise });

describe('lendingBalance (Section 7.4)', () => {
  it('lent ₹1,500 → received ₹450 → received ₹400 leaves ₹650 owed to the user', () => {
    expect(
      lendingBalance([
        entry('lent', 150000),
        entry('received_back', 45000),
        entry('received_back', 40000),
      ]),
    ).toBe(65000);
  });

  it.each<[LendingDirection, number]>([
    ['lent', 1000],
    ['received_back', -1000],
    ['borrowed', -1000],
    ['paid_back', 1000],
  ])('%s alone moves the balance by %d', (direction, balance) => {
    expect(lendingBalance([entry(direction, 1000)])).toBe(balance);
  });

  it('is (lent − received_back) − (borrowed − paid_back)', () => {
    const lent = 90000;
    const receivedBack = 15000;
    const borrowed = 50000;
    const paidBack = 20000;
    expect(
      lendingBalance([
        entry('lent', lent),
        entry('received_back', receivedBack),
        entry('borrowed', borrowed),
        entry('paid_back', paidBack),
      ]),
    ).toBe(lent - receivedBack - (borrowed - paidBack));
  });

  it('is negative when the user owes the person', () => {
    expect(
      lendingBalance([entry('borrowed', 200000), entry('paid_back', 50000)]),
    ).toBe(-150000);
  });

  it('is zero when settled, and for no entries', () => {
    expect(
      lendingBalance([entry('lent', 50000), entry('received_back', 50000)]),
    ).toBe(0);
    expect(lendingBalance([])).toBe(0);
  });

  it('does not depend on entry order', () => {
    const entries = [
      entry('lent', 150000),
      entry('borrowed', 7000),
      entry('received_back', 45000),
      entry('paid_back', 2000),
    ];
    expect(lendingBalance([...entries].reverse())).toBe(
      lendingBalance(entries),
    );
  });

  it('has no business maximum: amounts above the transaction maximum are fine', () => {
    expect(lendingBalance([entry('lent', MAX_TRANSACTION_PAISE * 5)])).toBe(
      MAX_TRANSACTION_PAISE * 5,
    );
  });

  it('throws on overflow instead of rounding', () => {
    expect(() =>
      lendingBalance([
        entry('lent', Number.MAX_SAFE_INTEGER),
        entry('lent', 1),
      ]),
    ).toThrow(RangeError);
  });

  it.each([0, -1, 1.5, Number.NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    'throws for amount %p',
    (amountPaise) => {
      expect(() => lendingBalance([entry('lent', amountPaise)])).toThrow(
        RangeError,
      );
    },
  );

  it.each(['gift', '', 'toString', 'LENT'])(
    'throws for direction %j',
    (direction) => {
      const invalid = {
        direction,
        amountPaise: 100,
      } as unknown as LendingAmount;
      expect(() => lendingBalance([invalid])).toThrow(RangeError);
    },
  );
});

describe('lendingTotals (Home: "Lent out" and "Borrowed")', () => {
  it('nets each person first, then sums positive and negative balances', () => {
    const totals = lendingTotals([
      // Person 1 owes the user ₹650.
      forPerson('person-1', 'lent', 150000),
      forPerson('person-1', 'received_back', 45000),
      forPerson('person-1', 'received_back', 40000),
      // The user owes person 2 ₹1,000.
      forPerson('person-2', 'borrowed', 150000),
      forPerson('person-2', 'paid_back', 50000),
      // Person 3 owes the user ₹1,300, net of ₹200 the user borrowed.
      forPerson('person-3', 'lent', 150000),
      forPerson('person-3', 'borrowed', 20000),
      // Settled: counts in neither total.
      forPerson('person-4', 'lent', 30000),
      forPerson('person-4', 'received_back', 30000),
    ]);
    expect(totals).toEqual({
      lentOutPaise: 65000 + 130000,
      borrowedPaise: 100000,
    });
  });

  it('is zero for no entries', () => {
    expect(lendingTotals([])).toEqual({ lentOutPaise: 0, borrowedPaise: 0 });
  });

  it('does not offset one person’s debt against another’s', () => {
    expect(
      lendingTotals([
        forPerson('a', 'lent', 5000),
        forPerson('b', 'borrowed', 5000),
      ]),
    ).toEqual({ lentOutPaise: 5000, borrowedPaise: 5000 });
  });

  it('does not depend on entry order', () => {
    const entries = [
      forPerson('a', 'lent', 5000),
      forPerson('b', 'borrowed', 3000),
      forPerson('a', 'received_back', 1000),
      forPerson('b', 'paid_back', 500),
    ];
    expect(lendingTotals([...entries].reverse())).toEqual(
      lendingTotals(entries),
    );
    expect(lendingTotals(entries)).toEqual({
      lentOutPaise: 4000,
      borrowedPaise: 2500,
    });
  });

  it('throws on overflow across people', () => {
    expect(() =>
      lendingTotals([
        forPerson('a', 'lent', Number.MAX_SAFE_INTEGER),
        forPerson('b', 'lent', 1),
      ]),
    ).toThrow(RangeError);
  });

  it('throws for a missing personId', () => {
    expect(() => lendingTotals([forPerson('', 'lent', 100)])).toThrow(
      RangeError,
    );
  });

  it('validates every entry', () => {
    expect(() => lendingTotals([forPerson('a', 'lent', 0)])).toThrow(
      RangeError,
    );
  });
});
