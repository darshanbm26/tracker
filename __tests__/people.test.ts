/// <reference types="jest" />

// T5.1: people, ledgers and balances (src/lib/people.ts). All data is
// fictional. lendingBalance and lendingTotals have their own suite
// (lending.test.ts); these tests check how the Lending tab, the ledger and
// the Add forms use them, including the Section 13 acceptance fixture.

import { summarizeSpending } from '../src/lib/budget';
import { outstandingLending } from '../src/lib/home';
import { localDateOf, addDays } from '../src/lib/dates';
import { formatPaise } from '../src/lib/money';
import {
  balanceAmount,
  balanceHeadline,
  checkEntryAmount,
  checkPersonName,
  directionHelp,
  directionLabel,
  DIRECTIONS,
  entryAmountErrorMessage,
  hasSameName,
  isArithmeticSafe,
  ledgerEntries,
  peopleView,
  personBalance,
  personNameErrorMessage,
  previewBalance,
  previewText,
  routeId,
  summarizePerson,
  validateEntryForm,
  validatePersonForm,
  type EntryFormValues,
  type LedgerEntry,
  type LedgerPerson,
  type LendingDirection,
} from '../src/lib/people';

const at = (year: number, month: number, day: number, hour = 12): number =>
  new Date(year, month - 1, day, hour).getTime();

const NOW = at(2026, 12, 24, 10);
const TODAY = localDateOf(NOW);

const person = (id: string, name: string): LedgerPerson => ({
  id,
  name,
  note: null,
});

let sequence = 0;
function entry(
  personId: string,
  direction: LendingDirection,
  rupees: number,
  occurredAt: number,
  extra: Partial<LedgerEntry> = {},
): LedgerEntry {
  sequence += 1;
  return {
    id: `e${String(sequence).padStart(3, '0')}`,
    personId,
    direction,
    amountPaise: rupees * 100,
    occurredAt,
    createdAt: occurredAt,
    note: null,
    ...extra,
  };
}

const A = person('a', 'Asha');
const B = person('b', 'Bala');

// Section 13: lent 1,500 → received 450 → received 400.
const fixtureA = [
  entry('a', 'lent', 1500, at(2026, 12, 1)),
  entry('a', 'received_back', 450, at(2026, 12, 10)),
  entry('a', 'received_back', 400, at(2026, 12, 20)),
];
const fixtureB = [
  entry('b', 'borrowed', 2000, at(2026, 12, 5)),
  entry('b', 'paid_back', 500, at(2026, 12, 15)),
];

describe('acceptance fixture (Section 13)', () => {
  it('lent ₹1,500 → received ₹450 → received ₹400 shows ₹650 owed to the user', () => {
    const summary = summarizePerson(A, fixtureA, NOW);
    expect(summary.balancePaise).toBe(65000);
    expect(summary.state).toBe('owes_you');
    expect(balanceHeadline('Asha', summary.balancePaise)).toBe('Asha owes you');
    expect(balanceAmount(summary.balancePaise)).toBe('₹650');

    const view = peopleView([A], fixtureA, NOW);
    expect(view.totals).toEqual({ lentOutPaise: 65000, borrowedPaise: 0 });
  });

  it('adds Person B (borrowed ₹2,000, paid back ₹500): −₹1,500, totals kept apart', () => {
    const entries = [...fixtureA, ...fixtureB];
    const view = peopleView([B, A], entries, NOW);
    const b = view.outstanding.find((s) => s.person.id === 'b');
    expect(b?.balancePaise).toBe(-150000);
    expect(b?.state).toBe('you_owe');
    expect(balanceHeadline('Bala', -150000)).toBe('You owe Bala');
    expect(balanceAmount(-150000)).toBe('₹1,500');
    expect(view.totals).toEqual({
      lentOutPaise: 65000,
      borrowedPaise: 150000,
    });
  });

  it('agrees with Home for the same records and time', () => {
    const entries = [...fixtureA, ...fixtureB];
    expect(peopleView([A, B], entries, NOW).totals).toEqual(
      outstandingLending(entries, NOW),
    );
  });

  it('changes no ordinary credits, debits, net or category spending', () => {
    const transactions = [
      {
        id: 't1',
        type: 'credit' as const,
        amountPaise: 4000000,
        categoryId: 'salary',
        linkedTransactionId: null,
      },
      {
        id: 't2',
        type: 'debit' as const,
        amountPaise: 500000,
        categoryId: 'food',
        linkedTransactionId: null,
      },
    ];
    const before = summarizeSpending(transactions);
    // Lending entries never reach the spending summary: it takes
    // transactions only, and the lending helpers return lending figures
    // only.
    peopleView([A, B], [...fixtureA, ...fixtureB], NOW);
    expect(summarizeSpending(transactions)).toEqual(before);
    expect(before.creditsPaise).toBe(4000000);
    expect(before.debitsPaise).toBe(500000);
  });
});

