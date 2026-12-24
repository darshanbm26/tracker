// Import from template (docs/ARCHITECTURE.md, Section 11; task T8.3). Pure:
// no React, no database.
//
// The file is the app's own template: UTF-8 (one leading byte-order mark
// allowed), the six export columns in order, strict RFC 4180 (src/lib/csv.ts).
// - Limits: 4 MiB (MAX_IMPORT_BYTES, enforced by the bounded read) and
//   10,000 data records, enforced while parsing.
// - Skipped and counted: empty lines, and records of six fields that are all
//   empty or whitespace. Every other record must have exactly six fields.
// - Fields reuse the app's rules: dates YYYY-MM-DD (a real local date, from
//   2 Jan 1970 to tomorrow); type credit or debit and payment mode upi, cash,
//   card, bank or other (ASCII case ignored, required); amounts through
//   checkAmount (integer paise, at most ₹1 crore, no floating point); the
//   category 1–30 characters and the note at most 200, as the repositories
//   count them. Values are trimmed, as the Add form stores them.
// - Formula guard: literal text is kept unless the user asks to decode the
//   apostrophes Tracker's exporter adds (unguardFormula), for the category
//   and note only.
// - Categories (owner decisions T8.3 D10–D11): by name, ignoring ASCII case
//   like the database index, among live categories (archived ones
//   included, never deleted ones): the row's own type first, then `both`. A
//   name that exists only with the other single type is an error (an
//   exported refund looks like this; refunds can't be imported). Unknown
//   names become new categories of the row's type, in order of first
//   appearance, with rotating palette colours and the default icon.
// - Times: the CSV has no time of day, so a row is stored at local noon on
//   its date plus k ms for the k-th row with that date (file order kept).
// - Any error blocks the whole import (D13). Possible duplicates of live
//   transactions, and identical rows within the file, are counted and shown,
//   never skipped (D15).
// - Import never creates refunds: every credit is ordinary income.

import {
  orderCategories,
  nameKey,
  nameLength,
  NAME_MAX_LENGTH,
  type CategoryType,
} from './categories';
import {
  parseCsv,
  unguardFormula,
  type CsvRecord,
  type CsvSyntaxError,
} from './csv';
import {
  checkTransactionDate,
  compareLocalDates,
  isValidLocalDate,
  localDateOf,
  type LocalDate,
} from './dates';
import { EXPORT_COLUMNS, isoDate } from './export';
import { formatPaise, MAX_TRANSACTION_PAISE, sumPaise } from './money';
import {
  checkAmount,
  checkNote,
  normalizeNote,
  NOTE_MAX_LENGTH,
  PAYMENT_MODES,
  type AmountError,
  type PaymentMode,
  type TransactionType,
} from './transactionForm';
import { categoryColors, type CategoryColor } from '../theme/colors';

export const MAX_IMPORT_BYTES = 4 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 10_000;
export const MAX_SHOWN_ERRORS = 50;

// The same default as the new-category screen (FALLBACK_CATEGORY_ICON).
export const NEW_CATEGORY_ICON = 'pricetag-outline';

export type ImportColumn = (typeof EXPORT_COLUMNS)[number];

export type FileError =
  | { kind: 'not_utf8' }
  | { kind: 'nul' }
  | { kind: 'syntax'; error: CsvSyntaxError; line: number }
  | { kind: 'too_many_rows' }
  | { kind: 'not_template' }
  | { kind: 'no_rows' };

export type RowErrorReason =
  | 'column_count'
  | 'date_format'
  | 'date_invalid'
  | 'date_too_late'
  | 'date_too_early'
  | 'type_missing'
  | 'type_invalid'
  | 'amount_empty'
  | 'amount_invalid'
  | 'amount_comma'
  | 'amount_decimals'
  | 'amount_zero'
  | 'amount_too_large'
  | 'category_missing'
  | 'category_too_long'
  // A credit row whose name exists only as a debit category, and the
  // reverse.
  | 'category_debit_only'
  | 'category_credit_only'
  | 'mode_missing'
  | 'mode_invalid'
  | 'note_too_long';

