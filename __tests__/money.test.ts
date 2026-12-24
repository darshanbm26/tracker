/// <reference types="jest" />

import {
  formatPaise,
  formatPaiseDecimal,
  MAX_TRANSACTION_PAISE,
  parseRupeesToPaise,
  sumPaise,
} from '../src/lib/money';

const MAX_SAFE = Number.MAX_SAFE_INTEGER;

describe('MAX_TRANSACTION_PAISE', () => {
  it('is 1,000,000,000 paise (₹1 crore, owner-approved reading of 7.2)', () => {
    expect(MAX_TRANSACTION_PAISE).toBe(1_000_000_000);
    expect(formatPaise(MAX_TRANSACTION_PAISE)).toBe('₹1,00,00,000');
  });
});

describe('parseRupeesToPaise', () => {
  it.each([
    ['75.36', 7536],
    ['75.3', 7530],
    ['75.30', 7530],
    ['75.05', 7505],
    ['75', 7500],
    ['0.01', 1],
    ['0.5', 50],
    ['1', 100],
    ['007', 700],
    ['00.50', 50],
    [' 75.36 ', 7536],
    ['\t75\n', 7500],
    ['10500', 1050000],
    ['0000000000000000000075.36', 7536],
  ])('parses %j as %d paise', (input, paise) => {
    expect(parseRupeesToPaise(input)).toEqual({ ok: true, paise });
  });

  it.each(['', '   ', '\n\t'])('rejects %j as empty', (input) => {
    expect(parseRupeesToPaise(input)).toEqual({ ok: false, error: 'empty' });
  });

  it.each(['0', '0.0', '0.00', '000', '00.00'])(
    'rejects %j as not positive',
    (input) => {
      expect(parseRupeesToPaise(input)).toEqual({
        ok: false,
        error: 'not_positive',
      });
    },
  );

  it.each(['75.367', '0.001', '1.000', '99999999999999999.999'])(
    'rejects %j as having too many decimals',
    (input) => {
      expect(parseRupeesToPaise(input)).toEqual({
        ok: false,
        error: 'too_many_decimals',
      });
    },
  );

  it.each([
    ['-5', 'negative'],
    ['-0.50', 'negative decimal'],
    ['+5', 'plus sign'],
    ['abc', 'letters'],
    ['12a', 'trailing letter'],
    ['NaN', 'NaN'],
    ['Infinity', 'Infinity'],
    ['1e3', 'exponent'],
    ['0x10', 'hexadecimal'],
    ['1,500', 'comma'],
    ['₹75', 'currency symbol'],
    ['Rs 75', 'currency text'],
    ['7 5', 'inner space'],
    ['75 .36', 'space before point'],
    ['.5', 'missing rupees'],
    ['5.', 'missing paise'],
    ['.', 'point only'],
    ['1.2.3', 'two points'],
    ['1_000', 'underscore'],
    ['７５', 'full-width digits'],
    ['-75.367', 'negative with too many decimals'],
  ])('rejects %j (%s) as invalid format', (input) => {
    expect(parseRupeesToPaise(input)).toEqual({
      ok: false,
      error: 'invalid_format',
    });
  });

  describe('maximum', () => {
    const max = { maxPaise: MAX_TRANSACTION_PAISE };

    it('accepts exactly the transaction maximum', () => {
      expect(parseRupeesToPaise('10000000', max)).toEqual({
        ok: true,
        paise: MAX_TRANSACTION_PAISE,
      });
      expect(parseRupeesToPaise('10000000.00', max)).toEqual({
        ok: true,
        paise: MAX_TRANSACTION_PAISE,
      });
      expect(parseRupeesToPaise('0010000000.0', max)).toEqual({
        ok: true,
        paise: MAX_TRANSACTION_PAISE,
      });
    });

    it('rejects one paise above the transaction maximum', () => {
      expect(parseRupeesToPaise('10000000.01', max)).toEqual({
        ok: false,
        error: 'too_large',
      });
      expect(parseRupeesToPaise('99999999', max)).toEqual({
        ok: false,
        error: 'too_large',
      });
    });

    it('defaults to the safe-integer bound, not the transaction maximum', () => {
      expect(parseRupeesToPaise('10000000.01')).toEqual({
        ok: true,
        paise: MAX_TRANSACTION_PAISE + 1,
      });
      expect(parseRupeesToPaise('90071992547409.91')).toEqual({
        ok: true,
        paise: MAX_SAFE,
      });
      expect(parseRupeesToPaise('90071992547409.92')).toEqual({
        ok: false,
        error: 'too_large',
      });
    });

    it('rejects huge amounts without unsafe conversion', () => {
      for (const input of [
        '9999999999999999',
        '999999999999999999999999999999',
        `1${'0'.repeat(400)}`,
      ]) {
        expect(parseRupeesToPaise(input)).toEqual({
          ok: false,
          error: 'too_large',
        });
      }
    });

    it('accepts a custom positive safe-integer maximum', () => {
      expect(parseRupeesToPaise('1', { maxPaise: 100 })).toEqual({
        ok: true,
        paise: 100,
      });
      expect(parseRupeesToPaise('1.01', { maxPaise: 100 })).toEqual({
        ok: false,
        error: 'too_large',
      });
      expect(parseRupeesToPaise('0.01', { maxPaise: 1 })).toEqual({
        ok: true,
        paise: 1,
      });
    });

    it.each([0, -1, 1.5, Number.NaN, Infinity, MAX_SAFE + 1])(
      'throws for an invalid maxPaise %p',
      (maxPaise) => {
        expect(() => parseRupeesToPaise('1', { maxPaise })).toThrow(RangeError);
      },
    );
  });

  it('checks the format before zero and the maximum', () => {
    expect(parseRupeesToPaise('0.000')).toEqual({
      ok: false,
      error: 'too_many_decimals',
    });
    expect(parseRupeesToPaise('-0')).toEqual({
      ok: false,
      error: 'invalid_format',
    });
  });
});

