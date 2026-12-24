// People and their lending ledgers (docs/ARCHITECTURE.md, Sections 7.3,
// 7.4, 8.4 and 9; owner decisions T5.1 D3–D11). Pure: no React, no
// database. Balances come only from lendingBalance / outstandingLending,
// so the Lending tab, the ledger and Home share one formula and one
// time cutoff: an entry counts once its occurredAt is reached.

import { nameLength } from './categories';
import {
  checkTransactionDate,
  occurredAtFor,
  type DateError,
  type LocalDate,
} from './dates';
import { outstandingLending } from './home';
import {
  lendingBalance,
  type LendingDirection,
  type LendingTotals,
} from './lending';
import { formatPaise, parseRupeesToPaise, sumPaise } from './money';
import {
  amountErrorMessage,
  checkNote,
  normalizeNote,
  type NoteError,
} from './transactionForm';

export type { LendingDirection } from './lending';

export type LedgerPerson = { id: string; name: string; note: string | null };

export type LedgerEntry = {
  id: string;
  personId: string;
  direction: LendingDirection;
  amountPaise: number;
  occurredAt: number;
  createdAt: number;
  note: string | null;
};

// Section 7.3.
export const PERSON_NAME_MAX = 40;

export const DIRECTIONS: readonly {
  value: LendingDirection;
  label: string;
}[] = [
  { value: 'lent', label: 'Lent' },
  { value: 'received_back', label: 'Received back' },
  { value: 'borrowed', label: 'Borrowed' },
  { value: 'paid_back', label: 'Paid back' },
];

export function directionLabel(direction: LendingDirection): string {
  return DIRECTIONS.find((d) => d.value === direction)?.label ?? direction;
}

// What a direction means, from the user's side.
export function directionHelp(
  direction: LendingDirection,
  name: string,
): string {
  switch (direction) {
    case 'lent':
      return `You gave ${name} money.`;
    case 'received_back':
      return `${name} paid you back.`;
    case 'borrowed':
      return `${name} gave you money as a loan.`;
    case 'paid_back':
      return `You paid ${name} back.`;
  }
}

// An entry counts towards outstanding balances once its time is reached.
export function isUpcoming(
  entry: { occurredAt: number },
  now: number,
): boolean {
  return entry.occurredAt > now;
}

// The current outstanding balance with one person (positive: they owe the
// user). Pass only that person's live entries.
export function personBalance(
  entries: readonly LedgerEntry[],
  now: number,
): number {
  return lendingBalance(entries.filter((entry) => !isUpcoming(entry, now)));
}

// 'none': no entry has taken effect yet (none at all, or only upcoming
// ones); 'settled': entries exist and the balance is zero.
export type BalanceState = 'owes_you' | 'you_owe' | 'settled' | 'none';

export type PersonSummary = {
  person: LedgerPerson;
  balancePaise: number;
  state: BalanceState;
  entryCount: number;
  upcomingCount: number;
};

export type PeopleView = {
  outstanding: PersonSummary[];
  settled: PersonSummary[];
  totals: LendingTotals;
};

