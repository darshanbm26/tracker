import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useEffect, useState } from 'react';

import migrations from '../../drizzle/migrations';
import { openDatabase } from './client';
import { seedDefaults, type SeedResult } from './seed';

export type DatabaseStatus = 'loading' | 'ready' | 'error';

// The shared startup promise. It is scoped to the current JavaScript runtime
// (this module instance): a reload starts a new runtime, and in development
// Fast Refresh of this module creates a new instance and a new promise.
let initialization: Promise<void> | undefined;

// Opens tracker.db, applies Drizzle's generated migrations and seeds the
// default data on first launch (./seed.ts), once per runtime: every caller
// shares the same promise, so repeated or overlapping calls never start a
// second migration or seed run. Uses Drizzle's own Expo migrator
// (the `migrate` function that Drizzle's `useMigrations` hook wraps), so
// migration history lives only in Drizzle's __drizzle_migrations table and
// already-applied migrations are skipped. Unlike `useMigrations`, this also
// catches errors thrown while opening the database. A failed migration is
// rolled back by Drizzle, and a failed seed is rolled back in its own
// transaction; nothing is reset, deleted or dropped. A failure stays cached:
// recovery is restarting the app, as the error screen says.
function initializeDatabase(): Promise<void> {
  initialization ??= (async () => {
    const { db, sqlite } = openDatabase();
    await migrate(db, migrations);
    const seed = seedDefaults(db);
    if (__DEV__) {
      // A failing development log must never block a successful startup.
      try {
        logDatabaseStatus(sqlite, seed);
      } catch (error) {
        console.warn('[db] status log failed:', describeError(error));
      }
    }
  })();
  return initialization;
}

export function useDatabaseMigrations(): DatabaseStatus {
  const [status, setStatus] = useState<DatabaseStatus>('loading');

  useEffect(() => {
    let active = true;

    void initializeDatabase().then(
      () => {
        if (active) {
          setStatus('ready');
        }
      },
      (error: unknown) => {
        if (__DEV__) {
          console.error('[db] initialization failed:', describeError(error));
        }
        if (active) {
          setStatus('error');
        }
      },
    );

    return () => {
      active = false;
    };
  }, []);

  return status;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Development-only readiness log: schema information and row counts only,
// never row data or file paths. Recorded migration timestamps are the
// journal's generation times ("when"), not the time the migration ran on
// this device. "live" counts exclude soft-deleted rows; "all" includes them.
function logDatabaseStatus(sqlite: SQLiteDatabase, seed: SeedResult) {
  const foreignKeys = sqlite.getFirstSync<{ foreign_keys: number }>(
    'PRAGMA foreign_keys',
  )?.foreign_keys;
  const tables = sqlite
    .getAllSync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations' ORDER BY name",
    )
    .map((row) => row.name);
  const recorded = sqlite
    .getAllSync<{ created_at: number }>(
      'SELECT created_at FROM __drizzle_migrations ORDER BY created_at',
    )
    .map((row) => row.created_at);
  const journal = migrations.journal.entries.map(
    (entry) => `${entry.tag}@${entry.when}`,
  );
  const categoryCounts = sqlite.getFirstSync<{
    live: number;
    credit: number;
    debit: number;
    both: number;
    total: number;
  }>(
    "SELECT count(*) FILTER (WHERE deleted_at IS NULL) AS live, count(*) FILTER (WHERE deleted_at IS NULL AND type = 'credit') AS credit, count(*) FILTER (WHERE deleted_at IS NULL AND type = 'debit') AS debit, count(*) FILTER (WHERE deleted_at IS NULL AND type = 'both') AS both, count(*) AS total FROM categories",
  );
  const cycleCounts = sqlite.getFirstSync<{ live: number; total: number }>(
    'SELECT count(*) FILTER (WHERE deleted_at IS NULL) AS live, count(*) AS total FROM cycle_settings',
  );

  console.log(
    `[db] ready: foreign_keys=${foreignKeys}; ${tables.length} tables (${tables.join(', ')}); ` +
      `migration rows=${recorded.length} [${recorded.join(', ')}]; journal=[${journal.join(', ')}]; ` +
      `seed=${seed}; categories live=${categoryCounts?.live} (credit ${categoryCounts?.credit}, debit ${categoryCounts?.debit}, both ${categoryCounts?.both}), all=${categoryCounts?.total}; ` +
      `cycle_settings live=${cycleCounts?.live}, all=${cycleCounts?.total}`,
  );
}
