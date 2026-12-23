// Quick-add form rules (docs/ARCHITECTURE.md, Sections 8.4, 9 and 10).
// Pure functions: no React and no database imports.
//
// Section 8.4: amount required and > 0; category required; date not more
// than 1 day in the future. The same checks run while the user types (for
// inline errors and the Save button) and again right before saving,
// against freshly read categories and the clock at that moment.

import {
  isInSection,
  orderCategories,
  type OrderableCategory,
} from './categories';
import {
  checkTransactionDate,
  occurredAtFor,
  type DateError,
  type LocalDate,
} from './dates';
import {
  formatPaise,
  MAX_TRANSACTION_PAISE,
  parseRupeesToPaise,
  type ParseAmountError,
} from './money';

export type TransactionType = 'credit' | 'debit';
export type PaymentMode = 'upi' | 'cash' | 'card' | 'bank' | 'other';

export const DEFAULT_TRANSACTION_TYPE: TransactionType = 'debit';
export const DEFAULT_PAYMENT_MODE: PaymentMode = 'upi';

export const PAYMENT_MODES: readonly { value: PaymentMode; label: string }[] = [
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'bank', label: 'Bank' },
  { value: 'other', label: 'Other' },
];

// Must match the transaction repository's note limit (200 characters,
// counted as Unicode code points after trimming).
export const NOTE_MAX_LENGTH = 200;

// Section 10.
export const NOTE_HINT = "Don't save PINs or card numbers here.";

// A category as the form needs it. `deletedAt` is non-null for a deleted
// category.
export type FormCategory = OrderableCategory & { deletedAt: number | null };

export type AmountError = ParseAmountError | 'comma';
export type CategoryError =
  'missing' | 'not_found' | 'archived' | 'incompatible';
export type NoteError = 'too_long';

export type FormErrors = {
  amount?: AmountError;
  category?: CategoryError;
  date?: DateError;
  note?: NoteError;
};

export type TransactionFormValues = {
  type: TransactionType;
  amountText: string;
  categoryId: string | null;
  date: LocalDate;
  paymentMode: PaymentMode;
  note: string;
};

// The repository input for a valid form.
export type ValidTransaction = {
  type: TransactionType;
  amountPaise: number;
  categoryId: string;
  occurredAt: number;
  note: string | null;
  paymentMode: PaymentMode;
};

export type AmountCheck =
  { ok: true; paise: number } | { ok: false; error: AmountError };

// Parses the amount with the transaction maximum. Input with a comma that
// is not a valid amount gets the 'comma' error, so the form can explain
// that paise need a dot (owner decision T3.1 D11: parsing stays strict).
export function checkAmount(text: string): AmountCheck {
  const result = parseRupeesToPaise(text, { maxPaise: MAX_TRANSACTION_PAISE });
  if (result.ok) {
    return result;
  }
  if (result.error === 'invalid_format' && text.includes(',')) {
    return { ok: false, error: 'comma' };
  }
  return result;
}

function isSelectable(category: FormCategory, type: TransactionType): boolean {
  return (
    category.deletedAt === null &&
    !category.isArchived &&
    isInSection(category.type, type)
  );
}

// The categories offered for a new transaction of `type`: live, not
// archived, and of that type or `both`, in the categories' display order.
export function compatibleCategories<T extends FormCategory>(
  categories: readonly T[],
  type: TransactionType,
): T[] {
  return orderCategories(categories.filter((c) => isSelectable(c, type)));
}

export function checkCategory(
  categoryId: string | null,
  type: TransactionType,
  categories: readonly FormCategory[],
): CategoryError | null {
  if (categoryId === null) {
    return 'missing';
  }
  const category = categories.find((c) => c.id === categoryId);
  if (category === undefined || category.deletedAt !== null) {
    return 'not_found';
  }
  if (category.isArchived) {
    return 'archived';
  }
  return isInSection(category.type, type) ? null : 'incompatible';
}

// The selection to keep after switching the type: a category that suits the
// new type (for example a `both` category) stays selected; any other is
// cleared.
export function categoryAfterTypeChange(
  categoryId: string | null,
  type: TransactionType,
  categories: readonly FormCategory[],
): string | null {
  return checkCategory(categoryId, type, categories) === null
    ? categoryId
    : null;
}

// The note as the repository stores it: trimmed, and null when empty.
export function normalizeNote(text: string): string | null {
  const trimmed = text.trim();
  return trimmed === '' ? null : trimmed;
}

// The note's length as the repository counts it: code points after
// trimming, so an emoji counts as one character.
export function noteLength(text: string): number {
  return Array.from(text.trim()).length;
}

export function checkNote(text: string): NoteError | null {
  return noteLength(text) > NOTE_MAX_LENGTH ? 'too_long' : null;
}

export type FormCheck =
  { ok: true; input: ValidTransaction } | { ok: false; errors: FormErrors };

// Checks the whole form at `now` against `categories` (all categories, as
// loaded; archived and deleted ones are rejected here).
export function validateTransactionForm(
  values: TransactionFormValues,
  categories: readonly FormCategory[],
  now: number,
): FormCheck {
  const errors: FormErrors = {};
  const amount = checkAmount(values.amountText);
  if (!amount.ok) {
    errors.amount = amount.error;
  }
  const category = checkCategory(values.categoryId, values.type, categories);
  if (category !== null) {
    errors.category = category;
  }
  const date = checkTransactionDate(values.date, now);
  if (date !== null) {
    errors.date = date;
  }
  const note = checkNote(values.note);
  if (note !== null) {
    errors.note = note;
  }
  if (
    !amount.ok ||
    values.categoryId === null ||
    Object.keys(errors).length > 0
  ) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    input: {
      type: values.type,
      amountPaise: amount.paise,
      categoryId: values.categoryId,
      occurredAt: occurredAtFor(values.date, now),
      note: normalizeNote(values.note),
      paymentMode: values.paymentMode,
    },
  };
}

export function amountErrorMessage(error: AmountError): string {
  switch (error) {
    case 'empty':
      return 'Enter an amount.';
    case 'invalid_format':
      return 'Enter the amount in rupees, like 120 or 120.50.';
    case 'comma':
      return 'Use a dot (.) for paise and no commas, like 1200.50.';
    case 'too_many_decimals':
      return 'Use at most two digits after the dot.';
    case 'not_positive':
      return 'Enter an amount greater than zero.';
    case 'too_large':
      return `The most you can enter is ${formatPaise(MAX_TRANSACTION_PAISE)}.`;
  }
}

export function categoryErrorMessage(
  error: CategoryError,
  type: TransactionType,
): string {
  switch (error) {
    case 'missing':
      return 'Choose a category.';
    case 'not_found':
      return 'That category no longer exists. Choose another.';
    case 'archived':
      return 'That category was archived. Choose another.';
    case 'incompatible':
      return `That category isn’t for ${type} entries. Choose another.`;
  }
}

export function dateErrorMessage(error: DateError): string {
  switch (error) {
    case 'invalid':
      return 'Choose a valid date.';
    case 'too_late':
      return 'The date can’t be later than tomorrow.';
    case 'too_early':
      return 'Choose a date from 2 Jan 1970 onwards.';
  }
}

export function noteErrorMessage(error: NoteError): string {
  switch (error) {
    case 'too_long':
      return `Use ${NOTE_MAX_LENGTH} characters or fewer.`;
  }
}
