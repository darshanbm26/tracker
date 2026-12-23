/// <reference types="jest" />

import {
  formatCycleLabel,
  getCycle,
  isInCycle,
  startOfLocalDay,
  type Cycle,
  type CycleRule,
} from '../src/lib/cycle';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// Local time, with a 1-based month.
function at(year: number, month: number, day: number, hour = 0): number {
  return new Date(year, month - 1, day, hour).getTime();
}

function rule(
  startDay: number,
  effectiveFrom: number,
  createdAt = effectiveFrom,
  id = `rule-${startDay}-${effectiveFrom}`,
): CycleRule {
  return { id, startDay, effectiveFrom, createdAt };
}

// The seeded first rule: start day 1 from effective_from = 0.
const SEED = rule(1, 0, 0, 'seed');
const only = (startDay: number): CycleRule[] => [rule(startDay, 0, 0, 'only')];
const withChange = (
  from: number,
  to: number,
  changedOn: number,
): CycleRule[] => [
  rule(from, 0, 0, 'old'),
  rule(to, changedOn, changedOn, 'new'),
];

type Day = [number, number, number];
const cycleOf = (start: Day, end: Day): Cycle => ({
  start: at(...start),
  end: at(...end),
});

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
// ICU may report a zone by an older canonical name (Asia/Calcutta).
const inZone = (...names: string[]) => (names.includes(zone) ? it : it.skip);

// Walks every cycle from the one containing `from` until `to`, checking that
// cycles are non-empty, meet without gaps or overlaps, and that navigation in
// both directions agrees.
function walk(rules: readonly CycleRule[], from: number, to: number): Cycle[] {
  const cycles = [getCycle(from, rules)];
  while (cycles[cycles.length - 1].end <= to) {
    const current = cycles[cycles.length - 1];
    const next = getCycle(current.end, rules);
    expect(next.start).toBe(current.end);
    expect(next.end).toBeGreaterThan(next.start);
    expect(getCycle(next.start - 1, rules)).toEqual(current);
    expect(getCycle(next.end - 1, rules)).toEqual(next);
    cycles.push(next);
  }
  return cycles;
}

// Every sampled timestamp lies in exactly one walked cycle, which is the
// cycle getCycle returns for it.
function expectEachTimeInOneCycle(
  rules: readonly CycleRule[],
  cycles: readonly Cycle[],
  from: number,
  to: number,
  step: number,
): void {
  for (let time = from; time < to; time += step) {
    const containing = cycles.filter((cycle) => isInCycle(time, cycle));
    expect(containing).toHaveLength(1);
    expect(getCycle(time, rules)).toEqual(containing[0]);
  }
}

