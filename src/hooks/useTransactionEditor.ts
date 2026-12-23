// The Edit transaction screen's data (docs/ARCHITECTURE.md, Sections 6, 7.2
// and 9): editing a transaction or refund, deleting it, and creating a
// refund. The screen uses this hook; only the hook calls the repositories.
//
// Data is reloaded on focus and again right before saving; the form is
// then checked against the fresh data and the current clock. The
// repository enforces the refund rules again inside its transaction.
// Editing and refunds never change the last-used type (owner decision
// T3.2 D12). Saves and deletes are refused while one runs (a ref, so taps
// before a re-render are caught too) and after one has succeeded.

import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';

import { listCategories, type Category } from '../db/repositories/categories';
import { RepositoryError } from '../db/repositories/shared';
import {
  createRefund,
  getTransaction,
  listLinkedRefunds,
  updateTransaction,
  type Transaction,
} from '../db/repositories/transactions';
import { localDateOf, compareLocalDates } from '../lib/dates';
import { sumPaise } from '../lib/money';
import {
  defaultRefundDate,
  paiseToAmountText,
  transactionChanges,
  validateTransactionForm,
  type FormContext,
  type FormErrors,
  type TransactionFormValues,
} from '../lib/transactionForm';
import { deleteWithUndo, type DeleteResult } from './useTransactions';

export type { Category } from '../db/repositories/categories';
export type { Transaction } from '../db/repositories/transactions';

export type EditorTarget =
  { kind: 'edit'; id: string } | { kind: 'refund'; originalId: string };

export type EditorSaveResult =
  | { ok: true }
  | { ok: false; error: 'busy' | 'saved' | 'missing' | 'unexpected' }
  | { ok: false; error: 'invalid'; errors: FormErrors };

type Data = {
  categories: Category[];
  // The row being edited (undefined for a new refund).
  row: Transaction | undefined;
  // The original debit, for a refund (new or edited).
  original: Transaction | undefined;
  // Every refund of the relevant original (the edited row, or the
  // refund's original), deleted ones included.
  linked: Transaction[];
};

type State =
  | { status: 'loading' | 'missing' | 'error' }
  | {
      status: 'ready';
      data: Data;
      initial: TransactionFormValues;
      refreshFailed: boolean;
    };

function isOrdinaryDebit(row: Transaction): boolean {
  return row.type === 'debit' && row.linkedTransactionId === null;
}

// Reads what the target needs; undefined if the target is missing or can't
// be refunded.
function readData(target: EditorTarget): Data | undefined {
  const categories = listCategories();
  if (target.kind === 'refund') {
    const original = getTransaction(target.originalId);
    if (original === undefined || !isOrdinaryDebit(original)) {
      return undefined;
    }
    return {
      categories,
      row: undefined,
      original,
      linked: listLinkedRefunds(original.id),
    };
  }
  const row = getTransaction(target.id);
  if (row === undefined) {
    return undefined;
  }
  if (row.linkedTransactionId === null) {
    return {
      categories,
      row,
      original: undefined,
      linked: listLinkedRefunds(row.id),
    };
  }
  const original = getTransaction(row.linkedTransactionId);
  if (original === undefined) {
    return undefined;
  }
  return { categories, row, original, linked: listLinkedRefunds(original.id) };
}

function live(rows: readonly Transaction[]): Transaction[] {
  return rows.filter((row) => row.deletedAt === null);
}

// The rules the form applies for this data.
export function editorContext(data: Data): FormContext {
  const context: FormContext = {};
  const { row, original } = data;
  if (row !== undefined) {
    context.existing = {
      occurredAt: row.occurredAt,
      categoryId: row.categoryId,
    };
  }
  if (original !== undefined) {
    const others = live(data.linked).filter((r) => r.id !== row?.id);
    context.refund = {
      categoryId: original.categoryId,
      originalDate: localDateOf(original.occurredAt),
      maxPaise:
        original.amountPaise - sumPaise(others.map((r) => r.amountPaise)),
    };
  } else {
    const refunds = live(data.linked);
    if (refunds.length > 0) {
      const dates = refunds.map((r) => localDateOf(r.occurredAt));
      context.refunded = {
        minPaise: sumPaise(refunds.map((r) => r.amountPaise)),
        latestDate: dates.reduce((a, b) =>
          compareLocalDates(a, b) <= 0 ? a : b,
        ),
      };
    }
  }
  return context;
}

function initialValues(data: Data, now: number): TransactionFormValues {
  const { row, original } = data;
  if (row !== undefined) {
    return {
      type: row.type,
      amountText: paiseToAmountText(row.amountPaise),
      categoryId: row.categoryId,
      date: localDateOf(row.occurredAt),
      paymentMode: row.paymentMode,
      note: row.note ?? '',
    };
  }
  if (original === undefined) {
    throw new Error('a new refund needs its original');
  }
  return {
    type: 'credit',
    amountText: '',
    categoryId: original.categoryId,
    date: defaultRefundDate(localDateOf(original.occurredAt), now),
    paymentMode: original.paymentMode,
    note: '',
  };
}

