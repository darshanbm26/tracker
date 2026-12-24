/// <reference types="jest" />

// T8.1: CSV serialization and the formula guard; T8.3: the strict parser
// and unguardFormula (src/lib/csv.ts). All data is fictional.

import {
  CSV_LINE_END,
  csvField,
  guardFormula,
  needsFormulaGuard,
  parseCsv,
  toCsv,
  unguardFormula,
} from '../src/lib/csv';

describe('csvField (RFC 4180)', () => {
  it.each([
    ['plain', 'plain'],
    ['', ''],
    ['a,b', '"a,b"'],
    ['say "hi"', '"say ""hi"""'],
    ['"', '""""'],
    ['line\nbreak', '"line\nbreak"'],
    ['cr\rhere', '"cr\rhere"'],
    ['crlf\r\nhere', '"crlf\r\nhere"'],
    [' leading', '" leading"'],
    ['trailing ', '"trailing "'],
    ['\tlead tab', '"\tlead tab"'],
    ['inner space', 'inner space'],
    ['ಕನ್ನಡ ಊಟ', 'ಕನ್ನಡ ಊಟ'],
    ['चाय ☕', 'चाय ☕'],
  ])('%j → %j', (value, expected) => {
    expect(csvField(value)).toBe(expected);
  });
});

describe('toCsv', () => {
  it('has no byte-order mark and ends every record, the last too, with CRLF', () => {
    expect(
      toCsv([
        ['a', 'b'],
        ['1', 'x,y'],
      ]),
    ).toBe('a,b\r\n1,"x,y"\r\n');
    expect(CSV_LINE_END).toBe('\r\n');
  });

  it('T8.1-F1: starts with the exact header bytes; Unicode stays UTF-8', () => {
    const text = toCsv([
      ['date', 'type', 'amount_rupees', 'category', 'payment_mode', 'note'],
      ['2026-12-01', 'debit', '1200.50', 'ಊಟ', 'upi', 'ತರಕಾರಿ, "ಹಣ್ಣು"'],
    ]);
    const bytes = new TextEncoder().encode(text);
    expect([...bytes.subarray(0, 5)]).toEqual([0x64, 0x61, 0x74, 0x65, 0x2c]);
    expect(text.charCodeAt(0)).not.toBe(0xfeff);
    expect(new TextDecoder('utf-8', { fatal: true }).decode(bytes)).toBe(
      'date,type,amount_rupees,category,payment_mode,note\r\n' +
        '2026-12-01,debit,1200.50,ಊಟ,upi,"ತರಕಾರಿ, ""ಹಣ್ಣು"""\r\n',
    );
    // ಊ (U+0C8A) is three UTF-8 bytes.
    expect([...new TextEncoder().encode('ಊ')]).toEqual([0xe0, 0xb2, 0x8a]);
  });

  it('keeps line breaks inside a quoted field intact', () => {
    expect(toCsv([['one\ntwo', 'z']])).toBe('"one\ntwo",z\r\n');
  });

  it('a header alone is one record', () => {
    expect(toCsv([['h']])).toBe('h\r\n');
  });
});