describe('getCycle: one start day (Section 8.2)', () => {
  it.each<[string, number, CycleRule[], Day, Day, string]>([
    [
      'd=10 mid-cycle',
      at(2026, 11, 25),
      only(10),
      [2026, 11, 10],
      [2026, 12, 10],
      '10 Nov – 9 Dec',
    ],
    [
      'd=10 on its start',
      at(2026, 11, 10),
      only(10),
      [2026, 11, 10],
      [2026, 12, 10],
      '10 Nov – 9 Dec',
    ],
    [
      'd=10 before the start day',
      at(2026, 11, 9, 23),
      only(10),
      [2026, 10, 10],
      [2026, 11, 10],
      '10 Oct – 9 Nov',
    ],
    [
      'd=10 across the year end',
      at(2027, 1, 5),
      only(10),
      [2026, 12, 10],
      [2027, 1, 10],
      '10 Dec – 9 Jan',
    ],
    [
      'd=1 in December',
      at(2026, 12, 15),
      only(1),
      [2026, 12, 1],
      [2027, 1, 1],
      '1 Dec – 31 Dec',
    ],
    [
      'd=1 on New Year',
      at(2027, 1, 1),
      only(1),
      [2027, 1, 1],
      [2027, 2, 1],
      '1 Jan – 31 Jan',
    ],
    [
      'd=1 seeded rule today',
      at(2026, 12, 23),
      [SEED],
      [2026, 12, 1],
      [2027, 1, 1],
      '1 Dec – 31 Dec',
    ],
    [
      'd=1 February non-leap',
      at(2027, 2, 15),
      only(1),
      [2027, 2, 1],
      [2027, 3, 1],
      '1 Feb – 28 Feb',
    ],
    [
      'd=1 February leap',
      at(2028, 2, 15),
      only(1),
      [2028, 2, 1],
      [2028, 3, 1],
      '1 Feb – 29 Feb',
    ],
    [
      'd=10 February non-leap',
      at(2027, 2, 15),
      only(10),
      [2027, 2, 10],
      [2027, 3, 10],
      '10 Feb – 9 Mar',
    ],
    [
      'd=10 February leap',
      at(2028, 2, 29),
      only(10),
      [2028, 2, 10],
      [2028, 3, 10],
      '10 Feb – 9 Mar',
    ],
    [
      'd=10 into February',
      at(2027, 2, 5),
      only(10),
      [2027, 1, 10],
      [2027, 2, 10],
      '10 Jan – 9 Feb',
    ],
    [
      'd=31 mid-February non-leap',
      at(2027, 2, 15),
      only(31),
      [2027, 1, 31],
      [2027, 2, 28],
      '31 Jan – 27 Feb',
    ],
    [
      'd=31 on 28 Feb non-leap',
      at(2027, 2, 28),
      only(31),
      [2027, 2, 28],
      [2027, 3, 31],
      '28 Feb – 30 Mar',
    ],
    [
      'd=31 mid-February leap',
      at(2028, 2, 15),
      only(31),
      [2028, 1, 31],
      [2028, 2, 29],
      '31 Jan – 28 Feb',
    ],
    [
      'd=31 on 28 Feb leap',
      at(2028, 2, 28),
      only(31),
      [2028, 1, 31],
      [2028, 2, 29],
      '31 Jan – 28 Feb',
    ],
    [
      'd=31 on 29 Feb leap',
      at(2028, 2, 29),
      only(31),
      [2028, 2, 29],
      [2028, 3, 31],
      '29 Feb – 30 Mar',
    ],
    [
      'd=31 in a 30-day month',
      at(2027, 4, 30),
      only(31),
      [2027, 4, 30],
      [2027, 5, 31],
      '30 Apr – 30 May',
    ],
    [
      'd=31 before 30 April',
      at(2027, 4, 29),
      only(31),
      [2027, 3, 31],
      [2027, 4, 30],
      '31 Mar – 29 Apr',
    ],
    [
      'd=31 on New Year’s Eve',
      at(2026, 12, 31),
      only(31),
      [2026, 12, 31],
      [2027, 1, 31],
      '31 Dec – 30 Jan',
    ],
    [
      'd=31 the day before',
      at(2026, 12, 30),
      only(31),
      [2026, 11, 30],
      [2026, 12, 31],
      '30 Nov – 30 Dec',
    ],
    [
      'd=30 February non-leap',
      at(2027, 2, 28),
      only(30),
      [2027, 2, 28],
      [2027, 3, 30],
      '28 Feb – 29 Mar',
    ],
    [
      'd=30 February leap',
      at(2028, 2, 28),
      only(30),
      [2028, 1, 30],
      [2028, 2, 29],
      '30 Jan – 28 Feb',
    ],
    [
      'd=29 February non-leap',
      at(2027, 2, 28),
      only(29),
      [2027, 2, 28],
      [2027, 3, 29],
      '28 Feb – 28 Mar',
    ],
    [
      'd=29 February leap',
      at(2028, 2, 28),
      only(29),
      [2028, 1, 29],
      [2028, 2, 29],
      '29 Jan – 28 Feb',
    ],
    [
      'd=29 on 29 Feb leap',
      at(2028, 2, 29),
      only(29),
      [2028, 2, 29],
      [2028, 3, 29],
      '29 Feb – 28 Mar',
    ],
  ])('%s', (_name, time, rules, start, end, label) => {
    const cycle = getCycle(time, rules);
    expect(cycle).toEqual(cycleOf(start, end));
    expect(formatCycleLabel(cycle)).toBe(label);
  });

  it('is half-open: the last millisecond is inside, the end is not', () => {
    const cycle = getCycle(at(2026, 11, 25), only(10));
    expect(isInCycle(cycle.start, cycle)).toBe(true);
    expect(isInCycle(cycle.end - 1, cycle)).toBe(true);
    expect(isInCycle(cycle.end, cycle)).toBe(false);
    expect(isInCycle(cycle.start - 1, cycle)).toBe(false);
    expect(getCycle(cycle.end - 1, only(10))).toEqual(cycle);
    expect(getCycle(cycle.end, only(10)).start).toBe(cycle.end);
  });

  it.each([1, 10, 28, 29, 30, 31])(
    'd=%i: consecutive cycles join exactly from 2026 to 2029',
    (startDay) => {
      const rules = only(startDay);
      const cycles = walk(rules, at(2026, 1, 1), at(2029, 1, 1));
      expect(cycles.length).toBeGreaterThanOrEqual(36);
      for (const cycle of cycles) {
        const day = new Date(cycle.start);
        const lastDay = new Date(
          day.getFullYear(),
          day.getMonth() + 1,
          0,
        ).getDate();
        expect(day.getDate()).toBe(Math.min(startDay, lastDay));
        expect(startOfLocalDay(cycle.start)).toBe(cycle.start);
      }
      expectEachTimeInOneCycle(
        rules,
        cycles,
        at(2026, 2, 1),
        at(2028, 12, 1),
        7 * HOUR,
      );
    },
  );
});