describe('formatPaise', () => {
  it.each([
    [7536, '₹75.36'],
    [1050000, '₹10,500'],
    [7530, '₹75.30'],
    [7505, '₹75.05'],
    [5, '₹0.05'],
    [50, '₹0.50'],
    [99, '₹0.99'],
    [100, '₹1'],
    [0, '₹0'],
    [-0, '₹0'],
    [99999, '₹999.99'],
    [100000, '₹1,000'],
    [10000000, '₹1,00,000'],
    [12345678, '₹1,23,456.78'],
    [1000000000, '₹1,00,00,000'],
    [123456789012, '₹1,23,45,67,890.12'],
    [MAX_SAFE, '₹9,00,71,99,25,47,409.91'],
    [-65000, '−₹650'],
    [-5, '−₹0.05'],
    [-1050000, '−₹10,500'],
    [-MAX_SAFE, '−₹9,00,71,99,25,47,409.91'],
  ])('formats %d as %j', (paise, text) => {
    expect(formatPaise(paise)).toBe(text);
  });

  it('uses the Unicode minus sign for negatives', () => {
    expect(formatPaise(-100).codePointAt(0)).toBe(0x2212);
  });

  it('groups digits like the en-IN locale for every length', () => {
    // Intl is only an independent check here; formatPaise does not use it.
    const indian = new Intl.NumberFormat('en-IN', { useGrouping: true });
    let rupees = 0n;
    for (let length = 1; length <= 14; length++) {
      rupees = rupees * 10n + BigInt(length % 10);
      const paise = Number(rupees * 100n + 7n);
      expect(formatPaise(paise)).toBe(`₹${indian.format(rupees)}.07`);
    }
  });

  it('round-trips parsed amounts', () => {
    for (const input of ['75.36', '75.3', '10500', '0.01', '10000000']) {
      const parsed = parseRupeesToPaise(input);
      if (!parsed.ok) {
        throw new Error(`could not parse ${input}`);
      }
      const shown = formatPaise(parsed.paise)
        .replace('₹', '')
        .replaceAll(',', '');
      expect(parseRupeesToPaise(shown)).toEqual(parsed);
    }
  });

  it.each([
    1.5,
    0.1,
    Number.NaN,
    Infinity,
    -Infinity,
    MAX_SAFE + 1,
    -MAX_SAFE - 2,
  ])('throws for %p', (paise) => {
    expect(() => formatPaise(paise)).toThrow(RangeError);
  });
});

