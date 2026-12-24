/// <reference types="jest" />

// T8.3: import from template (src/lib/csvImport.ts): decoding, the header,
// every field rule, category matching, timestamps, totals, duplicates, the
// fingerprint and the messages. Times are built in local time, so the
// expectations hold in every time zone; zone-specific tests run only in
// their zone. All data is fictional.

import { decodeUtf8Strict, encodeUtf8 } from '../src/lib/backupCrypto';
import { guardFormula } from '../src/lib/csv';
import {
  canImport,
  decodeImportText,
  errorLocation,
  fileErrorMessage,
  importTimestamp,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  MAX_SHOWN_ERRORS,
  NEW_CATEGORY_ICON,
  planImport,
  readImportFile,
  resolveCategory,
  rowErrorMessage,
  type ExistingTransaction,
  type FileError,
  type ImportCategory,
  type ImportFile,
  type RowErrorReason,
} from '../src/lib/csvImport';
import { localDateOf, type LocalDate } from '../src/lib/dates';
import { buildCsv, type ExportRow } from '../src/lib/export';
import { MAX_TRANSACTION_PAISE } from '../src/lib/money';
import { categoryColors } from '../src/theme/colors';

const HEADER = 'date,type,amount_rupees,category,payment_mode,note';
const NOW = new Date(2026, 11, 24, 10, 30).getTime();
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const inZone = (...names: string[]) => (names.includes(zone) ? it : it.skip);
const date = (year: number, month: number, day: number): LocalDate => ({
  year,
  month,
  day,
});

const csv = (...rows: string[]) => [HEADER, ...rows].join('\n') + '\n';

function read(text: string, decodeGuard = false): ImportFile {
  const result = readImportFile(text, { decodeGuard });
  if (!result.ok) {
    throw new Error(`file error ${result.error.kind}`);
  }
  return result.file;
}

function fileError(text: string): FileError | null {
  const result = readImportFile(text, { decodeGuard: false });
  return result.ok ? null : result.error;
}

let nextId = 0;
const category = (
  name: string,
  type: ImportCategory['type'],
  extra: Partial<ImportCategory> = {},
): ImportCategory => ({
  id: `c${++nextId}`,
  name,
  type,
  sortOrder: nextId,
  isArchived: false,
  ...extra,
});

const SALARY = category('Salary', 'credit');
const FOOD = category('Food – daily', 'debit');
const GIFTS = category('Gifts', 'both');
const CATEGORIES = [SALARY, FOOD, GIFTS];

const plan = (
  text: string,
  categories: readonly ImportCategory[] = CATEGORIES,
  existing: readonly ExistingTransaction[] = [],
  now = NOW,
) => planImport(read(text), categories, existing, now);

describe('decodeImportText', () => {
  const bytes = (text: string) => encodeUtf8(text) as Uint8Array;

  it('accepts UTF-8 with and without one leading byte-order mark', () => {
    for (const text of [HEADER, `\uFEFF${HEADER}`]) {
      expect(decodeImportText(bytes(text), decodeUtf8Strict)).toEqual({
        ok: true,
        text: HEADER,
      });
    }
  });

  it('removes only one mark: a second one makes the header wrong', () => {
    const decoded = decodeImportText(
      bytes(`\uFEFF\uFEFF${HEADER}\n`),
      decodeUtf8Strict,
    );
    expect(decoded.ok && fileError(decoded.text)).toEqual({
      kind: 'not_template',
    });
  });

  it('keeps Kannada and other Unicode text', () => {
    const text = csv('2025-01-05,debit,80,ಪ್ರಯಾಣ,upi,ಬಸ್ ಟಿಕೆಟ್ 🚌');
    const decoded = decodeImportText(bytes(text), decodeUtf8Strict);
    expect(decoded).toEqual({ ok: true, text });
  });

  it.each([
    ['a lone continuation byte', [0x80]],
    ['a truncated sequence', [0x41, 0xe0, 0xa4]],
    ['an overlong form', [0xc0, 0xaf]],
    ['a UTF-16 byte-order mark', [0xff, 0xfe, 0x64, 0x00]],
    ['Latin-1 text', [0x63, 0x61, 0x66, 0xe9]],
  ])('refuses %s', (_label, values) => {
    expect(decodeImportText(new Uint8Array(values), decodeUtf8Strict)).toEqual({
      ok: false,
      error: { kind: 'not_utf8' },
    });
  });

  it('refuses a NUL character anywhere', () => {
    expect(
      decodeImportText(
        bytes(csv('2025-01-01,debit,1,X,upi,a\u0000b')),
        decodeUtf8Strict,
      ),
    ).toEqual({ ok: false, error: { kind: 'nul' } });
  });
});

