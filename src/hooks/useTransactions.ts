// The Transactions list's data and deletes (docs/ARCHITECTURE.md, Sections
// 6 and 9). The screen uses this hook; only the hook calls the
// repositories.
//
// Loads every live transaction and every live category (archived ones
// included, so old transactions keep their name and colour) whenever the
// screen gains focus, and after each delete or undo. Filtering and
// grouping are pure (src/lib/transactionList.ts).

import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { listCategories, type Category } from '../db/repositories/categories';
import { RepositoryError } from '../db/repositories/shared';
import {
  listTransactions,
  softDeleteTransaction,
  type Transaction,
} from '../db/repositories/transactions';
import { offerUndo, undoDelete, type UndoResult } from './useDeleteUndo';

export type { Category } from '../db/repositories/categories';
export type { Transaction } from '../db/repositories/transactions';

export type DeleteResult =
  | { ok: true }
  // `needs_confirmation`: the transaction has live refunds, which would be
  // deleted with it; ask first, then call again with includeRefunds.
  | {
      ok: false;
      error: 'busy' | 'needs_confirmation' | 'not_found' | 'unexpected';
    };

type State = {
  status: 'loading' | 'ready' | 'error';
  transactions: Transaction[];
  categories: Category[];
  // A reload after the first one failed; the last loaded data stays shown.
  refreshFailed: boolean;
};

const INITIAL: State = {
  status: 'loading',
  transactions: [],
  categories: [],
  refreshFailed: false,
};

// "Transaction deleted" or "Transaction and 2 refunds deleted".
export function deletedMessage(count: number): string {
  const refunds = count - 1;
  if (refunds <= 0) {
    return 'Transaction deleted';
  }
  return `Transaction and ${refunds} ${refunds === 1 ? 'refund' : 'refunds'} deleted`;
}

// Soft-deletes a transaction and offers an undo. Shared with the Edit
// screen's hook.
export function deleteWithUndo(
  id: string,
  includeRefunds: boolean,
): DeleteResult {
  try {
    const deleted = softDeleteTransaction(id, { includeRefunds });
    offerUndo(deleted, deletedMessage(deleted.ids.length));
    return { ok: true };
  } catch (error) {
    if (error instanceof RepositoryError) {
      if (error.code === 'in_use') {
        return { ok: false, error: 'needs_confirmation' };
      }
      if (error.code === 'not_found') {
        return { ok: false, error: 'not_found' };
      }
    }
    return { ok: false, error: 'unexpected' };
  }
}

export function useTransactions() {
  const [state, setState] = useState<State>(INITIAL);
  const busyRef = useRef(false);

  const reload = useCallback(() => {
    try {
      const transactions = listTransactions();
      const categories = listCategories();
      setState({
        status: 'ready',
        transactions,
        categories,
        refreshFailed: false,
      });
    } catch {
      setState((previous) =>
        previous.status === 'ready'
          ? { ...previous, refreshFailed: true }
          : { ...previous, status: 'error' },
      );
    }
  }, []);

  useFocusEffect(reload);

  const remove = useCallback(
    (id: string, includeRefunds: boolean): DeleteResult => {
      if (busyRef.current) {
        return { ok: false, error: 'busy' };
      }
      busyRef.current = true;
      try {
        const result = deleteWithUndo(id, includeRefunds);
        reload();
        return result;
      } finally {
        busyRef.current = false;
      }
    },
    [reload],
  );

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
    status: state.status,
    transactions: state.transactions,
    categories: state.categories,
    refreshFailed: state.refreshFailed,
    reload,
    remove,
    undo,
  };
}