describe('sumPaise', () => {
  it('adds integers, including negatives', () => {
    expect(sumPaise([])).toBe(0);
    expect(sumPaise([7536])).toBe(7536);
    expect(sumPaise([150000, -45000, -40000])).toBe(65000);
    expect(sumPaise([MAX_SAFE, -1])).toBe(MAX_SAFE - 1);
    expect(sumPaise([MAX_SAFE - 1, 1])).toBe(MAX_SAFE);
    expect(sumPaise([-MAX_SAFE, MAX_SAFE])).toBe(0);
  });

  it('is exact where floating-point decimal maths is not', () => {
    // 0.1 + 0.2 rupees in floating point is 0.30000000000000004.
    expect(sumPaise([10, 20])).toBe(30);
    expect(sumPaise(Array.from({ length: 1000 }, () => 1))).toBe(1000);
  });

  it('throws instead of rounding when a total is unsafe', () => {
    expect(() => sumPaise([MAX_SAFE, 1])).toThrow(RangeError);
    expect(() => sumPaise([-MAX_SAFE, -1])).toThrow(RangeError);
    expect(() => sumPaise([MAX_SAFE, MAX_SAFE])).toThrow(RangeError);
    expect(() => sumPaise([2 ** 52, 2 ** 52])).toThrow(RangeError);
  });

  it.each([1.5, Number.NaN, Infinity, MAX_SAFE + 1])(
    'throws for a non-integer or unsafe value %p',
    (value) => {
      expect(() => sumPaise([1, value])).toThrow(RangeError);
    },
  );
});

describe('formatPaiseDecimal', () => {
  it.each([
    [1, '0.01'],
    [9, '0.09'],
    [10, '0.10'],
    [99, '0.99'],
    [100, '1.00'],
    [7536, '75.36'],
    [7530, '75.30'],
    [1050000, '10500.00'],
    [123456789, '1234567.89'],
    [MAX_TRANSACTION_PAISE, '10000000.00'],
    [0, '0.00'],
    [-1, '-0.01'],
    [-50, '-0.50'],
    [-65000, '-650.00'],
    [MAX_SAFE, '90071992547409.91'],
    [-MAX_SAFE, '-90071992547409.91'],
  ])('formats %p as %p', (paise, text) => {
    expect(formatPaiseDecimal(paise)).toBe(text);
  });

  it('uses an ASCII minus, no symbol and no grouping', () => {
    const text = formatPaiseDecimal(-123456789);
    expect(text).toBe('-1234567.89');
    expect(text).not.toMatch(/[\u2212₹,]/);
  });

  it('round-trips with parseRupeesToPaise for positive amounts', () => {
    for (const paise of [1, 99, 100, 7536, 1050000, MAX_TRANSACTION_PAISE]) {
      const parsed = parseRupeesToPaise(formatPaiseDecimal(paise));
      expect(parsed).toEqual({ ok: true, paise });
    }
  });

  it.each([1.5, Number.NaN, Infinity, MAX_SAFE + 1])(
    'throws for a non-integer or unsafe value %p',
    (value) => {
      expect(() => formatPaiseDecimal(value)).toThrow(RangeError);
    },
  );

  it('leaves formatPaise unchanged', () => {
    expect(formatPaise(1050000)).toBe('₹10,500');
    expect(formatPaise(-65000)).toBe('\u2212₹650');
  });
});
