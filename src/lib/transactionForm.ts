// Transaction form rules for Add, Edit and refunds (docs/ARCHITECTURE.md,
// Sections 7.2, 8.4, 9 and 10). Pure functions: no React and no database
// imports.
//
// Section 8.4: amount required and > 0; category required; date not more
// than 1 day in the future. The same checks run while the user types (for
// inline errors and the Save button) and again right before saving,
// against freshly read data and the clock at that moment. The refund rules
// here mirror the transaction repository, which enforces them again.

import {
  isInSection,
  orderCategories,
  type OrderableCategory,
} from './categories';
import {
  checkTransactionDate,
  compareLocalDates,
  localDateOf,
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

export type AmountError =
  ParseAmountError | 'comma' | 'above_refundable' | 'below_refunded';
export type CategoryError =
  'missing' | 'not_found' | 'archived' | 'incompatible';
export type NoteError = 'too_long';
export type FormDateError = DateError | 'before_original' | 'after_refund';

export type FormErrors = {
  amount?: AmountError;
  category?: CategoryError;
  date?: FormDateError;
  note?: NoteError;
};

// What the form is for, beyond a new ordinary transaction.
export type FormContext = {
  // Editing a stored row. Its time of day is kept when the date changes
  // and its timestamp is kept exactly when the date does not. Its current
  // category may stay selected even if it is archived.
  existing?: { occurredAt: number; categoryId: string };
  // A refund, new or edited: its category is the original's and is not
  // checked against the type; its date may not be before the original's
  // and its amount not above what can still be refunded.
  refund?: { categoryId: string; originalDate: LocalDate; maxPaise: number };
  // A debit with live refunds: its amount may not be below their total and
  // its date not after the earliest refund's date.
  refunded?: { minPaise: number; latestDate: LocalDate };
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

// Paise as editable amount text, without grouping or a symbol: 12050 →
// "120.50", 12000 → "120", 5 → "0.05". String-based, so no floating point;
// checkAmount turns it back into the same paise.
export function paiseToAmountText(paise: number): string {
  if (!Number.isSafeInteger(paise) || paise < 1) {
    throw new RangeError('paise must be a positive safe integer');
  }
  const digits = String(paise).padStart(3, '0');
  const rupees = digits.slice(0, -2);
  const fraction = digits.slice(-2);
  return fraction === '00' ? rupees : `${rupees}.${fraction}`;
}

function isSelectable(category: FormCategory, type: TransactionType): boolean {
  return (
    category.deletedAt === null &&
    !category.isArchived &&
    isInSection(category.type, type)
  );
}

// The categories offered for a transaction of `type`: live, not archived,
// and of that type or `both`, in the categories' display order. When
// editing, `keepId` (the row's current category) is offered even if it is
// archived, so it can stay selected; other archived categories are not.
export function compatibleCategories<T extends FormCategory>(
  categories: readonly T[],
  type: TransactionType,
  keepId?: string,
): T[] {
  return orderCategories(
    categories.filter(
      (c) =>
        isSelectable(c, type) ||
        (c.id === keepId && c.deletedAt === null && isInSection(c.type, type)),
    ),
  );
}

export function checkCategory(
  categoryId: string | null,
  type: TransactionType,
  categories: readonly FormCategory[],
  keepId?: string,
): CategoryError | null {
  if (categoryId === null) {
    return 'missing';
  }
  const category = categories.find((c) => c.id === categoryId);
  if (category === undefined || category.deletedAt !== null) {
    return 'not_found';
  }
  if (category.isArchived && category.id !== keepId) {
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
  keepId?: string,
): string | null {
  return checkCategory(categoryId, type, categories, keepId) === null
    ? categoryId
    : null;
}

// The first date a new refund can default to: today, or the original's
// date if that is later (an expense dated tomorrow).
export function defaultRefundDate(
  originalDate: LocalDate,
  now: number,
): LocalDate {
  const today = localDateOf(now);
  return compareLocalDates(originalDate, today) > 0 ? originalDate : today;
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

function checkFormDate(
  date: LocalDate,
  now: number,
  context: FormContext,
): FormDateError | null {
  const error = checkTransactionDate(date, now);
  if (error !== null) {
    return error;
  }
  if (
    context.refund !== undefined &&
    compareLocalDates(date, context.refund.originalDate) < 0
  ) {
    return 'before_original';
  }
  if (
    context.refunded !== undefined &&
    compareLocalDates(date, context.refunded.latestDate) > 0
  ) {
    return 'after_refund';
  }
  return null;
}

function checkFormAmount(text: string, context: FormContext): AmountCheck {
  const amount = checkAmount(text);
  if (!amount.ok) {
    return amount;
  }
  if (context.refund !== undefined && amount.paise > context.refund.maxPaise) {
    return { ok: false, error: 'above_refundable' };
  }
  if (
    context.refunded !== undefined &&
    amount.paise < context.refunded.minPaise
  ) {
    return { ok: false, error: 'below_refunded' };
  }
  return amount;
}

// Checks the whole form at `now` against `categories` (all categories, as
// loaded; archived and deleted ones are rejected here, except the row's
// own category when editing). A refund is always a credit in its
// original's category.
export function validateTransactionForm(
  values: TransactionFormValues,
  categories: readonly FormCategory[],
  now: number,
  context: FormContext = {},
): FormCheck {
  const errors: FormErrors = {};
  const refund = context.refund;
  const type = refund === undefined ? values.type : 'credit';
  const categoryId =
    refund === undefined ? values.categoryId : refund.categoryId;
  const amount = checkFormAmount(values.amountText, context);
  if (!amount.ok) {
    errors.amount = amount.error;
  }
  const category =
    refund === undefined
      ? checkCategory(
          categoryId,
          type,
          categories,
          context.existing?.categoryId,
        )
      : null;
  if (category !== null) {
    errors.category = category;
  }
  const date = checkFormDate(values.date, now, context);
  if (date !== null) {
    errors.date = date;
  }
  const note = checkNote(values.note);
  if (note !== null) {
    errors.note = note;
  }
  if (!amount.ok || categoryId === null || Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    input: {
      type,
      amountPaise: amount.paise,
      categoryId,
      occurredAt: occurredAtFor(
        values.date,
        context.existing?.occurredAt ?? now,
      ),
      note: normalizeNote(values.note),
      paymentMode: values.paymentMode,
    },
  };
}

// The fields of a valid form that differ from the stored row: what an edit
// sends to the repository (an unchanged date keeps occurred_at exactly).
export function transactionChanges(
  input: ValidTransaction,
  stored: ValidTransaction,
): Partial<ValidTransaction> {
  const changes: Partial<ValidTransaction> = {};
  if (input.type !== stored.type) {
    changes.type = input.type;
  }
  if (input.amountPaise !== stored.amountPaise) {
    changes.amountPaise = input.amountPaise;
  }
  if (input.categoryId !== stored.categoryId) {
    changes.categoryId = input.categoryId;
  }
  if (input.occurredAt !== stored.occurredAt) {
    changes.occurredAt = input.occurredAt;
  }
  if (input.note !== stored.note) {
    changes.note = input.note;
  }
  if (input.paymentMode !== stored.paymentMode) {
    changes.paymentMode = input.paymentMode;
  }
  return changes;
}

export function amountErrorMessage(
  error: AmountError,
  context: FormContext = {},
): string {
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
    case 'above_refundable': {
      const left = context.refund?.maxPaise ?? 0;
      return left === 0
        ? 'This expense is already fully refunded.'
        : `Refunds can’t total more than the expense. Up to ${formatPaise(left)} can still be refunded.`;
    }
    case 'below_refunded':
      return `The amount can’t be less than its refunds (${formatPaise(context.refunded?.minPaise ?? 0)}).`;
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

export function dateErrorMessage(error: FormDateError): string {
  switch (error) {
    case 'invalid':
      return 'Choose a valid date.';
    case 'too_late':
      return 'The date can’t be later than tomorrow.';
    case 'too_early':
      return 'Choose a date from 2 Jan 1970 onwards.';
    case 'before_original':
      return 'A refund can’t be dated before its expense.';
    case 'after_refund':
      return 'The expense can’t be dated after its refunds.';
  }
}

export function noteErrorMessage(error: NoteError): string {
  switch (error) {
    case 'too_long':
      return `Use ${NOTE_MAX_LENGTH} characters or fewer.`;
  }
}