describe('balances', () => {
  it('handles every direction: lent and paid back add, received and borrowed subtract', () => {
    expect(personBalance([entry('a', 'lent', 100, NOW - 1)], NOW)).toBe(10000);
    expect(personBalance([entry('a', 'paid_back', 100, NOW - 1)], NOW)).toBe(
      10000,
    );
    expect(
      personBalance([entry('a', 'received_back', 100, NOW - 1)], NOW),
    ).toBe(-10000);
    expect(personBalance([entry('a', 'borrowed', 100, NOW - 1)], NOW)).toBe(
      -10000,
    );
  });

  it('partial, multiple and exact repayments; overpayment flips the sign', () => {
    const lent = entry('a', 'lent', 1000, at(2026, 12, 1));
    const partial = entry('a', 'received_back', 300, at(2026, 12, 2));
    const rest = entry('a', 'received_back', 700, at(2026, 12, 3));
    const extra = entry('a', 'received_back', 50, at(2026, 12, 4));
    expect(personBalance([lent, partial], NOW)).toBe(70000);
    expect(personBalance([lent, partial, rest], NOW)).toBe(0);
    expect(summarizePerson(A, [lent, partial, rest], NOW).state).toBe(
      'settled',
    );
    expect(personBalance([lent, partial, rest, extra], NOW)).toBe(-5000);
  });

  it('nets lending and borrowing with the same person', () => {
    const entries = [
      entry('a', 'lent', 1500, at(2026, 12, 1)),
      entry('a', 'borrowed', 200, at(2026, 12, 2)),
    ];
    expect(personBalance(entries, NOW)).toBe(130000);
  });

  it('never offsets one person against another', () => {
    const entries = [
      entry('a', 'lent', 500, at(2026, 12, 1)),
      entry('b', 'borrowed', 500, at(2026, 12, 1)),
    ];
    expect(peopleView([A, B], entries, NOW).totals).toEqual({
      lentOutPaise: 50000,
      borrowedPaise: 50000,
    });
  });

  it('keeps paise exact', () => {
    const entries = [
      { ...entry('a', 'lent', 0, NOW - 1), amountPaise: 1000020 },
      { ...entry('a', 'received_back', 0, NOW - 1), amountPaise: 1 },
    ];
    expect(personBalance(entries, NOW)).toBe(1000019);
    expect(balanceAmount(1000019)).toBe('₹10,000.19');
  });

  it('says "no entries" for a new person and "settled" after a repayment', () => {
    expect(summarizePerson(A, [], NOW).state).toBe('none');
    expect(balanceHeadline('Asha', 0)).toBe('Settled with Asha');
  });
});

describe('upcoming entries (D7)', () => {
  const tomorrow = at(2026, 12, 25, 10);

  it('are listed but not counted until their time', () => {
    const entries = [...fixtureA, entry('a', 'received_back', 650, tomorrow)];
    const summary = summarizePerson(A, entries, NOW);
    expect(summary.balancePaise).toBe(65000);
    expect(summary.upcomingCount).toBe(1);
    expect(summary.entryCount).toBe(4);
    expect(ledgerEntries(entries, 'a')).toHaveLength(4);
    expect(peopleView([A], entries, NOW).totals.lentOutPaise).toBe(65000);
    // Once the time is reached, they count (here: settled).
    expect(summarizePerson(A, entries, tomorrow).balancePaise).toBe(0);
  });

  it('count exactly at their time', () => {
    expect(personBalance([entry('a', 'lent', 10, NOW)], NOW)).toBe(1000);
  });

  it('a person with only upcoming entries has no balance yet', () => {
    const summary = summarizePerson(A, [entry('a', 'lent', 10, tomorrow)], NOW);
    expect(summary.state).toBe('none');
    expect(summary.upcomingCount).toBe(1);
  });
});

