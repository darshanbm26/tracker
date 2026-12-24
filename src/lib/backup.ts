// Backup contents (docs/ARCHITECTURE.md, Sections 7 and 10; task T8.2).
// Pure: no React, no database, no native modules.
//
// The payload is JSON with every row of all seven tables, soft-deleted,
// archived and inactive rows included, using the SQL column names. It is
// written in one canonical form (fixed key order, no spaces); a restored
// payload must be byte-for-byte that form after validation, so nothing in
// it can be silently dropped, repaired or reinterpreted (duplicate keys,
// extra fields, unusual number spellings).
//
// Validation (owner decision T8.2 D8):
// - Every row: exact columns and types, UUID v4 ids unique per table,
//   timestamps, allowed values, positive safe-integer amounts, text rules,
//   references that exist, and the database's own checks (a link only on a
//   credit, never to itself).
// - Live rows (deleted_at null), which feed totals: the repositories'
//   relationships (live parents, compatible categories, refund rules,
//   unique names and active budgets, one live row per setting) and safe
//   totals for every sum the app computes.
// - The whole: seed consistency (categories and cycle history both
//   present) and a usable cycle history (a live rule from time 0).
// Not checked, on purpose: the one-day future limit and "a refund isn't
// dated before its original" (both depend on the clock or the time zone),
// and the ₹1 crore limit for new transactions (D8a: older rows may predate
// it; only the database's positive safe-integer rule applies).

import { sumPaise } from './money';
import { categoryColors } from '../theme/colors';

export const BACKUP_FORMAT = 'tracker-backup';
export const BACKUP_FORMAT_VERSION = 1;
// The latest migration this payload's tables match (drizzle/meta/_journal).
export const BACKUP_SCHEMA = '0000_init';

type Timestamps = {
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
};

export type CategoryRow = {
  id: string;
  name: string;
  type: 'credit' | 'debit' | 'both';
  color: string;
  icon: string;
  sort_order: number;
  is_archived: 0 | 1;
} & Timestamps;

export type TransactionRow = {
  id: string;
  type: 'credit' | 'debit';
  amount_paise: number;
  category_id: string;
  occurred_at: number;
  note: string | null;
  payment_mode: 'upi' | 'cash' | 'card' | 'bank' | 'other';
  linked_transaction_id: string | null;
} & Timestamps;

export type PersonRow = {
  id: string;
  name: string;
  note: string | null;
} & Timestamps;

export type LendingEntryRow = {
  id: string;
  person_id: string;
  direction: 'lent' | 'received_back' | 'borrowed' | 'paid_back';
  amount_paise: number;
  occurred_at: number;
  note: string | null;
} & Timestamps;

export type BudgetRow = {
  id: string;
  category_id: string;
  amount_paise: number;
  is_active: 0 | 1;
} & Timestamps;

export type CycleSettingRow = {
  id: string;
  start_day: number;
  effective_from: number;
} & Timestamps;

export type AppSettingRow = {
  id: string;
  key: string;
  value: string;
} & Timestamps;

export type BackupTables = {
  categories: CategoryRow[];
  transactions: TransactionRow[];
  people: PersonRow[];
  lending_entries: LendingEntryRow[];
  budgets: BudgetRow[];
  cycle_settings: CycleSettingRow[];
  app_settings: AppSettingRow[];
};

export type TableName = keyof BackupTables;

export type BackupPayload = {
  format: typeof BACKUP_FORMAT;
  formatVersion: typeof BACKUP_FORMAT_VERSION;
  schema: typeof BACKUP_SCHEMA;
  createdAt: number;
  tables: BackupTables;
};

const STAMPS = ['created_at', 'updated_at', 'deleted_at'] as const;

// Every table and its columns, in the canonical order.
export const BACKUP_COLUMNS: { [T in TableName]: readonly string[] } = {
  categories: [
    'id',
    'name',
    'type',
    'color',
    'icon',
    'sort_order',
    'is_archived',
    ...STAMPS,
  ],
  transactions: [
    'id',
    'type',
    'amount_paise',
    'category_id',
    'occurred_at',
    'note',
    'payment_mode',
    'linked_transaction_id',
    ...STAMPS,
  ],
  people: ['id', 'name', 'note', ...STAMPS],
  lending_entries: [
    'id',
    'person_id',
    'direction',
    'amount_paise',
    'occurred_at',
    'note',
    ...STAMPS,
  ],
  budgets: ['id', 'category_id', 'amount_paise', 'is_active', ...STAMPS],
  cycle_settings: ['id', 'start_day', 'effective_from', ...STAMPS],
  app_settings: ['id', 'key', 'value', ...STAMPS],
};

