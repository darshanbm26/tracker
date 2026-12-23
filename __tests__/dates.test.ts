/// <reference types="jest" />

import {
  addDays,
  checkTransactionDate,
  compareLocalDates,
  EARLIEST_DATE,
  formatLocalDate,
  fromPickerDate,
  isValidLocalDate,
  latestAllowedDate,
  localDateOf,
  occurredAtFor,
  toPickerDate,
  type LocalDate,
} from '../src/lib/dates';

// Local wall-clock time in the zone the tests run in (TZ=...).
const at = (
  y: number,
  m: number,
  d: number,
  h = 10,
  min = 15,
  s = 30,
  ms = 250,
) => new Date(y, m - 1, d, h, min, s, ms).getTime();
const date = (year: number, month: number, day: number): LocalDate => ({
  year,
  month,
  day,
});

// Zone-specific tests run only in the named zone (ICU may report an alias);
// in other zones Jest reports them as skipped.
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const inZone = (...names: string[]) => (names.includes(zone) ? it : it.skip);

describe('isValidLocalDate', () => {
  it('accepts real dates, including 29 February in leap years', () => {
    expect(isValidLocalDate(date(2026, 12, 23))).toBe(true);
    expect(isValidLocalDate(date(2024, 2, 29))).toBe(true);
    expect(isValidLocalDate(date(2000, 2, 29))).toBe(true);
    expect(isValidLocalDate(date(2026, 1, 31))).toBe(true);
  });

  it('rejects dates that do not exist', () => {
    expect(isValidLocalDate(date(2026, 2, 29))).toBe(false);
    expect(isValidLocalDate(date(1900, 2, 29))).toBe(false);
    expect(isValidLocalDate(date(2026, 4, 31))).toBe(false);
    expect(isValidLocalDate(date(2026, 0, 10))).toBe(false);
    expect(isValidLocalDate(date(2026, 13, 10))).toBe(false);
    expect(isValidLocalDate(date(2026, 1, 0))).toBe(false);
    expect(isValidLocalDate(date(2026, 1, 32))).toBe(false);
  });

  it('rejects non-integer parts and dates outside the Date range', () => {
    expect(isValidLocalDate(date(2026, 1.5, 1))).toBe(false);
    expect(isValidLocalDate(date(2026, 1, NaN))).toBe(false);
    expect(isValidLocalDate(date(Infinity, 1, 1))).toBe(false);
    expect(isValidLocalDate(date(300000, 1, 1))).toBe(false);
  });
});

describe('localDateOf', () => {
  it('gives the local date of a timestamp', () => {
    expect(localDateOf(at(2026, 12, 23, 0, 0, 0, 0))).toEqual(
      date(2026, 12, 23),
    );
    expect(localDateOf(at(2026, 12, 23, 23, 59, 59, 999))).toEqual(
      date(2026, 12, 23),
    );
  });

  it('rejects invalid timestamps', () => {
    expect(() => localDateOf(NaN)).toThrow(RangeError);
    expect(() => localDateOf(Infinity)).toThrow(RangeError);
    expect(() => localDateOf(1.5)).toThrow(RangeError);
    expect(() => localDateOf(8.64e15 + 1)).toThrow(RangeError);
  });
});

describe('addDays and compareLocalDates', () => {
  it('crosses month and year boundaries', () => {
    expect(addDays(date(2026, 1, 31), 1)).toEqual(date(2026, 2, 1));
    expect(addDays(date(2026, 12, 31), 1)).toEqual(date(2027, 1, 1));
    expect(addDays(date(2027, 1, 1), -1)).toEqual(date(2026, 12, 31));
    expect(addDays(date(2026, 12, 23), 0)).toEqual(date(2026, 12, 23));
  });

  it('handles leap years', () => {
    expect(addDays(date(2024, 2, 28), 1)).toEqual(date(2024, 2, 29));
    expect(addDays(date(2026, 2, 28), 1)).toEqual(date(2026, 3, 1));
    expect(addDays(date(2024, 3, 1), -1)).toEqual(date(2024, 2, 29));
    expect(addDays(date(2024, 2, 29), 365)).toEqual(date(2025, 2, 28));
  });

  it('counts calendar days across daylight-saving changes in any zone', () => {
    // Changes in the US (8 Mar, 1 Nov 2026) and the EU (29 Mar, 25 Oct 2026).
    expect(addDays(date(2026, 3, 7), 2)).toEqual(date(2026, 3, 9));
    expect(addDays(date(2026, 3, 28), 2)).toEqual(date(2026, 3, 30));
    expect(addDays(date(2026, 10, 31), 2)).toEqual(date(2026, 11, 2));
    expect(addDays(date(2026, 10, 26), -2)).toEqual(date(2026, 10, 24));
  });

  it('rejects an invalid date or day count', () => {
    expect(() => addDays(date(2026, 2, 30), 1)).toThrow(RangeError);
    expect(() => addDays(date(2026, 2, 1), 1.5)).toThrow(RangeError);
    expect(() => addDays(date(2026, 2, 1), 1e12)).toThrow(RangeError);
  });

  it('orders dates', () => {
    expect(compareLocalDates(date(2026, 12, 23), date(2026, 12, 23))).toBe(0);
    expect(
      compareLocalDates(date(2026, 12, 22), date(2026, 12, 23)),
    ).toBeLessThan(0);
    expect(
      compareLocalDates(date(2027, 1, 1), date(2026, 12, 31)),
    ).toBeGreaterThan(0);
    expect(
      compareLocalDates(date(2026, 2, 1), date(2026, 1, 31)),
    ).toBeGreaterThan(0);
  });
});