describe('ordering', () => {
  it('lists people with a balance first, then the rest, each by name ignoring case, then id', () => {
    const people = [
      person('p5', 'zoe'),
      person('p4', 'Asha'),
      person('p3', 'asha'),
      person('p2', 'Bala'),
      person('p1', 'Chitra'),
      person('p0', 'Asha'),
    ];
    const entries = [
      entry('p5', 'lent', 10, at(2026, 12, 1)),
      entry('p2', 'borrowed', 10, at(2026, 12, 1)),
      entry('p1', 'lent', 10, at(2026, 12, 1)),
      entry('p1', 'received_back', 10, at(2026, 12, 2)),
    ];
    const view = peopleView(people, entries, NOW);
    expect(view.outstanding.map((s) => s.person.id)).toEqual(['p2', 'p5']);
    // "Asha" before "asha" (exact name), equal names by id; settled Chitra
    // last.
    expect(view.settled.map((s) => s.person.id)).toEqual([
      'p0',
      'p4',
      'p3',
      'p1',
    ]);
    expect(view.settled.map((s) => s.state)).toEqual([
      'none',
      'none',
      'none',
      'settled',
    ]);
  });

  it('orders a ledger newest first, then by creation, then by id', () => {
    const day = at(2026, 12, 10);
    const entries = [
      entry('a', 'lent', 1, day, { id: 'x1', createdAt: 5 }),
      entry('a', 'lent', 1, day, { id: 'x3', createdAt: 9 }),
      entry('a', 'lent', 1, day, { id: 'x2', createdAt: 9 }),
      entry('a', 'lent', 1, at(2026, 12, 11)),
      entry('b', 'lent', 1, at(2026, 12, 12)),
    ];
    const ids = ledgerEntries(entries, 'a').map((e) => e.id);
    expect(ids).toEqual([entries[3].id, 'x3', 'x2', 'x1']);
    expect(ledgerEntries([...entries].reverse(), 'a').map((e) => e.id)).toEqual(
      ids,
    );
  });
});

describe('Add person', () => {
  it('requires 1–40 characters after trimming, counted as code points', () => {
    expect(checkPersonName('')).toBe('empty');
    expect(checkPersonName('   ')).toBe('empty');
    expect(checkPersonName('A')).toBeNull();
    expect(checkPersonName('a'.repeat(40))).toBeNull();
    expect(checkPersonName('a'.repeat(41))).toBe('too_long');
    expect(checkPersonName('😀'.repeat(40))).toBeNull();
  });

  it('trims the name and stores an empty note as null; the note has no limit', () => {
    expect(validatePersonForm({ name: '  Asha ', note: '  ' })).toEqual({
      ok: true,
      input: { name: 'Asha', note: null },
    });
    const long = 'n'.repeat(5000);
    expect(validatePersonForm({ name: 'Asha', note: long })).toEqual({
      ok: true,
      input: { name: 'Asha', note: long },
    });
    expect(validatePersonForm({ name: ' ', note: '' })).toEqual({
      ok: false,
      error: 'empty',
    });
  });

  it('warns about a same name, trimmed and ignoring case, without blocking', () => {
    expect(hasSameName([A], ' asha ')).toBe(true);
    expect(hasSameName([A], 'Ash')).toBe(false);
    expect(hasSameName([A], '  ')).toBe(false);
    expect(validatePersonForm({ name: 'asha', note: '' }).ok).toBe(true);
  });
});