export const BACKUP_TABLES = Object.keys(BACKUP_COLUMNS) as TableName[];

// Settings that belong to this phone and are kept as they are on restore
// (owner decision T8.2 D10); they are still backed up and validated.
export const DEVICE_SETTING_KEYS = [
  'app_lock_enabled',
  'onboarding_done',
  'last_backup_at',
] as const;

// The settings the app writes (src/db/repositories/settings.ts) and their
// allowed values; null means epoch milliseconds as a decimal string.
const SETTING_VALUES: Record<string, readonly string[] | null> = {
  theme: ['system', 'light', 'dark'],
  app_lock_enabled: ['0', '1'],
  onboarding_done: ['0', '1'],
  last_backup_at: null,
  currency: ['INR'],
  last_transaction_type: ['credit', 'debit'],
};

const CATEGORY_TYPES = ['credit', 'debit', 'both'];
const TRANSACTION_TYPES = ['credit', 'debit'];
const PAYMENT_MODES = ['upi', 'cash', 'card', 'bank', 'other'];
const LENDING_DIRECTIONS = ['lent', 'received_back', 'borrowed', 'paid_back'];

// ---------------------------------------------------------------------------
// Building and serializing.
// ---------------------------------------------------------------------------

export function buildPayload(
  tables: BackupTables,
  createdAt: number,
): BackupPayload {
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schema: BACKUP_SCHEMA,
    createdAt,
    tables,
  };
}

function canonicalRow(
  table: TableName,
  row: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const column of BACKUP_COLUMNS[table]) {
    out[column] = row[column];
  }
  return out;
}

// The one canonical JSON text of a payload.
export function serializePayload(payload: BackupPayload): string {
  const tables: Record<string, unknown> = {};
  for (const table of BACKUP_TABLES) {
    tables[table] = payload.tables[table].map((row) =>
      canonicalRow(table, row),
    );
  }
  return JSON.stringify({
    format: payload.format,
    formatVersion: payload.formatVersion,
    schema: payload.schema,
    createdAt: payload.createdAt,
    tables,
  });
}

// ---------------------------------------------------------------------------
// Validation.
// ---------------------------------------------------------------------------

// Where validation failed: a table (or the payload) and a rule name. Never
// contains values from the backup.
export type BackupProblem = { table: TableName | 'payload'; rule: string };

class Invalid extends Error {
  readonly problem: BackupProblem;
  constructor(table: TableName | 'payload', rule: string) {
    super(`${table}: ${rule}`);
    this.problem = { table, rule };
  }
}

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

// No unpaired surrogates.
function isWellFormed(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return false;
      }
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

const codePoints = (text: string) => Array.from(text).length;

const hasOwn = (object: object, key: string) =>
  Object.prototype.hasOwnProperty.call(object, key);

