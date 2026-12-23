// Category management for the Categories screens (docs/ARCHITECTURE.md,
// Sections 6, 8.3 and 9). Screens use this hook; only the hook calls the
// category repository.
//
// The repositories are synchronous, so every mutation has finished (and has
// either committed or rolled back) when it returns. A failed mutation
// changed nothing. A successful one is followed by a reload; if only the
// reload fails, the result says so (`refreshed: false`) and `error` becomes
// 'refresh_after_change', so screens never claim that nothing changed.

import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';

import {
  createCategory,
  listCategories,
  listCategoryIdsInUse,
  reorderCategories,
  softDeleteCategory,
  updateCategory,
  type Category,
  type CategoryChanges,
  type NewCategoryInput,
} from '../db/repositories/categories';
import { RepositoryError } from '../db/repositories/shared';
import {
  categorySections,
  moveInSection,
  orderCategories,
  orderFingerprint,
  type CategorySection,
  type CategorySectionType,
  type MoveDirection,
} from '../lib/categories';

export type { Category, NewCategoryInput } from '../db/repositories/categories';
export type { CategorySectionType, MoveDirection } from '../lib/categories';

export type CategoryUpdate = Omit<CategoryChanges, 'sortOrder'>;

export type CategoryErrorCode =
  | 'busy'
  | 'not_found'
  | 'invalid_input'
  | 'duplicate'
  | 'in_use'
  | 'incompatible_category'
  | 'stale'
  | 'unexpected';

export type MutationResult<T> =
  | { ok: true; value: T; refreshed: boolean }
  | { ok: false; error: CategoryErrorCode; field?: string };

export type CategoriesError = 'load' | 'refresh_after_change';

type State = {
  status: 'loading' | 'ready' | 'error';
  error: CategoriesError | null;
  categories: Category[];
  inUseIds: ReadonlySet<string>;
};

const INITIAL: State = {
  status: 'loading',
  error: null,
  categories: [],
  inUseIds: new Set(),
};

function failure<T>(error: unknown): MutationResult<T> {
  if (!(error instanceof RepositoryError)) {
    return { ok: false, error: 'unexpected' };
  }
  if (error.code === 'invalid_input' && error.field === 'order') {
    return { ok: false, error: 'stale' };
  }
  if (error.code === 'protected') {
    return { ok: false, error: 'unexpected' };
  }
  return { ok: false, error: error.code, field: error.field };
}

export function useCategories() {
  const [state, setState] = useState<State>(INITIAL);
  const [busy, setBusy] = useState(false);
  // The latest loaded categories, for moves made by rapid taps before a
  // re-render.
  const latest = useRef<Category[]>([]);
  const busyRef = useRef(false);

  // Loads categories and the ids in use together; if either fails, the
  // state is an error and nothing (in particular, no delete eligibility) is
  // assumed.
  const load = useCallback((afterChange: boolean): boolean => {
    try {
      const categories = orderCategories(listCategories());
      const inUseIds = new Set(listCategoryIdsInUse());
      latest.current = categories;
      setState({ status: 'ready', error: null, categories, inUseIds });
      return true;
    } catch {
      setState((previous) => ({
        ...previous,
        status: 'error',
        error: afterChange ? 'refresh_after_change' : 'load',
      }));
      return false;
    }
  }, []);

  const reload = useCallback(() => {
    load(false);
  }, [load]);

  useFocusEffect(reload);

  const mutate = useCallback(
    <T>(work: () => T): MutationResult<T> => {
      if (busyRef.current) {
        return { ok: false, error: 'busy' };
      }
      busyRef.current = true;
      setBusy(true);
      try {
        let value: T;
        try {
          value = work();
        } catch (error) {
          return failure(error);
        }
        return { ok: true, value, refreshed: load(true) };
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [load],
  );

  const create = useCallback(
    (input: NewCategoryInput) => mutate(() => createCategory(input)),
    [mutate],
  );

  const update = useCallback(
    (id: string, changes: CategoryUpdate) =>
      mutate(() => updateCategory(id, changes)),
    [mutate],
  );

  const setArchived = useCallback(
    (id: string, isArchived: boolean) =>
      mutate(() => updateCategory(id, { isArchived })),
    [mutate],
  );

  const remove = useCallback(
    (id: string) =>
      mutate(() => {
        softDeleteCategory(id);
        return true;
      }),
    [mutate],
  );

  // Moves an active category within a section. A move that is not possible
  // (first, last, archived) writes nothing and returns `value: false`. The
  // move is computed from the latest loaded list and checked against the
  // database inside the reorder transaction; if the list was outdated,
  // nothing is written, the list is reloaded and the error is 'stale'.
  const move = useCallback(
    (
      id: string,
      section: CategorySectionType,
      direction: MoveDirection,
    ): MutationResult<boolean> => {
      const current = latest.current;
      const order = moveInSection(current, id, section, direction);
      if (order === null) {
        return { ok: true, value: false, refreshed: true };
      }
      const fingerprint = orderFingerprint(current);
      const result = mutate(() => {
        reorderCategories(fingerprint, order);
        return true;
      });
      if (!result.ok && result.error === 'stale') {
        load(false);
      }
      return result;
    },
    [load, mutate],
  );

  const sections: [CategorySection<Category>, CategorySection<Category>] =
    useMemo(() => categorySections(state.categories), [state.categories]);

  return {
    status: state.status,
    error: state.error,
    categories: state.categories,
    inUseIds: state.inUseIds,
    sections,
    busy,
    reload,
    create,
    update,
    setArchived,
    remove,
    move,
  };
}