// The duplicate-name key: trimmed and case-insensitive (D3). Only for the
// warning and for ordering; people are always identified by id.
export function personNameKey(name: string): string {
  return name.trim().toLowerCase();
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// By name ignoring case, then by exact name, then by id (D10).
function compareSummaries(a: PersonSummary, b: PersonSummary): number {
  return (
    compareText(personNameKey(a.person.name), personNameKey(b.person.name)) ||
    compareText(a.person.name, b.person.name) ||
    compareText(a.person.id, b.person.id)
  );
}

export function summarizePerson(
  person: LedgerPerson,
  entries: readonly LedgerEntry[],
  now: number,
): PersonSummary {
  const mine = entries.filter((entry) => entry.personId === person.id);
  const upcomingCount = mine.filter((entry) => isUpcoming(entry, now)).length;
  const balancePaise = personBalance(mine, now);
  const state: BalanceState =
    balancePaise > 0
      ? 'owes_you'
      : balancePaise < 0
        ? 'you_owe'
        : mine.length > upcomingCount
          ? 'settled'
          : 'none';
  return {
    person,
    balancePaise,
    state,
    entryCount: mine.length,
    upcomingCount,
  };
}

// The Lending tab: people with a balance first, then everyone else, each
// group by name (D10). The totals are Home's own outstandingLending, so the
// two screens agree for the same records and time. Never offsets one
// person's balance against another's.
export function peopleView(
  people: readonly LedgerPerson[],
  entries: readonly LedgerEntry[],
  now: number,
): PeopleView {
  const summaries = people
    .map((person) => summarizePerson(person, entries, now))
    .sort(compareSummaries);
  return {
    outstanding: summaries.filter((s) => s.balancePaise !== 0),
    settled: summaries.filter((s) => s.balancePaise === 0),
    totals: outstandingLending(entries, now),
  };
}

// One person's live entries, newest first: by date, then by creation, then
// by id (the Transactions list convention).
export function ledgerEntries(
  entries: readonly LedgerEntry[],
  personId: string,
): LedgerEntry[] {
  return entries
    .filter((entry) => entry.personId === personId)
    .sort(
      (a, b) =>
        b.occurredAt - a.occurredAt ||
        b.createdAt - a.createdAt ||
        compareText(b.id, a.id),
    );
}

// "Asha owes you" / "You owe Asha" / "Settled with Asha".
export function balanceHeadline(name: string, balancePaise: number): string {
  if (balancePaise > 0) {
    return `${name} owes you`;
  }
  if (balancePaise < 0) {
    return `You owe ${name}`;
  }
  return `Settled with ${name}`;
}

// The balance as a positive amount; the wording says the direction.
export function balanceAmount(balancePaise: number): string {
  return formatPaise(Math.abs(balancePaise));
}

// A route parameter that is one non-empty string, else null (a missing,
// repeated or blank `id` or `personId`). Unknown ids are found missing when
// the person is looked up.
export function routeId(value: string | string[] | undefined): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

// ---- Add person -----------------------------------------------------------

export type PersonNameError = 'empty' | 'too_long';

export function checkPersonName(name: string): PersonNameError | null {
  const length = nameLength(name);
  if (length < 1) {
    return 'empty';
  }
  return length > PERSON_NAME_MAX ? 'too_long' : null;
}

export function personNameErrorMessage(error: PersonNameError): string {
  switch (error) {
    case 'empty':
      return 'Enter a name.';
    case 'too_long':
      return `Use ${PERSON_NAME_MAX} characters or fewer.`;
  }
}

// True if a live person already has this name, ignoring case and
// surrounding spaces. Only a warning: duplicates are allowed (D3).
export function hasSameName(
  people: readonly Pick<LedgerPerson, 'name'>[],
  name: string,
): boolean {
  const key = personNameKey(name);
  return key !== '' && people.some((p) => personNameKey(p.name) === key);
}

export type PersonFormValues = { name: string; note: string };

export type PersonCheck =
  | { ok: true; input: { name: string; note: string | null } }
  | { ok: false; error: PersonNameError };

// The person note has no length limit (Section 7.3; D11).
export function validatePersonForm(values: PersonFormValues): PersonCheck {
  const error = checkPersonName(values.name);
  if (error !== null) {
    return { ok: false, error };
  }
  return {
    ok: true,
    input: { name: values.name.trim(), note: normalizeNote(values.note) },
  };
}

// ---- Add entry --------------------------------------------------------------

// 'unsafe_total': the amount is valid, but with it all live lending amounts
// together would leave the safe-integer range (D4).
export type EntryAmountError =
  | 'empty'
  | 'invalid_format'
  | 'comma'
  | 'too_many_decimals'
  | 'not_positive'
  | 'too_large'
  | 'unsafe_total';

export type EntryFormValues = {
  direction: LendingDirection | null;
  amountText: string;
  date: LocalDate;
  note: string;
};

export type EntryFormErrors = {
  direction?: 'missing';
  amount?: EntryAmountError;
  date?: DateError;
  note?: NoteError;
};

export type ValidEntry = {
  direction: LendingDirection;
  amountPaise: number;
  occurredAt: number;
  note: string | null;
};

export type EntryCheck =
  { ok: true; input: ValidEntry } | { ok: false; errors: EntryFormErrors };

// The amount with no business maximum (Section 7.4; D4): only the
// safe-integer bound of parseRupeesToPaise. As in the Add form, a comma
// gets its own message (paise need a dot).
export function checkEntryAmount(
  text: string,
): { ok: true; paise: number } | { ok: false; error: EntryAmountError } {
  const result = parseRupeesToPaise(text);
  if (!result.ok && result.error === 'invalid_format' && text.includes(',')) {
    return { ok: false, error: 'comma' };
  }
  return result;
}

export function entryAmountErrorMessage(error: EntryAmountError): string {
  switch (error) {
    case 'too_large':
      return 'That amount is too large.';
    case 'unsafe_total':
      return 'With this amount, your lending totals would be too large to calculate. Enter a smaller amount.';
    default:
      return amountErrorMessage(error);
  }
}

// True if every balance, total and projection stays a safe integer with
// these entries. If the sum of all live amounts (upcoming ones included) is
// safe, every partial or signed sum of them is too, in any order and at any
// time cutoff (D4).
export function isArithmeticSafe(
  amounts: readonly { amountPaise: number }[],
): boolean {
  try {
    sumPaise(amounts.map((entry) => entry.amountPaise));
    return true;
  } catch {
    return false;
  }
}

// Checks the form against the local calendar at `now` and against all live
// lending entries (every person's, for the totals).
export function validateEntryForm(
  values: EntryFormValues,
  allEntries: readonly { amountPaise: number }[],
  now: number,
): EntryCheck {
  const errors: EntryFormErrors = {};
  if (values.direction === null) {
    errors.direction = 'missing';
  }
  const amount = checkEntryAmount(values.amountText);
  if (!amount.ok) {
    errors.amount = amount.error;
  } else if (
    !isArithmeticSafe([...allEntries, { amountPaise: amount.paise }])
  ) {
    errors.amount = 'unsafe_total';
  }
  const dateError = checkTransactionDate(values.date, now);
  if (dateError !== null) {
    errors.date = dateError;
  }
  const noteError = checkNote(values.note);
  if (noteError !== null) {
    errors.note = noteError;
  }
  if (
    values.direction === null ||
    !amount.ok ||
    Object.keys(errors).length > 0
  ) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    input: {
      direction: values.direction,
      amountPaise: amount.paise,
      occurredAt: occurredAtFor(values.date, now),
      note: normalizeNote(values.note),
    },
  };
}