describe('getCycle: start-day changes (history)', () => {
  it.each<[string, number, CycleRule[], Day, Day, string]>([
    [
      'd=1 → 10 from 25 Nov, on the change',
      at(2026, 11, 25),
      withChange(1, 10, at(2026, 11, 25)),
      [2026, 11, 1],
      [2026, 12, 10],
      '1 Nov – 9 Dec',
    ],
    [
      'd=1 → 10 from 25 Nov, before the change',
      at(2026, 11, 24, 23),
      withChange(1, 10, at(2026, 11, 25)),
      [2026, 11, 1],
      [2026, 12, 10],
      '1 Nov – 9 Dec',
    ],
    [
      'd=1 → 10 from 25 Nov, the past is unchanged',
      at(2026, 10, 15),
      withChange(1, 10, at(2026, 11, 25)),
      [2026, 10, 1],
      [2026, 11, 1],
      '1 Oct – 31 Oct',
    ],
    [
      'd=1 → 10 from 25 Nov, the next cycle',
      at(2026, 12, 10),
      withChange(1, 10, at(2026, 11, 25)),
      [2026, 12, 10],
      [2027, 1, 10],
      '10 Dec – 9 Jan',
    ],
    [
      'd=20 → 5 from 25 Nov (downward)',
      at(2026, 11, 25),
      withChange(20, 5, at(2026, 11, 25)),
      [2026, 11, 20],
      [2026, 12, 5],
      '20 Nov – 4 Dec',
    ],
    [
      'd=20 → 5 from 25 Nov, the next cycle',
      at(2026, 12, 5),
      withChange(20, 5, at(2026, 11, 25)),
      [2026, 12, 5],
      [2027, 1, 5],
      '5 Dec – 4 Jan',
    ],
    [
      'd=1 → 10 from 5 Nov (short transition)',
      at(2026, 11, 5),
      withChange(1, 10, at(2026, 11, 5)),
      [2026, 11, 1],
      [2026, 11, 10],
      '1 Nov – 9 Nov',
    ],
    [
      'd=1 → 10 from 10 Nov (on a new boundary)',
      at(2026, 11, 10),
      withChange(1, 10, at(2026, 11, 10)),
      [2026, 11, 10],
      [2026, 12, 10],
      '10 Nov – 9 Dec',
    ],
    [
      'd=1 → 10 from 10 Nov, the day before',
      at(2026, 11, 9),
      withChange(1, 10, at(2026, 11, 10)),
      [2026, 11, 1],
      [2026, 11, 10],
      '1 Nov – 9 Nov',
    ],
    [
      'd=1 → 10 from 1 Nov (on an old boundary)',
      at(2026, 11, 1),
      withChange(1, 10, at(2026, 11, 1)),
      [2026, 11, 1],
      [2026, 11, 10],
      '1 Nov – 9 Nov',
    ],
    [
      'd=1 → 10 from 1 Nov, October is unchanged',
      at(2026, 10, 31, 23),
      withChange(1, 10, at(2026, 11, 1)),
      [2026, 10, 1],
      [2026, 11, 1],
      '1 Oct – 31 Oct',
    ],
    [
      'd=31 → 1 from 15 Feb 2028 (leap)',
      at(2028, 2, 15),
      withChange(31, 1, at(2028, 2, 15)),
      [2028, 1, 31],
      [2028, 3, 1],
      '31 Jan – 29 Feb',
    ],
    [
      'd=10 → 25 from 20 Dec, across the year end',
      at(2026, 12, 20),
      withChange(10, 25, at(2026, 12, 20)),
      [2026, 12, 10],
      [2026, 12, 25],
      '10 Dec – 24 Dec',
    ],
    [
      'd=25 → 5 from 28 Dec, across the year end',
      at(2026, 12, 28),
      withChange(25, 5, at(2026, 12, 28)),
      [2026, 12, 25],
      [2027, 1, 5],
      '25 Dec – 4 Jan',
    ],
    [
      'd=10 → 10 again changes nothing',
      at(2026, 11, 25),
      withChange(10, 10, at(2026, 11, 20)),
      [2026, 11, 10],
      [2026, 12, 10],
      '10 Nov – 9 Dec',
    ],
  ])('%s', (_name, time, rules, start, end, label) => {
    const cycle = getCycle(time, rules);
    expect(cycle).toEqual(cycleOf(start, end));
    expect(formatCycleLabel(cycle)).toBe(label);
  });

  it('chained changes before the next boundary: superseded rules add no boundary', () => {
    const rules = [
      SEED,
      rule(20, at(2026, 11, 15), at(2026, 11, 15), 'twenty'),
      rule(25, at(2026, 11, 17), at(2026, 11, 17), 'twenty-five'),
    ];
    for (const time of [
      at(2026, 11, 1),
      at(2026, 11, 16),
      at(2026, 11, 17),
      at(2026, 11, 24, 23),
    ]) {
      expect(getCycle(time, rules)).toEqual(
        cycleOf([2026, 11, 1], [2026, 11, 25]),
      );
    }
    expect(getCycle(at(2026, 11, 25), rules)).toEqual(
      cycleOf([2026, 11, 25], [2026, 12, 25]),
    );
    expect(getCycle(at(2026, 10, 31), rules)).toEqual(
      cycleOf([2026, 10, 1], [2026, 11, 1]),
    );
  });

  it('chained changes: a start reached under an intermediate rule is kept', () => {
    const rules = [
      SEED,
      rule(16, at(2026, 11, 15), at(2026, 11, 15), 'sixteen'),
      rule(25, at(2026, 11, 17), at(2026, 11, 17), 'twenty-five'),
    ];
    expect(getCycle(at(2026, 11, 15), rules)).toEqual(
      cycleOf([2026, 11, 1], [2026, 11, 16]),
    );
    expect(getCycle(at(2026, 11, 16), rules)).toEqual(
      cycleOf([2026, 11, 16], [2026, 11, 25]),
    );
    expect(getCycle(at(2026, 11, 20), rules)).toEqual(
      cycleOf([2026, 11, 16], [2026, 11, 25]),
    );
    expect(getCycle(at(2026, 11, 25), rules)).toEqual(
      cycleOf([2026, 11, 25], [2026, 12, 25]),
    );
  });

  describe('rules with the same effectiveFrom', () => {
    const day = at(2026, 11, 25);
    const older = rule(10, day, 1_000, 'a');
    const newer = rule(20, day, 2_000, 'b');

    it('the newest createdAt wins, whatever the input order', () => {
      const expected = cycleOf([2026, 11, 1], [2026, 12, 20]);
      expect(getCycle(day, [SEED, older, newer])).toEqual(expected);
      expect(getCycle(day, [newer, older, SEED])).toEqual(expected);
      expect(getCycle(day, [older, SEED, newer])).toEqual(expected);
    });

    it('an equal createdAt falls back to the larger id (deterministic only)', () => {
      const tieA = rule(10, day, 1_000, 'a');
      const tieB = rule(20, day, 1_000, 'b');
      const expected = cycleOf([2026, 11, 1], [2026, 12, 20]);
      expect(getCycle(day, [SEED, tieA, tieB])).toEqual(expected);
      expect(getCycle(day, [tieB, SEED, tieA])).toEqual(expected);
    });

    it('a superseded same-day rule never adds a boundary', () => {
      const rules = [SEED, rule(26, day, 1_000, 'a'), rule(5, day, 2_000, 'b')];
      expect(getCycle(at(2026, 11, 26), rules)).toEqual(
        cycleOf([2026, 11, 1], [2026, 12, 5]),
      );
    });
  });

  it('does not change the caller’s array or rules', () => {
    const rules = Object.freeze([
      Object.freeze(rule(10, at(2026, 11, 25), 5, 'late')),
      Object.freeze(SEED),
    ]);
    const before = JSON.stringify(rules);
    getCycle(at(2026, 11, 26), rules);
    expect(JSON.stringify(rules)).toBe(before);
  });

  it.each<[string, CycleRule[]]>([
    ['upward mid-month', withChange(1, 10, at(2026, 11, 25))],
    ['downward mid-month', withChange(20, 5, at(2026, 11, 25))],
    ['on an old boundary', withChange(1, 10, at(2026, 11, 1))],
    ['on a new boundary', withChange(1, 10, at(2026, 11, 10))],
    ['to 31 before February', withChange(10, 31, at(2027, 1, 20))],
    [
      'several changes',
      [
        SEED,
        rule(20, at(2026, 11, 15)),
        rule(25, at(2026, 11, 17)),
        rule(16, at(2027, 2, 3)),
        rule(31, at(2027, 6, 30)),
        rule(1, at(2027, 12, 31)),
      ],
    ],
  ])(
    '%s: every time is in exactly one cycle and navigation agrees',
    (_name, rules) => {
      const from = at(2026, 6, 1);
      const to = at(2028, 6, 1);
      const cycles = walk(rules, from, to);
      expectEachTimeInOneCycle(rules, cycles, from, to, 5 * HOUR);
      // Walking backwards from the end reaches the same cycles.
      const backwards: Cycle[] = [cycles[cycles.length - 1]];
      while (backwards[0].start > cycles[0].start) {
        backwards.unshift(getCycle(backwards[0].start - 1, rules));
      }
      expect(backwards).toEqual(cycles);
    },
  );

  it('changes only current and future cycles', () => {
    const before = only(1);
    const after = withChange(1, 10, at(2026, 11, 25));
    const past = walk(before, at(2025, 1, 1), at(2026, 10, 15));
    for (const cycle of past) {
      expect(getCycle(cycle.start, after)).toEqual(cycle);
    }
  });
});