describe('Add entry', () => {
  const valid: EntryFormValues = {
    direction: 'lent',
    amountText: '1500',
    date: TODAY,
    note: '',
  };

  it('accepts a valid entry dated today at the current time', () => {
    expect(validateEntryForm(valid, [], NOW)).toEqual({
      ok: true,
      input: {
        direction: 'lent',
        amountPaise: 150000,
        occurredAt: NOW,
        note: null,
      },
    });
  });

  it('requires a direction (no default)', () => {
    const result = validateEntryForm({ ...valid, direction: null }, [], NOW);
    expect(result).toEqual({ ok: false, errors: { direction: 'missing' } });
  });

  it('accepts all four directions', () => {
    for (const { value } of DIRECTIONS) {
      expect(
        validateEntryForm({ ...valid, direction: value }, [], NOW).ok,
      ).toBe(true);
    }
    expect(DIRECTIONS.map((d) => d.value)).toEqual([
      'lent',
      'received_back',
      'borrowed',
      'paid_back',
    ]);
    expect(directionHelp('received_back', 'Asha')).toBe('Asha paid you back.');
  });

  it('validates the amount with no business maximum', () => {
    expect(checkEntryAmount('')).toEqual({ ok: false, error: 'empty' });
    expect(checkEntryAmount('0')).toEqual({ ok: false, error: 'not_positive' });
    expect(checkEntryAmount('-5')).toEqual({
      ok: false,
      error: 'invalid_format',
    });
    expect(checkEntryAmount('1,500')).toEqual({ ok: false, error: 'comma' });
    expect(checkEntryAmount('1.234')).toEqual({
      ok: false,
      error: 'too_many_decimals',
    });
    expect(checkEntryAmount('10000.20')).toEqual({ ok: true, paise: 1000020 });
    // Above the ₹1 crore transaction maximum: fine for lending.
    expect(checkEntryAmount('20000000')).toEqual({
      ok: true,
      paise: 2000000000,
    });
    expect(checkEntryAmount('90071992547409.91')).toEqual({
      ok: true,
      paise: Number.MAX_SAFE_INTEGER,
    });
    expect(checkEntryAmount('90071992547409.92')).toEqual({
      ok: false,
      error: 'too_large',
    });
    expect(entryAmountErrorMessage('too_large')).not.toContain('₹');
    expect(entryAmountErrorMessage('comma')).toContain('dot');
  });

  it('allows past dates and tomorrow, not later', () => {
    expect(
      validateEntryForm(
        { ...valid, date: { year: 2001, month: 3, day: 9 } },
        [],
        NOW,
      ).ok,
    ).toBe(true);
    const tomorrow = validateEntryForm(
      { ...valid, date: addDays(TODAY, 1) },
      [],
      NOW,
    );
    expect(tomorrow.ok && tomorrow.input.occurredAt).toBe(NOW + 86400000);
    expect(
      validateEntryForm({ ...valid, date: addDays(TODAY, 2) }, [], NOW),
    ).toEqual({ ok: false, errors: { date: 'too_late' } });
    expect(
      validateEntryForm(
        { ...valid, date: { year: 2026, month: 2, day: 30 } },
        [],
        NOW,
      ),
    ).toEqual({ ok: false, errors: { date: 'invalid' } });
  });

  it('limits the entry note to 200 characters', () => {
    expect(
      validateEntryForm({ ...valid, note: 'n'.repeat(200) }, [], NOW).ok,
    ).toBe(true);
    expect(
      validateEntryForm({ ...valid, note: 'n'.repeat(201) }, [], NOW),
    ).toEqual({ ok: false, errors: { note: 'too_long' } });
    const trimmed = validateEntryForm({ ...valid, note: '  hi  ' }, [], NOW);
    expect(trimmed.ok && trimmed.input.note).toBe('hi');
  });
});

describe('arithmetic safety (D4)', () => {
  const big = Number.MAX_SAFE_INTEGER - 100;

  it('rejects an amount that would make the live amounts unsafe together', () => {
    const existing = [{ amountPaise: big }];
    expect(isArithmeticSafe([...existing, { amountPaise: 100 }])).toBe(true);
    expect(isArithmeticSafe([...existing, { amountPaise: 101 }])).toBe(false);
    const result = validateEntryForm(
      {
        direction: 'received_back',
        amountText: '1.01',
        date: TODAY,
        note: '',
      },
      existing,
      NOW,
    );
    expect(result).toEqual({ ok: false, errors: { amount: 'unsafe_total' } });
  });

  it('counts upcoming entries and other people, so nothing can overflow later', () => {
    // An upcoming entry for another person.
    const upcoming = entry('b', 'lent', 0, NOW + 1000, { amountPaise: big });
    const result = validateEntryForm(
      { direction: 'lent', amountText: '2', date: TODAY, note: '' },
      [upcoming],
      NOW,
    );
    expect(result.ok).toBe(false);
  });

  it('keeps every balance and total safe when the check passes', () => {
    const half = Math.floor(Number.MAX_SAFE_INTEGER / 2);
    const entries = [
      entry('a', 'lent', 0, NOW - 1, { amountPaise: half }),
      entry('b', 'borrowed', 0, NOW + 1, { amountPaise: half }),
    ];
    expect(isArithmeticSafe(entries)).toBe(true);
    expect(() => peopleView([A, B], entries, NOW + 1)).not.toThrow();
    expect(
      formatPaise(peopleView([A, B], entries, NOW + 1).totals.borrowedPaise),
    ).toMatch(/^₹/);
  });
});

