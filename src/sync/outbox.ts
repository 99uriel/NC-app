// Cola de envíos: lo que se capturó en el celular y la PC todavía no confirma.
import type { NewOrderPayload } from '../api/types';
import type { Db } from '../db/types';
import { addTicketDue } from './tickets';

export type OutboxStatus = 'pending' | 'sent' | 'conflict' | 'rejected';

export interface OutboxItem {
  id: number;
  user_id: number;
  kind: 'create_order';
  request_key: string;
  payload: string;
  label: string;
  status: OutboxStatus;
  error: string | null;
  attempts: number;
  order_id: number | null;
  folio: string | null;
  created_at: string;
  updated_at: string;
}

export const MAX_ATTEMPTS = 5;
const KEEP_SENT = 20;

export async function enqueueOrder(
  db: Db,
  userId: number,
  payload: NewOrderPayload,
  label: string,
  nowIso: string,
): Promise<number> {
  const result = await db.run(
    `INSERT INTO outbox (user_id, kind, request_key, payload, label, status, created_at, updated_at)
     VALUES (?, 'create_order', ?, ?, ?, 'pending', ?, ?)`,
    [userId, payload.request_key, JSON.stringify(payload), label, nowIso, nowIso],
  );
  return result.lastInsertRowId;
}

export const listOutbox = (db: Db, userId: number) =>
  db.all<OutboxItem>('SELECT * FROM outbox WHERE user_id = ? ORDER BY id DESC', [userId]);

export const outboxItem = (db: Db, userId: number, requestKey: string) =>
  db.first<OutboxItem>('SELECT * FROM outbox WHERE user_id = ? AND request_key = ?', [userId, requestKey]);

export const pendingItems = (db: Db, userId: number) =>
  db.all<OutboxItem>("SELECT * FROM outbox WHERE user_id = ? AND status = 'pending' ORDER BY id", [userId]);

export async function countByStatus(db: Db, userId: number): Promise<{ pending: number; needsReview: number }> {
  const row = await db.first<{ pending: number | null; review: number | null }>(
    `SELECT SUM(status = 'pending') AS pending, SUM(status IN ('conflict', 'rejected')) AS review
       FROM outbox WHERE user_id = ?`,
    [userId],
  );
  return { pending: row?.pending ?? 0, needsReview: row?.review ?? 0 };
}

export async function markSent(db: Db, id: number, orderId: number, folio: string, nowIso: string) {
  // Primero el aviso del ticket: si la app se cierra a la mitad, el reenvío lo deja igual.
  await addTicketDue(db, id, orderId, folio);
  await db.run(
    `UPDATE outbox SET status = 'sent', error = NULL, order_id = ?, folio = ?, attempts = attempts + 1,
            updated_at = ? WHERE id = ?`,
    [orderId, folio, nowIso, id],
  );
  // Se conserva un historial corto de lo enviado.
  await db.run(
    `DELETE FROM outbox WHERE status = 'sent' AND id NOT IN
       (SELECT id FROM outbox WHERE status = 'sent' ORDER BY id DESC LIMIT ?)`,
    [KEEP_SENT],
  );
}

export async function markFailed(db: Db, id: number, status: 'conflict' | 'rejected', error: string, nowIso: string) {
  await db.run(
    'UPDATE outbox SET status = ?, error = ?, attempts = attempts + 1, updated_at = ? WHERE id = ?',
    [status, error, nowIso, id],
  );
}

// Un intento que no llegó a la PC: sigue pendiente. Devuelve los intentos acumulados.
export async function markAttempt(db: Db, id: number, error: string, nowIso: string): Promise<number> {
  await db.run('UPDATE outbox SET error = ?, attempts = attempts + 1, updated_at = ? WHERE id = ?', [error, nowIso, id]);
  const row = await db.first<{ attempts: number }>('SELECT attempts FROM outbox WHERE id = ?', [id]);
  return row?.attempts ?? 0;
}

export async function retryItem(db: Db, id: number, nowIso: string) {
  await db.run(
    "UPDATE outbox SET status = 'pending', error = NULL, attempts = 0, updated_at = ? WHERE id = ? AND status IN ('conflict', 'rejected')",
    [nowIso, id],
  );
}

export async function discardItem(db: Db, id: number) {
  await db.run("DELETE FROM outbox WHERE id = ? AND status IN ('conflict', 'rejected', 'sent')", [id]);
}

// Mensaje de la PC cuando la clienta nueva se parece a una registrada (operativo_orders.py).
export const isDuplicateClient = (item: Pick<OutboxItem, 'status' | 'error' | 'payload'>) =>
  item.status === 'conflict' &&
  /ya hay un cliente/i.test(item.error ?? '') &&
  (JSON.parse(item.payload) as NewOrderPayload).client.id === null;

// La PC rechazó el pedido por clienta duplicada y la persona confirma que es otra: se vuelve a
// enviar con confirm_new. Lleva clave nueva porque el cuerpo cambió (misma clave con otro cuerpo
// es 409); el primer intento no creó nada en la PC, así que no se duplica.
export async function resendAsNewClient(db: Db, id: number, requestKey: string, nowIso: string): Promise<boolean> {
  const item = await db.first<OutboxItem>('SELECT * FROM outbox WHERE id = ?', [id]);
  if (!item || !isDuplicateClient(item)) return false;
  const payload = JSON.parse(item.payload) as NewOrderPayload;
  const next: NewOrderPayload = { ...payload, client: { ...payload.client, confirm_new: true }, request_key: requestKey };
  await db.run(
    `UPDATE outbox SET payload = ?, request_key = ?, status = 'pending', error = NULL, attempts = 0, updated_at = ?
      WHERE id = ?`,
    [JSON.stringify(next), requestKey, nowIso, id],
  );
  return true;
}
