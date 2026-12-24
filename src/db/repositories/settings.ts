// Cycle settings and app settings (docs/ARCHITECTURE.md, Sections 7.6, 7.7
// and 8.2).

import { and, asc, eq, isNull } from 'drizzle-orm';

import { planStartDayChange } from '../../lib/cycle';
import { appSettings, cycleSettings } from '../schema';
import {
  database,
  inTransaction,
  newId,
  RepositoryError,
  requireInteger,
  requireOneOf,
  requireTimestamp,
  softDeleteById,
  type Transaction,
} from './shared';

// ---------------------------------------------------------------------------
// Cycle settings: append-only history.
//
// Section 8.2 and decision D7: changing the start day inserts a new row, and
// past cycles keep the rule that was in effect for them. Every row the app
// creates is in effect from the moment it exists, so no live row may be
// changed or removed. `updateCycleSetting` and `softDeleteCycleSetting`
// exist for the Section 13 repository API but are guarded: for a live row
// they throw `protected` and change nothing (owner-approved exception, T1.2).
// Computing "start of today" and resolving the rule for a date belong to
// src/lib/cycle.ts (T1.3); the cycle-change workflow is saveCycleStartDay
// below (T4.1).
// ---------------------------------------------------------------------------

export type CycleSetting = typeof cycleSettings.$inferSelect;

export type NewCycleSettingInput = {
  startDay: number;
  effectiveFrom: number;
};

export type CycleSettingChanges = Partial<NewCycleSettingInput>;

function assertValidCycleChanges(changes: CycleSettingChanges): void {
  if (changes.startDay !== undefined) {
    requireInteger(changes.startDay, 'startDay', 1, 31);
  }
  if (changes.effectiveFrom !== undefined) {
    requireTimestamp(changes.effectiveFrom, 'effectiveFrom');
  }
}

export function createCycleSetting(input: NewCycleSettingInput): CycleSetting {
  const startDay = requireInteger(input.startDay, 'startDay', 1, 31);
  const effectiveFrom = requireTimestamp(input.effectiveFrom, 'effectiveFrom');
  const now = Date.now();
  return database()
    .insert(cycleSettings)
    .values({
      id: newId(),
      startDay,
      effectiveFrom,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    })
    .returning()
    .get();
}

function findCycleSetting(id: string): Pick<CycleSetting, 'deletedAt'> {
  const row = database()
    .select({ deletedAt: cycleSettings.deletedAt })
    .from(cycleSettings)
    .where(eq(cycleSettings.id, id))
    .get();
  if (row === undefined) {
    throw new RepositoryError('not_found', 'cycle setting not found');
  }
  return row;
}

const PROTECTED_MESSAGE =
  'cycle settings are history: add a new rule instead of changing one';

// Guarded: never modifies a row. Invalid input is `invalid_input`; a missing
// or deleted row is `not_found`; a live row is `protected`.
export function updateCycleSetting(
  id: string,
  changes: CycleSettingChanges,
): never {
  assertValidCycleChanges(changes);
  if (findCycleSetting(id).deletedAt !== null) {
    throw new RepositoryError('not_found', 'cycle setting not found');
  }
  throw new RepositoryError('protected', PROTECTED_MESSAGE);
}

// Guarded: never deletes a live row (`protected`). A missing id is
// `not_found`; an already deleted row is a no-op.
export function softDeleteCycleSetting(id: string): void {
  if (findCycleSetting(id).deletedAt !== null) {
    return;
  }
  throw new RepositoryError('protected', PROTECTED_MESSAGE);
}

// Live rules in chronological order (by effective date, then creation).
export function listCycleSettings(): CycleSetting[] {
  return database()
    .select()
    .from(cycleSettings)
    .where(isNull(cycleSettings.deletedAt))
    .orderBy(
      asc(cycleSettings.effectiveFrom),
      asc(cycleSettings.createdAt),
      asc(cycleSettings.id),
    )
    .all();
}

// ---------------------------------------------------------------------------
// App settings: key-value (Section 7.7). An unset setting has no live row.
// ---------------------------------------------------------------------------

export type AppSetting = typeof appSettings.$inferSelect;

export type AppSettingValues = {
  theme: 'system' | 'light' | 'dark';
  app_lock_enabled: '0' | '1';
  onboarding_done: '0' | '1';
  // Unix epoch milliseconds as a decimal string, e.g. '1798024832668'.
  last_backup_at: string;
  currency: 'INR';
  // The type of the last transaction saved from Add (Section 9: "Remembers
  // the last-used type").
  last_transaction_type: 'credit' | 'debit';
};

export type AppSettingKey = keyof AppSettingValues;

const SETTING_KEYS: readonly AppSettingKey[] = [
  'theme',
  'app_lock_enabled',
  'onboarding_done',
  'last_backup_at',
  'currency',
  'last_transaction_type',
];

const SETTING_VALUES: Record<
  Exclude<AppSettingKey, 'last_backup_at'>,
  readonly string[]
> = {
  theme: ['system', 'light', 'dark'],
  app_lock_enabled: ['0', '1'],
  onboarding_done: ['0', '1'],
  currency: ['INR'],
  last_transaction_type: ['credit', 'debit'],
};

function isEpochMillisString(value: string): boolean {
  return /^(0|[1-9][0-9]*)$/.test(value) && Number.isSafeInteger(Number(value));
}

function validateSetting(key: unknown, value: unknown): AppSettingKey {
  const validKey = requireOneOf(key, SETTING_KEYS, 'key');
  const valid =
    typeof value === 'string' &&
    (validKey === 'last_backup_at'
      ? isEpochMillisString(value)
      : SETTING_VALUES[validKey].includes(value));
  if (!valid) {
    throw new RepositoryError(
      'invalid_input',
      'value is not allowed for this setting',
      'value',
    );
  }
  return validKey;
}

