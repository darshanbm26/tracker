/// <reference types="jest" />

// T4.1: planning and previewing a cycle start-day change (src/lib/cycle.ts),
// and the Section 13 acceptance criterion: "changing the day affects only
// current and future cycles; past cycle totals are unchanged". The general
// history rules are covered by cycle.test.ts (T1.3). All data is fictional.

import { summarizeSpending, type SpendTransaction } from '../src/lib/budget';
import {
  configuredStartDay,
  formatCycleLabel,
  getCycle,
  isInCycle,
  planStartDayChange,
  previewStartDayChange,
  startOfLocalDay,
  type Cycle,
  type CycleRule,
  type StartDayPreview,
} from '../src/lib/cycle';

// Local time, with a 1-based month.
function at(year: number, month: number, day: number, hour = 0): number {
  return new Date(year, month - 1, day, hour).getTime();
}

function rule(
  startDay: number,
  effectiveFrom: number,
  createdAt = effectiveFrom,
  id = `rule-${startDay}-${effectiveFrom}-${createdAt}`,
): CycleRule {
  return { id, startDay, effectiveFrom, createdAt };
}

const SEED = rule(1, 0, 0, 'seed');
const MAX_TIMESTAMP = 8_640_000_000_000_000;

// Saves the planned rule the way the repository does (any id).
function saved(rules: CycleRule[], startDay: number, now: number, id = 'new') {
  const plan = planStartDayChange(rules, startDay, now);
  if (plan.kind !== 'change') {
    throw new Error(`expected a change, got ${plan.kind}`);
  }
  return [...rules, { id, ...plan.rule }];
}

function changed(preview: StartDayPreview) {
  if (preview.kind !== 'change') {
    throw new Error(`expected a change, got ${preview.kind}`);
  }
  return preview;
}

const label = (cycle: Cycle | null) =>
  cycle === null ? null : formatCycleLabel(cycle);

describe('configuredStartDay', () => {
  it('is the latest rule, by effectiveFrom then createdAt', () => {
    expect(configuredStartDay([SEED])).toBe(1);
    const day = at(2026, 12, 10);
    expect(
      configuredStartDay([
        rule(20, day, day + 5),
        SEED,
        rule(10, day, day + 9),
      ]),
    ).toBe(10);
  });
});

describe('planStartDayChange', () => {
  const now = at(2026, 12, 24, 10);

  it('the configured day is unchanged: nothing to write', () => {
    expect(planStartDayChange([SEED], 1, now)).toEqual({ kind: 'unchanged' });
  });

  it('a new day takes effect from the start of today, created now', () => {
    expect(planStartDayChange([SEED], 10, now)).toEqual({
      kind: 'change',
      rule: { startDay: 10, effectiveFrom: at(2026, 12, 24), createdAt: now },
    });
    expect(startOfLocalDay(now)).toBe(at(2026, 12, 24));
  });

  it('a second change on the same day is created after the first', () => {
    const rules = saved([SEED], 10, now);
    const plan = planStartDayChange(rules, 20, now + 1);
    expect(plan).toEqual({
      kind: 'change',
      rule: {
        startDay: 20,
        effectiveFrom: at(2026, 12, 24),
        createdAt: now + 1,
      },
    });
  });

  it('the clock moved back within the day: the new rule still wins', () => {
    const later = now + 3 * 3_600_000;
    const rules = [SEED, rule(10, at(2026, 12, 24), later)];
    const plan = planStartDayChange(rules, 20, now);
    expect(plan).toEqual({
      kind: 'change',
      rule: {
        startDay: 20,
        effectiveFrom: at(2026, 12, 24),
        createdAt: later + 1,
      },
    });
    // Whatever id the saved row gets, it is the rule in effect.
    for (const id of ['0', 'zzzz']) {
      const after = saved(rules, 20, now, id);
      expect(configuredStartDay(after)).toBe(20);
    }
  });

  it('the clock moved back before the latest rule’s day: refused', () => {
    const rules = [SEED, rule(10, at(2026, 12, 24))];
    expect(planStartDayChange(rules, 20, at(2026, 12, 23, 22))).toEqual({
      kind: 'clock_behind',
    });
    // Choosing the configured day needs no write, so it is still unchanged.
    expect(planStartDayChange(rules, 10, at(2026, 12, 23, 22))).toEqual({
      kind: 'unchanged',
    });
  });

  it('a createdAt past the timestamp range is refused', () => {
    const rules = [SEED, rule(10, at(2026, 12, 24), MAX_TIMESTAMP)];
    expect(() => planStartDayChange(rules, 20, now)).toThrow(RangeError);
  });

  it.each([0, 32, 1.5, Number.NaN])('rejects start day %p', (day) => {
    expect(() => planStartDayChange([SEED], day, now)).toThrow(RangeError);
  });

  it.each([-1, 0.5, Number.NaN, Infinity, 9e15])('rejects now %p', (time) => {
    expect(() => planStartDayChange([SEED], 10, time)).toThrow(RangeError);
  });

  it('rejects an empty history', () => {
    expect(() => planStartDayChange([], 10, now)).toThrow(RangeError);
  });
});

