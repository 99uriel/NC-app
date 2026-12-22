// Capa mínima sobre SQLite. En el celular la implementa expo-sqlite (src/db/index.ts);
// en las pruebas, node:sqlite (tests/helpers/testDb.ts). Así la sincronización se prueba
// con SQLite de verdad, sin celular.
export type SqlValue = string | number | null;

export interface RunResult {
  changes: number;
  lastInsertRowId: number;
}

export interface Db {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlValue[]): Promise<RunResult>;
  all<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
  first<T>(sql: string, params?: SqlValue[]): Promise<T | null>;
  // Dentro de `work` se usa `tx`: escribir en la base de fuera esperaría a que termine esta transacción.
  transaction<T>(work: (tx: Db) => Promise<T>): Promise<T>;
}
