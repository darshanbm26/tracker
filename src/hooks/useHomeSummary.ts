// Home's data (docs/ARCHITECTURE.md, Sections 6, 8.5 and 9; owner decisions
// T4.2 D1–D8). The Home screen uses this hook; only the hook calls the
// repositories. Home is read-only: nothing here writes, except Undo, which
// restores a delete made on the Edit screen through the shared undo store.
//
// Loading: one snapshot of the live cycle rules, transactions, categories
// (archived included), budgets and lending entries. The repositories are
// synchronous, so nothing can write between these reads.
//
// Refreshing, without polling:
// - on focus, and when the app returns to the foreground (data and clock);
// - at the next local midnight while Home is focused and the app is active
//   (clock only: the data hasn't changed). The timer and the AppState
//   subscription end on blur and unmount.

import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { listBudgets, type Budget } from '../db/repositories/budgets';
import { listCategories, type Category } from '../db/repositories/categories';
import {
  listLendingEntries,
  type LendingEntry,
} from '../db/repositories/lending';
import { listCycleSettings } from '../db/repositories/settings';
import {
  listTransactions,
  type Transaction,
} from '../db/repositories/transactions';
import type { CycleRule } from '../lib/cycle';
import {
  cycleSummary,
  nextLocalMidnight,
  outstandingLending,
  selectCycle,
  type CycleSelection,
  type CycleSummary,
  type SelectedCycle,
} from '../lib/home';
import type { LendingTotals } from '../lib/lending';
import { refundedTotals } from '../lib/transactionList';
import { undoDelete, type UndoResult } from './useDeleteUndo';

export type { Category } from '../db/repositories/categories';
export type { Transaction } from '../db/repositories/transactions';

type Data = {
  rules: CycleRule[];
  transactions: Transaction[];
  categories: Category[];
  budgets: Budget[];
  lending: LendingEntry[];
};

type State = {
  status: 'loading' | 'ready' | 'error';
  data: Data | null;
  // A reload after the first one failed; the last loaded data stays shown.
  refreshFailed: boolean;
};

export type HomeView = {
  selected: SelectedCycle;
  summary: CycleSummary<Transaction>;
  lending: LendingTotals;
  categoryById: Map<string, Category>;
  refunded: Map<string, number>;
  now: number;
};

function readData(): Data {
  return {
    rules: listCycleSettings().map(
      ({ id, startDay, effectiveFrom, createdAt }) => ({
        id,
        startDay,
        effectiveFrom,
        createdAt,
      }),
    ),
    transactions: listTransactions(),
    categories: listCategories(),
    budgets: listBudgets(),
    lending: listLendingEntries(),
  };
}

function buildView(
  data: Data,
  now: number,
  selection: CycleSelection,
): HomeView {
  const selected = selectCycle(
    data.rules,
    data.transactions.map((transaction) => transaction.occurredAt),
    now,
    selection,
  );
  return {
    selected,
    summary: cycleSummary(selected.cycle, data.transactions, data.budgets),
    lending: outstandingLending(data.lending, now),
    categoryById: new Map(data.categories.map((c) => [c.id, c])),
    refunded: refundedTotals(data.transactions),
    now,
  };
}

export function useHomeSummary() {
  const [state, setState] = useState<State>({
    status: 'loading',
    data: null,
    refreshFailed: false,
  });
  const [now, setNow] = useState(() => Date.now());
  const [selection, setSelection] = useState<CycleSelection>('current');
  const [focused, setFocused] = useState(false);
  const [appActive, setAppActive] = useState(
    () => AppState.currentState === 'active',
  );
  const busyRef = useRef(false);

  const reload = useCallback(() => {
    setNow(Date.now());
    try {
      const data = readData();
      setState({ status: 'ready', data, refreshFailed: false });
    } catch {
      setState((previous) =>
        previous.data !== null
          ? { ...previous, refreshFailed: true }
          : { status: 'error', data: null, refreshFailed: false },
      );
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      setAppActive(AppState.currentState === 'active');
      reload();
      const subscription = AppState.addEventListener('change', (next) => {
        const active = next === 'active';
        setAppActive(active);
        if (active) {
          reload();
        }
      });
      return () => {
        subscription.remove();
        setFocused(false);
      };
    }, [reload]),
  );

  // One timer to the next local midnight, rescheduled whenever the clock
  // value changes; none while Home is blurred or the app is in background.
  useEffect(() => {
    if (!focused || !appActive) {
      return undefined;
    }
    const delay = Math.max(nextLocalMidnight(now) - Date.now(), 0);
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [focused, appActive, now]);

  const view = useMemo((): HomeView | null => {
    if (state.data === null) {
      return null;
    }
    try {
      return buildView(state.data, now, selection);
    } catch {
      return null;
    }
  }, [state.data, now, selection]);

  const select = useCallback((next: CycleSelection | null) => {
    if (next !== null) {
      setSelection(next);
    }
  }, []);

  // Restores the pending delete (made on the Edit screen) and reloads.
  const undo = useCallback((): UndoResult => {
    if (busyRef.current) {
      return { ok: false, error: 'none' };
    }
    busyRef.current = true;
    try {
      const result = undoDelete();
      reload();
      return result;
    } finally {
      busyRef.current = false;
    }
  }, [reload]);

  return {
    // 'error' also covers loaded data that couldn't be summarized.
    status: state.status === 'ready' && view === null ? 'error' : state.status,
    view,
    refreshFailed: state.refreshFailed,
    focused,
    reload,
    showPrevious: () => select(view?.selected.previous ?? null),
    showNext: () => select(view?.selected.next ?? null),
    showCurrent: () => setSelection('current'),
    undo,
  };
}
