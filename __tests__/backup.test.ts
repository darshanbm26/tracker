/// <reference types="jest" />

// T8.2: backup contents (src/lib/backup.ts): the canonical payload, every
// validation rule, the insert order of linked transactions, file names and
// cache clean-up. All data is fictional.

import {
  asciiLower,
  BACKUP_COLUMNS,
  BACKUP_RETENTION_MS,
  BACKUP_TABLES,
  backupFileName,
  buildPayload,
  DEVICE_SETTING_KEYS,
  serializePayload,
  staleBackupFolders,
  transactionInsertOrder,
  validateBackupText,
  type BackupPayload,
  type BackupTables,
  type TransactionRow,
} from '../src/lib/backup';
import { categoryColors } from '../src/theme/colors';

const id = (n: number) =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const T = 1_767_225_600_000; // 2026-01-01T00:00:00Z
const stamps = (deleted: number | null = null) => ({
  created_at: T,
  updated_at: T,
  deleted_at: deleted,
});
const C = categoryColors[0];

// Columns in canonical order, so JSON.stringify gives the canonical text.
function fixture(): BackupTables {
  return {
    categories: [
      {
        id: id(1),
        name: 'Food',
        type: 'debit',
        color: C,
        icon: 'fast-food',
        sort_order: 0,
        is_archived: 0,
        ...stamps(),
      },
      {
        id: id(2),
        name: 'Salary',
        type: 'credit',
        color: C,
        icon: 'cash',
        sort_order: 1,
        is_archived: 0,
        ...stamps(),
      },
      {
        id: id(3),
        name: 'Misc',
        type: 'both',
        color: C,
        icon: 'apps',
        sort_order: 2,
        is_archived: 0,
        ...stamps(),
      },
      {
        id: id(4),
        name: 'Old hobby',
        type: 'debit',
        color: C,
        icon: 'brush',
        sort_order: 3,
        is_archived: 1,
        ...stamps(),
      },
      {
        id: id(5),
        name: 'FOOD',
        type: 'debit',
        color: C,
        icon: 'pizza',
        sort_order: 4,
        is_archived: 0,
        ...stamps(T + 1),
      },
    ],
    transactions: [
      {
        id: id(11),
        type: 'debit',
        amount_paise: 50_000,
        category_id: id(1),
        occurred_at: T,
        note: 'ಊಟ, "lunch"',
        payment_mode: 'upi',
        linked_transaction_id: null,
        ...stamps(),
      },
      {
        id: id(12),
        type: 'credit',
        amount_paise: 20_000,
        category_id: id(1),
        occurred_at: T + 5,
        note: null,
        payment_mode: 'upi',
        linked_transaction_id: id(11),
        ...stamps(),
      },
      {
        id: id(13),
        type: 'credit',
        amount_paise: 45_000,
        category_id: id(1),
        occurred_at: T + 6,
        note: null,
        payment_mode: 'cash',
        linked_transaction_id: id(11),
        ...stamps(T + 7),
      },
      {
        id: id(14),
        type: 'credit',
        amount_paise: 9_000_000,
        category_id: id(2),
        occurred_at: T,
        note: null,
        payment_mode: 'bank',
        linked_transaction_id: null,
        ...stamps(),
      },
      {
        id: id(15),
        type: 'debit',
        amount_paise: 300,
        category_id: id(3),
        occurred_at: T + 2 * 86_400_000 * 400,
        note: null,
        payment_mode: 'card',
        linked_transaction_id: null,
        ...stamps(),
      },
      {
        id: id(16),
        type: 'debit',
        amount_paise: 700,
        category_id: id(5),
        occurred_at: T,
        note: null,
        payment_mode: 'other',
        linked_transaction_id: null,
        ...stamps(T + 1),
      },
      {
        id: id(17),
        type: 'debit',
        amount_paise: 800,
        category_id: id(4),
        occurred_at: T,
        note: null,
        payment_mode: 'cash',
        linked_transaction_id: null,
        ...stamps(),
      },
    ],
    people: [
      { id: id(21), name: 'Asha', note: 'college friend', ...stamps() },
      { id: id(22), name: 'Ravi', note: null, ...stamps(T + 3) },
    ],
    lending_entries: [
      {
        id: id(31),
        person_id: id(21),
        direction: 'lent',
        amount_paise: 100_000,
        occurred_at: T,
        note: null,
        ...stamps(),
      },
      {
        id: id(32),
        person_id: id(21),
        direction: 'received_back',
        amount_paise: 40_000,
        occurred_at: T + 1,
        note: 'part',
        ...stamps(),
      },
      {
        id: id(33),
        person_id: id(22),
        direction: 'borrowed',
        amount_paise: 5_000,
        occurred_at: T,
        note: null,
        ...stamps(T + 3),
      },
    ],
    budgets: [
      {
        id: id(41),
        category_id: id(1),
        amount_paise: 500_000,
        is_active: 1,
        ...stamps(),
      },
      {
        id: id(42),
        category_id: id(1),
        amount_paise: 400_000,
        is_active: 0,
        ...stamps(),
      },
      {
        id: id(43),
        category_id: id(3),
        amount_paise: 100_000,
        is_active: 1,
        ...stamps(T + 2),
      },
      {
        id: id(44),
        category_id: id(4),
        amount_paise: 100_000,
        is_active: 1,
        ...stamps(),
      },
    ],
    cycle_settings: [
      { id: id(51), start_day: 1, effective_from: 0, ...stamps() },
      { id: id(52), start_day: 31, effective_from: T + 12_345, ...stamps() },
      { id: id(53), start_day: 15, effective_from: T, ...stamps(T + 9) },
    ],
    app_settings: [
      { id: id(61), key: 'theme', value: 'dark', ...stamps() },
      { id: id(62), key: 'app_lock_enabled', value: '1', ...stamps() },
      { id: id(63), key: 'onboarding_done', value: '1', ...stamps() },
      { id: id(64), key: 'last_backup_at', value: String(T), ...stamps() },
      { id: id(65), key: 'currency', value: 'INR', ...stamps() },
      {
        id: id(66),
        key: 'last_transaction_type',
        value: 'credit',
        ...stamps(),
      },
      { id: id(67), key: 'theme', value: 'light', ...stamps(T + 1) },
    ],
  } as BackupTables;
}

