import { LOCAL_SQL } from './local';
import { SCHEMA_SQL } from './schema';
import type { Db } from './types';

// Aplica el esquema de NC (sin cambios) y las tablas locales. Repetible.
export async function initSchema(db: Db): Promise<void> {
  await db.exec('PRAGMA foreign_keys = ON;');
  await db.exec(SCHEMA_SQL);
  await db.exec(LOCAL_SQL);
}