describe('readImportFile: the header and records', () => {
  it('reads CRLF and LF files alike', () => {
    const row = '2025-01-02,debit,45.50,Food – daily,upi,Tea';
    expect(read(`${HEADER}\r\n${row}\r\n`)).toEqual(read(`${HEADER}\n${row}`));
  });

  it.each([
    ['an empty file', ''],
    [
      'a wrong column order',
      'type,date,amount_rupees,category,payment_mode,note\n',
    ],
    ['upper case', 'Date,Type,Amount_Rupees,Category,Payment_Mode,Note\n'],
    [
      'spaces after commas',
      'date, type, amount_rupees, category, payment_mode, note\n',
    ],
    ['an extra column', `${HEADER},extra\n`],
    ['a missing column', 'date,type,amount_rupees,category,payment_mode\n'],
    ['a header after an empty line', `\n${HEADER}\n`],
    [
      'a quoted, padded header field',
      `" date",type,amount_rupees,category,payment_mode,note\n`,
    ],
    ['another CSV', 'Date,Description,Amount\n2025-01-01,x,1\n'],
  ])('refuses %s as not a template', (_label, text) => {
    expect(fileError(text)).toEqual({ kind: 'not_template' });
  });

  it('accepts a quoted but exact header', () => {
    const header = EXPORT_HEADER_QUOTED;
    expect(fileError(`${header}\n2025-01-01,debit,1,X,upi,\n`)).toBeNull();
  });

  it('refuses a header with no rows, or only blank rows', () => {
    expect(fileError(`${HEADER}\n`)).toEqual({ kind: 'no_rows' });
    expect(fileError(`${HEADER}\n\n,,,,,\n , , ,\t, , \n`)).toEqual({
      kind: 'no_rows',
    });
  });

  it('skips and counts empty lines and six-field blank records', () => {
    const file = read(
      `${HEADER}\n\n2025-01-01,debit,1,X,upi,\n,,,,,\n\r\n  ,\t,,,, \n`,
    );
    expect(file.rows).toHaveLength(1);
    expect(file.blankRecords).toBe(4);
    expect(file.recordCount).toBe(1);
  });

  it('never skips other records with empty fields', () => {
    const file = read(csv(',,,,', ',,,,,,', '   ', ',,,,,x'));
    expect(file.rows).toHaveLength(0);
    expect(file.recordCount).toBe(4);
    expect(file.errors.slice(0, 3)).toEqual([
      { line: 2, column: null, reason: 'column_count' },
      { line: 3, column: null, reason: 'column_count' },
      { line: 4, column: null, reason: 'column_count' },
    ]);
    expect(
      file.errors.filter((e) => e.line === 5).map((e) => e.column),
    ).toEqual(['date', 'type', 'amount_rupees', 'category', 'payment_mode']);
  });

  it('gives syntax errors with their line', () => {
    expect(fileError(csv('2025-01-01,debit,1,X,upi,"open'))).toEqual({
      kind: 'syntax',
      error: 'unterminated_quote',
      line: 2,
    });
    expect(fileError(csv('2025-01-01,debit,1,X,upi,say "hi"'))).toEqual({
      kind: 'syntax',
      error: 'quote_in_field',
      line: 2,
    });
  });

  it('reads multiline notes and gives later rows their physical line', () => {
    const file = read(
      csv(
        '2025-01-03,debit,1200,Groceries,cash,"Weekly vegetables\nand fruit"',
        '2025-01-04,debit,bad,Groceries,cash,',
      ),
    );
    expect(file.rows[0].note).toBe('Weekly vegetables\nand fruit');
    expect(file.errors).toEqual([
      { line: 4, column: 'amount_rupees', reason: 'amount_invalid' },
    ]);
  });

  describe('the row limit, enforced while parsing', () => {
    const row = '2025-01-01,debit,1,X,upi,';
    const many = (n: number, extra = '') =>
      `${HEADER}\n${`${row}\n`.repeat(n)}${extra}`;

    it(`accepts ${MAX_IMPORT_ROWS} rows`, () => {
      expect(read(many(MAX_IMPORT_ROWS)).rows).toHaveLength(MAX_IMPORT_ROWS);
    });

    it('refuses one more', () => {
      expect(fileError(many(MAX_IMPORT_ROWS + 1))).toEqual({
        kind: 'too_many_rows',
      });
    });

    it('counts blank records and malformed rows towards it', () => {
      expect(fileError(many(MAX_IMPORT_ROWS, ',,,,,\n'))).toEqual({
        kind: 'too_many_rows',
      });
      expect(fileError(many(MAX_IMPORT_ROWS, 'x\n'))).toEqual({
        kind: 'too_many_rows',
      });
    });

    it('stops before reading the rest of an oversized file', () => {
      // A syntax error after the limit is never reached.
      expect(fileError(many(MAX_IMPORT_ROWS + 1, '"open'))).toEqual({
        kind: 'too_many_rows',
      });
    });

    it('does not count empty lines', () => {
      expect(read(many(MAX_IMPORT_ROWS, '\n'.repeat(50))).blankRecords).toBe(
        50,
      );
    });

    it('keeps at most 6 fields of a very wide row', () => {
      const wide = `${HEADER}\n${','.repeat(100_000)}\n`;
      const file = read(wide);
      expect(file.errors).toEqual([
        { line: 2, column: null, reason: 'column_count' },
      ]);
    });
  });
});

