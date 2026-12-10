// Captura de un pedido nuevo: validaciones y armado del cuerpo que recibe la PC. Las reglas
// reflejan create_order, payment_values y due_date de office-8-bit; el servidor las vuelve a
// validar, esto solo evita guardar en la cola algo que se sabe que va a fallar.
import type { ConfigData, NewOrderPayload, PaymentKind, PaymentMethod } from '../api/types';
import { cents, money, zonedParts } from '../format';

export class DraftError extends Error {}

export interface DraftLine {
  description: string;
  quantity: string;
  price: string; // pesos, como se escribe: "450" o "450.50"
}

export interface OrderDraft {
  clientId: number | null;
  clientName: string;
  clientPhone: string;
  confirmNew: boolean;
  measurements: string;
  lines: DraftLine[];
  kind: PaymentKind;
  method: PaymentMethod;
  advance: string;
  dueDay: string;
  dueTime: string;
  locationId: number | null;
  garmentCount: string;
  garments: string; // una por renglón
  notes: string;
  scheduleReason: string;
}

export function emptyDraft(today: string): OrderDraft {
  return {
    clientId: null,
    clientName: '',
    clientPhone: '',
    confirmNew: false,
    measurements: '',
    lines: [{ description: '', quantity: '1', price: '' }],
    kind: 'advance',
    method: 'cash',
    advance: '',
    dueDay: today,
    dueTime: '',
    locationId: null,
    garmentCount: '1',
    garments: '',
    notes: '',
    scheduleReason: '',
  };
}

const MAX_MONEY = 999_999_999;

function parsedLines(draft: OrderDraft) {
  return draft.lines.map((line) => {
    const unit = cents(line.price);
    const quantity = /^\d+$/.test(line.quantity.trim()) ? Number(line.quantity) : NaN;
    return { description: line.description.trim(), quantity, unit };
  });
}

export function draftTotal(draft: OrderDraft): number {
  return parsedLines(draft).reduce(
    (sum, line) => sum + (Number.isFinite(line.quantity) ? line.quantity : 0) * (line.unit ?? 0),
    0,
  );
}

// Ayuda "50 %": la mitad del total, en pesos como se escribe ("225" o "225.50").
export function halfAdvance(draft: OrderDraft): string {
  const half = Math.round(draftTotal(draft) / 2);
  return half % 100 === 0 ? String(half / 100) : `${Math.floor(half / 100)}.${String(half % 100).padStart(2, '0')}`;
}

export function paidAmount(draft: OrderDraft): number {
  if (draft.kind === 'complete') return draftTotal(draft);
  if (draft.kind === 'advance') return cents(draft.advance) ?? 0;
  return 0;
}

// Horario del taller: lunes a viernes de 9:00 a 19:00, sábado de 9:00 a 15:00, domingo cerrado.
export function checkDue(day: string, time: string, now: Date, timezone: string | null, hasReason: boolean): string {
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || !/^\d\d:\d\d$/.test(time)) {
    throw new DraftError('Indica la fecha y la hora de entrega.');
  }
  const local = `${day}T${time}`;
  const here = zonedParts(now, timezone);
  const current = `${here.day}T${String(Math.floor(here.minutes / 60)).padStart(2, '0')}:${String(here.minutes % 60).padStart(2, '0')}`;
  if (local < current) throw new DraftError('La fecha de entrega ya pasó.');
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay(); // 0 domingo, 6 sábado
  const minutes = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const end = weekday === 6 ? 15 * 60 : 19 * 60;
  if (!hasReason && (weekday === 0 || minutes < 9 * 60 || minutes > end)) {
    throw new DraftError('La entrega queda fuera del horario del taller. Escribe el motivo de la excepción.');
  }
  return local;
}

export function cleanPhone(value: string): string {
  let phone = value.replace(/[\s()+.-]/g, '');
  if (phone.length === 12 && phone.startsWith('52')) phone = phone.slice(2);
  if (!/^\d{10}$/.test(phone)) throw new DraftError('El celular debe tener 10 dígitos.');
  return phone;
}

export interface BuildContext {
  catalog: ConfigData['catalog'];
  now: Date;
  timezone: string | null;
  requestKey: string;
}

