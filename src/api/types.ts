// Formato de las respuestas del servidor de la PC (office-8-bit, operativo_orders.py y
// operativo_reports.py). Importes en centavos MXN. Las fechas *_local son hora del taller
// sin zona ("2026-12-12T12:00"); las *_at son UTC.

export type Role = 'admin' | 'nancy' | 'planchado' | 'sin_acceso';

export type OrderState = 'pending' | 'work' | 'ironing' | 'review' | 'ready' | 'delivered' | 'cancelled';

export type ProductionStage = 'received' | 'sewing' | 'ready' | 'delivered';

export interface NcUser {
  id: number;
  username: string;
  name: string;
  role: Role;
  roleLabel: string;
  // Clave del permiso -> texto en español. Solo importan las claves.
  permissions: Record<string, string>;
  notices: boolean;
}

export interface HomeMetrics {
  pending: number;
  today: number;
  tomorrow: number;
  overdue: number;
  ready: number;
  late: number;
  unread?: number;
}

export interface HomeData {
  metrics: HomeMetrics;
  day: string;
  timezone: string;
}

export interface OrderSummary {
  id: number;
  folio: string;
  state: OrderState;
  production_stage: ProductionStage | null;
  late: boolean;
  due_local: string;
  due_at: string;
  created_at: string;
  name: string;
  summary: string | null;
  locations: string | null;
  version?: number;
}

export interface OrderList {
  orders: OrderSummary[];
  more: boolean;
  // Sello de la PC para pedir solo lo que cambie después (ya trae un margen de 2 minutos).
  next_since?: string;
}

// GET sales/balances: pedidos no cancelados con saldo, agrupados por clienta.
export interface Balances {
  balance_minor: number;
  clients: { id: number; name: string; balance_minor: number; orders: { id: number; folio: string; balance_minor: number }[] }[];
}

// GET sales/period?period=week. Solo trae los días con movimiento. `contracted` es lo vendido y
// `received`, lo cobrado (incluye efectivo: no mostrarlo a quien hace el corte a ciegas).
export interface SalesPeriod {
  from: string;
  to: string;
  new_orders: number;
  contracted_minor: number;
  received_minor: number;
  expense_minor: number;
  profit_minor: number;
  // Parte de la meta mensual (Finanzas) que toca a la semana; null sin meta, ausente en una PC anterior.
  goal_minor?: number | null;
  days: { day: string; new_orders: number; contracted_minor: number }[];
}

// Ticket que emite la PC (POST orders/{id}/tickets). `token` va dentro del QR.
export interface Ticket {
  token: string;
  order_id: number;
  version: number;
  kind: 'order' | 'payment';
  folio: string;
  name: string;
  phone: string | null;
  received_at: string;
  due_local: string;
  total_minor: number;
  paid_minor: number;
  balance_minor: number;
  garments: number;
  items: { description: string; quantity: number; unit_minor: number }[];
  payments: { amount_minor: number; method: 'cash' | 'transfer'; received_at: string }[];
}

export interface ReadyOrder {
  id: number;
  folio: string;
  name: string;
}

export interface Garment {
  id: number;
  label: string;
  location_id: number | null;
  delivered_at: string | null;
  location: string | null;
  code: string | null;
}

export interface ServiceUnit {
  id: number;
  garment_id: number | null;
  assigned_to: number | null;
  started_at: string | null;
  completed_at: string | null;
  description: string;
  notes: string;
  garment: string | null;
  worker: string | null;
  completed_name: string | null;
}

export interface Movement {
  garment: string;
  event: 'receive' | 'move' | 'deliver';
  occurred_at: string;
  reason: string;
  actor: string;
  previous: string | null;
  destination: string | null;
}

export interface OrderDetail extends OrderSummary {
  client_id: number;
  created_by: number;
  updated_at: string;
  version: number;
  notes: string;
  garments: Garment[];
  units: ServiceUnit[];
  // El servidor omite lo que el usuario no puede ver:
  phone?: string; // requiere clients.search
  measurements?: string; // requiere clients.search
  total_minor?: number; // requiere permisos de cobro o reportes
  paid_minor?: number;
  balance_minor?: number;
  movements?: Movement[]; // requiere orders.change o reports.read
  payments?: Payment[]; // requiere permisos de cobro o reportes
}