const payloadOf = (tables = fixture()) => buildPayload(tables, T + 99);

// Loose access for breaking rows on purpose.
type Loose = Record<string, Record<string, unknown>[]>;
function broken(change: (tables: Loose) => void): string {
  const payload = payloadOf();
  change(payload.tables as unknown as Loose);
  return JSON.stringify(payload);
}

function rule(text: string) {
  const result = validateBackupText(text);
  return result.ok ? 'ok' : `${result.problem.table}:${result.problem.rule}`;
}

describe('the canonical payload', () => {
  it('serializes in column order, and JSON.stringify of the fixture matches it', () => {
    const payload = payloadOf();
    expect(serializePayload(payload)).toBe(JSON.stringify(payload));
    expect(
      serializePayload(payload).startsWith(
        '{"format":"tracker-backup","formatVersion":1,"schema":"0000_init","createdAt":',
      ),
    ).toBe(true);
  });

  it('serializes rows by the column list, whatever their key order', () => {
    const payload = payloadOf();
    const row = payload.tables.people[0];
    const reordered = {
      deleted_at: row.deleted_at,
      note: row.note,
      name: row.name,
      id: row.id,
      updated_at: row.updated_at,
      created_at: row.created_at,
    };
    payload.tables.people[0] = reordered;
    expect(serializePayload(payload)).toBe(JSON.stringify(payloadOf()));
  });

  it('lists all seven tables with their exact columns', () => {
    expect(BACKUP_TABLES).toEqual([
      'categories',
      'transactions',
      'people',
      'lending_entries',
      'budgets',
      'cycle_settings',
      'app_settings',
    ]);
    for (const table of BACKUP_TABLES) {
      expect(Object.keys(fixture()[table][0])).toEqual([
        ...BACKUP_COLUMNS[table],
      ]);
    }
  });

  it('names the device settings that stay on the phone', () => {
    expect([...DEVICE_SETTING_KEYS]).toEqual([
      'app_lock_enabled',
      'onboarding_done',
      'last_backup_at',
    ]);
  });
});

