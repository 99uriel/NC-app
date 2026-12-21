// Cobros por confirmar. El cuerpo exacto se guarda en el celular ANTES de enviarlo: si se corta
// la conexión después de que la PC lo guardó, el reintento lleva la misma request_key y la PC
// devuelve el mismo cobro en vez de crear otro. Vive en local_meta (tabla ya aprobada).
import type { NcClient } from '../api/client';
import { ApiError } from '../api/errors';
import type { OrderDetail, PaymentPayload } from '../api/types';
import { deleteMeta, readMeta } from '../db/meta';
import type { Db } from '../db/types';
import { saveDetail } from './cache';

const PREFIX = 'pending_payment:';

export interface PendingPayment {
  userId: number;
  orderId: number;
  folio: string;
  payload: PaymentPayload;
  // La PC lo rechazó: ya no se reintenta solo; se muestra para revisarlo.
  error?: string;
}

const keyOf = (orderId: number) => `${PREFIX}${orderId}`;
const MATCH_PENDING = "key = ? AND json_extract(value, '$.userId') = ? AND json_extract(value, '$.payload.request_key') = ?";
const pendingIdentity = (item: PendingPayment) => [keyOf(item.orderId), item.userId, item.payload.request_key];

export async function savePending(db: Db, pending: PendingPayment): Promise<void> {
  const result = await db.run('INSERT INTO local_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING',
    [keyOf(pending.orderId), JSON.stringify(pending)]);
  if (!result.changes) throw new ApiError('conflict', 409, 'Ya hay un cobro por confirmar para este pedido.');
}

export async function clearPending(db: Db, orderId: number, pending?: PendingPayment): Promise<void> {
  if (pending) await db.run(`DELETE FROM local_meta WHERE ${MATCH_PENDING}`, pendingIdentity(pending));
  else await deleteMeta(db, keyOf(orderId));
}

export async function listPending(db: Db, userId: number): Promise<PendingPayment[]> {
  const rows = await db.all<{ value: string }>('SELECT value FROM local_meta WHERE key LIKE ? ORDER BY key', [`${PREFIX}%`]);
  return rows.map((r) => JSON.parse(r.value) as PendingPayment).filter((p) => p.userId === userId);
}

export async function pendingFor(db: Db, userId: number, orderId: number): Promise<PendingPayment | null> {
  const value = await readMeta(db, keyOf(orderId));
  const pending = value === null ? null : JSON.parse(value) as PendingPayment;
  return pending?.userId === userId ? pending : null;
}

export type SendResult =
  | { status: 'sent'; order: OrderDetail }
  | { status: 'pending'; error: ApiError } // sin conexión o PC ocupada: se reintenta igual
  | { status: 'failed'; error: ApiError }; // la PC no lo aceptó: hay que revisarlo

// Errores 4xx (salvo 429) son una respuesta de la PC: reintentar igual no cambia nada.
export const refused = (error: ApiError) => error.status !== null && error.status >= 400 && error.status < 500 && error.status !== 429;

export async function sendPayment(
  db: Db,
  api: Pick<NcClient, 'addPayment'>,
  pending: PendingPayment,
  nowIso: string,
): Promise<SendResult> {
  // Una respuesta anterior puede llegar después de que el usuario capturó otro cobro.
  try {
    const order = await api.addPayment(pending.orderId, pending.payload);
    await saveDetail(db, order, nowIso);
    await clearPending(db, pending.orderId, pending);
    return { status: 'sent', order };
  } catch (error) {
    if (!(error instanceof ApiError) || error.kind === 'unauthorized') throw error;
    if (!refused(error)) return { status: 'pending', error };
    await db.run(`UPDATE local_meta SET value = ? WHERE ${MATCH_PENDING}`,
      [JSON.stringify({ ...pending, error: error.message }), ...pendingIdentity(pending)]);
    return { status: 'failed', error };
  }
}