export type RowError = {
  line: number;
  column: ImportColumn | null;
  reason: RowErrorReason;
};

// One record whose fields are valid on their own.
export type ImportRow = {
  line: number;
  date: LocalDate;
  type: TransactionType;
  amountPaise: number;
  // Trimmed.
  category: string;
  paymentMode: PaymentMode;
  note: string | null;
};

export type ImportFile = {
  rows: ImportRow[];
  // Errors found in the fields themselves, in line order.
  errors: RowError[];
  // Data records read, blank ones excluded.
  recordCount: number;
  // Empty lines and records of six empty or whitespace fields.
  blankRecords: number;
};

export type ReadFileResult =
  { ok: true; file: ImportFile } | { ok: false; error: FileError };

export type DecodeResult =
  { ok: true; text: string } | { ok: false; error: FileError };

// ---------------------------------------------------------------------------
// Reading the file.
// ---------------------------------------------------------------------------

// Strict UTF-8 without the optional leading byte-order mark. `decode` is
// the strict decoder (decodeUtf8Strict), passed in so this module stays
// independent of the backup code.
export function decodeImportText(
  bytes: Uint8Array,
  decode: (bytes: Uint8Array) => string | null,
): DecodeResult {
  const text = decode(bytes);
  if (text === null) {
    return { ok: false, error: { kind: 'not_utf8' } };
  }
  const body = text.startsWith('\uFEFF') ? text.slice(1) : text;
  if (body.includes('\u0000')) {
    return { ok: false, error: { kind: 'nul' } };
  }
  return { ok: true, text: body };
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const asciiLower = (text: string) =>
  text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

const AMOUNT_REASONS: Record<AmountError, RowErrorReason> = {
  empty: 'amount_empty',
  invalid_format: 'amount_invalid',
  comma: 'amount_comma',
  too_many_decimals: 'amount_decimals',
  not_positive: 'amount_zero',
  too_large: 'amount_too_large',
  // Refund limits never apply to an import.
  above_refundable: 'amount_invalid',
  below_refunded: 'amount_invalid',
};

function isBlank(record: CsvRecord): boolean {
  return (
    record.fieldCount === EXPORT_COLUMNS.length &&
    record.fields.every((field) => field.trim() === '')
  );
}

function readRecord(
  record: CsvRecord,
  decodeGuard: boolean,
): { row: ImportRow | null; errors: RowError[] } {
  const { line } = record;
  if (record.fieldCount !== EXPORT_COLUMNS.length) {
    return {
      row: null,
      errors: [{ line, column: null, reason: 'column_count' }],
    };
  }
  const errors: RowError[] = [];
  const fail = (column: ImportColumn, reason: RowErrorReason) =>
    errors.push({ line, column, reason });
  const [dateText, typeText, amountText, categoryText, modeText, noteText] =
    record.fields;
  const decoded = (text: string) => (decodeGuard ? unguardFormula(text) : text);

  let date: LocalDate | null = null;
  const parts = ISO_DATE.exec(dateText.trim());
  if (parts === null) {
    fail('date', 'date_format');
  } else {
    const candidate = {
      year: Number(parts[1]),
      month: Number(parts[2]),
      day: Number(parts[3]),
    };
    if (isValidLocalDate(candidate)) {
      date = candidate;
    } else {
      fail('date', 'date_invalid');
    }
  }

  const typeValue = asciiLower(typeText.trim());
  const type: TransactionType | null =
    typeValue === 'credit' || typeValue === 'debit' ? typeValue : null;
  if (type === null) {
    fail('type', typeValue === '' ? 'type_missing' : 'type_invalid');
  }

  const amount = checkAmount(amountText);
  if (!amount.ok) {
    fail('amount_rupees', AMOUNT_REASONS[amount.error]);
  }

  const category = decoded(categoryText).trim();
  const categoryLength = nameLength(category);
  if (categoryLength === 0) {
    fail('category', 'category_missing');
  } else if (categoryLength > NAME_MAX_LENGTH) {
    fail('category', 'category_too_long');
  }

  const modeValue = asciiLower(modeText.trim());
  const mode = PAYMENT_MODES.find((option) => option.value === modeValue);
  if (mode === undefined) {
    fail('payment_mode', modeValue === '' ? 'mode_missing' : 'mode_invalid');
  }

  const note = decoded(noteText);
  if (checkNote(note) !== null) {
    fail('note', 'note_too_long');
  }

  if (
    errors.length > 0 ||
    date === null ||
    type === null ||
    !amount.ok ||
    mode === undefined
  ) {
    return { row: null, errors };
  }
  return {
    row: {
      line,
      date,
      type,
      amountPaise: amount.paise,
      category,
      paymentMode: mode.value,
      note: normalizeNote(note),
    },
    errors,
  };
}

// Parses and checks the decoded text: the header, then every record.
export function readImportFile(
  text: string,
  options: { decodeGuard: boolean },
): ReadFileResult {
  const parsed = parseCsv(text, {
    maxRecords: 1 + MAX_IMPORT_ROWS,
    maxFields: EXPORT_COLUMNS.length,
  });
  if (!parsed.ok) {
    return {
      ok: false,
      error:
        parsed.error === 'too_many_records'
          ? { kind: 'too_many_rows' }
          : { kind: 'syntax', error: parsed.error, line: parsed.line },
    };
  }
  const [header, ...records] = parsed.records;
  if (
    header === undefined ||
    header.line !== 1 ||
    header.fieldCount !== EXPORT_COLUMNS.length ||
    header.fields.some((field, index) => field !== EXPORT_COLUMNS[index])
  ) {
    return { ok: false, error: { kind: 'not_template' } };
  }
  const rows: ImportRow[] = [];
  const errors: RowError[] = [];
  let blankRecords = parsed.emptyLines;
  let recordCount = 0;
  for (const record of records) {
    if (isBlank(record)) {
      blankRecords += 1;
      continue;
    }
    recordCount += 1;
    const result = readRecord(record, options.decodeGuard);
    errors.push(...result.errors);
    if (result.row !== null) {
      rows.push(result.row);
    }
  }
  if (recordCount === 0) {
    return { ok: false, error: { kind: 'no_rows' } };
  }
  return { ok: true, file: { rows, errors, recordCount, blankRecords } };
}

// ---------------------------------------------------------------------------
// The plan.
// ---------------------------------------------------------------------------

export type ImportCategory = {
  id: string;
  name: string;
  type: CategoryType;
  sortOrder: number;
  isArchived: boolean;
};

export type ExistingTransaction = {
  type: TransactionType;
  amountPaise: number;
  categoryId: string;
  occurredAt: number;
  paymentMode: PaymentMode;
  note: string | null;
};

export type CategoryUse =
  { kind: 'existing'; id: string } | { kind: 'new'; index: number };

export type NewCategoryPlan = {
  name: string;
  type: TransactionType;
  color: CategoryColor;
  icon: typeof NEW_CATEGORY_ICON;
};

export type PlannedTransaction = {
  line: number;
  type: TransactionType;
  amountPaise: number;
  category: CategoryUse;
  occurredAt: number;
  paymentMode: PaymentMode;
  note: string | null;
};

export type ImportTotals = {
  count: number;
  creditCount: number;
  debitCount: number;
  creditsPaise: number;
  debitsPaise: number;
  // credits − debits.
  netPaise: number;
};

export type ImportPlan = {
  // Rows without any error, in file order.
  transactions: PlannedTransaction[];
  newCategories: NewCategoryPlan[];
  // Archived categories the rows would use, in category order.
  archivedCategories: { id: string; name: string; type: CategoryType }[];
  // Over `transactions` only.
  totals: ImportTotals;
  firstDate: LocalDate | null;
  lastDate: LocalDate | null;
  recordCount: number;
  blankRecords: number;
  // Rows matching a live transaction one-for-one: local date, type,
  // amount, category, payment mode and note.
  possibleDuplicates: number;
  // Rows identical to an earlier row of the file.
  repeatedInFile: number;
  // Every error, by line then column.
  errors: RowError[];
  // Identifies everything the import would write; compared again inside
  // the import transaction.
  fingerprint: string;
};

type Resolution =
  | { kind: 'existing'; category: ImportCategory }
  | { kind: 'incompatible' }
  | { kind: 'new' };

// Deterministic: the row's own type, then `both`, among live categories with
// the same name key (archived ones included). The database allows one per
// name key and type; orderCategories settles anything else.
export function resolveCategory(
  categories: readonly ImportCategory[],
  name: string,
  type: TransactionType,
): Resolution {
  const key = nameKey(name);
  const candidates = orderCategories(
    categories.filter((category) => nameKey(category.name) === key),
  );
  const match =
    candidates.find((category) => category.type === type) ??
    candidates.find((category) => category.type === 'both');
  if (match !== undefined) {
    return { kind: 'existing', category: match };
  }
  return candidates.length > 0 ? { kind: 'incompatible' } : { kind: 'new' };
}

// Local noon on `date` plus `offset` ms, or null if that instant isn't on
// `date` (or is negative) in the local time zone.
export function importTimestamp(
  date: LocalDate,
  offset: number,
): number | null {
  if (!isValidLocalDate(date) || !Number.isSafeInteger(offset) || offset < 0) {
    return null;
  }
  const value = new Date(
    date.year,
    date.month - 1,
    date.day,
    12,
    0,
    0,
    offset,
  ).getTime();
  if (
    !Number.isSafeInteger(value) ||
    value < 0 ||
    compareLocalDates(localDateOf(value), date) !== 0
  ) {
    return null;
  }
  return value;
}

const COLUMN_ORDER: readonly (ImportColumn | null)[] = [
  null,
  ...EXPORT_COLUMNS,
];

function compareErrors(a: RowError, b: RowError): number {
  return (
    a.line - b.line ||
    COLUMN_ORDER.indexOf(a.column) - COLUMN_ORDER.indexOf(b.column)
  );
}

function duplicateKey(
  date: LocalDate,
  type: TransactionType,
  amountPaise: number,
  category: string,
  paymentMode: PaymentMode,
  note: string | null,
): string {
  return JSON.stringify([
    isoDate(date),
    type,
    amountPaise,
    category,
    paymentMode,
    note ?? '',
  ]);
}

const categoryUseKey = (use: CategoryUse) =>
  use.kind === 'existing' ? use.id : `new:${use.index}`;

// Matches categories, checks dates against `now`, and works out what the
// import would write. Reads nothing; the caller passes live categories
// (archived ones included) and live transactions.
export function planImport(
  file: ImportFile,
  categories: readonly ImportCategory[],
  existing: readonly ExistingTransaction[],
  now: number,
): ImportPlan {
  const errors: RowError[] = [...file.errors];
  const resolved = new Map<string, Resolution>();
  const newIndex = new Map<string, number>();
  const newCategories: NewCategoryPlan[] = [];
  const archived = new Map<string, ImportCategory>();
  const perDate = new Map<string, number>();
  const transactions: PlannedTransaction[] = [];
  let firstDate: LocalDate | null = null;
  let lastDate: LocalDate | null = null;

  for (const row of file.rows) {
    const rowErrors: RowError[] = [];
    const dateError = checkTransactionDate(row.date, now);
    if (dateError === 'too_late' || dateError === 'too_early') {
      rowErrors.push({
        line: row.line,
        column: 'date',
        reason: dateError === 'too_late' ? 'date_too_late' : 'date_too_early',
      });
    }
    const day = isoDate(row.date);
    const offset = perDate.get(day) ?? 0;
    perDate.set(day, offset + 1);
    const occurredAt = importTimestamp(row.date, offset);
    if (occurredAt === null && dateError === null) {
      rowErrors.push({
        line: row.line,
        column: 'date',
        reason: 'date_invalid',
      });
    }

    const pair = `${row.type}:${nameKey(row.category)}`;
    let resolution = resolved.get(pair);
    if (resolution === undefined) {
      resolution = resolveCategory(categories, row.category, row.type);
      resolved.set(pair, resolution);
    }
    let use: CategoryUse | null = null;
    if (resolution.kind === 'incompatible') {
      rowErrors.push({
        line: row.line,
        column: 'category',
        reason:
          row.type === 'credit'
            ? 'category_debit_only'
            : 'category_credit_only',
      });
    } else if (resolution.kind === 'existing') {
      use = { kind: 'existing', id: resolution.category.id };
    }

    if (rowErrors.length > 0 || occurredAt === null) {
      errors.push(...rowErrors);
      continue;
    }
    if (use === null) {
      let index = newIndex.get(pair);
      if (index === undefined) {
        index = newCategories.length;
        newIndex.set(pair, index);
        newCategories.push({
          name: row.category,
          type: row.type,
          color: categoryColors[index % categoryColors.length],
          icon: NEW_CATEGORY_ICON,
        });
      }
      use = { kind: 'new', index };
    } else if (
      resolution.kind === 'existing' &&
      resolution.category.isArchived
    ) {
      archived.set(resolution.category.id, resolution.category);
    }
    if (firstDate === null || compareLocalDates(row.date, firstDate) < 0) {
      firstDate = row.date;
    }
    if (lastDate === null || compareLocalDates(row.date, lastDate) > 0) {
      lastDate = row.date;
    }
    transactions.push({
      line: row.line,
      type: row.type,
      amountPaise: row.amountPaise,
      category: use,
      occurredAt,
      paymentMode: row.paymentMode,
      note: row.note,
    });
  }

  // Duplicates: one-for-one against live transactions, and within the file.
  const remaining = new Map<string, number>();
  for (const row of existing) {
    const key = duplicateKey(
      localDateOf(row.occurredAt),
      row.type,
      row.amountPaise,
      row.categoryId,
      row.paymentMode,
      row.note,
    );
    remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }
  const seen = new Set<string>();
  let possibleDuplicates = 0;
  let repeatedInFile = 0;
  for (const row of transactions) {
    const key = duplicateKey(
      localDateOf(row.occurredAt),
      row.type,
      row.amountPaise,
      categoryUseKey(row.category),
      row.paymentMode,
      row.note,
    );
    const left = remaining.get(key) ?? 0;
    if (row.category.kind === 'existing' && left > 0) {
      possibleDuplicates += 1;
      remaining.set(key, left - 1);
    }
    if (seen.has(key)) {
      repeatedInFile += 1;
    }
    seen.add(key);
  }

  const credits = transactions.filter((row) => row.type === 'credit');
  const debits = transactions.filter((row) => row.type === 'debit');
  const creditsPaise = sumPaise(credits.map((row) => row.amountPaise));
  const debitsPaise = sumPaise(debits.map((row) => row.amountPaise));
  const totals: ImportTotals = {
    count: transactions.length,
    creditCount: credits.length,
    debitCount: debits.length,
    creditsPaise,
    debitsPaise,
    netPaise: sumPaise([creditsPaise, -debitsPaise]),
  };
  const archivedCategories = orderCategories([...archived.values()]).map(
    (category) => ({
      id: category.id,
      name: category.name,
      type: category.type,
    }),
  );
  errors.sort(compareErrors);

  const fingerprint = JSON.stringify({
    categories: [...resolved]
      .map(([pair, resolution]) => [
        pair,
        resolution.kind === 'existing'
          ? `${resolution.category.id}:${resolution.category.type}:${resolution.category.isArchived ? 1 : 0}`
          : resolution.kind,
      ])
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
    newCategories,
    totals,
    possibleDuplicates,
    repeatedInFile,
    errors: errors.length,
  });

  return {
    transactions,
    newCategories,
    archivedCategories,
    totals,
    firstDate,
    lastDate,
    recordCount: file.recordCount,
    blankRecords: file.blankRecords,
    possibleDuplicates,
    repeatedInFile,
    errors,
    fingerprint,
  };
}

export function canImport(plan: ImportPlan): boolean {
  return plan.errors.length === 0 && plan.transactions.length > 0;
}

// ---------------------------------------------------------------------------
// Messages. They name the line, the column and the rule, never the value.
// ---------------------------------------------------------------------------

const HEADER = EXPORT_COLUMNS.join(',');

const SYNTAX_MESSAGES: Record<CsvSyntaxError, string> = {
  quote_in_field:
    'a double quote is inside a value that doesn’t start with one. Put the whole value in quotes and write the quote twice ("").',
  text_after_quote:
    'there’s text after a closing quote. A quoted value must be followed by a comma or the end of the line.',
  unterminated_quote: 'a quoted value starts here and never ends.',
  bare_cr: 'a line ends with a lone carriage return.',
};

export function fileErrorMessage(error: FileError): string {
  switch (error.kind) {
    case 'not_utf8':
      return 'This file isn’t UTF-8 text. Save it as “CSV UTF-8” and choose it again.';
    case 'nul':
      return 'This file contains a NUL character, so it isn’t a CSV text file.';
    case 'syntax':
      return `This file isn’t valid CSV. Line ${error.line}: ${SYNTAX_MESSAGES[error.error]}`;
    case 'too_many_rows':
      return 'This file has more than 10,000 rows. Split it into smaller files.';
    case 'not_template':
      return `This isn’t a Tracker import file. Its first line must be exactly: ${HEADER}`;
    case 'no_rows':
      return 'This file has no transactions to import.';
  }
}

export function rowErrorMessage(reason: RowErrorReason): string {
  switch (reason) {
    case 'column_count':
      return 'This row needs exactly 6 columns.';
    case 'date_format':
      return 'Use a date like 2025-01-31 (YYYY-MM-DD).';
    case 'date_invalid':
      return 'This date doesn’t exist.';
    case 'date_too_late':
      return 'The date can’t be after tomorrow.';
    case 'date_too_early':
      return 'The date can’t be before 2 Jan 1970.';
    case 'type_missing':
      return 'Enter credit or debit.';
    case 'type_invalid':
      return 'Use credit or debit.';
    case 'amount_empty':
      return 'Enter an amount.';
    case 'amount_invalid':
      return 'Use a number like 75.36: digits, with a dot before the paise.';
    case 'amount_comma':
      return 'Use a dot for paise and no digit grouping, like 1500.50.';
    case 'amount_decimals':
      return 'Use at most 2 decimal places.';
    case 'amount_zero':
      return 'The amount must be more than 0.';
    case 'amount_too_large':
      return `One transaction can be at most ${formatPaise(MAX_TRANSACTION_PAISE)}.`;
    case 'category_missing':
      return 'Enter a category.';
    case 'category_too_long':
      return `Use ${NAME_MAX_LENGTH} characters or fewer.`;
    case 'category_debit_only':
      return 'This category is for spending (debit) only, but this row is a credit. A refund exported from Tracker looks like this; refunds can’t be imported. Change the type or the category.';
    case 'category_credit_only':
      return 'This category is for income (credit) only, but this row is a debit. Change the type or the category.';
    case 'mode_missing':
      return 'Enter a payment mode: upi, cash, card, bank or other.';
    case 'mode_invalid':
      return 'Use upi, cash, card, bank or other.';
    case 'note_too_long':
      return `Use ${NOTE_MAX_LENGTH} characters or fewer.`;
  }
}

// "Line 14, amount_rupees" or "Line 14".
export function errorLocation(error: RowError): string {
  return error.column === null
    ? `Line ${error.line}`
    : `Line ${error.line}, ${error.column}`;
}
