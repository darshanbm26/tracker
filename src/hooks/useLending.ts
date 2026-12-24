// The Lending tab and Add person (docs/ARCHITECTURE.md, Sections 6, 7.3
// and 9; owner decisions T5.1 D3, D10–D12). Screens use these hooks; only
// the hooks call the repositories.
//
// Data is reloaded when the screen gains focus and when the app returns to
// the foreground; there is no timer, so an upcoming entry starts counting at
// the first reload after its time (D12). Each reload takes one clock
// reading, used for every balance and total of that view (D7).

import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import {
  listLendingEntries,
  type LendingEntry,
} from '../db/repositories/lending';
import {
  createPerson,
  listPeople,
  type Person,
} from '../db/repositories/people';
import {
  peopleView,
  validatePersonForm,
  type PeopleView,
  type PersonFormValues,
  type PersonNameError,
} from '../lib/people';

type Data = { people: Person[]; entries: LendingEntry[]; now: number };

type State = {
  status: 'loading' | 'ready' | 'error';
  data: Data | null;
  // A reload after the first one failed; the last data stays shown.
  refreshFailed: boolean;
};

// Reloads on focus and on return to the foreground, while focused. Also
// used by the person ledger.
export function useFocusReload(reload: () => void) {
  useFocusEffect(
    useCallback(() => {
      reload();
      const subscription = AppState.addEventListener('change', (next) => {
        if (next === 'active') {
          reload();
        }
      });
      return () => subscription.remove();
    }, [reload]),
  );
}

export function useLending() {
  const [state, setState] = useState<State>({
    status: 'loading',
    data: null,
    refreshFailed: false,
  });

  const reload = useCallback(() => {
    try {
      const data = {
        people: listPeople(),
        entries: listLendingEntries(),
        now: Date.now(),
      };
      setState({ status: 'ready', data, refreshFailed: false });
    } catch {
      setState((previous) =>
        previous.data !== null
          ? { ...previous, refreshFailed: true }
          : { status: 'error', data: null, refreshFailed: false },
      );
    }
  }, []);

  useFocusReload(reload);

  const view = useMemo((): PeopleView | null => {
    if (state.data === null) {
      return null;
    }
    try {
      return peopleView(state.data.people, state.data.entries, state.data.now);
    } catch {
      return null;
    }
  }, [state.data]);

  return {
    // A calculation that failed (for example an overflow) is an error too.
    status: state.status === 'ready' && view === null ? 'error' : state.status,
    view,
    refreshFailed: state.refreshFailed,
    reload,
  };
}

export type AddPersonResult =
  | { ok: true }
  | { ok: false; error: 'busy' | 'saved' | 'unexpected' }
  | { ok: false; error: 'invalid'; nameError: PersonNameError };

export function useAddPerson() {
  // Live people, for the duplicate-name warning only (D3). If they can't be
  // read, the warning is simply not shown.
  const [people, setPeople] = useState<Person[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const busyRef = useRef(false);
  const savedRef = useRef(false);

  const reload = useCallback(() => {
    try {
      setPeople(listPeople());
    } catch {
      // Keep the last list; saving does not depend on it.
    }
  }, []);

  useFocusEffect(reload);

  // A ref guards against a second tap before the next render.
  const save = useCallback((values: PersonFormValues): AddPersonResult => {
    if (savedRef.current) {
      return { ok: false, error: 'saved' };
    }
    if (busyRef.current) {
      return { ok: false, error: 'busy' };
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const checked = validatePersonForm(values);
      if (!checked.ok) {
        return { ok: false, error: 'invalid', nameError: checked.error };
      }
      try {
        createPerson(checked.input);
      } catch {
        return { ok: false, error: 'unexpected' };
      }
      savedRef.current = true;
      setSaved(true);
      return { ok: true };
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  return { people, busy, saved, save };
}
