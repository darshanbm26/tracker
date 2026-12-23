// The undo snackbar's state (docs/ARCHITECTURE.md, Section 9; owner
// decision T3.2 D9). One pending undo at a time, shared by the
// Transactions list and the Edit screen, so a delete made on the Edit
// screen can be undone from the list it returns to.
//
// - The window is UNDO_WINDOW_MS from the delete, as an absolute expiry
//   time; a late timer never extends it, and an expired undo restores
//   nothing.
// - Only a successful delete replaces the pending undo.
// - An undo is taken out of the store before it runs, so it runs at most
//   once. It restores exactly the rows that delete changed, checked against
//   that delete's deleted_at, so it cannot restore rows deleted again later.
// - The undo ends when the app goes to the background, when the list ends
//   it (leaving the transaction screens) and when the app stops (it is kept
//   in memory only). The rows then simply stay soft-deleted.

import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import {
  restoreTransactions,
  type DeletedTransactions,
} from '../db/repositories/transactions';

export const UNDO_WINDOW_MS = 10_000;

export type PendingUndo = {
  deleted: DeletedTransactions;
  message: string;
  expiresAt: number;
};

export type UndoResult =
  { ok: true } | { ok: false; error: 'none' | 'expired' | 'failed' };

let pending: PendingUndo | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) {
    listener();
  }
}

function setPending(next: PendingUndo | null): void {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
  pending = next;
  if (next !== null) {
    timer = setTimeout(
      () => {
        if (pending === next) {
          setPending(null);
        }
      },
      Math.max(0, next.expiresAt - Date.now()),
    );
  }
  emit();
}

AppState.addEventListener('change', (state) => {
  if (state !== 'active' && pending !== null) {
    setPending(null);
  }
});

// Called after a successful delete. Does nothing if the delete changed no
// rows (it was already deleted), so the earlier pending undo stays.
export function offerUndo(deleted: DeletedTransactions, message: string): void {
  if (deleted.ids.length === 0) {
    return;
  }
  setPending({
    deleted,
    message,
    expiresAt: deleted.deletedAt + UNDO_WINDOW_MS,
  });
}

// Ends the pending undo without restoring anything.
export function endUndo(): void {
  if (pending !== null) {
    setPending(null);
  }
}

export function undoDelete(): UndoResult {
  const current = pending;
  if (current === null) {
    return { ok: false, error: 'none' };
  }
  setPending(null);
  if (Date.now() >= current.expiresAt) {
    return { ok: false, error: 'expired' };
  }
  try {
    restoreTransactions(current.deleted);
    return { ok: true };
  } catch {
    return { ok: false, error: 'failed' };
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): PendingUndo | null {
  return pending;
}

// The pending undo, or null.
export function useDeleteUndo(): PendingUndo | null {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