describe('previewStartDayChange', () => {
  it.each<
    [string, CycleRule[], number, number, string, string | null, string, string]
  >([
    [
      'day 1 → 10 mid-cycle: this cycle runs on to the first day 10',
      [SEED],
      10,
      at(2026, 12, 24, 10),
      '1 Dec – 31 Dec',
      null,
      '1 Dec – 9 Jan',
      '10 Jan – 9 Feb',
    ],
    [
      'day 1 → 24 on the 24th: the cycle so far is completed',
      [SEED],
      24,
      at(2026, 12, 24, 10),
      '1 Dec – 31 Dec',
      '1 Dec – 23 Dec',
      '24 Dec – 23 Jan',
      '24 Jan – 23 Feb',
    ],
    [
      'day 1 → 25 across the year end',
      [SEED],
      25,
      at(2026, 12, 28, 10),
      '1 Dec – 31 Dec',
      null,
      '1 Dec – 24 Jan',
      '25 Jan – 24 Feb',
    ],
    [
      'day 1 → 31 in a non-leap February: starts on 28 Feb',
      [SEED],
      31,
      at(2027, 2, 15, 10),
      '1 Feb – 28 Feb',
      null,
      '1 Feb – 27 Feb',
      '28 Feb – 30 Mar',
    ],
    [
      'day 1 → 31 in a leap February: starts on 29 Feb',
      [SEED],
      31,
      at(2028, 2, 15, 10),
      '1 Feb – 29 Feb',
      null,
      '1 Feb – 28 Feb',
      '29 Feb – 30 Mar',
    ],
    [
      'day 1 → 29 in a non-leap February',
      [SEED],
      29,
      at(2027, 2, 15, 10),
      '1 Feb – 28 Feb',
      null,
      '1 Feb – 27 Feb',
      '28 Feb – 28 Mar',
    ],
    [
      'day 30 → 31 in February: this cycle stays the same',
      [rule(30, 0, 0, 'thirty')],
      31,
      at(2027, 2, 15, 10),
      '30 Jan – 27 Feb',
      null,
      '30 Jan – 27 Feb',
      '28 Feb – 30 Mar',
    ],
    [
      'day 20 → 5 (an earlier day)',
      [rule(20, 0, 0, 'twenty')],
      5,
      at(2026, 12, 24, 10),
      '20 Dec – 19 Jan',
      null,
      '20 Dec – 4 Jan',
      '5 Jan – 4 Feb',
    ],
  ])('%s', (_name, rules, day, now, current, splitOff, transition, next) => {
    const preview = changed(previewStartDayChange(rules, day, now));
    expect(label(preview.current)).toBe(current);
    expect(label(preview.splitOff)).toBe(splitOff);
    expect(label(preview.transition)).toBe(transition);
    expect(label(preview.next)).toBe(next);
    expect(preview.effectiveFrom).toBe(startOfLocalDay(now));
    // The preview is what the saved history gives.
    const after = saved(rules, day, now);
    expect(getCycle(now, after)).toEqual(preview.transition);
    expect(getCycle(preview.transition.end, after)).toEqual(preview.next);
    if (preview.splitOff !== null) {
      expect(getCycle(preview.splitOff.start, after)).toEqual(preview.splitOff);
      expect(preview.splitOff.end).toBe(preview.transition.start);
    }
    expect(getCycle(now, rules)).toEqual(preview.current);
  });

  it('the default day 1 on a fresh install is unchanged', () => {
    const preview = previewStartDayChange([SEED], 1, at(2026, 12, 24, 10));
    expect(preview.kind).toBe('unchanged');
    if (preview.kind === 'unchanged') {
      expect(label(preview.current)).toBe('1 Dec – 31 Dec');
      expect(label(preview.next)).toBe('1 Jan – 31 Jan');
    }
  });

  it('multiple changes on the same day: the preview shows the rule that wins', () => {
    const now = at(2026, 12, 10, 9);
    const first = saved([SEED], 10, now);
    expect(label(getCycle(now, first))).toBe('10 Dec – 9 Jan');
    const second = changed(previewStartDayChange(first, 20, now + 60_000));
    // The superseded day-10 rule adds no boundary (T1.3 same-day rule).
    expect(label(second.current)).toBe('10 Dec – 9 Jan');
    expect(label(second.splitOff)).toBe(null);
    expect(label(second.transition)).toBe('1 Dec – 19 Dec');
    expect(label(second.next)).toBe('20 Dec – 19 Jan');
    const after = saved(first, 20, now + 60_000);
    expect(getCycle(now + 60_000, after)).toEqual(second.transition);
    // Going back to day 10 the same day is a real change again.
    expect(previewStartDayChange(after, 10, now + 120_000).kind).toBe('change');
    expect(previewStartDayChange(after, 20, now + 120_000).kind).toBe(
      'unchanged',
    );
  });

  it('a backwards clock: the preview matches the saved history', () => {
    const now = at(2026, 12, 24, 10);
    const rules = [SEED, rule(10, at(2026, 12, 24), now + 7_200_000, 'later')];
    const preview = changed(previewStartDayChange(rules, 20, now));
    for (const id of ['', 'a', 'zzzz']) {
      const after = saved(rules, 20, now, id || 'x');
      expect(getCycle(now, after)).toEqual(preview.transition);
      expect(getCycle(preview.transition.end, after)).toEqual(preview.next);
    }
  });

  it('clock behind the latest rule: shows the current cycle only', () => {
    const rules = [SEED, rule(10, at(2026, 12, 24))];
    const now = at(2026, 12, 23, 22);
    expect(previewStartDayChange(rules, 20, now)).toEqual({
      kind: 'clock_behind',
      current: getCycle(now, rules),
    });
  });

  it('a preview made before midnight differs from one after it', () => {
    const before = previewStartDayChange([SEED], 24, at(2026, 12, 23, 23));
    const after = previewStartDayChange([SEED], 24, at(2026, 12, 24, 0));
    expect(JSON.stringify(before)).not.toBe(JSON.stringify(after));
    expect(label(changed(before).splitOff)).toBe(null);
    expect(label(changed(after).splitOff)).toBe('1 Dec – 23 Dec');
  });

  it('does not change the caller’s rules', () => {
    const rules = [SEED, rule(10, at(2026, 11, 5))];
    const copy = JSON.stringify(rules);
    previewStartDayChange(rules, 20, at(2026, 12, 24, 10));
    expect(JSON.stringify(rules)).toBe(copy);
  });
});

