// Lending balances (docs/ARCHITECTURE.md, Sections 7.4 and 8.5). Lending is
// kept apart from income and spending: nothing here feeds the spending
// summary in budget.ts.
//
// Input contract: pass live entries only (the repositories already leave out
// soft-deleted rows). Amounts are positive safe-integer paise; lending
// entries have no business maximum.

import { sumPaise } from './money';

export type LendingDirection =
  'lent' | 'received_back' | 'borrowed' | 'paid_back';

export type LendingAmount = {
  direction: LendingDirection;
  amountPaise: number;
};

export type PersonLendingAmount = LendingAmount & { personId: string };

export type LendingTotals = {
  // The sum of positive per-person balances: what others owe the user.
  lentOutPaise: number;
  // The sum of negative per-person balances, as a positive amount: what the
  // user owes others.
  borrowedPaise: number;
};

// How each direction moves the balance (positive: the person owes the user).
function signedAmount(entry: LendingAmount): number {
  if (!Number.isSafeInteger(entry.amountPaise) || entry.amountPaise < 1) {
    throw new RangeError('lending amount must be positive safe-integer paise');
  }
  switch (entry.direction) {
    case 'lent':
    case 'paid_back':
      return entry.amountPaise;
    case 'received_back':
    case 'borrowed':
      return -entry.amountPaise;
    default:
      throw new RangeError('lending direction is not valid');
  }
}

// Balance with one person = (lent − received_back) − (borrowed − paid_back).
// Positive: the person owes the user; negative: the user owes the person.
export function lendingBalance(entries: readonly LendingAmount[]): number {
  return sumPaise(entries.map(signedAmount));
}

// Home's "Lent out" and "Borrowed" totals. Each person's entries are netted
// into one balance first, so a person the user lent ₹1,500 to and then
// borrowed ₹200 from counts once, as ₹1,300 lent out.
export function lendingTotals(
  entries: readonly PersonLendingAmount[],
): LendingTotals {
  const byPerson = new Map<string, number[]>();
  for (const entry of entries) {
    if (typeof entry.personId !== 'string' || entry.personId === '') {
      throw new RangeError('lending personId is required');
    }
    const amounts = byPerson.get(entry.personId) ?? [];
    amounts.push(signedAmount(entry));
    byPerson.set(entry.personId, amounts);
  }
  const owedToUser: number[] = [];
  const owedByUser: number[] = [];
  for (const amounts of byPerson.values()) {
    const balance = sumPaise(amounts);
    if (balance > 0) {
      owedToUser.push(balance);
    } else if (balance < 0) {
      owedByUser.push(-balance);
    }
  }
  return {
    lentOutPaise: sumPaise(owedToUser),
    borrowedPaise: sumPaise(owedByUser),
  };
}
