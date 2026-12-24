// The Budgets screen and its form (docs/ARCHITECTURE.md, Sections 7.5 and 9;
// owner decisions T6.1 D1–D6). Screens use these hooks; only the hooks call
// the repositories.
//
// The list shows the current salary cycle (D6), with one clock reading per
// load, and reloads on focus and on return to the foreground. Before every
// write the budgets, categories and transactions are read again and the
// form is checked against them; nothing is written if a check fails. A
// ref refuses a second save or lifecycle action before the next render.

import { useCallback, useMemo, useRef, useState } from 'react';

import {
  createBudget,
  listBudgets,
  updateBudget,
  type Budget,
} from '../db/repositories/budgets';
import { listCategories, type Category } from '../db/repositories/categories';
import { listCycleSettings } from '../db/repositories/settings';
import { RepositoryError } from '../db/repositories/shared';
import {
  listTransactions,
  type Transaction,
} from '../db/repositories/transactions';
import {
  budgetsView,
  eligibleCategories,
  validateBudgetAmount,
  validateNewBudget,
  type BudgetFormErrors,
  type BudgetsView,
} from '../lib/budgetList';
import { getCycle, type Cycle } from '../lib/cycle';
import { cycleTitle } from '../lib/home';
import { useFocusReload } from './useLending';

export type { Category } from '../db/repositories/categories';

type Data = {
  budgets: Budget[];
  categories: Category[];
  transactions: Transaction[];
  cycle: Cycle;
  now: number;
};

type State = {
  status: 'loading' | 'ready' | 'error';
  data: Data | null;
  // A reload after the first one failed; the last data stays shown.
  refreshFailed: boolean;
};

function readData(): Data {
  const now = Date.now();
  const rules = listCycleSettings().map(
    ({ id, startDay, effectiveFrom, createdAt }) => ({
      id,
      startDay,
      effectiveFrom,
      createdAt,
    }),
  );
  return {
    budgets: listBudgets(),
    categories: listCategories(),
    transactions: listTransactions(),
    cycle: getCycle(now, rules),
    now,
  };
}

function useData() {
  const [state, setState] = useState<State>({
    status: 'loading',
    data: null,
    refreshFailed: false,
  });

  // Returns the fresh data, or null if it couldn't be read.
  const reload = useCallback((): Data | null => {
    try {
      const data = readData();
      setState({ status: 'ready', data, refreshFailed: false });
      return data;
    } catch {
      setState((previous) =>
        previous.data !== null
          ? { ...previous, refreshFailed: true }
          : { status: 'error', data: null, refreshFailed: false },
      );
      return null;
    }
  }, []);

  const refresh = useCallback(() => {
    reload();
  }, [reload]);
  useFocusReload(refresh);
  return { state, reload, refresh };
}

export type BudgetsListView = BudgetsView & {
  categoryById: Map<string, Category>;
  cycleLabel: string;
};

export function useBudgets() {
  const { state, refresh } = useData();

  const view = useMemo((): BudgetsListView | null => {
    const data = state.data;
    if (data === null) {
      return null;
    }
    try {
      return {
        ...budgetsView(
          data.budgets,
          data.categories,
          data.transactions,
          data.cycle,
        ),
        categoryById: new Map(data.categories.map((c) => [c.id, c])),
        cycleLabel: cycleTitle(data.cycle, data.now),
      };
    } catch {
      return null;
    }
  }, [state.data]);

  return {
    // Loaded data that couldn't be calculated safely is an error too.
    status: state.status === 'ready' && view === null ? 'error' : state.status,
    view,
    refreshFailed: state.refreshFailed,
    reload: refresh,
  };
}

export type BudgetSaveResult =
  | { ok: true }
  | { ok: false; error: 'busy' | 'done' | 'missing' | 'unexpected' }
  | { ok: false; error: 'invalid'; errors: BudgetFormErrors }
  // Turning on failed: the category already has another active budget.
  | { ok: false; error: 'conflict' };

