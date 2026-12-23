import { drizzle, type ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

import * as schema from './schema';

// The database file in the app's own sandbox (docs/ARCHITECTURE.md, Section 6).
const DATABASE_NAME = 'tracker.db';

type DatabaseConnection = {
  sqlite: SQLiteDatabase;
  db: ExpoSQLiteDatabase<typeof schema>;
};

let connection: DatabaseConnection | undefined;

// Opens tracker.db once and returns the typed Drizzle instance.
// Opening happens on first call (not at import time) so that a failure can be
// caught and shown by the startup gate instead of crashing before render.
// Foreign keys are enabled on this connection before any migration runs.
export function openDatabase(): DatabaseConnection {
  if (connection) {
    return connection;
  }

  const sqlite = openDatabaseSync(DATABASE_NAME);
  sqlite.execSync('PRAGMA foreign_keys = ON');
  const pragma = sqlite.getFirstSync<{ foreign_keys: number }>(
    'PRAGMA foreign_keys',
  );
  if (pragma?.foreign_keys !== 1) {
    sqlite.closeSync();
    throw new Error('SQLite foreign key enforcement could not be enabled.');
  }

  connection = { sqlite, db: drizzle(sqlite, { schema }) };
  return connection;
}
