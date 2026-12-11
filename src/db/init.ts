import { LOCAL_SQL } from './local';
import type { Db } from './types';

// Crea las tablas del celular. Repetible.
export async function initSchema(db: Db): Promise<void> {
  await db.exec(LOCAL_SQL);
}