describe('getCycle: the seeded first rule (effectiveFrom = 0)', () => {
  it('the first cycle begins at effectiveFrom and ends at the next start', () => {
    const local = new Date(0);
    const nextStart = new Date(
      local.getFullYear(),
      local.getMonth() + 1,
      1,
    ).getTime();
    expect(getCycle(0, [SEED])).toEqual({ start: 0, end: nextStart });
    expect(getCycle(nextStart, [SEED]).start).toBe(nextStart);
  });

  it('a later first rule also begins its first cycle at its effectiveFrom', () => {
    const first = rule(10, at(2026, 11, 25));
    expect(getCycle(at(2026, 11, 30), [first])).toEqual({
      start: at(2026, 11, 25),
      end: at(2026, 12, 10),
    });
    expect(() => getCycle(at(2026, 11, 25) - 1, [first])).toThrow(RangeError);
  });

  it('times before the first rule are not supported', () => {
    expect(() => getCycle(-1, [SEED])).toThrow(RangeError);
    const first = getCycle(0, [SEED]);
    expect(() => getCycle(first.start - 1, [SEED])).toThrow(RangeError);
  });
});

describe('getCycle: invalid input', () => {
  it('throws for an empty history (no invented default)', () => {
    expect(() => getCycle(at(2026, 11, 25), [])).toThrow(RangeError);
  });

  it.each([0, 32, -1, 1.5, Number.NaN, Infinity])(
    'throws for start day %p',
    (startDay) => {
      expect(() => getCycle(at(2026, 11, 25), [rule(startDay, 0)])).toThrow(
        RangeError,
      );
    },
  );

  it.each([-1, 1.5, Number.NaN, Infinity, Number.MAX_SAFE_INTEGER])(
    'throws for effectiveFrom %p',
    (effectiveFrom) => {
      expect(() =>
        getCycle(at(2026, 11, 25), [SEED, rule(10, effectiveFrom, 0)]),
      ).toThrow(RangeError);
    },
  );

  it.each([Number.NaN, 1.5, -Infinity])(
    'throws for createdAt %p',
    (createdAt) => {
      expect(() => getCycle(at(2026, 11, 25), [rule(1, 0, createdAt)])).toThrow(
        RangeError,
      );
    },
  );

  it('throws for a missing id', () => {
    expect(() => getCycle(at(2026, 11, 25), [rule(1, 0, 0, '')])).toThrow(
      RangeError,
    );
  });

  it.each([Number.NaN, 1.5, Infinity, new Date('not a date').getTime(), 9e15])(
    'throws for timestamp %p',
    (time) => {
      expect(() => getCycle(time, [SEED])).toThrow(RangeError);
    },
  );
});

