/**
 * @jest-environment node
 */
// La base del celular (src/db/index.ts) con un expo-sqlite imitado sobre node:sqlite y un archivo de verdad.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openDatabase } from '../src/db';

const mockFolder = mkdtempSync(join(tmpdir(), 'nc-db-'));
const mockOpen: { close(): void }[] = [];
jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: async (name: string) => {
    const { DatabaseSync } = jest.requireActual('node:sqlite');
    const raw = new DatabaseSync(jest.requireActual('node:path').join(mockFolder, name));
    mockOpen.push(raw);
    const params = (values: unknown[] = []) => values as never[];
    const api = {
      execAsync: async (sql: string) => raw.exec(sql),
      runAsync: async (sql: string, values?: unknown[]) => {
        const { changes, lastInsertRowid } = raw.prepare(sql).run(...params(values));
        return { changes: Number(changes), lastInsertRowId: Number(lastInsertRowid) };
      },
      getAllAsync: async (sql: string, values?: unknown[]) => raw.prepare(sql).all(...params(values)),
      getFirstAsync: async (sql: string, values?: unknown[]) => raw.prepare(sql).get(...params(values)) ?? null,
      // Copia de withTransactionAsync de expo-sqlite.
      withTransactionAsync: async (task: () => Promise<void>) => {
        try {
          await api.execAsync('BEGIN');
          await task();
          await api.execAsync('COMMIT');
        } catch (error) {
          await api.execAsync('ROLLBACK');
          throw error;
        }
      },
    };
    return api;
  },
}));

// Windows no deja borrar el archivo con la base abierta.
afterAll(() => {
  for (const raw of mockOpen) raw.close();
  rmSync(mockFolder, { recursive: true, force: true });
});

it('abre en WAL sin perder la confirmación en disco y conserva lo guardado durante una transacción fallida', async () => {
  const db = await openDatabase('prueba.db');
  expect(await db.first('PRAGMA journal_mode')).toEqual({ journal_mode: 'wal' });
  expect(await db.first('PRAGMA synchronous')).toEqual({ synchronous: 2 }); // FULL

  const failed = expect(db.transaction(async (tx) => {
    await tx.run("INSERT INTO local_meta (key, value) VALUES ('descarga', '1')");
    await new Promise((resolve) => setImmediate(resolve));
    throw new Error('se cortó');
  })).rejects.toThrow('se cortó');
  await db.run("INSERT INTO local_meta (key, value) VALUES ('cobro', '1')");
  await failed;
  expect(await db.all('SELECT key FROM local_meta')).toEqual([{ key: 'cobro' }]);
  expect(await db.transaction(async (tx) => (await tx.run("DELETE FROM local_meta WHERE key = 'cobro'")).changes)).toBe(1);
});