// SQLite's lower(): ASCII letters only, like the categories name index.
export function asciiLower(text: string): string {
  return text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

type Check = (table: TableName, rule: string, ok: boolean) => void;
const check: Check = (table, rule, ok) => {
  if (!ok) {
    throw new Invalid(table, rule);
  }
};

const isSafeInt = (value: unknown, min = 0): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min;

function textOf(value: unknown): value is string {
  return typeof value === 'string' && isWellFormed(value);
}

// The repositories' requireText: 1–max code points once trimmed.
function requiredText(value: unknown, max: number): boolean {
  if (!textOf(value)) return false;
  const length = codePoints(value.trim());
  return length >= 1 && length <= max;
}

function optionalText(value: unknown, max?: number): boolean {
  return (
    value === null ||
    (textOf(value) && (max === undefined || codePoints(value) <= max))
  );
}

function oneOf(value: unknown, allowed: readonly string[]): boolean {
  return typeof value === 'string' && allowed.includes(value);
}

function checkRows(
  table: TableName,
  value: unknown,
  rowCheck: (row: Record<string, unknown>) => void,
): void {
  check(table, 'not_a_list', Array.isArray(value));
  const columns = BACKUP_COLUMNS[table];
  const ids = new Set<string>();
  for (const row of value as unknown[]) {
    check(table, 'row_not_object', isPlainObject(row));
    const record = row as Record<string, unknown>;
    const keys = Object.keys(record);
    check(
      table,
      'columns',
      keys.length === columns.length &&
        columns.every((column) => hasOwn(record, column)),
    );
    check(table, 'id', textOf(record.id) && UUID_V4.test(record.id as string));
    check(table, 'duplicate_id', !ids.has(record.id as string));
    ids.add(record.id as string);
    check(table, 'created_at', isSafeInt(record.created_at));
    check(table, 'updated_at', isSafeInt(record.updated_at));
    check(
      table,
      'deleted_at',
      record.deleted_at === null || isSafeInt(record.deleted_at),
    );
    rowCheck(record);
  }
}

export type BackupCounts = { [T in TableName]: { live: number; all: number } };

export type BackupSummary = {
  createdAt: number;
  counts: BackupCounts;
};

export type ValidationResult =
  | { ok: true; payload: BackupPayload; summary: BackupSummary }
  | { ok: false; problem: BackupProblem };

const live = <T extends { deleted_at: number | null }>(rows: readonly T[]) =>
  rows.filter((row) => row.deleted_at === null);

// Validates the decrypted JSON text of a backup. Nothing is changed: the
// result is either the payload exactly as written, or a problem.
export function validateBackupText(text: string): ValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, problem: { table: 'payload', rule: 'json' } };
  }
  try {
    const payload = validatePayload(parsed);
    if (serializePayload(payload) !== text) {
      throw new Invalid('payload', 'not_canonical');
    }
    return { ok: true, payload, summary: summarize(payload) };
  } catch (error) {
    if (error instanceof Invalid) {
      return { ok: false, problem: error.problem };
    }
    if (error instanceof RangeError) {
      return { ok: false, problem: { table: 'payload', rule: 'totals' } };
    }
    throw error;
  }
}

function validatePayload(value: unknown): BackupPayload {
  const p = (rule: string, ok: boolean) => {
    if (!ok) throw new Invalid('payload', rule);
  };
  p('not_object', isPlainObject(value));
  const top = value as Record<string, unknown>;
  const topKeys = ['format', 'formatVersion', 'schema', 'createdAt', 'tables'];
  p(
    'keys',
    Object.keys(top).length === topKeys.length &&
      topKeys.every((key) => hasOwn(top, key)),
  );
  p('format', top.format === BACKUP_FORMAT);
  p('format_version', top.formatVersion === BACKUP_FORMAT_VERSION);
  p('schema', top.schema === BACKUP_SCHEMA);
  p('created_at', isSafeInt(top.createdAt));
  p('tables', isPlainObject(top.tables));
  const tables = top.tables as Record<string, unknown>;
  p(
    'table_names',
    Object.keys(tables).length === BACKUP_TABLES.length &&
      BACKUP_TABLES.every((table) => hasOwn(tables, table)),
  );

  checkRows('categories', tables.categories, (row) => {
    check('categories', 'name', requiredText(row.name, 30));
    check('categories', 'type', oneOf(row.type, CATEGORY_TYPES));
    check('categories', 'color', oneOf(row.color, categoryColors));
    check('categories', 'icon', requiredText(row.icon, 100));
    check('categories', 'sort_order', isSafeInt(row.sort_order));
    check(
      'categories',
      'is_archived',
      row.is_archived === 0 || row.is_archived === 1,
    );
  });
  checkRows('transactions', tables.transactions, (row) => {
    check('transactions', 'type', oneOf(row.type, TRANSACTION_TYPES));
    check('transactions', 'amount_paise', isSafeInt(row.amount_paise, 1));
    check('transactions', 'category_id', textOf(row.category_id));
    check('transactions', 'occurred_at', isSafeInt(row.occurred_at));
    check('transactions', 'note', optionalText(row.note, 200));
    check(
      'transactions',
      'payment_mode',
      oneOf(row.payment_mode, PAYMENT_MODES),
    );
    const link = row.linked_transaction_id;
    check(
      'transactions',
      'refund_link',
      link === null ||
        (textOf(link) && row.type === 'credit' && link !== row.id),
    );
  });
  checkRows('people', tables.people, (row) => {
    check('people', 'name', requiredText(row.name, 40));
    check('people', 'note', optionalText(row.note));
  });
  checkRows('lending_entries', tables.lending_entries, (row) => {
    check('lending_entries', 'person_id', textOf(row.person_id));
    check(
      'lending_entries',
      'direction',
      oneOf(row.direction, LENDING_DIRECTIONS),
    );
    check('lending_entries', 'amount_paise', isSafeInt(row.amount_paise, 1));
    check('lending_entries', 'occurred_at', isSafeInt(row.occurred_at));
    check('lending_entries', 'note', optionalText(row.note, 200));
  });
  checkRows('budgets', tables.budgets, (row) => {
    check('budgets', 'category_id', textOf(row.category_id));
    check('budgets', 'amount_paise', isSafeInt(row.amount_paise, 1));
    check('budgets', 'is_active', row.is_active === 0 || row.is_active === 1);
  });
  checkRows('cycle_settings', tables.cycle_settings, (row) => {
    check(
      'cycle_settings',
      'start_day',
      isSafeInt(row.start_day, 1) && (row.start_day as number) <= 31,
    );
    check('cycle_settings', 'effective_from', isSafeInt(row.effective_from));
  });
  checkRows('app_settings', tables.app_settings, (row) => {
    check(
      'app_settings',
      'key',
      typeof row.key === 'string' && hasOwn(SETTING_VALUES, row.key),
    );
    const allowed = SETTING_VALUES[row.key as string];
    check(
      'app_settings',
      'value',
      typeof row.value === 'string' &&
        (allowed === null
          ? /^(0|[1-9][0-9]*)$/.test(row.value) &&
            Number.isSafeInteger(Number(row.value))
          : allowed.includes(row.value)),
    );
  });

  const payload = top as unknown as BackupPayload;
  checkRelationships(payload.tables);
  return payload;
}