describe('validateBackupText: accepted', () => {
  it('accepts the fixture, with archived, inactive and deleted rows, unchanged', () => {
    const text = serializePayload(payloadOf());
    const result = validateBackupText(text);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(serializePayload(result.payload)).toBe(text);
      expect(result.summary).toEqual({
        createdAt: T + 99,
        counts: {
          categories: { live: 4, all: 5 },
          transactions: { live: 5, all: 7 },
          people: { live: 1, all: 2 },
          lending_entries: { live: 2, all: 3 },
          budgets: { live: 3, all: 4 },
          cycle_settings: { live: 2, all: 3 },
          app_settings: { live: 6, all: 7 },
        },
      });
    }
  });

  it('accepts an amount above the ₹1 crore entry limit (older rows, D8a)', () => {
    expect(
      rule(
        broken((t) => {
          t.transactions[3].amount_paise = 1_000_000_001;
        }),
      ),
    ).toBe('ok');
  });

  it('accepts far-future dates and times that are not midnight', () => {
    expect(
      rule(
        broken((t) => {
          t.transactions[0].occurred_at = 4_102_444_800_000 + 1;
          t.cycle_settings[1].effective_from = T + 1;
        }),
      ),
    ).toBe('ok');
  });

  it('accepts uppercase UUID v4 ids', () => {
    const upper = 'ABCDEF01-2345-4ABC-9DEF-0123456789AB';
    expect(
      rule(
        broken((t) => {
          t.people[0].id = upper;
          t.lending_entries[0].person_id = upper;
          t.lending_entries[1].person_id = upper;
        }),
      ),
    ).toBe('ok');
  });

  it('accepts names that differ only outside ASCII case, and deleted duplicates', () => {
    expect(
      rule(
        broken((t) => {
          t.categories[2].name = 'ÉCOLE';
          t.categories[3].name = 'école';
          t.categories[3].type = 'both';
        }),
      ),
    ).toBe('ok');
  });

  it('accepts the same name in a different category type', () => {
    expect(
      rule(
        broken((t) => {
          t.categories[1].name = 'food';
        }),
      ),
    ).toBe('ok');
  });

  it('accepts a deleted transaction in a deleted category and a deleted refund pointing at a refund', () => {
    expect(
      rule(
        broken((t) => {
          t.transactions[2].linked_transaction_id = id(12);
        }),
      ),
    ).toBe('ok');
  });

  it('accepts a budget on a both-type category and several inactive budgets', () => {
    expect(
      rule(
        broken((t) => {
          t.budgets.push({
            id: id(45),
            category_id: id(1),
            amount_paise: 1,
            is_active: 0,
            ...stamps(),
          });
        }),
      ),
    ).toBe('ok');
  });

  it('accepts empty optional tables', () => {
    expect(
      rule(
        broken((t) => {
          t.transactions = [];
          t.people = [];
          t.lending_entries = [];
          t.budgets = [];
          t.app_settings = [];
        }),
      ),
    ).toBe('ok');
  });

  it('accepts refunds that add up exactly to the original', () => {
    expect(
      rule(
        broken((t) => {
          t.transactions[2].deleted_at = null;
          t.transactions[2].amount_paise = 30_000;
        }),
      ),
    ).toBe('ok');
  });
});

