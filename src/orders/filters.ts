// Filtros de la lista de pedidos. Las claves son las que acepta /api/operativo/orders?state=
export const STATE_FILTERS: readonly (readonly [string, string])[] = [
  ['all', 'Todos'],
  ['pending', 'Pendientes'],
  ['late', 'Atrasados'],
  ['received', 'Recibido'],
  ['sewing', 'En costura'],
  ['ready', 'Listo'],
  ['delivered', 'Entregado'],
];

export const DELIVERY_FILTERS: readonly (readonly [string, string])[] = [
  ['today', 'Entregas de hoy'],
  ['tomorrow', 'Entregas de mañana'],
  ['overdue', 'Entregas atrasadas'],
];

const VALID = new Set([...STATE_FILTERS, ...DELIVERY_FILTERS].map(([key]) => key));

export function validFilter(value: unknown): string {
  return typeof value === 'string' && VALID.has(value) ? value : 'all';
}

// Cada vez que Inicio manda un filtro a Pedidos lleva una marca distinta, para que Pedidos lo
// aplique aunque sea el mismo filtro de la vez anterior.
let navigationToken = 0;
export function nextNavigationToken(): string {
  navigationToken += 1;
  return String(navigationToken);
}