const EXPORT_HEADER_QUOTED =
  '"date","type","amount_rupees","category","payment_mode","note"';

describe('readImportFile: fields', () => {
  const one = (fields: string, decodeGuard = false) =>
    read(csv(fields), decodeGuard);
  const reasons = (fields: string) =>
    one(fields).errors.map((error) => error.reason);

  it('reads a valid row with trimmed values', () => {
    expect(
      one(' 2025-01-02 , DEBIT , 45.50 ,  Food – daily  , Upi ,  Tea  ').rows,
    ).toEqual([
      {
        line: 2,
        date: date(2025, 1, 2),
        type: 'debit',
        amountPaise: 4550,
        category: 'Food – daily',
        paymentMode: 'upi',
        note: 'Tea',
      },
    ]);
  });

  it.each([
    ['75', 7500],
    ['75.5', 7550],
    ['75.36', 7536],
    ['0.01', 1],
    ['0010.10', 1010],
    ['10000000.00', MAX_TRANSACTION_PAISE],
  ])('amount %j is %i paise exactly', (text, paise) => {
    expect(one(`2025-01-02,debit,${text},X,upi,`).rows[0].amountPaise).toBe(
      paise,
    );
  });

  it.each<[string, RowErrorReason]>([
    ['', 'amount_empty'],
    ['"1,500.00"', 'amount_comma'],
    ['"75,36"', 'amount_comma'],
    ['₹75', 'amount_invalid'],
    ['-5', 'amount_invalid'],
    ['+5', 'amount_invalid'],
    ['1e3', 'amount_invalid'],
    ['.5', 'amount_invalid'],
    ['5.', 'amount_invalid'],
    ['7 5', 'amount_invalid'],
    ['75.365', 'amount_decimals'],
    ['0', 'amount_zero'],
    ['0.00', 'amount_zero'],
    ['10000000.01', 'amount_too_large'],
    ['99999999999999999999', 'amount_too_large'],
  ])('amount %j: %s', (text, reason) => {
    expect(reasons(`2025-01-02,debit,${text},X,upi,`)).toEqual([reason]);
  });

  it.each<[string, RowErrorReason]>([
    ['', 'date_format'],
    ['24/12/2025', 'date_format'],
    ['2025-1-2', 'date_format'],
    ['2025-01-02T10:00', 'date_format'],
    ['２０２５-01-02', 'date_format'],
    ['2025-02-29', 'date_invalid'],
    ['2025-13-01', 'date_invalid'],
    ['2025-04-31', 'date_invalid'],
    ['2025-00-10', 'date_invalid'],
  ])('date %j: %s', (text, reason) => {
    expect(reasons(`${text},debit,1,X,upi,`)).toEqual([reason]);
  });

  it('accepts 29 February in a leap year', () => {
    expect(one('2024-02-29,debit,1,X,upi,').rows[0].date).toEqual(
      date(2024, 2, 29),
    );
  });

  it.each<[string, string, RowErrorReason[]]>([
    ['', 'upi', ['type_missing']],
    ['refund', 'upi', ['type_invalid']],
    ['crédit', 'upi', ['type_invalid']],
    ['debit', '', ['mode_missing']],
    ['debit', 'gpay', ['mode_invalid']],
    ['debit', 'UPİ', ['mode_invalid']],
  ])('type %j and mode %j', (type, mode, expected) => {
    expect(reasons(`2025-01-02,${type},1,X,${mode},`)).toEqual(expected);
  });

  it('accepts every payment mode and type in any ASCII case', () => {
    for (const mode of ['UPI', 'Cash', 'card', 'BANK', 'oTher']) {
      const row = one(`2025-01-02,Credit,1,X,${mode},`).rows[0];
      expect(row.paymentMode).toBe(mode.toLowerCase());
      expect(row.type).toBe('credit');
    }
  });

  it('applies the category length rule in code points after trimming', () => {
    const thirty = 'ಕ'.repeat(29) + '😀';
    expect(one(`2025-01-02,debit,1,  ${thirty}  ,upi,`).rows[0].category).toBe(
      thirty,
    );
    expect(reasons(`2025-01-02,debit,1,${thirty}x,upi,`)).toEqual([
      'category_too_long',
    ]);
    expect(reasons('2025-01-02,debit,1,   ,upi,')).toEqual([
      'category_missing',
    ]);
  });

  it('applies the note rule: 200 code points after trimming, empty is null', () => {
    const note = '😀'.repeat(200);
    expect(one(`2025-01-02,debit,1,X,upi, ${note} `).rows[0].note).toBe(note);
    expect(reasons(`2025-01-02,debit,1,X,upi,${note}a`)).toEqual([
      'note_too_long',
    ]);
    expect(one('2025-01-02,debit,1,X,upi,   ').rows[0].note).toBeNull();
  });

  it('reports every error of a row, in column order', () => {
    expect(one('2025-02-30,loan,abc,,cheque,').errors).toEqual([
      { line: 2, column: 'date', reason: 'date_invalid' },
      { line: 2, column: 'type', reason: 'type_invalid' },
      { line: 2, column: 'amount_rupees', reason: 'amount_invalid' },
      { line: 2, column: 'category', reason: 'category_missing' },
      { line: 2, column: 'payment_mode', reason: 'mode_invalid' },
    ]);
  });

  describe('protective apostrophes', () => {
    const row = `2025-01-02,debit,1,${guardFormula('=Cat')},upi,${guardFormula('-5 off')}`;

    it('keeps the literal text by default', () => {
      const parsed = one(row).rows[0];
      expect(parsed.category).toBe("'=Cat");
      expect(parsed.note).toBe("'-5 off");
    });

    it('decodes Tracker’s guard when asked, in category and note only', () => {
      const parsed = one(row, true).rows[0];
      expect(parsed.category).toBe('=Cat');
      expect(parsed.note).toBe('-5 off');
      // Other apostrophes stay.
      expect(
        one("2025-01-02,debit,1,'Cat,upi,'note", true).rows[0],
      ).toMatchObject({ category: "'Cat", note: "'note" });
      // Other fields are not decoded.
      expect(
        one("'2025-01-02,debit,1,X,upi,", true).errors.map((e) => e.reason),
      ).toEqual(['date_format']);
    });

    it('a decoded apostrophe a user typed is lost (documented)', () => {
      expect(
        one("2025-01-02,debit,1,X,upi,'=typed by hand", true).rows[0].note,
      ).toBe('=typed by hand');
    });
  });
});