// Maps a repository error from saving to form errors.
function saveFailure(error: unknown, context: FormContext): EditorSaveResult {
  if (!(error instanceof RepositoryError)) {
    return { ok: false, error: 'unexpected' };
  }
  const refund = context.refund !== undefined;
  if (error.code === 'invalid_input' && error.field === 'amountPaise') {
    return {
      ok: false,
      error: 'invalid',
      errors: { amount: refund ? 'above_refundable' : 'below_refunded' },
    };
  }
  if (error.code === 'invalid_input' && error.field === 'occurredAt') {
    return {
      ok: false,
      error: 'invalid',
      errors: { date: refund ? 'before_original' : 'after_refund' },
    };
  }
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
  if (error.code === 'not_found') {
    return { ok: false, error: 'missing' };
  }
  return { ok: false, error: 'unexpected' };
}

export function useTransactionEditor(target: EditorTarget) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const busyRef = useRef(false);
  const doneRef = useRef(false);
  const kind = target.kind;
  const targetId = target.kind === 'edit' ? target.id : target.originalId;

  // Returns the fresh data, or undefined if the target is gone or reading
  // failed.
  const load = useCallback((): Data | undefined => {
    const current: EditorTarget =
      kind === 'edit' ? { kind, id: targetId } : { kind, originalId: targetId };
    let data: Data | undefined;
    try {
      data = readData(current);
    } catch {
      setState((previous) =>
        previous.status === 'ready'
          ? { ...previous, refreshFailed: true }
          : { status: 'error' },
      );
      return undefined;
    }
    if (data === undefined) {
      // After a successful save or delete the screen is closing; keep
      // showing the form rather than "missing".
      if (!doneRef.current) {
        setState({ status: 'missing' });
      }
      return undefined;
    }
    const fresh = data;
    const now = Date.now();
    setState((previous) => ({
      status: 'ready',
      data: fresh,
      initial:
        previous.status === 'ready'
          ? previous.initial
          : initialValues(fresh, now),
      refreshFailed: false,
    }));
    return fresh;
  }, [kind, targetId]);

  const reload = useCallback(() => {
    load();
  }, [load]);

  useFocusEffect(reload);

  const save = useCallback(
    (values: TransactionFormValues): EditorSaveResult => {
      if (doneRef.current) {
        return { ok: false, error: 'saved' };
      }
      if (busyRef.current) {
        return { ok: false, error: 'busy' };
      }
      busyRef.current = true;
      setBusy(true);
      try {
        const data = load();
        if (data === undefined) {
          return { ok: false, error: 'missing' };
        }
        const context = editorContext(data);
        const checked = validateTransactionForm(
          values,
          data.categories,
          Date.now(),
          context,
        );
        if (!checked.ok) {
          return { ok: false, error: 'invalid', errors: checked.errors };
        }
        const input = checked.input;
        try {
          if (data.row === undefined) {
            createRefund(targetId, {
              amountPaise: input.amountPaise,
              occurredAt: input.occurredAt,
              note: input.note,
              paymentMode: input.paymentMode,
            });
          } else {
            const changes = transactionChanges(input, {
              type: data.row.type,
              amountPaise: data.row.amountPaise,
              categoryId: data.row.categoryId,
              occurredAt: data.row.occurredAt,
              note: data.row.note,
              paymentMode: data.row.paymentMode,
            });
            if (Object.keys(changes).length > 0) {
              updateTransaction(data.row.id, changes);
            }
          }
        } catch (error) {
          return saveFailure(error, context);
        }
        doneRef.current = true;
        setSaved(true);
        return { ok: true };
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [load, targetId],
  );

  // Deletes the edited row (with its live refunds when `includeRefunds`)
  // and offers an undo on the Transactions list.
  const remove = useCallback(
    (includeRefunds: boolean): DeleteResult => {
      if (doneRef.current || busyRef.current || kind !== 'edit') {
        return { ok: false, error: 'busy' };
      }
      busyRef.current = true;
      setBusy(true);
      try {
        const result = deleteWithUndo(targetId, includeRefunds);
        if (result.ok) {
          doneRef.current = true;
          setSaved(true);
        }
        return result;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [kind, targetId],
  );

  const ready = state.status === 'ready' ? state : undefined;
  const data = ready?.data;
  const context = useMemo(
    () => (data === undefined ? {} : editorContext(data)),
    [data],
  );
  const liveRefunds = data === undefined ? [] : live(data.linked);

  return {
    status: state.status,
    categories: data?.categories ?? [],
    row: data?.row,
    original: data?.original,
    initial: ready?.initial,
    refreshFailed: ready?.refreshFailed ?? false,
    context,
    // The edited row is a debit with any refunds (deleted ones too), so its
    // type can't change.
    typeLocked:
      data !== undefined &&
      (data.original !== undefined ||
        (data.row !== undefined && data.linked.length > 0)),
    // Live refunds of the edited debit, which a delete would include.
    refundCount: data?.original === undefined ? liveRefunds.length : 0,
    refundedPaise:
      data?.original === undefined
        ? sumPaise(liveRefunds.map((r) => r.amountPaise))
        : 0,
    busy,
    saved,
    reload,
    save,
    remove,
  };
}