describe('the formula guard', () => {
  const triggers: [string, string][] = [
    ['equals', '=SUM(A1:A2)'],
    ['plus', '+91 phone'],
    ['hyphen-minus', '-5 discount'],
    ['at sign', '@SUM(A1)'],
    ['tab', '\tcmd'],
    ['carriage return', '\rcmd'],
    ['line feed', '\ncmd'],
    ['NUL', '\u0000x'],
    ['unit separator', '\u001Fx'],
    ['DEL', '\u007Fx'],
    ['C1 control', '\u0085x'],
    ['full-width equals', '\uFF1D1+1'],
    ['full-width plus', '\uFF0B1'],
    ['full-width hyphen-minus', '\uFF0D1'],
    ['full-width at', '\uFF20x'],
    ['small equals', '\uFE661'],
    ['small plus', '\uFE621'],
    ['small hyphen-minus', '\uFE631'],
    ['small at', '\uFE6Bx'],
    ['minus sign', '\u22121'],
    ['line separator', '\u2028x'],
    ['paragraph separator', '\u2029x'],
  ];

  it.each(triggers)('guards a leading %s', (_name, text) => {
    expect(needsFormulaGuard(text)).toBe(true);
    expect(guardFormula(text)).toBe(`'${text}`);
  });

  it.each([
    ['spaces', '   =1+1'],
    ['no-break space', '\u00A0=1'],
    ['ideographic space', '\u3000=1'],
    ['thin space', '\u2009+1'],
    ['zero-width space', '\u200B=1'],
    ['zero-width joiner', '\u200D-1'],
    ['left-to-right mark', '\u200E@x'],
    ['bidi override', '\u202E=1'],
    ['bidi isolate', '\u2066=1'],
    ['word joiner', '\u2060=1'],
    ['soft hyphen', '\u00AD=1'],
    ['Arabic letter mark', '\u061C=1'],
    ['BOM', '\uFEFF=1'],
    ['an apostrophe', "'=1"],
    ['two apostrophes', "''+1"],
    ['mixed', " \u200B' =1"],
  ])('looks past %s', (_name, text) => {
    expect(guardFormula(text)).toBe(`'${text}`);
  });

  it.each([
    'Groceries',
    'Rent & bills',
    'a=b',
    'x - y',
    'email me@example.invalid',
    "it's fine",
    "'quoted",
    '1+1',
    '(=1)',
    'ಊಟ',
    '',
    '   ',
    '\u200B',
  ])('leaves %j unchanged', (text) => {
    expect(needsFormulaGuard(text)).toBe(false);
    expect(guardFormula(text)).toBe(text);
  });

  it('adds exactly one apostrophe, in front of everything', () => {
    expect(guardFormula('  =1')).toBe("'  =1");
    expect(guardFormula("'=1")).toBe("''=1");
  });

  it('the T8.3 convention: guarded fields are recognisable and reversible', () => {
    for (const original of ['=1', "'=1", "''@x", ' -2', '\u200B+3', 'safe']) {
      const guarded = guardFormula(original);
      const wasGuarded =
        guarded.startsWith("'") && needsFormulaGuard(guarded.slice(1));
      expect(wasGuarded).toBe(guarded !== original);
      expect(wasGuarded ? guarded.slice(1) : guarded).toBe(original);
    }
  });

  it('guarded text is then quoted as usual', () => {
    expect(csvField(guardFormula('=HYPERLINK("x")'))).toBe(
      '"\'=HYPERLINK(""x"")"',
    );
    expect(csvField(guardFormula('\nnext'))).toBe('"\'\nnext"');
  });
});

describe('unguardFormula (T8.3)', () => {
  const samples = [
    '=1',
    "'=1",
    "''@x",
    ' -2',
    '\u200B+3',
    '\uFF1Dfull',
    '\tTab',
    'safe',
    "'plain apostrophe",
    "'",
    '',
    'ಕನ್ನಡ',
  ];

  it.each(samples)('undoes guardFormula exactly for %j', (text) => {
    expect(unguardFormula(guardFormula(text))).toBe(text);
  });

  it('removes one apostrophe only before guarded text', () => {
    expect(unguardFormula("'=SUM(A1)")).toBe('=SUM(A1)');
    expect(unguardFormula("''=x")).toBe("'=x");
    expect(unguardFormula("'  -5 off")).toBe('  -5 off');
    expect(unguardFormula("'plain")).toBe("'plain");
    expect(unguardFormula("'")).toBe("'");
    expect(unguardFormula('=x')).toBe('=x');
  });
});

