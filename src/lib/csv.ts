// CSV serialization for exports (docs/ARCHITECTURE.md, Section 11; task
// T8.1). Pure: no React, no database.
//
// Format: UTF-8 without a byte-order mark (task T8.2, fix T8.1-F1: an
// Android spreadsheet app showed the mark as "ï»¿" before the first header;
// some desktop Excel versions then need an explicit UTF-8 import to show
// non-ASCII text correctly), CRLF after every record, RFC 4180 quoting. A
// field is quoted when it contains a comma, a double quote, CR or LF, or
// starts or ends with whitespace; embedded double quotes are doubled. Values
// are never trimmed or otherwise changed, except by the formula guard below.
//
// Formula guard (user-entered text only: category names and notes). A
// spreadsheet may run a cell that starts with a formula character. Tracker
// puts one apostrophe in front of a field when the field, after any leading
// spaces, invisible format characters and apostrophes, starts with:
//   = + - @ (ASCII), their full-width forms ＝ ＋ － ＠, their small forms
//   ﹦ ﹢ ﹣ ﹫, the minus sign −, a control character (tab, CR, LF and the
//   rest of C0/C1), or a line or paragraph separator.
// The apostrophe is added to the CSV text only; stored data never changes.
// This lowers the risk in common spreadsheet apps; it is not a guarantee
// for every program that opens a CSV file.
//
// Convention for import (T8.3, not implemented here): a field was guarded
// exactly when it starts with an apostrophe and the rest of it, by the same
// rule, would be guarded. Because apostrophes are among the skipped
// characters, guarding "'=x" gives "''=x", so removing one apostrophe from
// such fields restores the exported value.

export const CSV_LINE_END = '\r\n';

// Skipped before looking for a trigger: space separators, common invisible
// format characters (soft hyphen, zero-width and bidirectional marks, word
// joiner, BOM) and apostrophes. Listed explicitly rather than with Unicode
// property escapes.
const SKIPPED =
  '[\\u0020\\u00A0\\u1680\\u2000-\\u200A\\u202F\\u205F\\u3000' +
  "\\u00AD\\u061C\\u180E\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\u2066-\\u206F\\uFEFF']";

const TRIGGER =
  '[=+\\-@\\uFF1D\\uFF0B\\uFF0D\\uFF20\\uFE66\\uFE62\\uFE63\\uFE6B\\u2212' +
  '\\u0000-\\u001F\\u007F-\\u009F\\u2028\\u2029]';

const GUARDED = new RegExp(`^${SKIPPED}*${TRIGGER}`);

export function needsFormulaGuard(text: string): boolean {
  return GUARDED.test(text);
}

// The text with the formula guard applied (see above).
export function guardFormula(text: string): string {
  return needsFormulaGuard(text) ? `'${text}` : text;
}

const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;

// One RFC 4180 field.
export function csvField(value: string): string {
  return NEEDS_QUOTES.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

// The whole file: each record followed by CRLF. No byte-order mark.
export function toCsv(records: readonly (readonly string[])[]): string {
  return records
    .map((record) => record.map(csvField).join(',') + CSV_LINE_END)
    .join('');
}
