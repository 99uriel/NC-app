// Entregas por confirmar: sin conexión, la entrega se guarda en el celular y se envía al volver. Si el
// pedido ya está entregado, la PC contesta con él sin registrar otra salida: repetirla no la duplica.
// Viven en local_meta, como los cobros.
import type { NcClient } from '../api/client';
import { ApiError, refused } from '../api/errors';
import type { OrderDetail } from '../api/types';
import { readMeta } from '../db/meta';
import type { Db } from '../db/types';
import { saveDetail } from './cache';

const PREFIX = 'pending_delivery:';

export interface PendingDelivery {
  userId: number;
  orderId: number;
  folio: string;
  name: string;
  version: number;
  reason: string;
  error?: string; // la PC la rechazó: espera revisión
}

const keyOf = (orderId: number) => `${PREFIX}${orderId}`;

// Solo una rechazada del mismo usuario se puede volver a capturar encima.
export async function savePendingDelivery(db: Db, item: PendingDelivery): Promise<void> {
  const result = await db.run(
    `INSERT INTO local_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value
      WHERE json_extract(local_meta.value, '$.error') IS NOT NULL AND json_extract(local_meta.value, '$.userId') = ?`,
    [keyOf(item.orderId), JSON.stringify(item), item.userId],
  );
  if (!result.changes) throw new ApiError('conflict', 409, 'Ya hay una entrega por confirmar para este pedido.');
}

export async function clearPendingDelivery(db: Db, userId: number, orderId: number): Promise<void> {
  await db.run("DELETE FROM local_meta WHERE key = ? AND json_extract(value, '$.userId') = ?", [keyOf(orderId), userId]);
}

export async function listPendingDeliveries(db: Db, userId: number): Promise<PendingDelivery[]> {
  const rows = await db.all<{ value: string }>('SELECT value FROM local_meta WHERE key LIKE ? ORDER BY key', [`${PREFIX}%`]);
  return rows.map((r) => JSON.parse(r.value) as PendingDelivery).filter((d) => d.userId === userId);
}

export async function pendingDeliveryFor(db: Db, userId: number, orderId: number): Promise<PendingDelivery | null> {
  const value = await readMeta(db, keyOf(orderId));
  const item = value === null ? null : JSON.parse(value) as PendingDelivery;
  return item?.userId === userId ? item : null;
}

// Un cobro confirmado sube en uno la versión del pedido: la entrega que espera detrás lleva la nueva.
// Repetirlo con el mismo cobro no la vuelve a subir.
export async function followPayment(db: Db, orderId: number, paidVersion: number): Promise<void> {
  await db.run(
    "UPDATE local_meta SET value = json_set(value, '$.version', ?) WHERE key = ? AND json_extract(value, '$.version') = ?",
    [paidVersion + 1, keyOf(orderId), paidVersion],
  );
}

export type DeliveryResult =
  | { status: 'sent'; order: OrderDetail }
  | { status: 'pending'; error: ApiError }
  | { status: 'failed'; error: ApiError };

export async function sendDelivery(db: Db, api: Pick<NcClient, 'deliver'>, item: PendingDelivery, nowIso: string): Promise<DeliveryResult> {
  try {
    const order = await api.deliver(item.orderId, item.version, item.reason);
    await saveDetail(db, order, nowIso);
    await clearPendingDelivery(db, item.userId, item.orderId);
    return { status: 'sent', order };
  } catch (error) {
    if (!(error instanceof ApiError) || error.kind === 'unauthorized') throw error;
    if (!refused(error)) return { status: 'pending', error };
    await db.run(
      "UPDATE local_meta SET value = json_set(value, '$.error', ?) WHERE key = ? AND json_extract(value, '$.userId') = ?",
      [error.message, keyOf(item.orderId), item.userId],
    );
    return { status: 'failed', error };
  }
}