describe('validateBackupText: the text and the envelope fields', () => {
  const good = () => serializePayload(payloadOf());

  it.each([
    ['not JSON', 'not json', 'payload:json'],
    ['an array', '[]', 'payload:not_object'],
    ['null', 'null', 'payload:not_object'],
  ])('refuses %s', (_name, text, expected) => {
    expect(rule(text)).toBe(expected);
  });

  it.each([
    [
      'spaces',
      (s: string) => s.replace('"format":', '"format": '),
      'payload:not_canonical',
    ],
    ['a trailing newline', (s: string) => s + '\n', 'payload:not_canonical'],
    ['a leading byte-order mark', (s: string) => '\uFEFF' + s, 'payload:json'],
    [
      'an exponent number',
      (s: string) => s.replace('"amount_paise":50000', '"amount_paise":5e4'),
      'payload:not_canonical',
    ],
    [
      'a fraction spelled as integer',
      (s: string) =>
        s.replace('"amount_paise":50000', '"amount_paise":50000.0'),
      'payload:not_canonical',
    ],
    [
      'an escaped letter',
      (s: string) => s.replace('"Food"', '"F\\u006fod"'),
      'payload:not_canonical',
    ],
    [
      'a duplicate key',
      (s: string) => s.replace('"name":"Asha"', '"name":"Ravi","name":"Asha"'),
      'payload:not_canonical',
    ],
  ])('refuses %s', (_name, change, expected) => {
    expect(rule(change(good()))).toBe(expected);
  });

  it.each([
    [
      'format',
      (p: Record<string, unknown>) => {
        p.format = 'other';
      },
      'payload:format',
    ],
    [
      'format version',
      (p: Record<string, unknown>) => {
        p.formatVersion = 2;
      },
      'payload:format_version',
    ],
    [
      'schema',
      (p: Record<string, unknown>) => {
        p.schema = '0001_next';
      },
      'payload:schema',
    ],
    [
      'created time',
      (p: Record<string, unknown>) => {
        p.createdAt = -1;
      },
      'payload:created_at',
    ],
    [
      'an extra top-level key',
      (p: Record<string, unknown>) => {
        p.extra = 1;
      },
      'payload:keys',
    ],
    [
      'a missing top-level key',
      (p: Record<string, unknown>) => {
        delete p.createdAt;
      },
      'payload:keys',
    ],
    [
      'tables as a list',
      (p: Record<string, unknown>) => {
        p.tables = [];
      },
      'payload:tables',
    ],
    [
      'an extra table',
      (p: Record<string, unknown>) => {
        (p.tables as Record<string, unknown>).notes = [];
      },
      'payload:table_names',
    ],
    [
      'a missing table',
      (p: Record<string, unknown>) => {
        delete (p.tables as Record<string, unknown>).budgets;
      },
      'payload:table_names',
    ],
  ])('refuses a wrong %s', (_name, change, expected) => {
    const payload = payloadOf() as unknown as Record<string, unknown>;
    change(payload);
    expect(rule(JSON.stringify(payload))).toBe(expected);
  });

  it('refuses text that would parse but not as a backup', () => {
    expect(
      rule(
        JSON.stringify({
          ...payloadOf(),
          tables: { ...payloadOf().tables, people: {} },
        }),
      ),
    ).toBe('people:not_a_list');
  });
});

describe('validateBackupText: every row', () => {
  it.each([
    [
      'a row that is not an object',
      (t: Loose) => {
        (t.people as unknown[])[0] = [1];
      },
      'people:row_not_object',
    ],
    [
      'an extra column',
      (t: Loose) => {
        t.people[0].extra = 1;
      },
      'people:columns',
    ],
    [
      'a missing column',
      (t: Loose) => {
        delete t.people[0].note;
      },
      'people:columns',
    ],
    [
      'a version 1 UUID',
      (t: Loose) => {
        t.people[0].id = '00000000-0000-1000-8000-000000000015';
      },
      'people:id',
    ],
    [
      'a bad UUID variant',
      (t: Loose) => {
        t.people[0].id = '00000000-0000-4000-c000-000000000015';
      },
      'people:id',
    ],
    [
      'an id that is not text',
      (t: Loose) => {
        t.people[0].id = 21;
      },
      'people:id',
    ],
    [
      'a duplicate id',
      (t: Loose) => {
        t.people[1].id = id(21);
      },
      'people:duplicate_id',
    ],
    [
      'a negative created time',
      (t: Loose) => {
        t.people[0].created_at = -1;
      },
      'people:created_at',
    ],
    [
      'a fractional updated time',
      (t: Loose) => {
        t.people[0].updated_at = 1.5;
      },
      'people:updated_at',
    ],
    [
      'an unsafe deleted time',
      (t: Loose) => {
        t.people[1].deleted_at = 2 ** 53;
      },
      'people:deleted_at',
    ],
    [
      'a text deleted time',
      (t: Loose) => {
        t.people[1].deleted_at = '1';
      },
      'people:deleted_at',
    ],
  ])('refuses %s', (_name, change, expected) => {
    expect(rule(broken(change))).toBe(expected);
  });

  it('allows the same id in two different tables', () => {
    expect(
      rule(
        broken((t) => {
          t.people[0].id = id(1);
          t.lending_entries[0].person_id = id(1);
          t.lending_entries[1].person_id = id(1);
        }),
      ),
    ).toBe('ok');
  });
});