export interface Payment {
  id: number;
  amount_minor: number;
  method: PaymentMethod;
  kind: 'complete' | 'advance' | 'partial' | 'settlement';
  received_at: string;
  reference: string;
  reversed_at: string | null;
}

export interface OrderQuery {
  q?: string;
  state?: string;
  page?: number;
  // Solo pedidos que cambiaron después de este sello de la PC, en cualquier estado.
  since?: string;
}

export type LocationKind = 'pending' | 'ready' | 'other';

export interface NewLocation {
  code: string;
  label: string;
  kind: LocationKind;
}

export interface ConfigData {
  locations: { id: number; code: string; label: string; kind: LocationKind; active: number | boolean }[];
  // unit_minor: precio de la PC; null o ausente si el servicio no tiene tarifa.
  catalog: { id: number; name: string; active: number | boolean; unit_minor?: number | null }[];
  workers: { id: number; name: string; role: Role }[];
}

export interface ClientHit {
  id: number;
  name: string;
  phone: string;
}

export type PaymentKind = 'complete' | 'advance' | 'pending';
export type PaymentMethod = 'cash' | 'transfer';

// Cuerpo de POST /api/operativo/orders. Se guarda tal cual en la cola de envíos: el servidor
// reconoce un reintento por request_key y por el contenido exacto (hash del JSON).
export interface NewOrderPayload {
  client: { id: number | null; name: string; phone: string; confirm_new: boolean; measurements?: string };
  // notes: detalle del servicio que puede aparecer en el ticket de la PC, hasta 500 letras.
  // price_reason: obligatorio en la PC si el precio no es el del catálogo.
  items: { description: string; quantity: number; unit_minor: number; catalog_id: number | null; notes?: string; price_reason?: string }[];
  garments: string[];
  due_local: string;
  notes: string;
  schedule_reason: string;
  location_id: number | null;
  payment: { kind: PaymentKind; method: PaymentMethod; amount_minor: number };
  request_key: string;
}

export type ExpenseMethod = 'transfer' | 'card' | 'external_cash';

// Cuerpo de POST /api/operativo/sales/expenses (gasto del taller). Lleva request_key: reenviarlo
// igual no lo duplica.
export interface ExpensePayload {
  category: string;
  // Las capturas de versiones anteriores siguen en la cola sin estos campos.
  method?: ExpenseMethod;
  concept?: string;
  date: string; // día del gasto, "2026-12-10"
  amount_minor: number;
  request_key: string;
}

// Cuerpo de POST /api/operativo/orders/:id/payment. version es la del pedido al capturar: si
// cambió, la PC responde 409. Reenviar el mismo cuerpo (misma request_key) no duplica el cobro.
export interface PaymentPayload {
  kind: 'partial' | 'settlement';
  method: PaymentMethod;
  amount_minor: number;
  reference: string;
  version: number;
  request_key: string;
}

// Corte de caja ciego (operativo_cash.py). La colaboradora no ve lo esperado; solo admin.
export type CashStatus = 'new' | 'review' | 'mismatch' | 'locked' | 'approved';

export interface CashExpense {
  concept: string;
  amount_minor: number;
}

export interface CashAttempt {
  id: number;
  actor: string;
  counted_minor: number;
  expected_minor: number;
  difference_minor: number;
  expenses: CashExpense[];
  notes: string;
  status: 'review' | 'mismatch';
  sent_at: string;
}

export interface CashState {
  day: string;
  status: CashStatus;
  counted_minor?: number;
  expenses?: CashExpense[];
  notes?: string;
  // Solo admin:
  opening_minor?: number;
  withdrawals_minor?: number;
  cash_minor?: number;
  transfer_minor?: number;
  expected_minor?: number;
  history?: CashAttempt[];
}

export interface CashClosePayload {
  day: string;
  counted_minor: number;
  expenses: CashExpense[];
  notes: string;
}

export interface CashApprovePayload {
  day: string;
  attempt_id: number;
  expected_minor: number;
  reason: string;
}