describe('getCycle: the edge of the Date range', () => {
  it('throws instead of returning a cycle with an invalid end', () => {
    // 8.64e15 ms is the largest valid Date; the next month's start is not.
    expect(() => getCycle(8_640_000_000_000_000, [SEED])).toThrow(RangeError);
  });
});

describe('startOfLocalDay', () => {
  it('returns local midnight of the same day', () => {
    expect(startOfLocalDay(at(2026, 11, 25, 15) + 1234)).toBe(at(2026, 11, 25));
    expect(startOfLocalDay(at(2026, 11, 25))).toBe(at(2026, 11, 25));
    expect(startOfLocalDay(at(2026, 11, 26) - 1)).toBe(at(2026, 11, 25));
    expect(startOfLocalDay(at(2027, 1, 1) - 1)).toBe(at(2026, 12, 31));
  });

  it('gives the first instant of every local day, 2018 to 2028', () => {
    for (let day = new Date(2018, 0, 1); day.getFullYear() < 2029;) {
      const start = day.getTime();
      const next = new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate() + 1,
      );
      expect(startOfLocalDay(start)).toBe(start);
      expect(startOfLocalDay(next.getTime() - 1)).toBe(start);
      expect(new Date(start - 1).getDate()).not.toBe(day.getDate());
      day = next;
    }
  });

  it.each([Number.NaN, 0.5, Infinity, 9e15])('throws for %p', (time) => {
    expect(() => startOfLocalDay(time)).toThrow(RangeError);
  });
});