export type BalancePreview = {
  balancePaise: number;
  // The entry is dated after `now`: the balance is projected for its time,
  // not the current outstanding balance (D9).
  projected: boolean;
};

// The person's balance once the new entry takes effect: their entries
// effective by the later of `now` and the entry's time, plus the new one.
export function previewBalance(
  personEntries: readonly LedgerEntry[],
  entry: Pick<ValidEntry, 'direction' | 'amountPaise' | 'occurredAt'>,
  now: number,
): BalancePreview {
  const projected = isUpcoming(entry, now);
  const cutoff = projected ? entry.occurredAt : now;
  return {
    balancePaise: lendingBalance([
      ...personEntries.filter((e) => e.occurredAt <= cutoff),
      entry,
    ]),
    projected,
  };
}

export function previewText(
  name: string,
  preview: BalancePreview,
  dateLabel: string,
): string {
  const { balancePaise } = preview;
  const result =
    balancePaise > 0
      ? `${name} will owe you ${balanceAmount(balancePaise)}`
      : balancePaise < 0
        ? `you’ll owe ${name} ${balanceAmount(balancePaise)}`
        : `you and ${name} will be settled`;
  return preview.projected
    ? `Projected for ${dateLabel}: ${result}. Not counted until then.`
    : `After this, ${result}.`;
}