describe('importTimestamp', () => {
  it('is local noon plus the offset, on the same local date', () => {
    for (const day of [
      date(2025, 1, 1),
      date(2024, 2, 29),
      date(2025, 12, 31),
    ]) {
      const base = importTimestamp(day, 0) as number;
      expect(base).toBe(
        new Date(day.year, day.month - 1, day.day, 12).getTime(),
      );
      expect(importTimestamp(day, 9_999)).toBe(base + 9_999);
      expect(localDateOf(importTimestamp(day, 9_999) as number)).toEqual(day);
    }
  });

  it('refuses invalid dates and offsets', () => {
    expect(importTimestamp(date(2025, 2, 29), 0)).toBeNull();
    expect(importTimestamp(date(2025, 1, 1), -1)).toBeNull();
    expect(importTimestamp(date(2025, 1, 1), 0.5)).toBeNull();
  });

  it('stays on the date across every day of a year with clock changes', () => {
    for (let day = 0; day < 366; day += 1) {
      const target = localDateOf(new Date(2026, 0, 1 + day, 12).getTime());
      const value = importTimestamp(target, MAX_IMPORT_ROWS - 1);
      expect(value === null ? null : localDateOf(value)).toEqual(target);
    }
  });

  inZone('Pacific/Apia')(
    'Pacific/Apia: the skipped 30 Dec 2011 is not a date',
    () => {
      expect(read(csv('2011-12-30,debit,1,X,upi,')).errors).toEqual([
        { line: 2, column: 'date', reason: 'date_invalid' },
      ]);
      expect(importTimestamp(date(2011, 12, 31), 0)).not.toBeNull();
    },
  );

  inZone('America/Sao_Paulo')(
    'America/Sao_Paulo 2018: the date with a skipped midnight keeps noon',
    () => {
      const value = importTimestamp(date(2018, 11, 4), 0) as number;
      expect(localDateOf(value)).toEqual(date(2018, 11, 4));
      expect(new Date(value).getHours()).toBe(12);
    },
  );
});

