// Captura de un pedido nuevo: validaciones y armado del cuerpo que recibe la PC. Las reglas
// reflejan create_order, payment_values y due_date de office-8-bit; el servidor las vuelve a
// validar, esto solo evita guardar en la cola algo que se sabe que va a fallar.
import type { ConfigData, NewOrderPayload, PaymentKind, PaymentMethod } from '../api/types';
import { cents, money, pesos, zonedParts } from '../format';

// Parte del formulario donde está el error, para llevar la pantalla hasta ahí.
export type DraftField = 'client' | 'phone' | 'services' | 'payment' | 'due' | 'garments' | 'notes';

export class DraftError extends Error {
  constructor(
    message: string,
    readonly field?: DraftField,
  ) {
    super(message);
  }
}

export interface DraftLine {
  description: string;
  quantity: string;
  price: string; // pesos, como se escribe: "450" o "450.50"
  notes: string; // detalle que puede aparecer en el ticket de la PC
  reason?: string; // motivo si el precio no es el del catálogo
}

export interface OrderDraft {
  clientId: number | null;
  clientName: string;
  clientPhone: string;
  confirmNew: boolean;
  lines: DraftLine[];
  kind: PaymentKind;
  method: PaymentMethod;
  advance: string;
  dueDay: string;
  dueTime: string;
  garmentCount: string;
  notes: string;
}

export const emptyLine = (): DraftLine => ({ description: '', quantity: '1', price: '', notes: '' });

export function emptyDraft(today: string): OrderDraft {
  return {
    clientId: null,
    clientName: '',
    clientPhone: '',
    confirmNew: false,
    lines: [emptyLine()],
    kind: 'advance',
    method: 'cash',
    advance: '',
    dueDay: today,
    dueTime: '',
    garmentCount: '1',
    notes: '',
  };
}

const MAX_MONEY = 999_999_999;

function parsedLines(draft: OrderDraft) {
  return draft.lines.map((line) => {
    const unit = cents(line.price);
    const quantity = /^\d+$/.test(line.quantity.trim()) ? Number(line.quantity) : NaN;
    return { description: line.description.trim(), quantity, unit, notes: line.notes.trim() };
  });
}

const activeService = (description: string, catalog: ConfigData['catalog']) =>
  catalog.find((entry) => entry.active && entry.name === description.trim());

// Precio del catálogo si el renglón lleva otro: la PC pide el motivo y sin él rechaza el pedido.
export function changedPrice(line: DraftLine, catalog: ConfigData['catalog']): number | null {
  const standard = activeService(line.description, catalog)?.unit_minor ?? null;
  const unit = cents(line.price);
  return standard === null || unit === null || unit === standard ? null : standard;
}

export function draftTotal(draft: OrderDraft): number {
  return parsedLines(draft).reduce(
    (sum, line) => sum + (Number.isFinite(line.quantity) ? line.quantity : 0) * (line.unit ?? 0),
    0,
  );
}

// Ayuda "50 %": la mitad del total, en pesos como se escribe ("225" o "225.50").
export function halfAdvance(draft: OrderDraft): string {
  return pesos(Math.round(draftTotal(draft) / 2));
}

export function paidAmount(draft: OrderDraft): number {
  if (draft.kind === 'complete') return draftTotal(draft);
  if (draft.kind === 'advance') return cents(draft.advance) ?? 0;
  return 0;
}

// Día de la semana de "2026-12-12": 0 domingo, 6 sábado.
export const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

// Horas rápidas para la entrega, dentro del horario del taller (el sábado cierra a las 15:00).
export const quickHours = (day: string) => (weekdayOf(day) === 6 ? ['10:00', '12:00', '14:00'] : ['10:00', '12:00', '14:00', '17:00']);