function checkRelationships(t: BackupTables): void {
  const categoryById = new Map(t.categories.map((row) => [row.id, row]));
  const transactionById = new Map(t.transactions.map((row) => [row.id, row]));
  const personById = new Map(t.people.map((row) => [row.id, row]));

  // Seed consistency (src/db/seed.ts) and a usable cycle history.
  check('categories', 'empty', t.categories.length > 0);
  check('cycle_settings', 'empty', t.cycle_settings.length > 0);
  check(
    'cycle_settings',
    'no_initial_rule',
    live(t.cycle_settings).some((row) => row.effective_from === 0),
  );

  // Categories: unique live name per type, folded like SQLite.
  const names = new Set<string>();
  for (const row of live(t.categories)) {
    const key = `${row.type}\u0000${asciiLower(row.name)}`;
    check('categories', 'duplicate_name', !names.has(key));
    names.add(key);
  }

  // Transactions: references on every row; the repositories' rules on
  // live rows.
  const refunded = new Map<string, number[]>();
  for (const row of t.transactions) {
    check('transactions', 'category_ref', categoryById.has(row.category_id));
    if (row.linked_transaction_id !== null) {
      check(
        'transactions',
        'refund_ref',
        transactionById.has(row.linked_transaction_id),
      );
    }
    if (row.deleted_at !== null) {
      continue;
    }
    const category = categoryById.get(row.category_id) as CategoryRow;
    check('transactions', 'live_category', category.deleted_at === null);
    if (row.linked_transaction_id === null) {
      check(
        'transactions',
        'category_type',
        category.type === 'both' || category.type === row.type,
      );
      continue;
    }
    const original = transactionById.get(
      row.linked_transaction_id,
    ) as TransactionRow;
    check(
      'transactions',
      'refund_original',
      original.deleted_at === null &&
        original.type === 'debit' &&
        original.linked_transaction_id === null,
    );
    check(
      'transactions',
      'refund_category',
      row.category_id === original.category_id,
    );
    const amounts = refunded.get(original.id) ?? [];
    amounts.push(row.amount_paise);
    refunded.set(original.id, amounts);
  }
  for (const [originalId, amounts] of refunded) {
    const original = transactionById.get(originalId) as TransactionRow;
    check(
      'transactions',
      'refund_total',
      sumPaise(amounts) <= original.amount_paise,
    );
  }

  check(
    'transactions',
    'refund_cycle',
    transactionInsertOrder(t.transactions) !== null,
  );

  // Lending.
  for (const row of t.lending_entries) {
    check('lending_entries', 'person_ref', personById.has(row.person_id));
    if (row.deleted_at === null) {
      const person = personById.get(row.person_id) as PersonRow;
      check('lending_entries', 'live_person', person.deleted_at === null);
    }
  }

  // Budgets.
  const active = new Set<string>();
  for (const row of t.budgets) {
    check('budgets', 'category_ref', categoryById.has(row.category_id));
    if (row.deleted_at !== null) {
      continue;
    }
    const category = categoryById.get(row.category_id) as CategoryRow;
    check(
      'budgets',
      'category',
      category.deleted_at === null && category.type !== 'credit',
    );
    if (row.is_active === 1) {
      check('budgets', 'duplicate_active', !active.has(row.category_id));
      active.add(row.category_id);
    }
  }

  // Settings: one live row per key.
  const keys = new Set<string>();
  for (const row of live(t.app_settings)) {
    check('app_settings', 'duplicate_key', !keys.has(row.key));
    keys.add(row.key);
  }

  // Safe totals. Every sum the app computes (cycle and category totals,
  // net spend, refunds, budget remainders, balances) is a subset of these
  // live amounts, so it can't overflow if these don't. sumPaise throws a
  // RangeError otherwise.
  const transactionTotal = sumPaise(
    live(t.transactions).map((row) => row.amount_paise),
  );
  sumPaise(live(t.lending_entries).map((row) => row.amount_paise));
  for (const row of live(t.budgets)) {
    sumPaise([row.amount_paise, transactionTotal]);
  }
}