describe('resolveCategory', () => {
  const credit = category('Bonus', 'credit');
  const both = category('bonus', 'both');
  const archived = category('Old', 'debit', { isArchived: true });

  it('uses the row’s own type before both, ignoring ASCII case', () => {
    expect(resolveCategory([both, credit], 'BONUS', 'credit')).toEqual({
      kind: 'existing',
      category: credit,
    });
    expect(resolveCategory([both, credit], ' bonus ', 'debit')).toEqual({
      kind: 'existing',
      category: both,
    });
  });

  it('matches archived categories', () => {
    expect(resolveCategory([archived], 'old', 'debit')).toEqual({
      kind: 'existing',
      category: archived,
    });
  });

  it('folds ASCII letters only, like the database index', () => {
    const accented = category('Café', 'debit');
    expect(resolveCategory([accented], 'CAFÉ', 'debit')).toEqual({
      kind: 'new',
    });
    expect(resolveCategory([accented], 'café', 'debit').kind).toBe('existing');
  });

  it('is incompatible when the name exists only with the other type', () => {
    expect(resolveCategory([credit], 'Bonus', 'debit')).toEqual({
      kind: 'incompatible',
    });
    expect(resolveCategory([archived], 'Old', 'credit')).toEqual({
      kind: 'incompatible',
    });
  });

  it('is new for an unknown name', () => {
    expect(resolveCategory([credit, both], 'Bonus 2', 'credit')).toEqual({
      kind: 'new',
    });
  });
});

