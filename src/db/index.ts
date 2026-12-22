import * as SQLite from 'expo-sqlite';

import { initSchema } from './init';
import { queuedDb } from './serial';
import type { Db } from './types';

export const DB_NAME = 'nc-operativo.db';

function fromExpo(raw: SQLite.SQLiteDatabase): Db {
  const db: Db = {
    exec: (sql) => raw.execAsync(sql),
    run: async (sql, params = []) => {
      const result = await raw.runAsync(sql, params);
      return { changes: result.changes, lastInsertRowId: result.lastInsertRowId };
    },
    all: (sql, params = []) => raw.getAllAsync(sql, params),
    first: async (sql, params = []) => (await raw.getFirstAsync(sql, params)) ?? null,
    async transaction<T>(work: (tx: Db) => Promise<T>): Promise<T> {
      let result!: T;
      await raw.withTransactionAsync(async () => {
        result = await work(db);
      });
      return result;
    },
  };
  // Una escritura o transacción a la vez. No anidar transacciones.
  return queuedDb(db);
}

// Abre la base del celular y crea sus tablas.
export async function openDatabase(name: string = DB_NAME): Promise<Db> {
  const db = fromExpo(await SQLite.openDatabaseAsync(name));
  // WAL: guardar cada pedido cuesta mucho menos. FULL: lo confirmado queda en el disco aunque se apague el celular.
  await db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
  await initSchema(db);
  return db;
}

export { readServerUrl, saveServerUrl } from './meta';
export type { Db } from './types';
