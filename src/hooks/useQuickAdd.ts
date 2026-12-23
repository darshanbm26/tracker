// The Add (quick add) modal's data (docs/ARCHITECTURE.md, Sections 6, 8.4
// and 9). The screen uses this hook; only the hook calls the repositories.
//
// Categories are reloaded whenever the screen gains focus (for example when
// returning from category management) and again right before saving. The
// form is checked once more at that moment, against the fresh categories
// and the current clock; the transaction repository alone would accept an
// archived category, which is allowed only for existing history.
//
// The repositories are synchronous: a save has committed or rolled back
// when it returns. A second save is refused while one runs (a ref, so taps
// before a re-render are caught too) and after one has succeeded.

import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { listCategories, type Category } from '../db/repositories/categories';
import {
  createAppSetting,
  listAppSettings,
  updateAppSetting,
} from '../db/repositories/settings';
import { RepositoryError } from '../db/repositories/shared';
import { createTransaction } from '../db/repositories/transactions';
import {
  DEFAULT_TRANSACTION_TYPE,
  validateTransactionForm,
  type FormErrors,
  type TransactionFormValues,
  type TransactionType,
} from '../lib/transactionForm';

export type { Category } from '../db/repositories/categories';

export type SaveResult =
  // `typeRemembered` is false when the transaction was saved but the
  // last-used type could not be stored.
  | { ok: true; typeRemembered: boolean }
  | { ok: false; error: 'busy' | 'saved' | 'unexpected' }
  | { ok: false; error: 'invalid'; errors: FormErrors };

type State = {
  status: 'loading' | 'ready' | 'error';
  categories: Category[];
  // Set when a reload after the first one failed; the last loaded
  // categories stay in use and are re-read before saving anyway.
  refreshFailed: boolean;
  initialType: TransactionType;
};

const INITIAL: State = {
  status: 'loading',
  categories: [],
  refreshFailed: false,
  initialType: DEFAULT_TRANSACTION_TYPE,
};

const TYPE_KEY = 'last_transaction_type';

// The remembered type, or the default when it is unset or unreadable.
function readLastType(): TransactionType {
  try {
    const value = listAppSettings().find(
      (setting) => setting.key === TYPE_KEY,
    )?.value;
    return value === 'credit' || value === 'debit'
      ? value
      : DEFAULT_TRANSACTION_TYPE;
  } catch {
    return DEFAULT_TRANSACTION_TYPE;
  }
}

// Stores the type; false if that failed. Never throws.
function rememberType(type: TransactionType): boolean {
  try {
    try {
      updateAppSetting(TYPE_KEY, type);
    } catch (error) {
      if (!(error instanceof RepositoryError && error.code === 'not_found')) {
        throw error;
      }
      createAppSetting(TYPE_KEY, type);
    }
    return true;
  } catch {
    return false;
  }
}

// Maps a repository error from creating the transaction to form errors.
// The form was already checked, so these only occur if the data changed in
// between.
function saveFailure(error: unknown): SaveResult {
  if (error instanceof RepositoryError) {
    if (error.code === 'not_found' && error.field === 'categoryId') {
      return { ok: false, error: 'invalid', errors: { category: 'not_found' } };
    }
    if (error.code === 'incompatible_category') {
      return {
        ok: false,
        error: 'invalid',
        errors: { category: 'incompatible' },
      };
    }
  }
  return { ok: false, error: 'unexpected' };
}

export function useQuickAdd() {
  const [state, setState] = useState<State>(INITIAL);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const busyRef = useRef(false);
  const savedRef = useRef(false);
  const loaded = useRef(false);

  // Reads all live categories (archived ones included, so the form can say
  // that a selection was archived). Returns them, or null on failure.
  const loadCategories = useCallback((): Category[] | null => {
    try {
      const categories = listCategories();
      setState((previous) => ({
        ...previous,
        status: 'ready',
        categories,
        refreshFailed: false,
      }));
      return categories;
    } catch {
      setState((previous) =>
        previous.status === 'ready'
          ? { ...previous, refreshFailed: true }
          : { ...previous, status: 'error' },
      );
      return null;
    }
  }, []);

  const reload = useCallback(() => {
    if (!loaded.current) {
      const initialType = readLastType();
      setState((previous) => ({ ...previous, initialType }));
    }
    if (loadCategories() !== null) {
      loaded.current = true;
    }
  }, [loadCategories]);

  useFocusEffect(reload);

  const save = useCallback(
    (values: TransactionFormValues): SaveResult => {
      if (savedRef.current) {
        return { ok: false, error: 'saved' };
      }
      if (busyRef.current) {
        return { ok: false, error: 'busy' };
      }
      busyRef.current = true;
      setBusy(true);
      try {
        const categories = loadCategories();
        if (categories === null) {
          return { ok: false, error: 'unexpected' };
        }
        const checked = validateTransactionForm(values, categories, Date.now());
        if (!checked.ok) {
          return { ok: false, error: 'invalid', errors: checked.errors };
        }
        try {
          createTransaction(checked.input);
        } catch (error) {
          return saveFailure(error);
        }
        savedRef.current = true;
        setSaved(true);
        return { ok: true, typeRemembered: rememberType(values.type) };
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [loadCategories],
  );

  return {
    status: state.status,
    categories: state.categories,
    refreshFailed: state.refreshFailed,
    initialType: state.initialType,
    busy,
    saved,
    reload,
    save,
  };
}