describe('planImport', () => {
  it('builds the transactions in file order with noon timestamps', () => {
    const result = plan(
      csv(
        '2025-01-02,debit,45.50,food – DAILY,upi,Tea',
        '2025-01-01,credit,25000,Salary,bank,',
        '2025-01-02,debit,10,Food – daily,cash,Bus',
      ),
    );
    expect(canImport(result)).toBe(true);
    expect(result.transactions).toEqual([
      {
        line: 2,
        type: 'debit',
        amountPaise: 4550,
        category: { kind: 'existing', id: FOOD.id },
        occurredAt: new Date(2025, 0, 2, 12).getTime(),
        paymentMode: 'upi',
        note: 'Tea',
      },
      {
        line: 3,
        type: 'credit',
        amountPaise: 2_500_000,
        category: { kind: 'existing', id: SALARY.id },
        occurredAt: new Date(2025, 0, 1, 12).getTime(),
        paymentMode: 'bank',
        note: null,
      },
      {
        line: 4,
        type: 'debit',
        amountPaise: 1000,
        category: { kind: 'existing', id: FOOD.id },
        occurredAt: new Date(2025, 0, 2, 12).getTime() + 1,
        paymentMode: 'cash',
        note: 'Bus',
      },
    ]);
    expect(result.firstDate).toEqual(date(2025, 1, 1));
    expect(result.lastDate).toEqual(date(2025, 1, 2));
    expect(result.newCategories).toEqual([]);
  });

  it('adds checked integer totals; credits minus debits is net', () => {
    const result = plan(
      csv(
        '2025-01-01,credit,0.10,Salary,upi,',
        '2025-01-01,credit,0.20,Salary,upi,',
        '2025-01-01,debit,0.30,Food – daily,upi,',
        '2025-01-01,debit,0.05,Food – daily,upi,',
      ),
    );
    expect(result.totals).toEqual({
      count: 4,
      creditCount: 2,
      debitCount: 2,
      creditsPaise: 30,
      debitsPaise: 35,
      netPaise: -5,
    });
  });

  it('handles the largest file of the largest amounts exactly', () => {
    const rows = Array.from(
      { length: MAX_IMPORT_ROWS },
      () => '2025-01-01,credit,10000000,Salary,upi,',
    );
    const result = plan(csv(...rows));
    expect(result.totals.creditsPaise).toBe(
      MAX_IMPORT_ROWS * MAX_TRANSACTION_PAISE,
    );
    expect(Number.isSafeInteger(result.totals.creditsPaise)).toBe(true);
    expect(result.transactions.at(-1)?.occurredAt).toBe(
      new Date(2025, 0, 1, 12).getTime() + MAX_IMPORT_ROWS - 1,
    );
  });

  it('checks dates against now: tomorrow yes, the day after no, 1970-01-01 no', () => {
    const result = plan(
      csv(
        '2026-12-25,debit,1,Food – daily,upi,',
        '2026-12-26,debit,1,Food – daily,upi,',
        '1970-01-01,debit,1,Food – daily,upi,',
        '1970-01-02,debit,1,Food – daily,upi,',
      ),
    );
    expect(result.errors).toEqual([
      { line: 3, column: 'date', reason: 'date_too_late' },
      { line: 4, column: 'date', reason: 'date_too_early' },
    ]);
    expect(result.transactions.map((row) => row.line)).toEqual([2, 5]);
    expect(canImport(result)).toBe(false);
    // The same file a day later: the 26th is now allowed.
    const later = plan(
      csv('2026-12-26,debit,1,Food – daily,upi,'),
      CATEGORIES,
      [],
      NOW + 24 * 3_600_000,
    );
    expect(later.errors).toEqual([]);
  });

  describe('categories', () => {
    it('creates unknown names as the row’s type, in order of first appearance', () => {
      const result = plan(
        csv(
          '2025-01-01,debit,1,Books,upi,',
          '2025-01-01,credit,1,Prize,upi,',
          '2025-01-01,debit,1,books,upi,',
          '2025-01-01,credit,1,Books,upi,',
        ),
      );
      expect(result.newCategories).toEqual([
        {
          name: 'Books',
          type: 'debit',
          color: categoryColors[0],
          icon: NEW_CATEGORY_ICON,
        },
        {
          name: 'Prize',
          type: 'credit',
          color: categoryColors[1],
          icon: NEW_CATEGORY_ICON,
        },
        {
          name: 'Books',
          type: 'credit',
          color: categoryColors[2],
          icon: NEW_CATEGORY_ICON,
        },
      ]);
      expect(result.transactions.map((row) => row.category)).toEqual([
        { kind: 'new', index: 0 },
        { kind: 'new', index: 1 },
        { kind: 'new', index: 0 },
        { kind: 'new', index: 2 },
      ]);
    });

    it('rotates through the palette', () => {
      const rows = Array.from(
        { length: categoryColors.length + 2 },
        (_value, index) => `2025-01-01,debit,1,New ${index},upi,`,
      );
      const colours = plan(csv(...rows)).newCategories.map((c) => c.color);
      expect(colours).toEqual([
        ...categoryColors,
        categoryColors[0],
        categoryColors[1],
      ]);
    });

    it('uses both-type and archived categories, and lists archived ones', () => {
      const archived = category('Old rent', 'debit', { isArchived: true });
      const result = plan(
        csv(
          '2025-01-01,credit,1,gifts,upi,',
          '2025-01-01,debit,1,Gifts,upi,',
          '2025-01-01,debit,1,OLD RENT,upi,',
          '2025-01-01,debit,1,Old rent,upi,',
        ),
        [...CATEGORIES, archived],
      );
      expect(result.transactions.map((row) => row.category)).toEqual([
        { kind: 'existing', id: GIFTS.id },
        { kind: 'existing', id: GIFTS.id },
        { kind: 'existing', id: archived.id },
        { kind: 'existing', id: archived.id },
      ]);
      expect(result.archivedCategories).toEqual([
        { id: archived.id, name: 'Old rent', type: 'debit' },
      ]);
      expect(result.newCategories).toEqual([]);
    });

    it('treats a name that exists only with the other type as an error', () => {
      const result = plan(
        csv(
          // An exported refund: a credit in a debit-only category.
          '2025-01-02,credit,20,Food – daily,upi,Refund of tea',
          '2025-01-02,debit,20,salary,upi,',
        ),
      );
      expect(result.errors).toEqual([
        { line: 2, column: 'category', reason: 'category_debit_only' },
        { line: 3, column: 'category', reason: 'category_credit_only' },
      ]);
      expect(result.transactions).toEqual([]);
      expect(result.newCategories).toEqual([]);
    });

    it('imports a credit in a both-type category as ordinary income', () => {
      const result = plan(csv('2025-01-02,credit,20,Gifts,upi,'));
      expect(result.totals.creditsPaise).toBe(2000);
      expect(result.transactions[0].type).toBe('credit');
    });

    it('matches existing categories the same way whatever the row order', () => {
      const rows = [
        '2025-01-01,debit,1,gifts,upi,',
        '2025-01-01,credit,1,GIFTS,upi,',
        '2025-01-01,debit,1,food – daily,upi,',
        '2025-01-01,credit,1,salary,upi,',
      ];
      const forward = plan(csv(...rows));
      const backward = plan(csv(...[...rows].reverse()));
      const uses = (result: typeof forward) =>
        result.transactions
          .map((row) => `${row.type}:${JSON.stringify(row.category)}`)
          .sort();
      expect(uses(backward)).toEqual(uses(forward));
    });

    it('does not create a category for a row with errors', () => {
      const result = plan(csv('2026-12-31,debit,1,Unknown,upi,'));
      expect(result.newCategories).toEqual([]);
    });
  });

  describe('duplicates', () => {
    const existing = (
      overrides: Partial<ExistingTransaction> = {},
    ): ExistingTransaction => ({
      type: 'debit',
      amountPaise: 4550,
      categoryId: FOOD.id,
      occurredAt: new Date(2025, 0, 2, 19, 45).getTime(),
      paymentMode: 'upi',
      note: 'Tea',
      ...overrides,
    });
    const row = '2025-01-02,debit,45.50,Food – daily,upi,Tea';

    it('counts one-for-one matches with live transactions and keeps every row', () => {
      const result = plan(csv(row, row, row), CATEGORIES, [
        existing(),
        existing(),
      ]);
      expect(result.possibleDuplicates).toBe(2);
      expect(result.repeatedInFile).toBe(2);
      expect(result.transactions).toHaveLength(3);
      expect(canImport(result)).toBe(true);
    });

    it('compares the local date, type, amount, category, mode and note', () => {
      const others = [
        existing({ occurredAt: new Date(2025, 0, 3, 12).getTime() }),
        existing({ amountPaise: 4551 }),
        existing({ categoryId: GIFTS.id }),
        existing({ paymentMode: 'cash' }),
        existing({ note: 'tea' }),
      ];
      expect(plan(csv(row), CATEGORIES, others).possibleDuplicates).toBe(0);
    });

    it('treats an empty note and no note alike', () => {
      const result = plan(
        csv('2025-01-02,debit,45.50,Food – daily,upi,   '),
        CATEGORIES,
        [existing({ note: null })],
      );
      expect(result.possibleDuplicates).toBe(1);
    });

    it('never counts rows in new categories as duplicates', () => {
      const result = plan(
        csv('2025-01-02,debit,45.50,New,upi,Tea'),
        CATEGORIES,
        [existing()],
      );
      expect(result.possibleDuplicates).toBe(0);
    });
  });

  describe('the fingerprint', () => {
    const text = csv(
      '2025-01-02,debit,45.50,Food – daily,upi,Tea',
      '2025-01-02,credit,10,Prize,upi,',
    );

    it('is the same for the same file and data', () => {
      expect(plan(text).fingerprint).toBe(plan(text).fingerprint);
    });

    it('ignores the clock and unrelated categories', () => {
      expect(
        plan(
          text,
          [...CATEGORIES, category('Unrelated', 'debit')],
          [],
          NOW + 3_600_000,
        ).fingerprint,
      ).toBe(plan(text).fingerprint);
    });

    it('changes when a match, an archived flag or the duplicates change', () => {
      const base = plan(text).fingerprint;
      const prize = category('Prize', 'credit');
      expect(plan(text, [...CATEGORIES, prize]).fingerprint).not.toBe(base);
      expect(
        plan(text, [SALARY, { ...FOOD, isArchived: true }, GIFTS]).fingerprint,
      ).not.toBe(base);
      expect(
        plan(text, CATEGORIES, [
          {
            type: 'debit',
            amountPaise: 4550,
            categoryId: FOOD.id,
            occurredAt: new Date(2025, 0, 2, 8).getTime(),
            paymentMode: 'upi',
            note: 'Tea',
          },
        ]).fingerprint,
      ).not.toBe(base);
      expect(plan(text, [SALARY, GIFTS]).fingerprint).not.toBe(base);
    });
  });

  it('sorts all errors by line, then column', () => {
    const result = plan(
      csv('2026-12-31,credit,1,Food – daily,upi,', 'bad,debit,1,X,upi,'),
    );
    expect(result.errors).toEqual([
      { line: 2, column: 'date', reason: 'date_too_late' },
      { line: 2, column: 'category', reason: 'category_debit_only' },
      { line: 3, column: 'date', reason: 'date_format' },
    ]);
  });
});

