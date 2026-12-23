// Local calendar dates for transactions (docs/ARCHITECTURE.md, Sections 8.4
// and 9). Pure functions: no React and no database imports.
//
// The Add form picks a calendar date, not a time. The future limit is a
// calendar-day rule (owner decision T3.1 D3): today and tomorrow are
// allowed, the day after tomorrow is not. A transaction on a chosen date is
// stored at the current local time of day on that date (D4); for today that
// is the current instant. Past and future dates therefore get their time
// automatically, not from the user.

// A local calendar date; `month` is 1–12.
export type LocalDate = { year: number; month: number; day: number };

export type DateError = 'invalid' | 'too_early' | 'too_late';

// The earliest date accepted. Stored timestamps must not be negative, and
// 1 January 1970 starts before the epoch in time zones east of UTC.
export const EARLIEST_DATE: LocalDate = { year: 1970, month: 1, day: 2 };

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Local noon of the date. Noon is never skipped by a daylight-saving
// change, so it always falls on the date itself when the date exists.
function noon(date: LocalDate): Date {
  return new Date(date.year, date.month - 1, date.day, 12);
}

function fromDate(value: Date): LocalDate {
  return {
    year: value.getFullYear(),
    month: value.getMonth() + 1,
    day: value.getDate(),
  };
}

function sameDate(a: LocalDate, b: LocalDate): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

function requireDate(date: LocalDate): void {
  if (!isValidLocalDate(date)) {
    throw new RangeError('invalid date');
  }
}

// True for a calendar date that exists in the local time zone: integer
// parts, a real month and day (29 February only in leap years), and within
// the range JavaScript dates support.
export function isValidLocalDate(date: LocalDate): boolean {
  const { year, month, day } = date;
  if (
    !Number.isSafeInteger(year) ||
    !Number.isSafeInteger(month) ||
    !Number.isSafeInteger(day)
  ) {
    return false;
  }
  const value = noon(date);
  return !Number.isNaN(value.getTime()) && sameDate(fromDate(value), date);
}

// The local date that contains `timestamp` (epoch milliseconds).
export function localDateOf(timestamp: number): LocalDate {
  const value = new Date(timestamp);
  if (!Number.isSafeInteger(timestamp) || Number.isNaN(value.getTime())) {
    throw new RangeError('invalid timestamp');
  }
  return fromDate(value);
}

// The date `days` calendar days after `date` (before, when negative).
export function addDays(date: LocalDate, days: number): LocalDate {
  requireDate(date);
  if (!Number.isSafeInteger(days)) {
    throw new RangeError('days must be an integer');
  }
  const value = new Date(date.year, date.month - 1, date.day + days, 12);
  if (Number.isNaN(value.getTime())) {
    throw new RangeError('date is out of range');
  }
  return fromDate(value);
}

// Negative, zero or positive, as `a` is before, equal to or after `b`.
export function compareLocalDates(a: LocalDate, b: LocalDate): number {
  return a.year - b.year || a.month - b.month || a.day - b.day;
}

// The latest date a transaction may have: tomorrow.
export function latestAllowedDate(now: number): LocalDate {
  return addDays(localDateOf(now), 1);
}

// The stored timestamp for a transaction on `date`, saved at `now`: `now`
// itself for today; otherwise the same local time of day on `date`. If that
// time does not exist on `date` and the clock change would move it to
// another date, local noon is used. Throws RangeError for an invalid date,
// an invalid `now` or a negative result.
export function occurredAtFor(date: LocalDate, now: number): number {
  requireDate(date);
  const current = new Date(now);
  if (!Number.isSafeInteger(now) || Number.isNaN(current.getTime())) {
    throw new RangeError('invalid timestamp');
  }
  if (sameDate(date, fromDate(current))) {
    return now;
  }
  const atTime = new Date(
    date.year,
    date.month - 1,
    date.day,
    current.getHours(),
    current.getMinutes(),
    current.getSeconds(),
    current.getMilliseconds(),
  );
  const result = sameDate(fromDate(atTime), date)
    ? atTime.getTime()
    : noon(date).getTime();
  if (Number.isNaN(result) || result < 0) {
    throw new RangeError('date is out of range');
  }
  return result;
}

// Checks a transaction date against the local calendar at `now`.
export function checkTransactionDate(
  date: LocalDate,
  now: number,
): DateError | null {
  if (!isValidLocalDate(date)) {
    return 'invalid';
  }
  if (compareLocalDates(date, latestAllowedDate(now)) > 0) {
    return 'too_late';
  }
  if (compareLocalDates(date, EARLIEST_DATE) < 0) {
    return 'too_early';
  }
  return null;
}

// A Date for a native date picker: local noon of the date.
export function toPickerDate(date: LocalDate): Date {
  requireDate(date);
  return noon(date);
}

// The local date of a value returned by a native date picker.
export function fromPickerDate(value: Date): LocalDate {
  return localDateOf(value.getTime());
}

// "Today", "Yesterday", "Tomorrow", or a date such as "Mon, 21 Dec 2026",
// with fixed English names.
export function formatLocalDate(date: LocalDate, now: number): string {
  requireDate(date);
  const today = localDateOf(now);
  if (sameDate(date, today)) {
    return 'Today';
  }
  if (sameDate(date, addDays(today, -1))) {
    return 'Yesterday';
  }
  if (sameDate(date, addDays(today, 1))) {
    return 'Tomorrow';
  }
  const weekday = WEEKDAYS[noon(date).getDay()];
  return `${weekday}, ${date.day} ${MONTHS[date.month - 1]} ${date.year}`;
}
