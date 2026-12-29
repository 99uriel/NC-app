// Tickets con QR por mandar: pedidos capturados en este celular que la PC ya recibió y cuya clienta
// todavía no tiene su ticket. La PC no sabe si se mandó, así que se anota aquí, en local_meta.
import type { Db } from '../db/types';

const PREFIX = 'ticket_due:';

export interface TicketDue {
  userId: number;
  orderId: number;
  folio: string;
  label: string;
}

export async function addTicketDue(db: Db, outboxId: number, orderId: number, folio: string): Promise<void> {
  await db.run(
    `INSERT INTO local_meta (key, value)
     SELECT ?, json_object('userId', user_id, 'orderId', ?, 'folio', ?, 'label', label) FROM outbox WHERE id = ?
     ON CONFLICT(key) DO NOTHING`,
    [`${PREFIX}${orderId}`, orderId, folio, outboxId],
  );
}

// Un pedido cancelado o ya entregado no necesita ticket.
export async function listTicketsDue(db: Db, userId: number): Promise<TicketDue[]> {
  const rows = await db.all<{ value: string }>(
    `SELECT m.value FROM local_meta m
       LEFT JOIN cache_orders o ON o.id = json_extract(m.value, '$.orderId')
      WHERE substr(m.key, 1, ?) = ? AND json_extract(m.value, '$.userId') = ?
        AND COALESCE(o.state, '') NOT IN ('cancelled', 'delivered')
      ORDER BY json_extract(m.value, '$.orderId')`,
    [PREFIX.length, PREFIX, userId],
  );
  return rows.map((row) => JSON.parse(row.value) as TicketDue);
}

export async function clearTicketDue(db: Db, userId: number, orderId: number): Promise<void> {
  await db.run(`DELETE FROM local_meta WHERE key = ? AND json_extract(value, '$.userId') = ?`, [`${PREFIX}${orderId}`, userId]);
}