describe('checkTransactionDate: not more than one calendar day ahead (D3)', () => {
  const now = at(2026, 12, 23);

  it('allows today, yesterday, tomorrow and historical dates', () => {
    expect(checkTransactionDate(date(2026, 12, 23), now)).toBeNull();
    expect(checkTransactionDate(date(2026, 12, 22), now)).toBeNull();
    expect(checkTransactionDate(date(2026, 12, 24), now)).toBeNull();
    expect(checkTransactionDate(date(2020, 5, 10), now)).toBeNull();
    expect(checkTransactionDate(EARLIEST_DATE, now)).toBeNull();
  });

  it('rejects the day after tomorrow and later', () => {
    expect(checkTransactionDate(date(2026, 12, 25), now)).toBe('too_late');
    expect(checkTransactionDate(date(2027, 12, 23), now)).toBe('too_late');
  });

  it('uses calendar days, not 24 hours, at either end of the day', () => {
    const lateNight = at(2026, 12, 31, 23, 59, 59, 999);
    expect(checkTransactionDate(date(2027, 1, 1), lateNight)).toBeNull();
    expect(checkTransactionDate(date(2027, 1, 2), lateNight)).toBe('too_late');
    const justAfterMidnight = at(2027, 1, 1, 0, 0, 0, 0);
    expect(
      checkTransactionDate(date(2027, 1, 2), justAfterMidnight),
    ).toBeNull();
    expect(checkTransactionDate(date(2027, 1, 3), justAfterMidnight)).toBe(
      'too_late',
    );
  });

  it('allows tomorrow across a leap day', () => {
    expect(checkTransactionDate(date(2028, 2, 29), at(2028, 2, 28))).toBeNull();
    expect(checkTransactionDate(date(2028, 3, 1), at(2028, 2, 28))).toBe(
      'too_late',
    );
  });

  it('rejects invalid and too early dates', () => {
    expect(checkTransactionDate(date(2026, 2, 29), now)).toBe('invalid');
    expect(checkTransactionDate(date(2026, 1, 1.5), now)).toBe('invalid');
    expect(checkTransactionDate(date(1970, 1, 1), now)).toBe('too_early');
    expect(checkTransactionDate(date(1969, 12, 31), now)).toBe('too_early');
  });

  it('gives tomorrow as the latest allowed date', () => {
    expect(latestAllowedDate(now)).toEqual(date(2026, 12, 24));
    expect(latestAllowedDate(at(2026, 12, 31))).toEqual(date(2027, 1, 1));
  });
});