describe('formatCycleLabel', () => {
  it('shows the first and the last included dates', () => {
    expect(formatCycleLabel(cycleOf([2026, 11, 10], [2026, 12, 10]))).toBe(
      '10 Nov – 9 Dec',
    );
    expect(formatCycleLabel(cycleOf([2026, 11, 10], [2026, 11, 11]))).toBe(
      '10 Nov – 10 Nov',
    );
  });

  it('uses an en dash between spaces', () => {
    expect(formatCycleLabel(cycleOf([2026, 1, 1], [2026, 2, 1]))).toBe(
      '1 Jan \u2013 31 Jan',
    );
  });

  it('names every month', () => {
    const names = Array.from(
      { length: 12 },
      (_, month) =>
        formatCycleLabel(
          cycleOf([2027, month + 1, 2], [2027, month + 1, 3]),
        ).split(' ')[1],
    );
    expect(names).toEqual([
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
    ]);
  });

  it.each<[string, Cycle]>([
    ['an empty cycle', { start: 10, end: 10 }],
    ['a reversed cycle', { start: 10, end: 5 }],
    ['an invalid start', { start: Number.NaN, end: 5 }],
    ['an invalid end', { start: 0, end: Infinity }],
  ])('throws for %s', (_name, cycle) => {
    expect(() => formatCycleLabel(cycle)).toThrow(RangeError);
  });
});