describe('validateBackupText: column rules', () => {
  it.each([
    [
      'categories',
      'blank name',
      (t: Loose) => {
        t.categories[0].name = '   ';
      },
      'name',
    ],
    [
      'categories',
      '31-character name',
      (t: Loose) => {
        t.categories[0].name = 'x'.repeat(31);
      },
      'name',
    ],
    [
      'categories',
      'name with a lone surrogate',
      (t: Loose) => {
        t.categories[0].name = 'a\uD800';
      },
      'name',
    ],
    [
      'categories',
      'unknown type',
      (t: Loose) => {
        t.categories[0].type = 'expense';
      },
      'type',
    ],
    [
      'categories',
      'colour outside the palette',
      (t: Loose) => {
        t.categories[0].color = '#000000';
      },
      'color',
    ],
    [
      'categories',
      'empty icon',
      (t: Loose) => {
        t.categories[0].icon = '';
      },
      'icon',
    ],
    [
      'categories',
      'negative sort order',
      (t: Loose) => {
        t.categories[0].sort_order = -1;
      },
      'sort_order',
    ],
    [
      'categories',
      'boolean archived flag',
      (t: Loose) => {
        t.categories[0].is_archived = false;
      },
      'is_archived',
    ],
    [
      'transactions',
      'unknown type',
      (t: Loose) => {
        t.transactions[0].type = 'both';
      },
      'type',
    ],
    [
      'transactions',
      'zero amount',
      (t: Loose) => {
        t.transactions[0].amount_paise = 0;
      },
      'amount_paise',
    ],
    [
      'transactions',
      'fractional amount',
      (t: Loose) => {
        t.transactions[0].amount_paise = 1.5;
      },
      'amount_paise',
    ],
    [
      'transactions',
      'unsafe amount',
      (t: Loose) => {
        t.transactions[0].amount_paise = 2 ** 53;
      },
      'amount_paise',
    ],
    [
      'transactions',
      'text amount',
      (t: Loose) => {
        t.transactions[0].amount_paise = '500';
      },
      'amount_paise',
    ],
    [
      'transactions',
      'missing category id',
      (t: Loose) => {
        t.transactions[0].category_id = null;
      },
      'category_id',
    ],
    [
      'transactions',
      'negative date',
      (t: Loose) => {
        t.transactions[0].occurred_at = -1;
      },
      'occurred_at',
    ],
    [
      'transactions',
      '201-character note',
      (t: Loose) => {
        t.transactions[0].note = 'x'.repeat(201);
      },
      'note',
    ],
    [
      'transactions',
      'unknown payment mode',
      (t: Loose) => {
        t.transactions[0].payment_mode = 'cheque';
      },
      'payment_mode',
    ],
    [
      'transactions',
      'link on a debit',
      (t: Loose) => {
        t.transactions[4].linked_transaction_id = id(11);
      },
      'refund_link',
    ],
    [
      'transactions',
      'link to itself',
      (t: Loose) => {
        t.transactions[1].linked_transaction_id = id(12);
      },
      'refund_link',
    ],
    [
      'people',
      '41-character name',
      (t: Loose) => {
        t.people[0].name = 'x'.repeat(41);
      },
      'name',
    ],
    [
      'people',
      'number note',
      (t: Loose) => {
        t.people[0].note = 1;
      },
      'note',
    ],
    [
      'lending_entries',
      'missing person id',
      (t: Loose) => {
        t.lending_entries[0].person_id = 5;
      },
      'person_id',
    ],
    [
      'lending_entries',
      'unknown direction',
      (t: Loose) => {
        t.lending_entries[0].direction = 'gift';
      },
      'direction',
    ],
    [
      'lending_entries',
      'negative amount',
      (t: Loose) => {
        t.lending_entries[0].amount_paise = -100;
      },
      'amount_paise',
    ],
    [
      'lending_entries',
      'bad date',
      (t: Loose) => {
        t.lending_entries[0].occurred_at = null;
      },
      'occurred_at',
    ],
    [
      'lending_entries',
      '201-character note',
      (t: Loose) => {
        t.lending_entries[0].note = 'x'.repeat(201);
      },
      'note',
    ],
    [
      'budgets',
      'bad category id',
      (t: Loose) => {
        t.budgets[0].category_id = 1;
      },
      'category_id',
    ],
    [
      'budgets',
      'zero amount',
      (t: Loose) => {
        t.budgets[0].amount_paise = 0;
      },
      'amount_paise',
    ],
    [
      'budgets',
      'active flag 2',
      (t: Loose) => {
        t.budgets[0].is_active = 2;
      },
      'is_active',
    ],
    [
      'cycle_settings',
      'start day 0',
      (t: Loose) => {
        t.cycle_settings[1].start_day = 0;
      },
      'start_day',
    ],
    [
      'cycle_settings',
      'start day 32',
      (t: Loose) => {
        t.cycle_settings[1].start_day = 32;
      },
      'start_day',
    ],
    [
      'cycle_settings',
      'negative effective time',
      (t: Loose) => {
        t.cycle_settings[1].effective_from = -5;
      },
      'effective_from',
    ],
    [
      'app_settings',
      'unknown key',
      (t: Loose) => {
        t.app_settings[0].key = 'pin';
      },
      'key',
    ],
    [
      'app_settings',
      'inherited key name',
      (t: Loose) => {
        t.app_settings[0].key = 'toString';
      },
      'key',
    ],
    [
      'app_settings',
      'unknown theme',
      (t: Loose) => {
        t.app_settings[0].value = 'blue';
      },
      'value',
    ],
    [
      'app_settings',
      'lock flag "true"',
      (t: Loose) => {
        t.app_settings[1].value = 'true';
      },
      'value',
    ],
    [
      'app_settings',
      'onboarding flag 1 as a number',
      (t: Loose) => {
        t.app_settings[2].value = 1;
      },
      'value',
    ],
    [
      'app_settings',
      'backup time with a leading zero',
      (t: Loose) => {
        t.app_settings[3].value = '0123';
      },
      'value',
    ],
    [
      'app_settings',
      'backup time that is not safe',
      (t: Loose) => {
        t.app_settings[3].value = '9007199254740993';
      },
      'value',
    ],
    [
      'app_settings',
      'backup time as a negative',
      (t: Loose) => {
        t.app_settings[3].value = '-1';
      },
      'value',
    ],
    [
      'app_settings',
      'currency other than INR',
      (t: Loose) => {
        t.app_settings[4].value = 'USD';
      },
      'value',
    ],
    [
      'app_settings',
      'unknown last transaction type',
      (t: Loose) => {
        t.app_settings[5].value = 'both';
      },
      'value',
    ],
  ])('%s: refuses a %s', (table, _name, change, expected) => {
    expect(rule(broken(change))).toBe(`${table}:${expected}`);
  });

  it('measures text in code points, like the repositories', () => {
    expect(
      rule(
        broken((t) => {
          t.categories[0].name = '😀'.repeat(30);
        }),
      ),
    ).toBe('ok');
    expect(
      rule(
        broken((t) => {
          t.transactions[0].note = '😀'.repeat(200);
        }),
      ),
    ).toBe('ok');
    expect(
      rule(
        broken((t) => {
          t.people[0].note = 'x'.repeat(5000);
        }),
      ),
    ).toBe('ok');
  });

  it('accepts a backup time of 0', () => {
    expect(
      rule(
        broken((t) => {
          t.app_settings[3].value = '0';
        }),
      ),
    ).toBe('ok');
  });
});

