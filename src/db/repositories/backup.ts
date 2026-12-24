// Backup snapshot and restore (docs/ARCHITECTURE.md, Section 10; task
// T8.2). The one repository that reads and writes all seven tables
// (owner decision T8.2 D2).
//
// - readBackupTables: every row of every table, soft-deleted ones included,
//   in one read transaction (the driver is synchronous, so no write can run
//   between the table reads).
// - replaceAllData: the confirmed restore. One BEGIN IMMEDIATE transaction
//   physically deletes the current rows and inserts the backup's rows with
//   their original ids, timestamps and columns. This is the only physical
//   deletion in the app (owner-approved exception T8.2 D1); everything
//   else soft-deletes. Foreign keys stay on; `PRAGMA foreign_key_check` and
//   the row counts are checked before the commit; any error rolls back
//   every change. Migration history (__drizzle_migrations) and the schema
//   are never touched.
// - This phone's app_lock_enabled, onboarding_done and last_backup_at rows
//   are kept exactly as they are, ids and timestamps included (D10). The
//   backup's rows for those keys are skipped; if a backup row for another
//   key has the id of a kept row, the restore is refused.
//
// The payload must already be validated (src/lib/backup.ts); the database's
// own constraints check it again.

import {
  count,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  sql,
} from 'drizzle-orm';

import migrations from '../../../drizzle/migrations';
import {
  BACKUP_SCHEMA,
  BACKUP_TABLES,
  DEVICE_SETTING_KEYS,
  type BackupCounts,
  type BackupPayload,
  type BackupTables,
  transactionInsertOrder,
  type TableName,
} from '../../lib/backup';
import {
  appSettings,
  budgets,
  categories,
  cycleSettings,
  lendingEntries,
  people,
  transactions,
} from '../schema';
import { database, inTransaction, RepositoryError } from './shared';

const TABLES = {
  categories,
  transactions,
  people,
  lending_entries: lendingEntries,
  budgets,
  cycle_settings: cycleSettings,
  app_settings: appSettings,
} as const;

// Rows per INSERT, well under SQLite's limit on bound parameters.
const CHUNK = 50;

function latestMigration(): string {
  const entries = migrations.journal.entries;
  return entries[entries.length - 1].tag;
}

// The payload format must describe the schema this app runs.
function assertSchema(): void {
  if (latestMigration() !== BACKUP_SCHEMA) {
    throw new Error('backup schema does not match the database schema');
  }
}

const flag = (value: boolean): 0 | 1 => (value ? 1 : 0);

export function readBackupTables(): BackupTables {
  assertSchema();
  return database().transaction(
    (tx) => {
      const ordered = <T extends { created_at: number; id: string }>(
        rows: T[],
      ) =>
        rows.sort(
          (a, b) =>
            a.created_at - b.created_at ||
            (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
        );
      return {
        categories: ordered(
          tx
            .select()
            .from(categories)
            .all()
            .map((r) => ({
              id: r.id,
              name: r.name,
              type: r.type,
              color: r.color,
              icon: r.icon,
              sort_order: r.sortOrder,
              is_archived: flag(r.isArchived),
              created_at: r.createdAt,
              updated_at: r.updatedAt,
              deleted_at: r.deletedAt,
            })),
        ),
        transactions: ordered(
          tx
            .select()
            .from(transactions)
            .all()
            .map((r) => ({
              id: r.id,
              type: r.type,
              amount_paise: r.amountPaise,
              category_id: r.categoryId,
              occurred_at: r.occurredAt,
              note: r.note,
              payment_mode: r.paymentMode,
              linked_transaction_id: r.linkedTransactionId,
              created_at: r.createdAt,
              updated_at: r.updatedAt,
              deleted_at: r.deletedAt,
            })),
        ),
        people: ordered(
          tx
            .select()
            .from(people)
            .all()
            .map((r) => ({
              id: r.id,
              name: r.name,
              note: r.note,
              created_at: r.createdAt,
              updated_at: r.updatedAt,
              deleted_at: r.deletedAt,
            })),
        ),
        lending_entries: ordered(
          tx
            .select()
            .from(lendingEntries)
            .all()
            .map((r) => ({
              id: r.id,
              person_id: r.personId,
              direction: r.direction,
              amount_paise: r.amountPaise,
              occurred_at: r.occurredAt,
              note: r.note,
              created_at: r.createdAt,
              updated_at: r.updatedAt,
              deleted_at: r.deletedAt,
            })),
        ),
        budgets: ordered(
          tx
            .select()
            .from(budgets)
            .all()
            .map((r) => ({
              id: r.id,
              category_id: r.categoryId,
              amount_paise: r.amountPaise,
              is_active: flag(r.isActive),
              created_at: r.createdAt,
              updated_at: r.updatedAt,
              deleted_at: r.deletedAt,
            })),
        ),
        cycle_settings: ordered(
          tx
            .select()
            .from(cycleSettings)
            .all()
            .map((r) => ({
              id: r.id,
              start_day: r.startDay,
              effective_from: r.effectiveFrom,
              created_at: r.createdAt,
              updated_at: r.updatedAt,
              deleted_at: r.deletedAt,
            })),
        ),
        app_settings: ordered(
          tx
            .select()
            .from(appSettings)
            .all()
            .map((r) => ({
              id: r.id,
              key: r.key,
              value: r.value,
              created_at: r.createdAt,
              updated_at: r.updatedAt,
              deleted_at: r.deletedAt,
            })),
        ),
      };
    },
    { behavior: 'deferred' },
  );
}

// Live and total row counts per table, for the restore confirmation.
export function countCurrentData(): BackupCounts {
  return database().transaction(
    (tx) => {
      const counts = {} as BackupCounts;
      for (const name of BACKUP_TABLES) {
        const table = TABLES[name];
        const all = tx.select({ n: count() }).from(table).get()?.n ?? 0;
        const liveRows =
          tx
            .select({ n: count() })
            .from(table)
            .where(isNull(table.deletedAt))
            .get()?.n ?? 0;
        counts[name] = { live: liveRows, all };
      }
      return counts;
    },
    { behavior: 'deferred' },
  );
}

function chunks<T>(rows: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += CHUNK) {
    out.push(rows.slice(i, i + CHUNK));
  }
  return out;
}