describe('balance preview (D9)', () => {
  it('shows the balance after an entry dated now', () => {
    const preview = previewBalance(
      fixtureA,
      { direction: 'received_back', amountPaise: 45000, occurredAt: NOW },
      NOW,
    );
    expect(preview).toEqual({ balancePaise: 20000, projected: false });
    expect(previewText('Asha', preview, 'Today')).toBe(
      'After this, Asha will owe you ₹200.',
    );
  });

  it('shows overpayment and settlement plainly', () => {
    const over = previewBalance(
      fixtureA,
      { direction: 'received_back', amountPaise: 70000, occurredAt: NOW },
      NOW,
    );
    expect(previewText('Asha', over, 'Today')).toBe(
      'After this, you’ll owe Asha ₹50.',
    );
    const settled = previewBalance(
      fixtureA,
      { direction: 'received_back', amountPaise: 65000, occurredAt: NOW },
      NOW,
    );
    expect(previewText('Asha', settled, 'Today')).toBe(
      'After this, you and Asha will be settled.',
    );
  });

  it('projects a future entry, including other entries effective by then', () => {
    const tomorrow = at(2026, 12, 25, 10);
    const later = at(2026, 12, 25, 9);
    const entries = [
      ...fixtureA,
      // Upcoming, but effective before the new entry's time.
      entry('a', 'received_back', 100, later),
      // Upcoming and after it: not included.
      entry('a', 'lent', 999, tomorrow + 1),
    ];
    const preview = previewBalance(
      entries,
      { direction: 'received_back', amountPaise: 20000, occurredAt: tomorrow },
      NOW,
    );
    expect(preview).toEqual({ balancePaise: 35000, projected: true });
    expect(previewText('Asha', preview, 'Tomorrow')).toBe(
      'Projected for Tomorrow: Asha will owe you ₹350. Not counted until then.',
    );
  });
});

describe('route parameters', () => {
  it('accepts one non-empty string only', () => {
    expect(routeId('abc')).toBe('abc');
    expect(routeId('')).toBeNull();
    expect(routeId('  ')).toBeNull();
    expect(routeId(undefined)).toBeNull();
    expect(routeId(['a', 'b'])).toBeNull();
  });
});

describe('labels and messages', () => {
  it('names every direction and explains it from the user’s side', () => {
    expect(DIRECTIONS.map((d) => directionLabel(d.value))).toEqual([
      'Lent',
      'Received back',
      'Borrowed',
      'Paid back',
    ]);
    expect(DIRECTIONS.map((d) => directionHelp(d.value, 'Asha'))).toEqual([
      'You gave Asha money.',
      'Asha paid you back.',
      'Asha gave you money as a loan.',
      'You paid Asha back.',
    ]);
  });

  it('has a message for every name and amount error', () => {
    expect(personNameErrorMessage('empty')).toBe('Enter a name.');
    expect(personNameErrorMessage('too_long')).toBe(
      'Use 40 characters or fewer.',
    );
    expect(entryAmountErrorMessage('unsafe_total')).toContain('too large');
    expect(entryAmountErrorMessage('empty')).toBe('Enter an amount.');
  });

  it('reports several form errors at once', () => {
    expect(
      validateEntryForm(
        { direction: null, amountText: '', date: TODAY, note: 'n'.repeat(201) },
        [],
        NOW,
      ),
    ).toEqual({
      ok: false,
      errors: { direction: 'missing', amount: 'empty', note: 'too_long' },
    });
  });
});