describe('validateBackupText: relationships', () => {
  it.each([
    [
      'no categories',
      (t: Loose) => {
        t.categories = [];
        t.transactions = [];
        t.budgets = [];
      },
      'categories:empty',
    ],
    [
      'no cycle history',
      (t: Loose) => {
        t.cycle_settings = [];
      },
      'cycle_settings:empty',
    ],
    [
      'no live rule from time 0',
      (t: Loose) => {
        t.cycle_settings[0].deleted_at = T;
      },
      'cycle_settings:no_initial_rule',
    ],
    [
      'a first rule after time 0',
      (t: Loose) => {
        t.cycle_settings[0].effective_from = 1;
      },
      'cycle_settings:no_initial_rule',
    ],
    [
      'two live categories named alike (ASCII case)',
      (t: Loose) => {
        t.categories[4].deleted_at = null;
        t.transactions[5].deleted_at = null;
        t.transactions[5].category_id = id(1);
      },
      'categories:duplicate_name',
    ],
    [
      'a transaction in a missing category',
      (t: Loose) => {
        t.transactions[0].category_id = id(99);
      },
      'transactions:category_ref',
    ],
    [
      'a deleted transaction in a missing category',
      (t: Loose) => {
        t.transactions[5].category_id = id(99);
      },
      'transactions:category_ref',
    ],
    [
      'a refund linked to a missing row',
      (t: Loose) => {
        t.transactions[2].linked_transaction_id = id(99);
      },
      'transactions:refund_ref',
    ],
    [
      'a live transaction in a deleted category',
      (t: Loose) => {
        t.transactions[5].deleted_at = null;
      },
      'transactions:live_category',
    ],
    [
      'a credit in a debit category',
      (t: Loose) => {
        t.transactions[3].category_id = id(1);
      },
      'transactions:category_type',
    ],
    [
      'a debit in a credit category',
      (t: Loose) => {
        t.transactions[4].category_id = id(2);
      },
      'transactions:category_type',
    ],
    [
      'a live refund of a deleted original',
      (t: Loose) => {
        t.transactions[0].deleted_at = T + 1;
      },
      'transactions:refund_original',
    ],
    [
      'a refund of a credit',
      (t: Loose) => {
        t.transactions[1].linked_transaction_id = id(14);
        t.transactions[1].category_id = id(2);
      },
      'transactions:refund_original',
    ],
    [
      'a refund of a refund',
      (t: Loose) => {
        t.transactions[2].deleted_at = null;
        t.transactions[2].amount_paise = 1;
        t.transactions[2].linked_transaction_id = id(12);
      },
      'transactions:refund_original',
    ],
    [
      'a refund in another category',
      (t: Loose) => {
        t.transactions[1].category_id = id(3);
      },
      'transactions:refund_category',
    ],
    [
      'refunds above the original',
      (t: Loose) => {
        t.transactions[2].deleted_at = null;
      },
      'transactions:refund_total',
    ],
    [
      'a lending entry for a missing person',
      (t: Loose) => {
        t.lending_entries[2].person_id = id(99);
      },
      'lending_entries:person_ref',
    ],
    [
      'a live entry for a deleted person',
      (t: Loose) => {
        t.lending_entries[2].deleted_at = null;
      },
      'lending_entries:live_person',
    ],
    [
      'a budget for a missing category',
      (t: Loose) => {
        t.budgets[2].category_id = id(99);
      },
      'budgets:category_ref',
    ],
    [
      'a live budget on a credit category',
      (t: Loose) => {
        t.budgets[0].category_id = id(2);
      },
      'budgets:category',
    ],
    [
      'a live budget on a deleted category',
      (t: Loose) => {
        t.budgets[1].category_id = id(5);
      },
      'budgets:category',
    ],
    [
      'two active budgets for one category',
      (t: Loose) => {
        t.budgets[1].is_active = 1;
      },
      'budgets:duplicate_active',
    ],
    [
      'two live rows for one setting',
      (t: Loose) => {
        t.app_settings[6].deleted_at = null;
      },
      'app_settings:duplicate_key',
    ],
  ])('refuses %s', (_name, change, expected) => {
    expect(rule(broken(change))).toBe(expected);
  });

  it('refuses links that form a cycle (no database could hold them)', () => {
    expect(
      rule(
        broken((t) => {
          t.transactions.push(
            {
              id: id(18),
              type: 'credit',
              amount_paise: 1,
              category_id: id(1),
              occurred_at: T,
              note: null,
              payment_mode: 'upi',
              linked_transaction_id: id(19),
              ...stamps(T),
            },
            {
              id: id(19),
              type: 'credit',
              amount_paise: 1,
              category_id: id(1),
              occurred_at: T,
              note: null,
              payment_mode: 'upi',
              linked_transaction_id: id(18),
              ...stamps(T),
            },
          );
        }),
      ),
    ).toBe('transactions:refund_cycle');
  });

  it('allows a deleted budget or entry to point at deleted rows', () => {
    expect(
      rule(
        broken((t) => {
          t.budgets[2].category_id = id(5);
          t.budgets[2].is_active = 1;
        }),
      ),
    ).toBe('ok');
  });
});