describe('export → import', () => {
  it('gives back the exported fields, apart from the documented limits', () => {
    const rows: ExportRow[] = [
      {
        date: date(2025, 1, 2),
        type: 'debit',
        amountPaise: 4550,
        categoryName: 'Food – daily',
        paymentMode: 'upi',
        note: 'Tea, "biscuits"\nಕನ್ನಡ',
      },
      {
        date: date(2025, 1, 3),
        type: 'credit',
        amountPaise: 1,
        categoryName: 'Gifts',
        paymentMode: 'other',
        note: '=SUM(A1:A3)',
      },
      {
        date: date(2025, 1, 4),
        type: 'debit',
        amountPaise: MAX_TRANSACTION_PAISE,
        categoryName: '@home',
        paymentMode: 'card',
        note: '',
      },
    ];
    const text = buildCsv(rows);
    const decoded = read(text, true).rows;
    expect(
      decoded.map((row) => ({
        date: row.date,
        type: row.type,
        amountPaise: row.amountPaise,
        categoryName: row.category,
        paymentMode: row.paymentMode,
        note: row.note ?? '',
      })),
    ).toEqual(rows);
    // Without decoding, the guard apostrophes stay as literal text.
    const literal = read(text).rows;
    expect(literal[1].note).toBe("'=SUM(A1:A3)");
    expect(literal[2].category).toBe("'@home");
  });
});