// ---------------------------------------------------------------------------
// Acceptance: past cycle totals are unchanged.
// ---------------------------------------------------------------------------

type Tx = SpendTransaction & { id: string; occurredAt: number };

const tx = (
  id: string,
  type: 'credit' | 'debit',
  amountPaise: number,
  categoryId: string,
  occurredAt: number,
  linkedTransactionId: string | null = null,
): Tx => ({
  id,
  type,
  amountPaise,
  categoryId,
  occurredAt,
  linkedTransactionId,
});

// Fictional entries from September 2026 to February 2027, including a
// refund in the same cycle as its expense, one in a later past cycle, and
// entries on cycle boundaries.
const HISTORY: readonly Tx[] = [
  tx('s1', 'credit', 5_000_000, 'salary', at(2026, 9, 1)),
  tx('d1', 'debit', 120_050, 'food', at(2026, 9, 9, 13)),
  tx('d2', 'debit', 300_000, 'travel', at(2026, 9, 30, 23)),
  tx('s2', 'credit', 5_000_000, 'salary', at(2026, 10, 1)),
  tx('d3', 'debit', 250_000, 'shopping', at(2026, 10, 12, 18)),
  tx('r1', 'credit', 50_000, 'shopping', at(2026, 10, 15, 11), 'd3'),
  tx('d4', 'debit', 80_000, 'shopping', at(2026, 10, 28, 20)),
  tx('r2', 'credit', 80_000, 'shopping', at(2026, 11, 3, 9), 'd4'),
  tx('c1', 'credit', 25_000, 'cashback', at(2026, 11, 9, 9)),
  tx('d5', 'debit', 45_075, 'food', at(2026, 11, 30, 21)),
  tx('s3', 'credit', 5_000_000, 'salary', at(2026, 12, 1)),
  tx('d6', 'debit', 99_900, 'food', at(2026, 12, 9, 20)),
  tx('d7', 'debit', 15_000, 'travel', at(2026, 12, 20, 8)),
  tx('d8', 'debit', 60_000, 'food', at(2027, 1, 5, 12)),
  tx('d9', 'debit', 70_000, 'food', at(2027, 1, 12, 12)),
  tx('d10', 'debit', 10_000, 'travel', at(2027, 2, 10, 12)),
];