// Horario del taller: lunes a viernes de 9:00 a 19:00, sábado de 9:00 a 15:00, domingo cerrado.
// shortcut: sin excepciones de horario hasta tener el tabulador de servicio exprés.
export function checkDue(day: string, time: string, now: Date, timezone: string | null): string {
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || !/^\d\d:\d\d$/.test(time)) {
    throw new DraftError('Indica la fecha y la hora de entrega.', 'due');
  }
  const local = `${day}T${time}`;
  const here = zonedParts(now, timezone);
  const current = `${here.day}T${String(Math.floor(here.minutes / 60)).padStart(2, '0')}:${String(here.minutes % 60).padStart(2, '0')}`;
  if (local < current) throw new DraftError('La fecha de entrega ya pasó.', 'due');
  const weekday = weekdayOf(day);
  const minutes = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const end = weekday === 6 ? 15 * 60 : 19 * 60;
  if (weekday === 0 || minutes < 9 * 60 || minutes > end) {
    throw new DraftError('La entrega queda fuera del horario del taller. Elige otro día u hora.', 'due');
  }
  return local;
}

// Solo celulares de México (+52): la PC guarda 10 dígitos y rechaza otros países.
export function cleanPhone(value: string): string {
  let phone = value.replace(/[\s()+.-]/g, '');
  if (phone.length === 12 && phone.startsWith('52')) phone = phone.slice(2);
  if (!/^\d{10}$/.test(phone)) throw new DraftError('El celular debe tener 10 dígitos.', 'phone');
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
  if (!name || name.length > 120) throw new DraftError('Escribe el nombre de la clienta (hasta 120 letras).', 'client');
  const phone = draft.clientId === null ? cleanPhone(draft.clientPhone.trim()) : draft.clientPhone.trim();

  const services = (message: string) => new DraftError(message, 'services');
  if (draft.lines.length < 1 || draft.lines.length > 50) throw services('Agrega entre 1 y 50 servicios.');
  const items = parsedLines(draft).map((line, index) => {
    if (!line.description || line.description.length > 160) {
      throw services('Escribe la descripción de cada servicio (hasta 160 letras).');
    }
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 100) {
      throw services('La cantidad de cada servicio debe ser de 1 a 100.');
    }
    if (line.unit === null) throw services('Revisa el precio de los servicios: usa pesos con hasta dos decimales.');
    if (line.notes.length > 500) throw services('El detalle de cada servicio admite hasta 500 letras.');
    const standard = changedPrice(draft.lines[index], ctx.catalog);
    const reason = draft.lines[index].reason?.trim() ?? '';
    if (standard !== null && (!reason || reason.length > 300)) {
      throw services(`El precio de ${line.description} en la PC es ${money(standard)}. Escribe el motivo del cambio.`);
    }
    return {
      description: line.description, quantity: line.quantity, unit_minor: line.unit,
      catalog_id: activeService(line.description, ctx.catalog)?.id ?? null, notes: line.notes,
      ...(standard === null ? {} : { price_reason: reason }),
    };
  });
  const total = items.reduce((sum, item) => sum + item.quantity * item.unit_minor, 0);
  if (items.reduce((sum, item) => sum + item.quantity, 0) > 200) {
    throw services('El pedido permite hasta 200 unidades de servicio.');
  }
  if (total < 1 || total > MAX_MONEY) throw services('El total del pedido no es válido.');

  let paid = 0;
  if (draft.kind === 'complete') paid = total;
  if (draft.kind === 'advance') {
    const advance = cents(draft.advance);
    if (advance === null || advance < 1 || advance >= total) {
      throw new DraftError('El anticipo debe ser mayor a cero y menor al total. Si paga todo, elige Pago completo.', 'payment');
    }
    paid = advance;
  }

  const dueLocal = checkDue(draft.dueDay, draft.dueTime, ctx.now, ctx.timezone);

  const count = /^\d+$/.test(draft.garmentCount.trim()) ? Number(draft.garmentCount) : NaN;
  if (!Number.isInteger(count) || count < 1 || count > 100) throw new DraftError('El número de prendas debe ser de 1 a 100.', 'garments');
  const garments = Array.from({ length: count }, (_, index) => `Prenda ${index + 1}`);

  const notes = draft.notes.trim();
  if (notes.length > 1000) throw new DraftError('Las observaciones admiten hasta 1,000 letras.', 'notes');

  // Las medidas se pueden anotar en las observaciones del taller. La ubicación se asigna
  // después, desde el detalle del pedido.
  return {
    client: { id: draft.clientId, name, phone, confirm_new: draft.confirmNew },
    items,
    garments,
    due_local: dueLocal,
    notes,
    schedule_reason: '',
    location_id: null,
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
