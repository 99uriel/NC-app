import { CACHE_USER_KEY, LAST_SYNC_KEY, LAST_USER_KEY, SERVER_URL_KEY } from './local';
import type { Db } from './types';

export async function readMeta(db: Db, key: string): Promise<string | null> {
  const row = await db.first<{ value: string }>('SELECT value FROM local_meta WHERE key = ?', [key]);
  return row?.value ?? null;
}

export async function writeMeta(db: Db, key: string, value: string): Promise<void> {
  await db.run('INSERT OR REPLACE INTO local_meta (key, value) VALUES (?, ?)', [key, value]);
}

export async function deleteMeta(db: Db, key: string): Promise<void> {
  await db.run('DELETE FROM local_meta WHERE key = ?', [key]);
}

export const readServerUrl = (db: Db) => readMeta(db, SERVER_URL_KEY);
export const saveServerUrl = (db: Db, url: string) => writeMeta(db, SERVER_URL_KEY, url);
export const readLastSync = (db: Db) => readMeta(db, LAST_SYNC_KEY);
export const saveLastSync = (db: Db, iso: string) => writeMeta(db, LAST_SYNC_KEY, iso);

// Último usuario que entró: permite abrir la app sin conexión. No guarda contraseña ni token.
export async function saveLastUser(db: Db, user: unknown): Promise<void> {
  await writeMeta(db, LAST_USER_KEY, JSON.stringify(user));
}

export async function readLastUser<T>(db: Db): Promise<T | null> {
  const raw = await readMeta(db, LAST_USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export const readCacheUser = async (db: Db) => {
  const raw = await readMeta(db, CACHE_USER_KEY);
  return raw === null ? null : Number(raw);
};

export async function countTables(db: Db): Promise<number> {
  const row = await db.first<{ n: number }>(
    `SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
       AND name NOT IN ('local_meta', 'cache_orders', 'cache_clients', 'cache_config', 'outbox')`,
  );
  return row?.n ?? 0;
}
