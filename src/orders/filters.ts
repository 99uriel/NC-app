import type { NcClient } from '../api/client';
import type { Balances, OrderList, OrderSummary } from '../api/types';
import { normalizeName } from '../sync/cache';

// Fila de filtros de Pedidos. Las claves son las que acepta /api/operativo/orders?state=,
// salvo 'unassigned', que no existe en la PC y lo arma la app.
export const FILTER_CHIPS: readonly (readonly [string, string])[] = [
  ['all', 'Todos'],
  ['today', 'Hoy'],
  ['overdue', 'Atrasados'],
  ['pending', 'En taller'],
  ['unassigned', 'Sin lugar'],
  ['ready', 'Listos'],
];

// Filtros que manda Hoy sin chip propio: aparecen como un chip extra que se quita al tocarlo.
export const EXTRA_FILTERS: readonly (readonly [string, string])[] = [['tomorrow', 'Mañana']];

const VALID = new Set([...FILTER_CHIPS, ...EXTRA_FILTERS].map(([key]) => key));

export function validFilter(value: unknown): string {
  return typeof value === 'string' && VALID.has(value) ? value : 'all';
}

const MAX_PAGES = 20;

// Pedidos sin hacer y sin ubicación. La PC no filtra por ubicación: se piden los pendientes
// (hasta 20 páginas de 50) y se quedan los que no tienen ninguna prenda ubicada.
export async function unassignedOrders(api: Pick<NcClient, 'orders'>, q: string): Promise<OrderList> {
  const orders: OrderSummary[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const found = await api.orders({ q, state: 'pending', page });
    orders.push(...found.orders.filter((o) => !o.locations));
    if (!found.more) break;
  }
  return { orders, more: false };
}

export interface UnpaidRow {
  id: number;
  folio: string;
  name: string;
  balance_minor: number;
}

// Saldos de la PC en una lista por pedido, filtrada por nombre o folio como la búsqueda.
export function unpaidRows(balances: Balances, q: string): UnpaidRow[] {
  const needle = normalizeName(q);
  const rows = balances.clients.flatMap((client) =>
    client.orders.map((o) => ({ id: o.id, folio: o.folio, name: client.name, balance_minor: o.balance_minor })),
  );
  if (!q.trim()) return rows;
  return rows.filter((r) => normalizeName(r.name).includes(needle) || r.folio.toLowerCase().includes(q.trim().toLowerCase()));
}

// Cada vez que Inicio manda un filtro a Pedidos lleva una marca distinta, para que Pedidos lo
// aplique aunque sea el mismo filtro de la vez anterior.
let navigationToken = 0;
export function nextNavigationToken(): string {
  navigationToken += 1;
  return String(navigationToken);
}