describe('messages and limits', () => {
  const reasons: RowErrorReason[] = [
    'column_count',
    'date_format',
    'date_invalid',
    'date_too_late',
    'date_too_early',
    'type_missing',
    'type_invalid',
    'amount_empty',
    'amount_invalid',
    'amount_comma',
    'amount_decimals',
    'amount_zero',
    'amount_too_large',
    'category_missing',
    'category_too_long',
    'category_debit_only',
    'category_credit_only',
    'mode_missing',
    'mode_invalid',
    'note_too_long',
  ];

  it('has a distinct message for every row error', () => {
    const messages = reasons.map(rowErrorMessage);
    expect(new Set(messages).size).toBe(reasons.length);
    expect(rowErrorMessage('amount_too_large')).toContain('₹1,00,00,000');
  });

  it('has a message for every file error', () => {
    const errors: FileError[] = [
      { kind: 'not_utf8' },
      { kind: 'nul' },
      { kind: 'syntax', error: 'bare_cr', line: 7 },
      { kind: 'too_many_rows' },
      { kind: 'not_template' },
      { kind: 'no_rows' },
    ];
    const messages = errors.map(fileErrorMessage);
    expect(new Set(messages).size).toBe(errors.length);
    expect(fileErrorMessage(errors[2])).toContain('Line 7');
    expect(fileErrorMessage(errors[3])).toContain('10,000');
    expect(fileErrorMessage(errors[4])).toContain(HEADER);
  });

  it('locates errors by line and column', () => {
    expect(
      errorLocation({
        line: 14,
        column: 'amount_rupees',
        reason: 'amount_zero',
      }),
    ).toBe('Line 14, amount_rupees');
    expect(
      errorLocation({ line: 3, column: null, reason: 'column_count' }),
    ).toBe('Line 3');
  });

  it('uses the approved limits', () => {
    expect(MAX_IMPORT_BYTES).toBe(4 * 1024 * 1024);
    expect(MAX_IMPORT_ROWS).toBe(10_000);
    expect(MAX_SHOWN_ERRORS).toBe(50);
    expect(NEW_CATEGORY_ICON).toBe('pricetag-outline');
  });
});
