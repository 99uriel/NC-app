// Qué puede hacer cada quien con un pedido: terminar servicios, revisar, marcar listo y entregar.
// Mismas reglas que order_action y change_unit de la PC (operativo_orders.py), que siempre las
// vuelve a comprobar; aquí solo deciden qué botones se ven.
import { ApiError, messageForUser } from '../api/errors';
import type { OrderDetail, ServiceUnit } from '../api/types';
import { money } from '../format';
import type { PendingPayment } from '../sync/payments';

type Can = (permission: string) => boolean;

const isClosed = (order: OrderDetail) => order.state === 'delivered' || order.state === 'cancelled';
const isReviewed = (order: OrderDetail) => order.state === 'review' || order.state === 'ready';

export const isUnplaced = (order: OrderDetail) => order.garments.some((g) => !g.delivered_at && g.location_id === null);

interface Spot {
  id: number;
  label: string;
}

// Lugares de un rack como cuadrícula: "Recibido A1", "Recibido A2" y "Recibido B1" dan los renglones
// [A1, A2] y [B1]. Lo que no lleva letra y número va junto al final, con su nombre completo.
export function spotRows<T extends Spot>(spots: T[]): (T & { short: string })[][] {
  const rows = new Map<string, (T & { short: string; order: number })[]>();
  const loose: (T & { short: string })[] = [];
  const names = spots.map((spot) => /(?:^|[\s-])([A-Z])-?(\d+)$/i.exec(spot.label.trim()));
  const shorts = names.map((name) => name && `${name[1].toUpperCase()}${Number(name[2])}`);
  spots.forEach((spot, index) => {
    const name = names[index];
    const short = shorts[index];
    if (!name || !short) {
      loose.push({ ...spot, short: spot.label });
      return;
    }
    const letter = name[1].toUpperCase();
    // Dos lugares que se abrevian igual llevan el nombre completo para no confundirlos.
    const unique = shorts.filter((other) => other === short).length === 1;
    rows.set(letter, [...(rows.get(letter) ?? []), { ...spot, short: unique ? short : spot.label, order: Number(name[2]) }]);
  });
  const grid = [...rows.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, row]) => row.sort((a, b) => a.order - b.order));
  return loose.length ? [...grid, loose] : grid;
}

// Terminar un servicio, o reabrirlo si se marcó por error. Reabrir regresa el pedido a costura.
export function unitAction(order: OrderDetail, unit: ServiceUnit, can: Can): 'complete' | 'reopen' | null {
  if (isClosed(order) || !can('services.complete')) return null;
  if (unit.completed_at) return can('orders.change') ? 'reopen' : null;
  return isReviewed(order) ? null : 'complete';
}

export function canReview(order: OrderDetail, can: Can): boolean {
  return can('orders.change') && !isClosed(order) && !isReviewed(order) && order.units.every((unit) => unit.completed_at);
}

export function canMarkReady(order: OrderDetail, can: Can): boolean {
  return order.state === 'review' && can('orders.change') && can('locations.move');
}

// El cobro que va en camino a la PC ya cuenta para entregar. Con otra versión no: o el saldo ya lo trae,
// o la PC lo va a rechazar.
export function afterPayment(order: OrderDetail, payment: PendingPayment | null): OrderDetail {
  if (!payment || payment.error || payment.payload.version !== order.version || order.balance_minor === undefined) return order;
  return { ...order, balance_minor: order.balance_minor - payment.payload.amount_minor };
}

// Lo que falta para una entrega normal. Sin permiso de ver importes no se sabe el saldo: decide la PC.
export function deliveryBlockers(order: OrderDetail): string[] {
  const missing: string[] = [];
  if (order.state !== 'ready') missing.push('marcar listo el pedido');
  if ((order.balance_minor ?? 0) > 0) missing.push(`cobrar ${money(order.balance_minor ?? 0)}`);
  if (isUnplaced(order)) missing.push('asignar la ubicación de las prendas');
  return missing;
}

// normal: se puede entregar. exception: falta algo y este usuario puede autorizarlo con motivo.
// blocked: está listo pero falta algo, y se le dice qué.
export function deliveryMode(order: OrderDetail, can: Can): 'normal' | 'exception' | 'blocked' | null {
  if (isClosed(order) || !can('deliveries.confirm')) return null;
  if (deliveryBlockers(order).length === 0) return 'normal';
  if (can('deliveries.override')) return 'exception';
  return order.state === 'ready' ? 'blocked' : null;
}

// La PC explica en español por qué no aceptó el cambio; ese texto ayuda más que el general.
export function workErrorText(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Ocurrió un error inesperado.';
  if (error.kind === 'network' || error.kind === 'timeout') {
    return 'No se pudo confirmar con la PC. Revisa la conexión y mira cómo quedó el pedido antes de repetirlo.';
  }
  const explained = error.status !== null && [400, 403, 404, 409, 422].includes(error.status);
  return explained && !error.message.startsWith('Error ') ? error.message : messageForUser(error);
}