// Replaces all data with the validated payload, atomically. Throws (and
// changes nothing) on any failure.
export function replaceAllData(payload: BackupPayload): void {
  assertSchema();
  const t = payload.tables;
  const deviceKeys: readonly string[] = DEVICE_SETTING_KEYS;
  inTransaction((tx) => {
    const kept = tx
      .select()
      .from(appSettings)
      .where(inArray(appSettings.key, [...DEVICE_SETTING_KEYS]))
      .all();
    const incomingSettings = t.app_settings.filter(
      (row) => !deviceKeys.includes(row.key),
    );
    const keptIds = new Set(kept.map((row) => row.id));
    if (incomingSettings.some((row) => keptIds.has(row.id))) {
      throw new RepositoryError(
        'duplicate',
        'a kept device setting has the same id as a backup setting',
        'id',
      );
    }

    // Children before parents; refunds before their originals.
    tx.delete(budgets).run();
    tx.delete(lendingEntries).run();
    tx.delete(transactions)
      .where(isNotNull(transactions.linkedTransactionId))
      .run();
    tx.delete(transactions).run();
    tx.delete(people).run();
    tx.delete(categories).run();
    tx.delete(cycleSettings).run();
    tx.delete(appSettings)
      .where(notInArray(appSettings.key, [...DEVICE_SETTING_KEYS]))
      .run();

    // Parents before children; originals before refunds.
    const stamps = (r: {
      created_at: number;
      updated_at: number;
      deleted_at: number | null;
    }) => ({
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      deletedAt: r.deleted_at,
    });
    for (const part of chunks(t.categories)) {
      tx.insert(categories)
        .values(
          part.map((r) => ({
            id: r.id,
            name: r.name,
            type: r.type,
            color: r.color,
            icon: r.icon,
            sortOrder: r.sort_order,
            isArchived: r.is_archived === 1,
            ...stamps(r),
          })),
        )
        .run();
    }
    for (const part of chunks(t.people)) {
      tx.insert(people)
        .values(
          part.map((r) => ({
            id: r.id,
            name: r.name,
            note: r.note,
            ...stamps(r),
          })),
        )
        .run();
    }
    for (const part of chunks(t.cycle_settings)) {
      tx.insert(cycleSettings)
        .values(
          part.map((r) => ({
            id: r.id,
            startDay: r.start_day,
            effectiveFrom: r.effective_from,
            ...stamps(r),
          })),
        )
        .run();
    }
    for (const part of chunks(incomingSettings)) {
      tx.insert(appSettings)
        .values(
          part.map((r) => ({
            id: r.id,
            key: r.key,
            value: r.value,
            ...stamps(r),
          })),
        )
        .run();
    }
    const ordered = transactionInsertOrder(t.transactions);
    if (ordered === null) {
      throw new RepositoryError(
        'invalid_input',
        'transaction links form a cycle',
        'linkedTransactionId',
      );
    }
    for (const part of chunks(ordered)) {
      tx.insert(transactions)
        .values(
          part.map((r) => ({
            id: r.id,
            type: r.type,
            amountPaise: r.amount_paise,
            categoryId: r.category_id,
            occurredAt: r.occurred_at,
            note: r.note,
            paymentMode: r.payment_mode,
            linkedTransactionId: r.linked_transaction_id,
            ...stamps(r),
          })),
        )
        .run();
    }
    for (const part of chunks(t.lending_entries)) {
      tx.insert(lendingEntries)
        .values(
          part.map((r) => ({
            id: r.id,
            personId: r.person_id,
            direction: r.direction,
            amountPaise: r.amount_paise,
            occurredAt: r.occurred_at,
            note: r.note,
            ...stamps(r),
          })),
        )
        .run();
    }
    for (const part of chunks(t.budgets)) {
      tx.insert(budgets)
        .values(
          part.map((r) => ({
            id: r.id,
            categoryId: r.category_id,
            amountPaise: r.amount_paise,
            isActive: r.is_active === 1,
            ...stamps(r),
          })),
        )
        .run();
    }

    // Before the commit: no broken reference anywhere, and exactly the
    // expected rows.
    if (tx.all(sql`PRAGMA foreign_key_check`).length > 0) {
      throw new Error('restore left a broken reference');
    }
    const expected: Record<TableName, number> = {
      categories: t.categories.length,
      transactions: t.transactions.length,
      people: t.people.length,
      lending_entries: t.lending_entries.length,
      budgets: t.budgets.length,
      cycle_settings: t.cycle_settings.length,
      app_settings: incomingSettings.length + kept.length,
    };
    for (const name of BACKUP_TABLES) {
      const n = tx.select({ n: count() }).from(TABLES[name]).get()?.n ?? 0;
      if (n !== expected[name]) {
        throw new Error('restore row count mismatch');
      }
    }
  });
}
