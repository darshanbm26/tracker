// CSV serialization for exports (docs/ARCHITECTURE.md, Section 11; task
// T8.1) and strict parsing for import (task T8.3, below). Pure: no React,
// no database.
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
// Convention for import (T8.3, unguardFormula below): a field was guarded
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

// ---------------------------------------------------------------------------
// Import (task T8.3).
// ---------------------------------------------------------------------------

// Removes the formula guard Tracker's exporter adds: one leading apostrophe,
// only when the rest of the field would itself be guarded (the convention
// above). unguardFormula(guardFormula(x)) === x for every x. Text typed by
// hand with a leading apostrophe before such a character loses that
// apostrophe, so the importer applies this only when the user asks for it.
export function unguardFormula(text: string): string {
  return text.startsWith("'") && needsFormulaGuard(text.slice(1))
    ? text.slice(1)
    : text;
}

export type CsvRecord = {
  // The physical line (from 1) the record starts on.
  line: number;
  // At most `maxFields` fields; any beyond that are counted, not kept.
  fields: string[];
  fieldCount: number;
};

export type CsvSyntaxError =
  // A double quote inside a field that didn't start with one.
  | 'quote_in_field'
  // Something other than a comma or line end after a closing quote.
  | 'text_after_quote'
  // A quoted field that never ends.
  | 'unterminated_quote'
  // A carriage return not followed by a line feed, outside quotes.
  | 'bare_cr';

export type CsvParseResult =
  | {
      ok: true;
      records: CsvRecord[];
      // Lines with nothing on them at all, not counted as records.
      emptyLines: number;
    }
  | { ok: false; error: CsvSyntaxError; line: number }
  | { ok: false; error: 'too_many_records'; line: number };

export type CsvParseLimits = {
  // Parsing stops with `too_many_records` at the record after this many.
  maxRecords: number;
  // Fields kept per record.
  maxFields: number;
};

// A strict RFC 4180 parser. Fields are separated by commas and records end
// with CRLF or LF (or the end of the text). A quoted field may contain
// commas, CR, LF and doubled quotes (""), all kept exactly. Nothing is
// trimmed. An empty line is skipped and counted. Line numbers count LF.
// Resource limits apply while parsing: at most `maxRecords` records and
// `maxFields` fields per record are ever kept.
export function parseCsv(text: string, limits: CsvParseLimits): CsvParseResult {
  const n = text.length;
  const records: CsvRecord[] = [];
  let emptyLines = 0;
  let line = 1;
  let i = 0;
  while (i < n) {
    if (text[i] === '\n' || (text[i] === '\r' && text[i + 1] === '\n')) {
      emptyLines += 1;
      i += text[i] === '\n' ? 1 : 2;
      line += 1;
      continue;
    }
    const start = line;
    if (records.length >= limits.maxRecords) {
      return { ok: false, error: 'too_many_records', line: start };
    }
    const fields: string[] = [];
    let fieldCount = 0;
    for (;;) {
      let value: string;
      if (text[i] === '"') {
        let parts = '';
        let from = i + 1;
        for (;;) {
          const quote = text.indexOf('"', from);
          if (quote === -1) {
            return { ok: false, error: 'unterminated_quote', line: start };
          }
          const segment = text.slice(from, quote);
          for (let k = 0; k < segment.length; k++) {
            if (segment.charCodeAt(k) === 10) line += 1;
          }
          if (text[quote + 1] === '"') {
            parts += segment + '"';
            from = quote + 2;
            continue;
          }
          value = parts + segment;
          i = quote + 1;
          break;
        }
        const next = text[i];
        if (
          i < n &&
          next !== ',' &&
          next !== '\n' &&
          !(next === '\r' && text[i + 1] === '\n')
        ) {
          return {
            ok: false,
            error: next === '\r' ? 'bare_cr' : 'text_after_quote',
            line,
          };
        }
      } else {
        let end = i;
        while (end < n) {
          const c = text[end];
          if (c === ',' || c === '\n' || c === '\r') break;
          if (c === '"') {
            return { ok: false, error: 'quote_in_field', line };
          }
          end += 1;
        }
        if (text[end] === '\r' && text[end + 1] !== '\n') {
          return { ok: false, error: 'bare_cr', line };
        }
        value = text.slice(i, end);
        i = end;
      }
      if (fieldCount < limits.maxFields) fields.push(value);
      fieldCount += 1;
      if (text[i] === ',') {
        i += 1;
        continue;
      }
      // End of the record: CRLF, LF or the end of the text.
      if (i < n) {
        i += text[i] === '\r' ? 2 : 1;
        line += 1;
      }
      break;
    }
    records.push({ line: start, fields, fieldCount });
  }
  return { ok: true, records, emptyLines };
}