function cyclesBetween(rules: readonly CycleRule[], from: number, to: number) {
  const cycles = [getCycle(from, rules)];
  while (cycles[cycles.length - 1].end <= to) {
    cycles.push(getCycle(cycles[cycles.length - 1].end, rules));
  }
  return cycles;
}

const members = (cycle: Cycle) =>
  HISTORY.filter((entry) => isInCycle(entry.occurredAt, cycle)).map(
    (entry) => entry.id,
  );
const totals = (cycle: Cycle) =>
  summarizeSpending(
    HISTORY.filter((entry) => isInCycle(entry.occurredAt, cycle)),
  );

describe.each<[string, number, number]>([
  ['day 1 → 10, changed mid-cycle on 24 Dec', 10, at(2026, 12, 24, 10)],
  ['day 1 → 24, changed on the new start day', 24, at(2026, 12, 24, 10)],
  ['day 1 → 31, changed on 1 Dec (an old start day)', 31, at(2026, 12, 1, 8)],
])('acceptance: %s', (_name, day, now) => {
  const before: CycleRule[] = [SEED];
  const after = saved(before, day, now);
  const snapshot = JSON.stringify(HISTORY);
  const completed = cyclesBetween(before, at(2026, 9, 1), now).filter(
    (cycle) => cycle.end <= now,
  );

  it('there are completed cycles to compare', () => {
    expect(completed.map(formatCycleLabel)).toEqual(
      expect.arrayContaining([
        '1 Sep – 30 Sep',
        '1 Oct – 31 Oct',
        '1 Nov – 30 Nov',
      ]),
    );
  });

  it('completed cycles keep their boundaries, members and totals', () => {
    for (const cycle of completed) {
      expect(getCycle(cycle.start, after)).toEqual(cycle);
      expect(getCycle(cycle.end - 1, after)).toEqual(cycle);
      // Each entry's cycle under the new history is the same cycle.
      expect(
        HISTORY.filter(
          (entry) => getCycle(entry.occurredAt, after).start === cycle.start,
        ).map((entry) => entry.id),
      ).toEqual(members(cycle));
      expect(totals(getCycle(cycle.start, after))).toEqual(totals(cycle));
    }
  });

  it('refunds still reduce their own category in past cycles', () => {
    const october = getCycle(at(2026, 10, 15), after);
    expect(formatCycleLabel(october)).toBe('1 Oct – 31 Oct');
    const summary = totals(october);
    expect(summary.creditsPaise).toBe(5_000_000);
    expect(summary.debitsPaise).toBe(250_000 - 50_000 + 80_000);
    expect(summary.spendByCategory).toEqual([
      { categoryId: 'shopping', netSpendPaise: 280_000 },
    ]);
    const november = totals(getCycle(at(2026, 11, 3), after));
    expect(november.creditsPaise).toBe(25_000);
    expect(november.debitsPaise).toBe(45_075 - 80_000);
    expect(november.spendByCategory).toEqual([
      { categoryId: 'food', netSpendPaise: 45_075 },
      { categoryId: 'shopping', netSpendPaise: -80_000 },
    ]);
  });

  it('the current cycle contains today and later cycles start on the new day', () => {
    const transition = getCycle(now, after);
    expect(isInCycle(now, transition)).toBe(true);
    let cycle = getCycle(transition.end, after);
    for (let i = 0; i < 14; i += 1) {
      const start = new Date(cycle.start);
      const daysInMonth = new Date(
        start.getFullYear(),
        start.getMonth() + 1,
        0,
      ).getDate();
      expect(start.getDate()).toBe(Math.min(day, daysInMonth));
      cycle = getCycle(cycle.end, after);
    }
  });

  it('no transaction needs to change', () => {
    expect(JSON.stringify(HISTORY)).toBe(snapshot);
  });
});

it('acceptance: day 1 → 10 on 24 Dec, by cycle', () => {
  const now = at(2026, 12, 24, 10);
  const after = saved([SEED], 10, now);
  const cycles = cyclesBetween(after, at(2026, 9, 1), at(2027, 2, 20));
  expect(
    cycles.map((cycle) => [formatCycleLabel(cycle), members(cycle)]),
  ).toEqual([
    ['1 Sep – 30 Sep', ['s1', 'd1', 'd2']],
    ['1 Oct – 31 Oct', ['s2', 'd3', 'r1', 'd4']],
    ['1 Nov – 30 Nov', ['r2', 'c1', 'd5']],
    // The current cycle: it keeps its start and runs to the first day 10.
    ['1 Dec – 9 Jan', ['s3', 'd6', 'd7', 'd8']],
    ['10 Jan – 9 Feb', ['d9']],
    ['10 Feb – 9 Mar', ['d10']],
  ]);
});
