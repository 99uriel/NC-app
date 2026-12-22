// Formatos en español para importes, fechas y etapas. Funciones puras, sin Intl,
// para que se vean igual en cualquier celular y se puedan probar.
import type { OrderState, OrderSummary } from '../api/types';

const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTHS_LONG = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];
const WEEKDAYS_LONG = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const WEEKDAYS_INITIAL = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

// 45000 -> "$450.00"; 123456789 -> "$1,234,567.89". Solo enteros: nada de decimales flotantes.
export function money(minor: number): string {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(minor));
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const cents = String(abs % 100).padStart(2, '0');
  return `${sign}$${whole}.${cents}`;
}

// "2026-12-12T12:00" -> "12/12/2026 · 12:00"
export function localDue(value: string | null | undefined): string {
  if (!value) return '';
  return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)} · ${value.slice(11, 16)}`;
}

// "2026-12-12T12:00" -> "12 dic · 12:00"
export function dueCaption(value: string): string {
  const month = MONTHS_SHORT[Number(value.slice(5, 7)) - 1] ?? '';
  return `${value.slice(8, 10)} ${month} · ${value.slice(11, 16)}`;
}

function parseDay(day: string): Date {
  return new Date(`${day}T12:00:00Z`);
}

export function addDays(day: string, offset: number): string {
  const date = parseDay(day);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

// Lunes de la semana de `day`.
export function weekStart(day: string): string {
  const weekday = parseDay(day).getUTCDay(); // 0 = domingo
  return addDays(day, -((weekday + 6) % 7));
}

// "2026-12-09" -> "miércoles 9 de diciembre"
export function longDay(day: string): string {
  const date = parseDay(day);
  return `${WEEKDAYS_LONG[date.getUTCDay()]} ${date.getUTCDate()} de ${MONTHS_LONG[date.getUTCMonth()]}`;
}

// "2026-12-09" -> "diciembre 2026"
export function monthYear(day: string): string {
  const date = parseDay(day);
  return `${MONTHS_LONG[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

// Fecha de recepción (el servidor la guarda en UTC) mostrada como dd/mm/aaaa en la zona del taller.
// Si el celular no puede convertir la zona, muestra la fecha UTC.
export function receivedDay(createdAt: string, timezone: string | null): string {
  try {
    if (timezone && typeof Intl !== 'undefined') {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(createdAt));
      const [y, m, d] = parts.split('-');
      if (y && m && d) return `${d}/${m}/${y}`;
    }
  } catch {
    // cae al respaldo
  }
  return `${createdAt.slice(8, 10)}/${createdAt.slice(5, 7)}/${createdAt.slice(0, 4)}`;
}

const PRODUCTION_LABELS: Record<string, string> = {
  received: 'Recibido',
  sewing: 'En costura',
  ready: 'Listo',
  delivered: 'Entregado',
};

export const STATE_LABELS: Record<OrderState, string> = {
  pending: 'Recibido',
  work: 'En costura',
  ironing: 'Planchado',
  review: 'Revisión',
  ready: 'Listo',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
};

// Etapa que se muestra en listas: Recibido, En costura, Listo, Entregado o Cancelado.
export function stageLabel(order: Pick<OrderSummary, 'state' | 'production_stage'>): string {
  if (order.state === 'cancelled') return 'Cancelado';
  return PRODUCTION_LABELS[order.production_stage ?? ''] ?? STATE_LABELS[order.state] ?? order.state;
}

export function isDone(state: OrderState): boolean {
  return state === 'ready' || state === 'delivered';
}

// Fecha y hora de pared en la zona del taller. Sin conexión no hay servidor que las diga: se
// calculan con el reloj del celular. Si Intl no soporta la zona, se usa UTC-6, que es la hora de
// Monterrey todo el año (México ya no cambia de horario).
export function zonedParts(now: Date, timezone: string | null): { day: string; minutes: number } {
  try {
    if (timezone && typeof Intl !== 'undefined') {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(now);
      const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
      const day = `${get('year')}-${get('month')}-${get('day')}`;
      if (/^\d{4}-\d\d-\d\d$/.test(day)) return { day, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
    }
  } catch {
    // cae al respaldo
  }
  const shifted = new Date(now.getTime() - 6 * 3600 * 1000);
  return { day: shifted.toISOString().slice(0, 10), minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes() };
}

// Día de calendario ("2026-12-09") de `now` en la zona del taller.
export function dayInZone(now: Date, timezone: string | null): string {
  return zonedParts(now, timezone).day;
}

// 22550 -> "225.50"; 30000 -> "300". Para llenar un campo de importe en pesos.
export function pesos(minor: number): string {
  return minor % 100 === 0 ? String(minor / 100) : `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, '0')}`;
}

// "450", "450.5", "450,50", "1,200.25" -> centavos. Null si no es un importe válido (hasta 2 decimales).
// La coma separa miles solo si le siguen tres números; con uno o dos al final son centavos, como en la PC.
export function cents(value: string): number | null {
  const typed = value.trim();
  if (!/^(?:\d+(?:[.,]\d{1,2})?|\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?)$/.test(typed)) return null;
  const text = typed.replace(/,(\d{1,2})$/, '.$1').replace(/,/g, '');
  const [whole, decimal = ''] = text.split('.');
  const amount = Number(whole) * 100 + Number(decimal.padEnd(2, '0'));
  return Number.isSafeInteger(amount) ? amount : null;
}

// Hora de la última sincronización: "hoy 10:32" o "09/12 10:32", en la zona del taller.
export function syncCaption(iso: string | null, now: Date, timezone: string | null): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return 'nunca';
  const at = zonedParts(new Date(iso), timezone);
  const hm = `${String(Math.floor(at.minutes / 60)).padStart(2, '0')}:${String(at.minutes % 60).padStart(2, '0')}`;
  if (at.day === zonedParts(now, timezone).day) return `hoy ${hm}`;
  return `${at.day.slice(8, 10)}/${at.day.slice(5, 7)} ${hm}`;
}
