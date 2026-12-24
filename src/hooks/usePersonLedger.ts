// One person's ledger and Add entry (docs/ARCHITECTURE.md, Sections 7.4,
// 8.4 and 9; owner decisions T5.1 D4, D7, D9, D12). Screens use this hook;
// only the hook calls the repositories.
//
// All live lending entries are read, not only this person's: the save
// checks that every lending amount together stays within safe integers
// (D4), upcoming entries included. Right before saving, the person and the
// entries are read again and the form is checked against the current
// clock; nothing is written if any check fails.

import { useCallback, useMemo, useRef, useState } from 'react';

import {
  createLendingEntry,
  listLendingEntries,
  type LendingEntry,
} from '../db/repositories/lending';
import { listPeople, type Person } from '../db/repositories/people';
import { RepositoryError } from '../db/repositories/shared';
import {
  ledgerEntries,
  summarizePerson,
  validateEntryForm,
  type EntryFormErrors,
  type EntryFormValues,
  type LedgerEntry,
  type PersonSummary,
} from '../lib/people';
import { useFocusReload } from './useLending';

type Data = { person: Person | null; entries: LendingEntry[]; now: number };

type State = {
  status: 'loading' | 'ready' | 'error';
  data: Data | null;
  refreshFailed: boolean;
};

export type LedgerView = {
  summary: PersonSummary;
  // This person's entries, newest first.
  entries: LedgerEntry[];
  now: number;
};

export type AddEntryResult =
  | { ok: true }
  | { ok: false; error: 'busy' | 'saved' | 'missing' | 'unexpected' }
  | { ok: false; error: 'invalid'; errors: EntryFormErrors };

function readData(personId: string): Data {
  return {
    person: listPeople().find((p) => p.id === personId) ?? null,
    entries: listLendingEntries(),
    now: Date.now(),
  };
}

// `personId` is null when the route parameter is missing or malformed: the
// ledger then shows that the person doesn't exist.
export function usePersonLedger(personId: string | null) {
  const [state, setState] = useState<State>({
    status: 'loading',
    data: null,
    refreshFailed: false,
  });
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const busyRef = useRef(false);
  const savedRef = useRef(false);

  const reload = useCallback(() => {
    if (personId === null) {
      setState({
        status: 'ready',
        data: { person: null, entries: [], now: Date.now() },
        refreshFailed: false,
      });
      return;
    }
    try {
      setState({
        status: 'ready',
        data: readData(personId),
        refreshFailed: false,
      });
    } catch {
      setState((previous) =>
        previous.data !== null
          ? { ...previous, refreshFailed: true }
          : { status: 'error', data: null, refreshFailed: false },
      );
    }
  }, [personId]);

  useFocusReload(reload);

  const view = useMemo((): LedgerView | null | 'failed' => {
    const data = state.data;
    if (data === null || data.person === null) {
      return null;
    }
    try {
      return {
        summary: summarizePerson(data.person, data.entries, data.now),
        entries: ledgerEntries(data.entries, data.person.id),
        now: data.now,
      };
    } catch {
      return 'failed';
    }
  }, [state.data]);

  const save = useCallback(
    (values: EntryFormValues): AddEntryResult => {
      if (savedRef.current) {
        return { ok: false, error: 'saved' };
      }
      if (busyRef.current) {
        return { ok: false, error: 'busy' };
      }
      busyRef.current = true;
      setBusy(true);
      try {
        if (personId === null) {
          return { ok: false, error: 'missing' };
        }
        let fresh: Data;
        try {
          fresh = readData(personId);
        } catch {
          return { ok: false, error: 'unexpected' };
        }
        if (fresh.person === null) {
          return { ok: false, error: 'missing' };
        }
        const checked = validateEntryForm(values, fresh.entries, fresh.now);
        if (!checked.ok) {
          return { ok: false, error: 'invalid', errors: checked.errors };
        }
        try {
          createLendingEntry({ personId, ...checked.input });
        } catch (error) {
          return error instanceof RepositoryError && error.code === 'not_found'
            ? { ok: false, error: 'missing' }
            : { ok: false, error: 'unexpected' };
        }
        savedRef.current = true;
        setSaved(true);
        return { ok: true };
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [personId],
  );

  const data = state.data;
  return {
    status:
      state.status !== 'ready' || data === null
        ? state.status
        : data.person === null
          ? ('missing' as const)
          : view === 'failed'
            ? ('error' as const)
            : ('ready' as const),
    view: view === 'failed' ? null : view,
    // All live entries (every person's), for the form's live checks.
    allEntries: data?.entries ?? [],
    refreshFailed: state.refreshFailed,
    busy,
    saved,
    reload,
    save,
  };
}
