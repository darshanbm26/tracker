// Money (docs/ARCHITECTURE.md, Section 8.1). Amounts are integer paise and
// are never handled as floating-point rupees: parsing works on the digits of
// the input text, formatting on the digits of the integer, and sums are
// checked integer additions.

// The largest amount of one transaction: 1,000,000,000 paise (₹1 crore).
// Section 7.2 gives two different figures; the owner approved the paise
// figure. It applies to individual transactions only, not to lending
// entries, budgets, totals or balances.
export const MAX_TRANSACTION_PAISE = 1_000_000_000;

export type ParseAmountError =
  | 'empty'
  | 'invalid_format'
  | 'too_many_decimals'
  | 'not_positive'
  | 'too_large';

export type ParseAmountResult =
  { ok: true; paise: number } | { ok: false; error: ParseAmountError };

export type ParseAmountOptions = {
  // Largest accepted amount, in paise: a positive safe integer. Defaults to
  // Number.MAX_SAFE_INTEGER, the general technical bound. Transaction
  // callers must pass MAX_TRANSACTION_PAISE.
  maxPaise?: number;
};

// Rupees, optionally followed by a point and one or two paise digits.
const AMOUNT = /^(\d+)(?:\.(\d{1,2}))?$/;
const TOO_MANY_DECIMALS = /^\d+\.\d{3,}$/;

// Parses user input such as "75.36" into paise (7536). Surrounding
// whitespace is ignored and leading zeros are allowed. Signs, letters,
// exponents, commas, currency symbols, inner spaces, ".5", "5." and zero
// are rejected. The whole amount is compared with the maximum as a digit
// string before it is converted, so no unsafe number is ever produced.
export function parseRupeesToPaise(
  input: string,
  options: ParseAmountOptions = {},
): ParseAmountResult {
  const maxPaise = options.maxPaise ?? Number.MAX_SAFE_INTEGER;
  if (!Number.isSafeInteger(maxPaise) || maxPaise < 1) {
    throw new RangeError('maxPaise must be a positive safe integer');
  }

  const text = input.trim();
  if (text === '') {
    return { ok: false, error: 'empty' };
  }
  const match = AMOUNT.exec(text);
  if (match === null) {
    return {
      ok: false,
      error: TOO_MANY_DECIMALS.test(text)
        ? 'too_many_decimals'
        : 'invalid_format',
    };
  }

  const rupees = match[1];
  const fraction = (match[2] ?? '').padEnd(2, '0');
  const digits = (rupees + fraction).replace(/^0+/, '');
  if (digits === '') {
    return { ok: false, error: 'not_positive' };
  }
  if (isGreaterThan(digits, String(maxPaise))) {
    return { ok: false, error: 'too_large' };
  }
  return { ok: true, paise: Number(digits) };
}

// Compares two non-negative integers written as digits without leading
// zeros.
function isGreaterThan(a: string, b: string): boolean {
  return a.length !== b.length ? a.length > b.length : a > b;
}

// Formats paise as rupees with Indian digit grouping: 7536 → "₹75.36",
// 1050000 → "₹10,500", 7530 → "₹75.30". A zero fraction is hidden. Zero and
// negative values (totals, balances) are supported: −65000 → "−₹650", with
// a Unicode minus sign (U+2212).
export function formatPaise(paise: number): string {
  if (!Number.isSafeInteger(paise)) {
    throw new RangeError('paise must be a safe integer');
  }
  const sign = paise < 0 ? '\u2212' : '';
  const digits = String(Math.abs(paise)).padStart(3, '0');
  const rupees = digits.slice(0, -2);
  const fraction = digits.slice(-2);
  return `${sign}₹${groupIndian(rupees)}${fraction === '00' ? '' : `.${fraction}`}`;
}

// "1234567" → "12,34,567": the last three digits, then groups of two.
function groupIndian(digits: string): string {
  if (digits.length <= 3) {
    return digits;
  }
  let head = digits.slice(0, -3);
  const groups = [digits.slice(-3)];
  while (head.length > 2) {
    groups.unshift(head.slice(-2));
    head = head.slice(0, -2);
  }
  groups.unshift(head);
  return groups.join(',');
}

// Adds signed paise values. Every value and every running total must be a
// safe integer; otherwise a RangeError is thrown instead of a rounded result.
export function sumPaise(values: readonly number[]): number {
  let total = 0;
  for (const value of values) {
    if (!Number.isSafeInteger(value)) {
      throw new RangeError('paise must be a safe integer');
    }
    total += value;
    if (!Number.isSafeInteger(total)) {
      throw new RangeError('paise total is too large');
    }
  }
  return total;
}

// Formats paise as a plain machine-readable decimal for export files
// (Section 11, `amount_rupees`): always two decimals, no currency symbol,
// no digit grouping and an ASCII minus sign: 7536 → "75.36",
// 1050000 → "10500.00", 1 → "0.01", −50 → "-0.50". Built from the digits of
// the integer, never through floating point. formatPaise stays the
// display format.
export function formatPaiseDecimal(paise: number): string {
  if (!Number.isSafeInteger(paise)) {
    throw new RangeError('paise must be a safe integer');
  }
  const sign = paise < 0 ? '-' : '';
  const digits = String(Math.abs(paise)).padStart(3, '0');
  return `${sign}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}