// Zone-specific DST cases. Each runs only when the suite runs in that zone
// (TZ=...); in other zones Jest reports it as skipped.
describe('daylight saving time', () => {
  inZone('Europe/London')('Europe/London 2027: 23- and 25-hour days', () => {
    const march = getCycle(at(2027, 3, 15), only(1));
    expect(march).toEqual({
      start: Date.UTC(2027, 2, 1),
      end: Date.UTC(2027, 2, 31, 23),
    });
    expect(march.end - march.start).toBe(31 * DAY - HOUR);
    const october = getCycle(at(2027, 10, 15), only(1));
    expect(october).toEqual({
      start: Date.UTC(2027, 8, 30, 23),
      end: Date.UTC(2027, 10, 1),
    });
    expect(october.end - october.start).toBe(31 * DAY + HOUR);
    // DST starts at 01:00 on 28 Mar, after midnight.
    const changeDay = getCycle(at(2027, 3, 28, 12), only(28));
    expect(changeDay).toEqual({
      start: Date.UTC(2027, 2, 28),
      end: Date.UTC(2027, 3, 27, 23),
    });
    expect(formatCycleLabel(changeDay)).toBe('28 Mar – 27 Apr');
    expect(startOfLocalDay(Date.UTC(2027, 2, 28, 12))).toBe(
      Date.UTC(2027, 2, 28),
    );
    expect(startOfLocalDay(Date.UTC(2027, 9, 31, 12))).toBe(
      Date.UTC(2027, 9, 30, 23),
    );
  });

  inZone('America/New_York')(
    'America/New_York 2027: 23- and 25-hour days',
    () => {
      const spring = getCycle(at(2027, 3, 20), only(14));
      expect(spring).toEqual({
        start: Date.UTC(2027, 2, 14, 5),
        end: Date.UTC(2027, 3, 14, 4),
      });
      expect(spring.end - spring.start).toBe(31 * DAY - HOUR);
      expect(formatCycleLabel(spring)).toBe('14 Mar – 13 Apr');
      const autumn = getCycle(at(2027, 11, 7, 12), only(7));
      expect(autumn).toEqual({
        start: Date.UTC(2027, 10, 7, 4),
        end: Date.UTC(2027, 11, 7, 5),
      });
      expect(autumn.end - autumn.start).toBe(30 * DAY + HOUR);
      expect(formatCycleLabel(autumn)).toBe('7 Nov – 6 Dec');
    },
  );

  inZone('America/Sao_Paulo')(
    'America/Sao_Paulo 2018: local midnight skipped on 4 Nov',
    () => {
      // At 00:00 on 4 Nov 2018 clocks jumped to 01:00 (UTC−3 → UTC−2).
      const firstInstant = Date.UTC(2018, 10, 4, 3);
      expect(new Date(firstInstant).getHours()).toBe(1);
      expect(new Date(firstInstant - 1).getDate()).toBe(3);
      expect(startOfLocalDay(Date.UTC(2018, 10, 4, 15))).toBe(firstInstant);

      const cycle = getCycle(at(2018, 11, 10), only(4));
      expect(cycle).toEqual({
        start: firstInstant,
        end: Date.UTC(2018, 11, 4, 2),
      });
      expect(cycle.end - cycle.start).toBe(30 * DAY - HOUR);
      expect(formatCycleLabel(cycle)).toBe('4 Nov – 3 Dec');
      const previous = getCycle(cycle.start - 1, only(4));
      expect(previous).toEqual({
        start: Date.UTC(2018, 9, 4, 3),
        end: firstInstant,
      });

      const november = getCycle(firstInstant, only(1));
      expect(november).toEqual({
        start: Date.UTC(2018, 10, 1, 3),
        end: Date.UTC(2018, 11, 1, 2),
      });

      // A change made on the skipped-midnight day takes effect from its first instant.
      const changed = withChange(
        1,
        10,
        startOfLocalDay(Date.UTC(2018, 10, 4, 15)),
      );
      expect(getCycle(Date.UTC(2018, 10, 4, 15), changed)).toEqual({
        start: Date.UTC(2018, 10, 1, 3),
        end: Date.UTC(2018, 10, 10, 2),
      });
    },
  );

  inZone('America/Sao_Paulo')(
    'America/Sao_Paulo 2019: the 25-hour day on 16 Feb',
    () => {
      const cycle = getCycle(at(2019, 2, 16, 12), only(16));
      expect(cycle).toEqual({
        start: Date.UTC(2019, 1, 16, 2),
        end: Date.UTC(2019, 2, 16, 3),
      });
      expect(cycle.end - cycle.start).toBe(28 * DAY + HOUR);
      expect(formatCycleLabel(cycle)).toBe('16 Feb – 15 Mar');
    },
  );

  inZone('Asia/Kolkata', 'Asia/Calcutta')(
    'Asia/Kolkata (no DST control): every day is 24 hours',
    () => {
      expect(getCycle(at(2026, 11, 5), [SEED]).start).toBe(
        Date.UTC(2026, 9, 31, 18, 30),
      );
      const february = getCycle(at(2028, 2, 15), only(1));
      expect(february.end - february.start).toBe(29 * DAY);
      for (const cycle of walk(only(10), at(2026, 1, 1), at(2029, 1, 1))) {
        expect((cycle.end - cycle.start) % DAY).toBe(0);
      }
    },
  );
});
