/// <reference types="jest" />

// T4.2: Home's cycle navigation, limits, titles and the midnight refresh
// time (src/lib/home.ts). Cycle boundaries themselves are covered by
// cycle.test.ts and cycleChange.test.ts.

import {
  formatCycleLabel,
  getCycle,
  planStartDayChange,
  type CycleRule,
} from '../src/lib/cycle';
import {
  cycleLimits,
  cycleTitle,
  nextLocalMidnight,
  selectCycle,
  type CycleSelection,
} from '../src/lib/home';

const at = (year: number, month: number, day: number, hour = 12): number =>
  new Date(year, month - 1, day, hour).getTime();

const SEED: CycleRule[] = [
  { id: 'seed', startDay: 1, effectiveFrom: 0, createdAt: 0 },
];
const NOW = at(2026, 12, 24, 10);

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const inZone = (...names: string[]) => (names.includes(zone) ? it : it.skip);

// The history after a change to `day` at `when`, saved as the repository does.
function changed(rules: CycleRule[], day: number, when: number): CycleRule[] {
  const plan = planStartDayChange(rules, day, when);
  if (plan.kind !== 'change') {
    throw new Error('expected a change');
  }
  return [...rules, { id: `r${day}`, ...plan.rule }];
}

const label = (
  rules: CycleRule[],
  times: number[],
  now: number,
  s: CycleSelection,
) => formatCycleLabel(selectCycle(rules, times, now, s).cycle);

// Walks back with ‹ from the current cycle and returns every label.
function walkBack(rules: CycleRule[], times: number[], now: number): string[] {
  const labels: string[] = [];
  let selection: CycleSelection | null = 'current';
  while (selection !== null) {
    const selected = selectCycle(rules, times, now, selection);
    labels.push(formatCycleLabel(selected.cycle));
    selection = selected.previous;
  }
  return labels;
}

describe('cycleLimits', () => {
  it('no transactions: only the current cycle', () => {
    const limits = cycleLimits(SEED, [], NOW);
    expect(limits.earliest).toEqual(limits.current);
    expect(limits.latest).toEqual(limits.current);
    expect(formatCycleLabel(limits.current)).toBe('1 Dec – 31 Dec');
  });

  it('from the earliest transaction’s cycle to the current one', () => {
    const limits = cycleLimits(SEED, [at(2026, 12, 3), at(2026, 9, 14)], NOW);
    expect(formatCycleLabel(limits.earliest)).toBe('1 Sep – 30 Sep');
    expect(limits.latest).toEqual(limits.current);
  });

  it('future-only transactions: the current cycle is still included', () => {
    const tomorrow = at(2027, 1, 1, 9);
    const limits = cycleLimits(SEED, [tomorrow], at(2026, 12, 31, 20));
    expect(formatCycleLabel(limits.earliest)).toBe('1 Dec – 31 Dec');
    expect(limits.earliest).toEqual(limits.current);
    expect(formatCycleLabel(limits.latest)).toBe('1 Jan – 31 Jan');
  });
});