describe('occurredAtFor: the chosen date at the current time of day (D4)', () => {
  const now = at(2026, 12, 23, 14, 5, 9, 321);

  it('is the current instant for today', () => {
    expect(occurredAtFor(date(2026, 12, 23), now)).toBe(now);
  });

  it('keeps the time of day for other dates', () => {
    expect(occurredAtFor(date(2026, 12, 22), now)).toBe(
      at(2026, 12, 22, 14, 5, 9, 321),
    );
    expect(occurredAtFor(date(2026, 12, 24), now)).toBe(
      at(2026, 12, 24, 14, 5, 9, 321),
    );
    expect(occurredAtFor(date(2024, 2, 29), now)).toBe(
      at(2024, 2, 29, 14, 5, 9, 321),
    );
    expect(localDateOf(occurredAtFor(date(2019, 7, 1), now))).toEqual(
      date(2019, 7, 1),
    );
  });

  it('rejects an invalid date or clock', () => {
    expect(() => occurredAtFor(date(2026, 2, 29), now)).toThrow(RangeError);
    expect(() => occurredAtFor(date(2026, 12, 22), NaN)).toThrow(RangeError);
    expect(() => occurredAtFor(date(2026, 12, 22), 1.5)).toThrow(RangeError);
  });

  inZone('Asia/Kolkata', 'Asia/Calcutta')(
    'Asia/Kolkata: a time before the epoch is rejected',
    () => {
      // 1 Jan 1970 01:00 IST is before 1970-01-01T00:00Z.
      expect(() =>
        occurredAtFor(date(1970, 1, 1), at(2026, 12, 23, 1)),
      ).toThrow(RangeError);
      expect(occurredAtFor(EARLIEST_DATE, at(2026, 12, 23, 1))).toBeGreaterThan(
        0,
      );
    },
  );

  inZone('America/New_York')(
    'America/New_York: a skipped time moves forward on the same date',
    () => {
      // 8 Mar 2026: 02:00 → 03:00.
      const result = occurredAtFor(
        date(2026, 3, 8),
        at(2026, 3, 10, 2, 30, 0, 0),
      );
      expect(localDateOf(result)).toEqual(date(2026, 3, 8));
      expect(new Date(result).getHours()).toBe(3);
      // 1 Nov 2026: 01:30 happens twice; the result is on that date.
      const repeated = occurredAtFor(
        date(2026, 11, 1),
        at(2026, 11, 3, 1, 30, 0, 0),
      );
      expect(localDateOf(repeated)).toEqual(date(2026, 11, 1));
      expect(new Date(repeated).getHours()).toBe(1);
    },
  );

  inZone('America/Sao_Paulo')(
    'America/Sao_Paulo 2018: skipped midnight stays on the chosen date',
    () => {
      const result = occurredAtFor(
        date(2018, 11, 4),
        at(2018, 11, 6, 0, 30, 0, 0),
      );
      expect(localDateOf(result)).toEqual(date(2018, 11, 4));
      expect(
        checkTransactionDate(date(2018, 11, 4), at(2018, 11, 6)),
      ).toBeNull();
    },
  );

  inZone('America/Nuuk', 'America/Godthab')(
    'America/Nuuk 2024: a gap that crosses midnight falls back to noon',
    () => {
      // 30 Mar 2024 23:00 → 31 Mar 00:00, so 23:30 does not exist on 30 Mar.
      const result = occurredAtFor(
        date(2024, 3, 30),
        at(2024, 4, 2, 23, 30, 0, 0),
      );
      expect(result).toBe(new Date(2024, 2, 30, 12).getTime());
      expect(localDateOf(result)).toEqual(date(2024, 3, 30));
    },
  );

  inZone('Pacific/Apia')('Pacific/Apia: 30 Dec 2011 never happened', () => {
    expect(isValidLocalDate(date(2011, 12, 30))).toBe(false);
    expect(checkTransactionDate(date(2011, 12, 30), at(2026, 1, 1))).toBe(
      'invalid',
    );
    expect(addDays(date(2011, 12, 29), 1)).toEqual(date(2011, 12, 31));
  });
});

describe('date picker values and labels', () => {
  it('round-trips through the picker at local noon', () => {
    const value = toPickerDate(date(2024, 2, 29));
    expect(value.getHours()).toBe(12);
    expect(fromPickerDate(value)).toEqual(date(2024, 2, 29));
    expect(fromPickerDate(new Date(2026, 11, 23, 23, 59))).toEqual(
      date(2026, 12, 23),
    );
    expect(() => toPickerDate(date(2026, 2, 30))).toThrow(RangeError);
    expect(() => fromPickerDate(new Date(NaN))).toThrow(RangeError);
  });

  it('labels dates relative to today', () => {
    const now = at(2026, 12, 23);
    expect(formatLocalDate(date(2026, 12, 23), now)).toBe('Today');
    expect(formatLocalDate(date(2026, 12, 22), now)).toBe('Yesterday');
    expect(formatLocalDate(date(2026, 12, 24), now)).toBe('Tomorrow');
    expect(formatLocalDate(date(2026, 12, 21), now)).toBe('Mon, 21 Dec 2026');
    expect(formatLocalDate(date(2024, 2, 29), now)).toBe('Thu, 29 Feb 2024');
    expect(formatLocalDate(date(2027, 1, 1), at(2026, 12, 31))).toBe(
      'Tomorrow',
    );
    expect(() => formatLocalDate(date(2026, 2, 30), now)).toThrow(RangeError);
  });
});