// Transactions in an order where every linked row comes after the row it
// links to (the restore inserts them in this order), or null if the links
// form a cycle, which no database could hold.
export function transactionInsertOrder(
  rows: readonly TransactionRow[],
): TransactionRow[] | null {
  const placed = new Set<string>();
  const out: TransactionRow[] = [];
  let pending = [...rows];
  while (pending.length > 0) {
    const next: TransactionRow[] = [];
    for (const row of pending) {
      if (
        row.linked_transaction_id === null ||
        placed.has(row.linked_transaction_id)
      ) {
        out.push(row);
      } else {
        next.push(row);
      }
    }
    if (next.length === pending.length) {
      return null;
    }
    for (const row of out) {
      placed.add(row.id);
    }
    pending = next;
  }
  return out;
}

function summarize(payload: BackupPayload): BackupSummary {
  const counts = {} as BackupCounts;
  for (const table of BACKUP_TABLES) {
    const rows: readonly { deleted_at: number | null }[] =
      payload.tables[table];
    counts[table] = { live: live(rows).length, all: rows.length };
  }
  return { createdAt: payload.createdAt, counts };
}

// ---------------------------------------------------------------------------
// Files.
// ---------------------------------------------------------------------------

const pad = (value: number) => String(value).padStart(2, '0');

// tracker-backup-YYYYMMDD.trkbak, local date (Section 10).
export function backupFileName(now: number): string {
  const date = new Date(now);
  return `tracker-backup-${String(date.getFullYear()).padStart(4, '0')}${pad(date.getMonth() + 1)}${pad(date.getDate())}.trkbak`;
}

const BACKUP_FILE = /^tracker-backup-[0-9]{8}\.trkbak$/;
const FOLDER =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Backup folders are kept at least this long after their file was written.
export const BACKUP_RETENTION_MS = 24 * 60 * 60 * 1000;

export type BackupFolder = {
  name: string;
  files: { name: string; modifiedAt: number | null }[];
};

// The per-backup folders to remove: Tracker's own (a UUID name holding
// only backup files), not in `keep`, and either empty or with every file
// written at least BACKUP_RETENTION_MS ago. Unknown or future times keep
// the folder.
export function staleBackupFolders(
  folders: readonly BackupFolder[],
  now: number,
  keep: ReadonlySet<string>,
): string[] {
  return folders
    .filter(
      (folder) =>
        FOLDER.test(folder.name) &&
        !keep.has(folder.name) &&
        folder.files.every(
          (file) =>
            BACKUP_FILE.test(file.name) &&
            file.modifiedAt !== null &&
            file.modifiedAt <= now &&
            now - file.modifiedAt >= BACKUP_RETENTION_MS,
        ),
    )
    .map((folder) => folder.name);
}
