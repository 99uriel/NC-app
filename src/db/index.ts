import * as SQLite from 'expo-sqlite';

import { LOCAL_SQL, SERVER_URL_KEY } from './local';
import { SCHEMA_SQL } from './schema';

export const DB_NAME = 'nc-operativo.db';

// Abre la base del celular y aplica el esquema de NC (vacío en la fase 0).
// Las claves foráneas se activan en cada conexión, como en el servidor.
export async function openDatabase(name: string = DB_NAME): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(name);
  await db.execAsync('PRAGMA foreign_keys = ON;');
  await db.execAsync(SCHEMA_SQL);
  await db.execAsync(LOCAL_SQL);
  return db;
}

export async function countTables(db: SQLite.SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(
    "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'local_meta'",
  );
  return row?.n ?? 0;
}

export async function readServerUrl(db: SQLite.SQLiteDatabase): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM local_meta WHERE key = ?', [
    SERVER_URL_KEY,
  ]);
  return row?.value ?? null;
}

export async function saveServerUrl(db: SQLite.SQLiteDatabase, url: string): Promise<void> {
  await db.runAsync('INSERT OR REPLACE INTO local_meta (key, value) VALUES (?, ?)', [
    SERVER_URL_KEY,
    url,
  ]);
}
