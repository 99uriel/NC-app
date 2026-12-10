// Db de pruebas con node:sqlite (incluido en Node). Misma interfaz que en el celular.
import type { Db, SqlValue } from '../../src/db/types';
import { initSchema } from '../../src/db/init';
import { createTransactionQueue } from '../../src/db/serial';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite');

export async function createTestDb(): Promise<Db> {
  const raw = new DatabaseSync(':memory:');
  const enqueue = createTransactionQueue();
  const db: Db = {
    async exec(sql) {
      raw.exec(sql);
    },
    async run(sql, params: SqlValue[] = []) {
      const result = raw.prepare(sql).run(...params);
      return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid) };
    },
    async all<T>(sql: string, params: SqlValue[] = []) {
      return raw.prepare(sql).all(...params) as T[];
    },
    async first<T>(sql: string, params: SqlValue[] = []) {
      return (raw.prepare(sql).get(...params) ?? null) as T | null;
    },
    // Igual que en el celular: una transacción a la vez, sin anidar.
    transaction<T>(work: () => Promise<T>) {
      return enqueue(async () => {
        raw.exec('BEGIN');
        try {
          const result = await work();
          raw.exec('COMMIT');
          return result;
        } catch (error) {
          raw.exec('ROLLBACK');
          throw error;
        }
      });
    },
  };
  await initSchema(db);
  return db;
}