describe('selectCycle', () => {
  const times = [at(2026, 10, 5), at(2026, 12, 20)];

  it('defaults to the current cycle, with ‹ only', () => {
    const selected = selectCycle(SEED, times, NOW, 'current');
    expect(formatCycleLabel(selected.cycle)).toBe('1 Dec – 31 Dec');
    expect(selected.period).toBe('current');
    expect(selected.next).toBeNull();
    expect(selected.previous).toBe(at(2026, 11, 1, 0));
  });

  it('‹ walks back to the earliest cycle and stops', () => {
    expect(walkBack(SEED, times, NOW)).toEqual([
      '1 Dec – 31 Dec',
      '1 Nov – 30 Nov',
      '1 Oct – 31 Oct',
    ]);
  });

  it('a past cycle: › returns to "current"', () => {
    const november = selectCycle(SEED, times, NOW, at(2026, 11, 1, 0));
    expect(november.period).toBe('past');
    expect(november.next).toBe('current');
    expect(november.previous).toBe(at(2026, 10, 1, 0));
  });

  it('a tomorrow-dated transaction in the next cycle is reachable', () => {
    const now = at(2026, 12, 31, 20);
    const current = selectCycle(SEED, [at(2027, 1, 1, 9)], now, 'current');
    expect(current.next).toBe(at(2027, 1, 1, 0));
    const upcoming = selectCycle(
      SEED,
      [at(2027, 1, 1, 9)],
      now,
      at(2027, 1, 1, 0),
    );
    expect(upcoming.period).toBe('future');
    expect(formatCycleLabel(upcoming.cycle)).toBe('1 Jan – 31 Jan');
    expect(upcoming.next).toBeNull();
    expect(upcoming.previous).toBe('current');
  });

  it('a selection outside the limits is reconciled to the nearest limit', () => {
    // October was selected, then its only transaction was deleted.
    const october = at(2026, 10, 1, 0);
    expect(label(SEED, [at(2026, 11, 9)], NOW, october)).toBe('1 Nov – 30 Nov');
    expect(label(SEED, [], NOW, october)).toBe('1 Dec – 31 Dec');
    // The upcoming cycle was selected, then the tomorrow-dated entry moved.
    expect(label(SEED, [], NOW, at(2027, 1, 1, 0))).toBe('1 Dec – 31 Dec');
  });

  it('"current" follows a new cycle rule; a past selection stays', () => {
    const rules = changed(SEED, 10, NOW);
    expect(label(rules, times, NOW, 'current')).toBe('1 Dec – 9 Jan');
    expect(label(rules, times, NOW, at(2026, 11, 1, 0))).toBe('1 Nov – 30 Nov');
    expect(label(SEED, times, NOW, 'current')).toBe('1 Dec – 31 Dec');
  });

  it('walks through a transition cycle and short months', () => {
    // Day 1 until 15 Jan 2027, then day 31.
    const rules = changed(SEED, 31, at(2027, 1, 15, 9));
    const now = at(2027, 4, 10);
    const all = [at(2026, 12, 5), now];
    expect(walkBack(rules, all, now)).toEqual([
      '31 Mar – 29 Apr',
      '28 Feb – 30 Mar',
      '31 Jan – 27 Feb',
      // The transition cycle: the old start, up to the first day-31 start.
      '1 Jan – 30 Jan',
      '1 Dec – 31 Dec',
    ]);
  });

  it('leap February with day 31', () => {
    const rules: CycleRule[] = [
      { id: 'd31', startDay: 31, effectiveFrom: 0, createdAt: 0 },
    ];
    const now = at(2028, 3, 15);
    expect(walkBack(rules, [at(2028, 1, 20)], now)).toEqual([
      '29 Feb – 30 Mar',
      '31 Jan – 28 Feb',
      '31 Dec – 30 Jan',
    ]);
  });

  it('across the year end with day 25', () => {
    const rules: CycleRule[] = [
      { id: 'd25', startDay: 25, effectiveFrom: 0, createdAt: 0 },
    ];
    const now = at(2027, 1, 10);
    const selected = selectCycle(rules, [at(2026, 12, 20)], now, 'current');
    expect(formatCycleLabel(selected.cycle)).toBe('25 Dec – 24 Jan');
    expect(cycleTitle(selected.cycle, now)).toBe('25 Dec 2026 – 24 Jan 2027');
    expect(walkBack(rules, [at(2026, 12, 20)], now)).toEqual([
      '25 Dec – 24 Jan',
      '25 Nov – 24 Dec',
    ]);
  });

  it('every cycle meets the next without gaps', () => {
    const rules = changed(
      changed(SEED, 10, at(2026, 6, 20)),
      28,
      at(2026, 9, 3),
    );
    const now = at(2027, 3, 1);
    let selection: CycleSelection | null = 'current';
    let later = getCycle(now, rules);
    let steps = 0;
    while (selection !== null) {
      const selected = selectCycle(rules, [at(2026, 1, 1)], now, selection);
      if (steps > 0) {
        expect(selected.cycle.end).toBe(later.start);
      }
      later = selected.cycle;
      selection = selected.previous;
      steps += 1;
    }
    expect(steps).toBeGreaterThan(12);
    expect(formatCycleLabel(later)).toBe('1 Jan – 31 Jan');
  });
});

describe('cycleTitle', () => {
  it('omits the year inside the current year', () => {
    expect(cycleTitle(getCycle(NOW, SEED), NOW)).toBe('1 Dec – 31 Dec');
  });

  it('adds the year for another year', () => {
    expect(cycleTitle(getCycle(at(2025, 11, 5), SEED), NOW)).toBe(
      '1 Nov – 30 Nov 2025',
    );
    expect(cycleTitle(getCycle(at(2027, 1, 5), SEED), NOW)).toBe(
      '1 Jan – 31 Jan 2027',
    );
  });

  it('adds both years across the year end', () => {
    const rules = changed(SEED, 10, NOW);
    expect(cycleTitle(getCycle(NOW, rules), NOW)).toBe(
      '1 Dec 2026 – 9 Jan 2027',
    );
  });
});

describe('nextLocalMidnight', () => {
  it('is the start of the next local day', () => {
    expect(nextLocalMidnight(NOW)).toBe(at(2026, 12, 25, 0));
    expect(nextLocalMidnight(at(2026, 12, 31, 23))).toBe(at(2027, 1, 1, 0));
    expect(nextLocalMidnight(at(2028, 2, 28, 0))).toBe(at(2028, 2, 29, 0));
    expect(nextLocalMidnight(at(2026, 12, 25, 0))).toBe(at(2026, 12, 26, 0));
    expect(nextLocalMidnight(at(2026, 12, 24, 0) - 1)).toBe(
      at(2026, 12, 24, 0),
    );
  });

  inZone('America/New_York')('a 23-hour day (DST starts)', () => {
    const start = at(2026, 3, 8, 0);
    expect(nextLocalMidnight(start) - start).toBe(23 * 3_600_000);
  });

  inZone('America/New_York')('a 25-hour day (DST ends)', () => {
    const start = at(2026, 11, 1, 0);
    expect(nextLocalMidnight(start) - start).toBe(25 * 3_600_000);
  });
});
