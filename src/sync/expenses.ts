// Gastos por confirmar: igual que los cobros, se guardan antes de enviarse y se reintentan con el
// mismo cuerpo; la PC reconoce la request_key y no duplica. Viven en local_meta.
import type { NcClient } from '../api/client';
import { ApiError } from '../api/errors';
import type { ExpensePayload } from '../api/types';
import { deleteMeta, writeMeta } from '../db/meta';
import type { Db } from '../db/types';
import { refused } from './payments';

const PREFIX = 'pending_expense:';

export interface PendingExpense {
  userId: number;
  payload: ExpensePayload;
  error?: string; // la PC lo rechazó: espera revisión
}

const keyOf = (requestKey: string) => `${PREFIX}${requestKey}`;

export const savePendingExpense = (db: Db, item: PendingExpense) =>
  writeMeta(db, keyOf(item.payload.request_key), JSON.stringify(item));
export const clearPendingExpense = (db: Db, requestKey: string) => deleteMeta(db, keyOf(requestKey));

export async function listPendingExpenses(db: Db, userId: number): Promise<PendingExpense[]> {
  const rows = await db.all<{ value: string }>('SELECT value FROM local_meta WHERE key LIKE ? ORDER BY key', [`${PREFIX}%`]);
  return rows.map((r) => JSON.parse(r.value) as PendingExpense).filter((e) => e.userId === userId);
}

export type ExpenseResult =
  | { status: 'sent'; id: number }
  | { status: 'pending'; error: ApiError }
  | { status: 'failed'; error: ApiError };

export async function sendExpense(db: Db, api: Pick<NcClient, 'addExpense'>, item: PendingExpense): Promise<ExpenseResult> {
  try {
    const { id } = await api.addExpense(item.payload);
    await clearPendingExpense(db, item.payload.request_key);
    return { status: 'sent', id };
  } catch (error) {
    if (!(error instanceof ApiError) || error.kind === 'unauthorized') throw error;
    if (!refused(error)) return { status: 'pending', error };
    // Solo si sigue en la cola: otra vuelta pudo confirmarlo mientras tanto.
    await db.run('UPDATE local_meta SET value = ? WHERE key = ?',
      [JSON.stringify({ ...item, error: error.message }), keyOf(item.payload.request_key)]);
    return { status: 'failed', error };
  }
}
