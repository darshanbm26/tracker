// The salary cycle start day, for onboarding and the Salary cycle screen
// (docs/ARCHITECTURE.md, Sections 7.6, 8.2 and 9). Screens use this hook;
// only the hook calls the settings repository, and all cycle maths is in
// src/lib/cycle.ts.
//
// The hook keeps a snapshot of the live rules and the clock. Previews are
// built from that snapshot. Saving re-reads both and rebuilds the preview: if
// it differs from the one the user confirmed (the day changed at midnight,
// or the history changed), nothing is saved, the snapshot is refreshed and
// the result is `stale`, so the user sees and confirms the new preview.

import { useCallback, useMemo, useRef, useState } from 'react';

import {
  listCycleSettings,
  saveCycleStartDay,
} from '../db/repositories/settings';
import { RepositoryError } from '../db/repositories/shared';
import {
  configuredStartDay,
  getCycle,
  previewStartDayChange,
  type Cycle,
  type CycleRule,
  type StartDayPreview,
} from '../lib/cycle';

export type { Cycle, StartDayPreview } from '../lib/cycle';

type Snapshot = { rules: CycleRule[]; now: number };

type State = { status: 'ready'; snapshot: Snapshot } | { status: 'error' };

export type CycleView = {
  configuredDay: number;
  // Today's cycle under the current history.
  current: Cycle;
  preview: (startDay: number) => StartDayPreview;
};

export type CycleSaveResult =
  | { ok: true; changed: boolean }
  | { ok: false; error: 'busy' | 'stale' | 'clock_behind' | 'unexpected' };

function readSnapshot(): Snapshot {
  const rules = listCycleSettings().map(
    ({ id, startDay, effectiveFrom, createdAt }) => ({
      id,
      startDay,
      effectiveFrom,
      createdAt,
    }),
  );
  return { rules, now: Date.now() };
}

function load(): State {
  try {
    const snapshot = readSnapshot();
    // Checks that the history is usable before the screen shows it.
    getCycle(snapshot.now, snapshot.rules);
    return { status: 'ready', snapshot };
  } catch {
    return { status: 'error' };
  }
}

// Previews hold only numbers and plain objects built in a fixed order.
function samePreview(a: StartDayPreview, b: StartDayPreview): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function useCycleSettings() {
  const [state, setState] = useState<State>(load);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const reload = useCallback(() => {
    setState(load());
  }, []);

  const view = useMemo<CycleView | null>(() => {
    if (state.status !== 'ready') {
      return null;
    }
    const { rules, now } = state.snapshot;
    return {
      configuredDay: configuredStartDay(rules),
      current: getCycle(now, rules),
      preview: (startDay) => previewStartDayChange(rules, startDay, now),
    };
  }, [state]);

  // Saves `startDay` if the confirmed preview still holds. With
  // `completeOnboarding`, onboarding is marked done in the same transaction
  // (even when the day is unchanged and no rule is written).
  const save = useCallback(
    (
      startDay: number,
      confirmed: StartDayPreview,
      options: { completeOnboarding?: boolean } = {},
    ): CycleSaveResult => {
      if (busyRef.current) {
        return { ok: false, error: 'busy' };
      }
      busyRef.current = true;
      setBusy(true);
      try {
        const fresh = readSnapshot();
        const latest = previewStartDayChange(fresh.rules, startDay, fresh.now);
        if (latest.kind === 'clock_behind' || !samePreview(latest, confirmed)) {
          setState({ status: 'ready', snapshot: fresh });
          return {
            ok: false,
            error: latest.kind === 'clock_behind' ? 'clock_behind' : 'stale',
          };
        }
        const { changed } = saveCycleStartDay(startDay, fresh.now, options);
        setState(load());
        return { ok: true, changed };
      } catch (error) {
        if (
          error instanceof RepositoryError &&
          error.code === 'invalid_input' &&
          error.field === 'effectiveFrom'
        ) {
          setState(load());
          return { ok: false, error: 'clock_behind' };
        }
        return { ok: false, error: 'unexpected' };
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [],
  );

  return { status: state.status, view, busy, reload, save };
}