describe('parseCsv (T8.3)', () => {
  const limits = { maxRecords: 100, maxFields: 6 };
  const parse = (text: string) => parseCsv(text, limits);
  const fields = (text: string) => {
    const result = parse(text);
    if (!result.ok) throw new Error(result.error);
    return result.records.map((record) => record.fields);
  };

  it('reads CRLF and LF records, with or without a final line end', () => {
    expect(fields('a,b\r\nc,d\r\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(fields('a,b\nc,d')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('keeps empty fields, including a trailing one', () => {
    expect(fields('a,,b,\n,\n')).toEqual([
      ['a', '', 'b', ''],
      ['', ''],
    ]);
  });

  it('reads quoted commas, doubled quotes and multiline fields exactly', () => {
    expect(
      fields('"x,y","say ""hi""","line 1\nline 2","crlf\r\nkept",""\n'),
    ).toEqual([['x,y', 'say "hi"', 'line 1\nline 2', 'crlf\r\nkept', '']]);
  });

  it('never trims and keeps Unicode text', () => {
    expect(fields(' a , ಕನ್ನಡ ಊಟ ,चाय ☕,\u00A0')).toEqual([
      [' a ', ' ಕನ್ನಡ ಊಟ ', 'चाय ☕', '\u00A0'],
    ]);
  });

  it('round-trips toCsv output', () => {
    const records = [
      ['date', 'note'],
      ['2025-01-02', 'Tea, "biscuits"\nand more'],
      ['2025-01-03', "'=guarded"],
      ['2025-01-04', ' spaced '],
      ['2025-01-05', ''],
    ];
    expect(fields(toCsv(records))).toEqual(records);
  });

  it('gives the physical starting line of each record', () => {
    const result = parse('h\n"a\nb"\n\nc\r\n"d\r\ne\nf"\ng');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.records.map((record) => record.line)).toEqual([
      1, 2, 5, 6, 9,
    ]);
    expect(result.emptyLines).toBe(1);
  });

  it('skips and counts empty lines only', () => {
    const result = parse('\n\r\na\n\n\n');
    expect(result.ok && result.records.map((r) => r.fields)).toEqual([['a']]);
    expect(result.ok && result.emptyLines).toBe(4);
    // A line of spaces is a record, not an empty line.
    expect(fields('  \n')).toEqual([['  ']]);
  });

  it.each([
    ['a"b,c', 'quote_in_field', 1],
    ['ok\nab"', 'quote_in_field', 2],
    ['"a"b', 'text_after_quote', 1],
    ['"a" ,b', 'text_after_quote', 1],
    ['x\n"a\nb"c', 'text_after_quote', 3],
    ['ok\n"never ends', 'unterminated_quote', 2],
    ['"', 'unterminated_quote', 1],
    ['a\rb', 'bare_cr', 1],
    ['a\r', 'bare_cr', 1],
    ['"a"\r', 'bare_cr', 1],
    ['\r', 'bare_cr', 1],
  ])('rejects %j: %s on line %i', (text, error, line) => {
    expect(parse(text)).toEqual({ ok: false, error, line });
  });

  it('keeps at most maxFields fields but counts them all', () => {
    const result = parseCsv('a,b,c,d,e,f,g,h\n', {
      maxRecords: 5,
      maxFields: 3,
    });
    expect(result.ok && result.records[0]).toEqual({
      line: 1,
      fields: ['a', 'b', 'c'],
      fieldCount: 8,
    });
  });

  it('stops at the record after maxRecords; empty lines are not records', () => {
    const tight = { maxRecords: 2, maxFields: 6 };
    expect(parseCsv('a\n\n\nb\n\n', tight).ok).toBe(true);
    expect(parseCsv('a\nb\nc', tight)).toEqual({
      ok: false,
      error: 'too_many_records',
      line: 3,
    });
    // Records that look blank count too.
    expect(parseCsv(',,\n,,\n,,', tight)).toEqual({
      ok: false,
      error: 'too_many_records',
      line: 3,
    });
  });
});