// `id` is 'new' to create, a budget id to edit, or null for a missing or
// malformed route parameter (shown as missing).
export function useBudgetEditor(id: string | null) {
  const { state, reload, refresh } = useData();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const busyRef = useRef(false);
  const doneRef = useRef(false);
  const isNew = id === 'new';

  const data = state.data;
  const budget =
    data === null || isNew || id === null
      ? undefined
      : data.budgets.find((b) => b.id === id);
  const choices = useMemo(
    () =>
      data === null ? [] : eligibleCategories(data.categories, data.budgets),
    [data],
  );

  // Runs one write with the duplicate guards; `work` gets fresh data.
  const run = useCallback(
    (work: (fresh: Data) => BudgetSaveResult): BudgetSaveResult => {
      if (doneRef.current) {
        return { ok: false, error: 'done' };
      }
      if (busyRef.current) {
        return { ok: false, error: 'busy' };
      }
      busyRef.current = true;
      setBusy(true);
      try {
        const fresh = reload();
        if (fresh === null) {
          return { ok: false, error: 'unexpected' };
        }
        const result = work(fresh);
        if (result.ok) {
          doneRef.current = true;
          setDone(true);
        }
        return result;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [reload],
  );

  const create = useCallback(
    (values: { categoryId: string | null; amountText: string }) =>
      run((fresh) => {
        const checked = validateNewBudget(
          values,
          fresh.categories,
          fresh.budgets,
          fresh.transactions,
        );
        if (!checked.ok) {
          return { ok: false, error: 'invalid', errors: checked.errors };
        }
        try {
          createBudget({
            categoryId: checked.categoryId,
            amountPaise: checked.amountPaise,
          });
        } catch (error) {
          return writeFailure(error);
        }
        return { ok: true };
      }),
    [run],
  );

  const changeAmount = useCallback(
    (amountText: string) =>
      run((fresh) => {
        const current = fresh.budgets.find((b) => b.id === id);
        if (current === undefined) {
          return { ok: false, error: 'missing' };
        }
        const checked = validateBudgetAmount(
          current.categoryId,
          amountText,
          fresh.transactions,
        );
        if (!checked.ok) {
          return { ok: false, error: 'invalid', errors: checked.errors };
        }
        try {
          updateBudget(current.id, { amountPaise: checked.amountPaise });
        } catch (error) {
          return writeFailure(error);
        }
        return { ok: true };
      }),
    [run, id],
  );

  const setActive = useCallback(
    (active: boolean) =>
      run((fresh) => {
        const current = fresh.budgets.find((b) => b.id === id);
        if (current === undefined) {
          return { ok: false, error: 'missing' };
        }
        if (
          active &&
          fresh.budgets.some(
            (b) =>
              b.id !== current.id &&
              b.isActive &&
              b.categoryId === current.categoryId,
          )
        ) {
          return { ok: false, error: 'conflict' };
        }
        try {
          updateBudget(current.id, { isActive: active });
        } catch (error) {
          return writeFailure(error);
        }
        return { ok: true };
      }),
    [run, id],
  );

  return {
    status:
      state.status !== 'ready'
        ? state.status
        : !isNew && budget === undefined
          ? ('missing' as const)
          : ('ready' as const),
    isNew,
    budget,
    category:
      budget === undefined
        ? undefined
        : data?.categories.find((c) => c.id === budget.categoryId),
    // Categories a new budget can use.
    choices,
    // The last loaded records, for the form's live checks; every write
    // checks again against fresh data.
    categories: data?.categories ?? [],
    budgets: data?.budgets ?? [],
    transactions: data?.transactions ?? [],
    refreshFailed: state.refreshFailed,
    busy,
    done,
    reload: refresh,
    create,
    changeAmount,
    setActive,
  };
}

// Repository errors for data that changed after the checks.
function writeFailure(error: unknown): BudgetSaveResult {
  if (error instanceof RepositoryError) {
    switch (error.code) {
      case 'duplicate':
        return error.field === 'categoryId'
          ? { ok: false, error: 'conflict' }
          : { ok: false, error: 'unexpected' };
      case 'not_found':
        return error.field === 'categoryId'
          ? { ok: false, error: 'invalid', errors: { category: 'not_found' } }
          : { ok: false, error: 'missing' };
      case 'incompatible_category':
        return { ok: false, error: 'invalid', errors: { category: 'credit' } };
      default:
        break;
    }
  }
  return { ok: false, error: 'unexpected' };
}
