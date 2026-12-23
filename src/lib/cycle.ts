// Salary cycles (docs/ARCHITECTURE.md, Section 8.2). All boundaries are
// local calendar dates built with the Date constructor, so months have their
// real lengths and days may be 23 or 25 hours long across a DST change.
//
// A cycle starts on day `d` of a month, or on the month's last day when it
// is shorter, at the first instant of that local day (00:00, or the first
// existing time when a DST change skips midnight). It runs up to, but not
// including, the next cycle start.
//
// History: each rule applies from its `effectiveFrom`. Rule i contributes
// the starts of its own day that fall from its own `effectiveFrom` up to and
// including the next rule's `effectiveFrom`. So the cycle that contains a
// change keeps its old start and runs to the first new-rule start at or after
// the change; completed cycles are never altered. The first rule's first
// cycle begins at its `effectiveFrom` (0 for the seeded rule), and earlier
// timestamps are unsupported.

export type CycleRule = {
  id: string;
  startDay: number;
  effectiveFrom: number;
  createdAt: number;
};

// Epoch milliseconds, half-open: [start, end).
export type Cycle = { start: number; end: number };

// The Date range limit (ECMAScript): ±8.64e15 ms.
const MAX_TIMESTAMP = 8_640_000_000_000_000;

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
] as const;

function isTimestamp(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    Math.abs(value) <= MAX_TIMESTAMP
  );
}

function requireTimestamp(value: unknown, field: string): number {
  if (!isTimestamp(value)) {
    throw new RangeError(`${field} must be a valid timestamp`);
  }
  return value;
}

// The first instant of local day `day` of month `month` (may overflow into
// the next or previous year, as the Date constructor allows).
function localDay(year: number, month: number, day: number): number {
  const time = new Date(year, month, day).getTime();
  if (Number.isNaN(time)) {
    throw new RangeError('date is out of range');
  }
  return time;
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

// The cycle start for start day `startDay` in the given month.
function monthStart(year: number, month: number, startDay: number): number {
  return localDay(year, month, Math.min(startDay, daysInMonth(year, month)));
}

// The latest start of `startDay` at or before `time`.
function latestStartAtOrBefore(startDay: number, time: number): number {
  const date = new Date(time);
  const year = date.getFullYear();
  const month = date.getMonth();
  const start = monthStart(year, month, startDay);
  return start <= time ? start : monthStart(year, month - 1, startDay);
}

// The earliest start of `startDay` after `time` (or at it, if `inclusive`).
function earliestStartAfter(
  startDay: number,
  time: number,
  inclusive: boolean,
): number {
  const date = new Date(time);
  const year = date.getFullYear();
  const month = date.getMonth();
  const start = monthStart(year, month, startDay);
  return start > time || (inclusive && start === time)
    ? start
    : monthStart(year, month + 1, startDay);
}

function compare<T extends number | string>(a: T, b: T): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareRules(a: CycleRule, b: CycleRule): number {
  return (
    compare(a.effectiveFrom, b.effectiveFrom) ||
    compare(a.createdAt, b.createdAt) ||
    compare(a.id, b.id)
  );
}

// Validates the history and returns the rules in effect, sorted by
// `effectiveFrom`. When rules share an `effectiveFrom`, the newest
// `createdAt` wins and the larger `id` breaks a tie; the id ordering is only
// deterministic, it does not show which row was really created last. The
// caller's array is not changed.
function effectiveRules(rules: readonly CycleRule[]): CycleRule[] {
  if (rules.length === 0) {
    throw new RangeError('cycle history is empty');
  }
  for (const rule of rules) {
    if (typeof rule.id !== 'string' || rule.id === '') {
      throw new RangeError('cycle rule id is required');
    }
    if (
      !Number.isInteger(rule.startDay) ||
      rule.startDay < 1 ||
      rule.startDay > 31
    ) {
      throw new RangeError('cycle start day must be 1–31');
    }
    if (requireTimestamp(rule.effectiveFrom, 'effectiveFrom') < 0) {
      throw new RangeError('effectiveFrom must not be negative');
    }
    requireTimestamp(rule.createdAt, 'createdAt');
  }
  const sorted = [...rules].sort(compareRules);
  return sorted.filter(
    (rule, index) =>
      index === sorted.length - 1 ||
      sorted[index + 1].effectiveFrom !== rule.effectiveFrom,
  );
}

// The latest cycle boundary at or before `time`, where `time` lies within
// rule `index`'s range (up to and including the next rule's effectiveFrom).
function boundaryAtOrBefore(
  rules: readonly CycleRule[],
  index: number,
  time: number,
): number {
  const rule = rules[index];
  const start = latestStartAtOrBefore(rule.startDay, time);
  if (start >= rule.effectiveFrom) {
    return start;
  }
  return index === 0
    ? rule.effectiveFrom
    : boundaryAtOrBefore(rules, index - 1, rule.effectiveFrom);
}

// The earliest cycle boundary after `time` (or at it, if `inclusive`), where
// `time` lies within rule `index`'s range.
function boundaryAfter(
  rules: readonly CycleRule[],
  index: number,
  time: number,
  inclusive: boolean,
): number {
  const start = earliestStartAfter(rules[index].startDay, time, inclusive);
  const next = rules[index + 1];
  if (next === undefined || start <= next.effectiveFrom) {
    return start;
  }
  return boundaryAfter(rules, index + 1, next.effectiveFrom, true);
}

// The first instant of the local day that contains `timestamp`: the value
// for a new rule's `effectiveFrom`.
export function startOfLocalDay(timestamp: number): number {
  const date = new Date(requireTimestamp(timestamp, 'timestamp'));
  return localDay(date.getFullYear(), date.getMonth(), date.getDate());
}

// The cycle that contains `timestamp` under the given rule history
// (`cycle_settings` rows). Throws RangeError for an empty or invalid
// history, an invalid timestamp, or a timestamp before the first rule.
// The previous cycle is getCycle(cycle.start - 1, rules) and the next one
// getCycle(cycle.end, rules).
export function getCycle(
  timestamp: number,
  rules: readonly CycleRule[],
): Cycle {
  const time = requireTimestamp(timestamp, 'timestamp');
  const effective = effectiveRules(rules);
  if (time < effective[0].effectiveFrom) {
    throw new RangeError('timestamp is before the first cycle rule');
  }
  let index = effective.length - 1;
  while (effective[index].effectiveFrom > time) {
    index -= 1;
  }
  return {
    start: boundaryAtOrBefore(effective, index, time),
    end: boundaryAfter(effective, index, time, false),
  };
}

export function isInCycle(timestamp: number, cycle: Cycle): boolean {
  return timestamp >= cycle.start && timestamp < cycle.end;
}

// "10 Nov – 9 Dec": the first and the last included local dates, with fixed
// English month abbreviations and an en dash.
export function formatCycleLabel(cycle: Cycle): string {
  const start = requireTimestamp(cycle.start, 'start');
  const end = requireTimestamp(cycle.end, 'end');
  if (end <= start) {
    throw new RangeError('cycle end must be after its start');
  }
  return `${formatDay(start)} – ${formatDay(end - 1)}`;
}

function formatDay(time: number): string {
  const date = new Date(time);
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}