export function buildPayload(draft: OrderDraft, ctx: BuildContext): NewOrderPayload {
  const name = draft.clientName.trim();
  if (!name || name.length > 120) throw new DraftError('Escribe el nombre de la clienta (hasta 120 letras).');
  const phone = draft.clientId === null ? cleanPhone(draft.clientPhone.trim()) : draft.clientPhone.trim();
  const measurements = draft.measurements.trim();
  if (measurements.length > 1200) throw new DraftError('Las medidas admiten hasta 1,200 letras.');

  if (draft.lines.length < 1 || draft.lines.length > 50) throw new DraftError('Agrega entre 1 y 50 servicios.');
  const items = parsedLines(draft).map((line) => {
    if (!line.description || line.description.length > 160) {
      throw new DraftError('Escribe la descripción de cada servicio (hasta 160 letras).');
    }
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 100) {
      throw new DraftError('La cantidad de cada servicio debe ser de 1 a 100.');
    }
    if (line.unit === null) throw new DraftError('Revisa el precio de los servicios: usa pesos con hasta dos decimales.');
    const catalog = ctx.catalog.find((entry) => entry.name === line.description);
    return { description: line.description, quantity: line.quantity, unit_minor: line.unit, catalog_id: catalog?.id ?? null };
  });
  const total = items.reduce((sum, item) => sum + item.quantity * item.unit_minor, 0);
  if (items.reduce((sum, item) => sum + item.quantity, 0) > 200) {
    throw new DraftError('El pedido permite hasta 200 unidades de servicio.');
  }
  if (total < 1 || total > MAX_MONEY) throw new DraftError('El total del pedido no es válido.');

  const count = /^\d+$/.test(draft.garmentCount.trim()) ? Number(draft.garmentCount) : NaN;
  const labels = draft.garments.split('\n').map((label) => label.trim()).filter(Boolean);
  if (!Number.isInteger(count) || count < 1 || count > 100 || labels.length > count) {
    throw new DraftError('Revisa el número de prendas y sus descripciones.');
  }
  const garments = Array.from({ length: count }, (_, index) => labels[index] ?? `Prenda ${index + 1}`);
  if (garments.some((label) => label.length > 120)) throw new DraftError('Cada prenda admite hasta 120 letras.');

  const reason = draft.scheduleReason.trim();
  if (reason.length > 300) throw new DraftError('El motivo admite hasta 300 letras.');
  const dueLocal = checkDue(draft.dueDay, draft.dueTime, ctx.now, ctx.timezone, reason !== '');

  const notes = draft.notes.trim();
  if (notes.length > 1000) throw new DraftError('Las observaciones admiten hasta 1,000 letras.');

  let paid = 0;
  if (draft.kind === 'complete') paid = total;
  if (draft.kind === 'advance') {
    const advance = cents(draft.advance);
    if (advance === null || advance < 1 || advance >= total) {
      throw new DraftError('El anticipo debe ser mayor a cero y menor al total. Si paga todo, elige Pago completo.');
    }
    paid = advance;
  }

  return {
    client: {
      id: draft.clientId,
      name,
      phone,
      confirm_new: draft.confirmNew,
      ...(draft.clientId === null ? { measurements } : {}),
    },
    items,
    garments,
    due_local: dueLocal,
    notes,
    schedule_reason: reason,
    location_id: draft.locationId,
    payment: { kind: draft.kind, method: draft.method, amount_minor: paid },
    request_key: ctx.requestKey,
  };
}

// Texto corto para la lista de pendientes.
export function orderLabel(payload: NewOrderPayload): string {
  const total = payload.items.reduce((sum, item) => sum + item.quantity * item.unit_minor, 0);
  return `${payload.client.name} · ${money(total)}`;
}

// Identificador del intento. Si el envío se repite con el mismo, la PC no duplica el pedido.
export function makeRequestKey(now: number = Date.now(), random: () => number = Math.random): string {
  const chunk = () => Math.floor(random() * 36 ** 6).toString(36).padStart(6, '0');
  return `nc-${now.toString(36)}-${chunk()}${chunk()}${chunk()}`;
}

// ¿La clienta nueva se parece a una que ya existe? (mismo nombre o mismo celular)
export function looksDuplicate(
  draft: Pick<OrderDraft, 'clientId' | 'clientName' | 'clientPhone'>,
  known: { name_normalized: string; phone: string | null }[],
  normalize: (value: string) => string,
): boolean {
  if (draft.clientId !== null) return false;
  const name = normalize(draft.clientName);
  let phone = '';
  try {
    phone = cleanPhone(draft.clientPhone);
  } catch {
    phone = '';
  }
  return known.some((c) => (name !== '' && c.name_normalized === name) || (phone !== '' && c.phone === phone));
}

// Permisos que exige el servidor para registrar una venta.
export function canRegisterSale(can: (permission: string) => boolean): boolean {
  return can('orders.create') && can('orders.schedule') && can('prices.authorize');
}
