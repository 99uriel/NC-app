// Ticket para la clienta. El QR lo genera la PC: sin conexión se arma un comprobante provisional
// con lo guardado en el celular, sin QR y sin prometer un folio que todavía no existe.
import type { NewOrderPayload, OrderDetail, Ticket } from '../api/types';
import type { Db } from '../db/types';
import { orderFromCache } from '../sync/cache';
import type { CacheContext } from '../sync/cache';
import type { OutboxItem } from '../sync/outbox';
import { pendingFor } from '../sync/payments';
import { localDue, money } from '../format';
import { cleanPhone } from './draft';

export type TicketNote = Pick<
  Ticket,
  'name' | 'phone' | 'received_at' | 'due_local' | 'total_minor' | 'paid_minor' | 'balance_minor' | 'garments' | 'payments'
> & {
  // null en el comprobante provisional.
  token: string | null;
  version: number | null;
  folio: string | null;
  // La copia local de un pedido no guarda el precio de cada servicio.
  items: { description: string; quantity: number; unit_minor: number | null }[];
};

// Enlace oficial de WhatsApp: abre el chat de ese número, aunque no esté en los contactos, con el
// mensaje escrito y sin mandarlo. No admite imágenes. Null si no hay un celular de 10 dígitos.
export function chatLink(ticket: TicketNote): string | null {
  let phone: string;
  try {
    phone = cleanPhone(ticket.phone ?? '');
  } catch {
    return null;
  }
  const message = [
    `Hola, ${ticket.name}. Te escribimos de Nancy Couture con los datos de tu pedido.`,
    ticket.folio ? `Folio: ${ticket.folio}` : '',
    `Entrega: ${localDue(ticket.due_local)}`,
    `Total: ${money(ticket.total_minor)}`,
    `Pagado: ${money(ticket.paid_minor)}`,
    `Saldo pendiente: ${money(ticket.balance_minor)}`,
  ].filter(Boolean).join('\n');
  return `https://wa.me/52${phone}?text=${encodeURIComponent(message)}`;
}

// Pedido capturado en el celular que la PC todavía no recibe.
export function noteFromOutbox(item: Pick<OutboxItem, 'payload' | 'created_at'>): TicketNote {
  const order = JSON.parse(item.payload) as NewOrderPayload;
  const total = order.items.reduce((sum, line) => sum + line.quantity * line.unit_minor, 0);
  const paid = order.payment.amount_minor;
  return {
    token: null,
    version: null,
    folio: null,
    name: order.client.name,
    phone: order.client.phone || null,
    received_at: item.created_at,
    due_local: order.due_local,
    total_minor: total,
    paid_minor: paid,
    balance_minor: total - paid,
    garments: order.garments.length,
    items: order.items.map(({ description, quantity, unit_minor }) => ({ description, quantity, unit_minor })),
    payments: paid > 0 ? [{ amount_minor: paid, method: order.payment.method, received_at: item.created_at }] : [],
  };
}

export function noteFromOrder(order: OrderDetail): TicketNote | null {
  if (order.total_minor === undefined || order.state === 'cancelled') return null;
  const quantities = new Map<string, number>();
  for (const unit of order.units) quantities.set(unit.description, (quantities.get(unit.description) ?? 0) + 1);
  const payments = (order.payments ?? []).filter((p) => !p.reversed_at);
  const paid = payments.reduce((sum, p) => sum + p.amount_minor, 0);
  return {
    token: null,
    version: null,
    folio: order.folio,
    name: order.name,
    phone: order.phone ?? null,
    received_at: order.created_at,
    due_local: order.due_local,
    total_minor: order.total_minor,
    paid_minor: paid,
    balance_minor: order.total_minor - paid,
    garments: order.garments.length,
    items: [...quantities].map(([description, quantity]) => ({ description, quantity, unit_minor: null })),
    payments: payments.map(({ amount_minor, method, received_at }) => ({ amount_minor, method, received_at })),
  };
}

// Pedido que ya está en la PC, con el cobro que siga por confirmar en este celular.
export async function noteFromCache(db: Db, userId: number, orderId: number, ctx: CacheContext): Promise<TicketNote | null> {
  const order = await orderFromCache(db, orderId, ctx);
  const note = order && noteFromOrder(order);
  if (!order || !note) return null;
  const waiting = await pendingFor(db, userId, orderId);
  // Con otra versión, la PC ya lo contó en el pedido o lo va a rechazar: no se suma.
  if (!waiting || waiting.error || waiting.payload.version !== order.version) return note;
  const { amount_minor, method } = waiting.payload;
  return {
    ...note,
    paid_minor: note.paid_minor + amount_minor,
    balance_minor: note.balance_minor - amount_minor,
    payments: [...note.payments, { amount_minor, method, received_at: ctx.now.toISOString() }],
  };
}