export function createAppSetting<K extends AppSettingKey>(
  key: K,
  value: AppSettingValues[K],
): AppSetting {
  const validKey = validateSetting(key, value);
  return inTransaction((tx) => {
    const existing = tx
      .select({ id: appSettings.id })
      .from(appSettings)
      .where(and(eq(appSettings.key, validKey), isNull(appSettings.deletedAt)))
      .get();
    if (existing !== undefined) {
      throw new RepositoryError(
        'duplicate',
        'this setting already exists',
        'key',
      );
    }
    const now = Date.now();
    return tx
      .insert(appSettings)
      .values({
        id: newId(),
        key: validKey,
        value,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })
      .returning()
      .get();
  });
}

export function updateAppSetting<K extends AppSettingKey>(
  key: K,
  value: AppSettingValues[K],
): AppSetting {
  const validKey = validateSetting(key, value);
  const updated = database()
    .update(appSettings)
    .set({ value, updatedAt: Date.now() })
    .where(and(eq(appSettings.key, validKey), isNull(appSettings.deletedAt)))
    .returning()
    .get();
  if (updated === undefined) {
    throw new RepositoryError('not_found', 'setting not found', 'key');
  }
  return updated;
}

// Unsets a setting. A key that was never set is `not_found`; a key whose
// rows are all deleted already is a no-op.
export function softDeleteAppSetting(key: AppSettingKey): void {
  const validKey = requireOneOf(key, SETTING_KEYS, 'key');
  inTransaction((tx) => {
    const rows = tx
      .select({ id: appSettings.id, deletedAt: appSettings.deletedAt })
      .from(appSettings)
      .where(eq(appSettings.key, validKey))
      .all();
    if (rows.length === 0) {
      throw new RepositoryError('not_found', 'setting not found', 'key');
    }
    const live = rows.find((row) => row.deletedAt === null);
    if (live !== undefined) {
      softDeleteById(tx, appSettings, live.id);
    }
  });
}

// Live settings, by key.
export function listAppSettings(): AppSetting[] {
  return database()
    .select()
    .from(appSettings)
    .where(isNull(appSettings.deletedAt))
    .orderBy(asc(appSettings.key))
    .all();
}

// ---------------------------------------------------------------------------
// Onboarding and cycle start-day changes (T4.1, Sections 7.6, 8.2 and 9).
// ---------------------------------------------------------------------------

function liveCycleRules(tx: Transaction): CycleSetting[] {
  return tx
    .select()
    .from(cycleSettings)
    .where(isNull(cycleSettings.deletedAt))
    .all();
}

// Sets a setting inside `tx`: creates it, or updates the live row when its
// value differs. Never creates a second live row.
function writeSetting<K extends AppSettingKey>(
  tx: Transaction,
  key: K,
  value: AppSettingValues[K],
): void {
  const validKey = validateSetting(key, value);
  const existing = tx
    .select({ id: appSettings.id, value: appSettings.value })
    .from(appSettings)
    .where(and(eq(appSettings.key, validKey), isNull(appSettings.deletedAt)))
    .get();
  const now = Date.now();
  if (existing === undefined) {
    tx.insert(appSettings)
      .values({
        id: newId(),
        key: validKey,
        value,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })
      .run();
  } else if (existing.value !== value) {
    tx.update(appSettings)
      .set({ value, updatedAt: now })
      .where(eq(appSettings.id, existing.id))
      .run();
  }
}

// Records when a complete encrypted backup file was created (task T8.2,
// owner decision D9): not that it was saved or received anywhere.
export function saveLastBackupAt(createdAt: number): void {
  const time = requireTimestamp(createdAt, 'lastBackupAt');
  inTransaction((tx) => writeSetting(tx, 'last_backup_at', String(time)));
}

// Skipping onboarding: marks it done and changes nothing else.
export function completeOnboarding(): void {
  inTransaction((tx) => writeSetting(tx, 'onboarding_done', '1'));
}

export type CycleStartDayResult = { changed: boolean };

// Changes the cycle start day at `now`, in one immediate transaction. The
// new rule is exactly the one src/lib/cycle.ts plans from the live history
// (in effect from the start of today, and newer than any rule of the same
// day), so the preview built from the same plan matches what is saved.
// - The configured day again: no rule is written.
// - Today earlier than the latest rule's day (the clock is behind):
//   `invalid_input` on `effectiveFrom`, and nothing is written.
// - With `completeOnboarding`, `onboarding_done` is set to '1' in the same
//   transaction, so either both writes happen or neither does.
// History stays append-only: existing rows are never changed.
export function saveCycleStartDay(
  startDay: number,
  now: number,
  options: { completeOnboarding?: boolean } = {},
): CycleStartDayResult {
  const day = requireInteger(startDay, 'startDay', 1, 31);
  const time = requireTimestamp(now, 'now');
  return inTransaction((tx) => {
    const plan = planStartDayChange(liveCycleRules(tx), day, time);
    if (plan.kind === 'clock_behind') {
      throw new RepositoryError(
        'invalid_input',
        'effectiveFrom is before the latest cycle rule',
        'effectiveFrom',
      );
    }
    if (plan.kind === 'change') {
      tx.insert(cycleSettings)
        .values({
          id: newId(),
          ...plan.rule,
          updatedAt: plan.rule.createdAt,
          deletedAt: null,
        })
        .run();
    }
    if (options.completeOnboarding === true) {
      writeSetting(tx, 'onboarding_done', '1');
    }
    return { changed: plan.kind === 'change' };
  });
}