describe('validateBackupText: totals stay safe integers', () => {
  const big = Math.floor(Number.MAX_SAFE_INTEGER / 2) + 1;

  it('refuses live transaction amounts whose total overflows', () => {
    expect(
      rule(
        broken((t) => {
          t.transactions[3].amount_paise = big;
          t.transactions[4].amount_paise = big;
        }),
      ),
    ).toBe('payload:totals');
  });

  it('refuses live lending amounts whose total overflows', () => {
    expect(
      rule(
        broken((t) => {
          t.lending_entries[0].amount_paise = big;
          t.lending_entries[1].amount_paise = big;
        }),
      ),
    ).toBe('payload:totals');
  });

  it('refuses a budget that overflows against the spending total', () => {
    expect(
      rule(
        broken((t) => {
          t.budgets[0].amount_paise = Number.MAX_SAFE_INTEGER;
        }),
      ),
    ).toBe('payload:totals');
  });

  it('ignores deleted rows in the totals', () => {
    expect(
      rule(
        broken((t) => {
          t.transactions[5].amount_paise = Number.MAX_SAFE_INTEGER;
          t.lending_entries[2].amount_paise = Number.MAX_SAFE_INTEGER;
          t.budgets[2].amount_paise = Number.MAX_SAFE_INTEGER;
        }),
      ),
    ).toBe('ok');
  });

  it('accepts the largest totals that still fit', () => {
    const sum = 50_000 + 20_000 + 9_000_000 + 300 + 800;
    expect(
      rule(
        broken((t) => {
          t.transactions[6].amount_paise =
            Number.MAX_SAFE_INTEGER - (sum - 800);
          t.budgets = [];
        }),
      ),
    ).toBe('ok');
  });
});

