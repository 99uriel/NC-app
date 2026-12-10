import * as SQLite from 'expo-sqlite';

import { initSchema } from './init';
import { createTransactionQueue } from './serial';
import type { Db } from './types';

export const DB_NAME = 'nc-operativo.db';

function fromExpo(raw: SQLite.SQLiteDatabase): Db {
  const enqueue = createTransactionQueue();
  return {
    exec: (sql) => raw.execAsync(sql),
    run: async (sql, params = []) => {
      const result = await raw.runAsync(sql, params);
      return { changes: result.changes, lastInsertRowId: result.lastInsertRowId };
    },
    all: (sql, params = []) => raw.getAllAsync(sql, params),
    first: async (sql, params = []) => (await raw.getFirstAsync(sql, params)) ?? null,
    // Una a la vez. No anidar transacciones.
    transaction<T>(work: () => Promise<T>): Promise<T> {
      return enqueue(async () => {
        let result!: T;
        await raw.withTransactionAsync(async () => {
          result = await work();
        });
        return result;
      });
    },
  };
}

// Abre la base del celular y aplica el esquema de NC más las tablas locales.
export async function openDatabase(name: string = DB_NAME): Promise<Db> {
  const db = fromExpo(await SQLite.openDatabaseAsync(name));
  await initSchema(db);
  return db;
}

export { countTables, readServerUrl, saveServerUrl } from './meta';
export type { Db } from './types';