describe('transactionInsertOrder', () => {
  const row = (n: number, link: number | null): TransactionRow => ({
    id: id(n),
    type: link === null ? 'debit' : 'credit',
    amount_paise: 1,
    category_id: id(1),
    occurred_at: T,
    note: null,
    payment_mode: 'upi',
    linked_transaction_id: link === null ? null : id(link),
    ...stamps(),
  });

  it('puts every linked row after the row it links to', () => {
    const rows = [row(3, 2), row(2, 1), row(1, null), row(4, null), row(5, 1)];
    const order = transactionInsertOrder(rows);
    expect(order?.map((r) => r.id)).toEqual([
      id(1),
      id(4),
      id(2),
      id(5),
      id(3),
    ]);
  });

  it('keeps the given order when nothing is linked', () => {
    const rows = [row(2, null), row(1, null)];
    expect(transactionInsertOrder(rows)).toEqual(rows);
  });

  it('returns null for a cycle or a missing target', () => {
    expect(transactionInsertOrder([row(1, 2), row(2, 1)])).toBeNull();
    expect(transactionInsertOrder([row(1, 9)])).toBeNull();
  });

  it('handles an empty list', () => {
    expect(transactionInsertOrder([])).toEqual([]);
  });
});

describe('asciiLower', () => {
  it('folds only ASCII letters, like SQLite lower()', () => {
    expect(asciiLower('FOOD Ä É ಊ')).toBe('food Ä É ಊ');
  });
});

describe('backupFileName', () => {
  it('uses the local date', () => {
    expect(backupFileName(new Date(2026, 11, 24, 0, 0, 1).getTime())).toBe(
      'tracker-backup-20261224.trkbak',
    );
    expect(backupFileName(new Date(2026, 11, 24, 23, 59, 59).getTime())).toBe(
      'tracker-backup-20261224.trkbak',
    );
    expect(backupFileName(new Date(2027, 0, 5, 12).getTime())).toBe(
      'tracker-backup-20270105.trkbak',
    );
  });
});

describe('staleBackupFolders', () => {
  const NOW = T + 10 * BACKUP_RETENTION_MS;
  const folder = (name: string, ...files: [string, number | null][]) => ({
    name,
    files: files.map(([fileName, modifiedAt]) => ({
      name: fileName,
      modifiedAt,
    })),
  });
  const FILE = 'tracker-backup-20260101.trkbak';

  it('removes Tracker folders whose files are all at least a day old', () => {
    expect(
      staleBackupFolders(
        [
          folder(id(1), [FILE, NOW - BACKUP_RETENTION_MS]),
          folder(id(2), [FILE, NOW - BACKUP_RETENTION_MS + 1]),
          folder(id(3)),
        ],
        NOW,
        new Set(),
      ),
    ).toEqual([id(1), id(3)]);
  });

  it('keeps folders in use, foreign names, unknown files and odd times', () => {
    expect(
      staleBackupFolders(
        [
          folder(id(1), [FILE, T]),
          folder('photos', [FILE, T]),
          folder('ABCDEF01-2345-4ABC-9DEF-0123456789AB', [FILE, T]),
          folder(id(3), [FILE, T], ['notes.txt', T]),
          folder(id(4), [FILE, null]),
          folder(id(5), [FILE, NOW + 1]),
        ],
        NOW,
        new Set([id(1)]),
      ),
    ).toEqual([]);
  });
});
