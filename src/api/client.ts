import { ApiError, kindFromStatus } from './errors';
import type {
  Balances,
  ClientHit,
  ConfigData,
  NewLocation,
  HomeData,
  NewOrderPayload,
  PaymentPayload,
  CashApprovePayload,
  CashClosePayload,
  CashState,
  ExpensePayload,
  NcUser,
  OrderDetail,
  OrderList,
  OrderQuery,
  OrderSummary,
  ReadyOrder,
  SalesPeriod,
  Role,
  Ticket,
} from './types';

export type { NcUser, Role } from './types';

export interface SessionInfo {
  user: NcUser;
  csrf: string | null;
  // Día de hoy en la zona del taller, según el servidor.
  day: string | null;
  timezone: string | null;
}

export interface ClientOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  // Ruta de la API. El modo demo usa /api/operativo-demo/ (base temporal, nunca datos reales).
  apiPath?: string;
}

export const API_PATH = '/api/operativo/';
const CSRF_HEADER = 'X-NC-CSRF';

// Lo que el celular tiene sin subir y lo que la PC rechazó. Va en cada llamada para que la
// oficina muestre «N paquetes por subir». Solo números: nunca datos de los pedidos.
export interface QueueReport {
  pending: number;
  review: number;
}
const QUEUE_HEADERS = { pending: 'X-NC-Pendientes', review: 'X-NC-Revisar' } as const;

// Lee la respuesta de login y de me. Es el único lugar que conoce su forma.
export function parseSession(body: unknown): SessionInfo {
  const root = (body ?? {}) as Record<string, unknown>;
  const raw = (root.user ?? root) as Record<string, unknown>;
  if (typeof raw.id !== 'number' || typeof raw.username !== 'string') {
    throw new ApiError('server', null, 'La respuesta del servidor no trae el usuario.');
  }
  const csrf = typeof root.csrf === 'string' ? root.csrf : null;
  const permissions =
    raw.permissions && typeof raw.permissions === 'object' && !Array.isArray(raw.permissions)
      ? (raw.permissions as Record<string, string>)
      : {};
  return {
    user: {
      id: raw.id,
      username: raw.username,
      name: typeof raw.name === 'string' ? raw.name : raw.username,
      role: raw.role as Role,
      roleLabel: typeof raw.roleLabel === 'string' ? raw.roleLabel : String(raw.role ?? ''),
      permissions,
      notices: raw.notices === true,
    },
    csrf,
    day: typeof root.day === 'string' ? root.day : null,
    timezone: typeof root.timezone === 'string' ? root.timezone : null,
  };
}

// Arma ?a=1&b=2 sin URLSearchParams (en React Native no está completo).
export function queryString(params: Record<string, string | number | undefined>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue;
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

export function createClient({ baseUrl, fetchImpl = fetch, timeoutMs = 10000, apiPath = API_PATH }: ClientOptions) {
  let csrf: string | null = null;
  let queue: QueueReport | null = null;
  // Tras cerrar sesión, la cookie del celular puede ser ya de otra persona.
  let closed = false;

  async function me(deadline?: number): Promise<SessionInfo> {
    const body = await request('GET', 'me', undefined, deadline);
    // Sin sesión, el servidor responde 200 sin usuario: para la app es "inicia sesión".
    const root = (body ?? {}) as Record<string, unknown>;
    if (!root.user) throw new ApiError('unauthorized', 401, 'Inicia sesión para continuar.');
    const session = parseSession(body);
    csrf = session.csrf ?? csrf;
    return session;
  }

  // La app puede abrir sin conexión y escribir antes de la primera sincronización. Sin token, la PC
  // responde 403 y un cobro ya guardado en ella se marcaría como rechazado: primero se pide el token.
  async function post(path: string, body: unknown): Promise<unknown> {
    if (!csrf && !closed) await me();
    if (closed) throw new ApiError('unauthorized', 401, 'La sesión se cerró.');
    return request('POST', path, body);
  }

  async function request(method: 'GET' | 'POST', path: string, body?: unknown, deadline = timeoutMs): Promise<unknown> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      // El servidor rechaza con 403 un origen distinto al configurado.
      Origin: baseUrl,
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && csrf) headers[CSRF_HEADER] = csrf;
    if (queue) {
      headers[QUEUE_HEADERS.pending] = String(queue.pending);
      headers[QUEUE_HEADERS.review] = String(queue.review);
    }

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new ApiError('timeout', null, 'Tiempo de espera agotado.'));
      }, deadline);
    });
    let response: Response;
    let text: string;
    let errorStatus: number | null = null;
    try {
      [response, text] = await Promise.race([
        (async () => {
          const result = await fetchImpl(`${baseUrl}${apiPath}${path}`, {
            method,
            headers,
            credentials: 'include',
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: controller.signal,
          });
          if (!result.ok) errorStatus = result.status;
          return [result, await result.text()] as const;
        })(),
        timeout,
      ]);
    } catch (error) {
      // Una respuesta que ya rechazó la sesión conserva su estado aunque el cuerpo se interrumpa.
      if (errorStatus !== null) {
        throw new ApiError(kindFromStatus(errorStatus), errorStatus, `Error ${errorStatus}`);
      }
      if (controller.signal.aborted) {
        throw new ApiError('timeout', null, 'Tiempo de espera agotado.');
      }
      throw new ApiError('network', null, error instanceof Error ? error.message : 'Sin conexión.');
    } finally {
      clearTimeout(timer);
    }

    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }
    if (!response.ok) {
      const detail = (payload as { error?: unknown } | null)?.error;
      throw new ApiError(
        kindFromStatus(response.status),
        response.status,
        typeof detail === 'string' ? detail : `Error ${response.status}`,
      );
    }
    return payload;
  }

  return {
    // Actualiza el conteo que viaja en las siguientes llamadas.
    reportQueue(report: QueueReport | null): void {
      queue = report;
    },
    async login(username: string, password: string): Promise<SessionInfo> {
      csrf = null;
      const session = parseSession(await request('POST', 'login', { username, password }));
      csrf = session.csrf;
      return session;
    },
    me,
    async home(): Promise<HomeData> {
      return (await request('GET', 'home')) as HomeData;
    },
    async orders(query: OrderQuery = {}): Promise<OrderList> {
      return (await request('GET', `orders${queryString({ q: query.q, state: query.state, page: query.page, since: query.since })}`)) as OrderList;
    },
    async order(id: number): Promise<OrderDetail> {
      return (await request('GET', `orders/${id}`)) as OrderDetail;
    },
    async ready(): Promise<ReadyOrder[]> {
      const body = (await request('GET', 'ready')) as { orders: ReadyOrder[] };
      return body.orders;
    },
    // Entregas con fecha desde `from` (incluida) hasta `to` (no incluida), de 1 a 31 días.
    async agenda(from: string, to: string): Promise<OrderSummary[]> {
      return (await request('GET', `agenda${queryString({ from, to })}`)) as OrderSummary[];
    },
    async config(): Promise<ConfigData> {
      return (await request('GET', 'config')) as ConfigData;
    },
    // Da de alta un estante (requiere settings.manage). La PC rechaza códigos repetidos.
    async addLocation(location: NewLocation): Promise<ConfigData> {
      return (await post('locations', { ...location, active: true })) as ConfigData;
    },
    async searchClients(term: string): Promise<ClientHit[]> {
      return (await request('GET', `clients/search${queryString({ q: term })}`)) as ClientHit[];
    },
    // Crea el pedido. Reenviar el mismo cuerpo (mismo request_key) devuelve el pedido ya creado.
    async createOrder(payload: NewOrderPayload): Promise<OrderDetail> {
      return (await post('orders', payload)) as OrderDetail;
    },
    // Registra un cobro. Reenviar el mismo cuerpo devuelve el pedido sin duplicar el cobro.
    async addPayment(orderId: number, payload: PaymentPayload): Promise<OrderDetail> {
      return (await post(`orders/${orderId}/payment`, payload)) as OrderDetail;
    },
    // Pone todas las prendas sin entregar en una ubicación. Solo en línea: lleva la versión del pedido.
    async moveGarments(orderId: number, locationId: number, version: number): Promise<OrderDetail> {
      return (await post(`orders/${orderId}/move`, { location_id: locationId, version })) as OrderDetail;
    },
    // Avance del pedido. Solo en línea: la PC no les pone request_key y pide la versión actual.
    async changeUnit(orderId: number, unitId: number, action: 'complete' | 'reopen', version: number): Promise<OrderDetail> {
      return (await post(`orders/${orderId}/unit/${unitId}`, { action, version })) as OrderDetail;
    },
    async approveReview(orderId: number, version: number): Promise<OrderDetail> {
      return (await post(`orders/${orderId}/status`, { state: 'review', version })) as OrderDetail;
    },
    // locationId null: las prendas se quedan donde están (todas deben tener ubicación).
    async markReady(orderId: number, locationId: number | null, version: number): Promise<OrderDetail> {
      return (await post(`orders/${orderId}/status`, { state: 'ready', location_id: locationId, confirm_location: true, version })) as OrderDetail;
    },
    // Entrega el folio completo. Con motivo es una excepción (requiere deliveries.override).
    async deliver(orderId: number, version: number, reason = ''): Promise<OrderDetail> {
      return (await post(`orders/${orderId}/delivery`, { reason, version })) as OrderDetail;
    },
    // Saldos por cobrar de todos los pedidos (requiere sales.read).
    async balances(): Promise<Balances> {
      return (await request('GET', 'sales/balances')) as Balances;
    },
    // Ventas de la semana (lunes a domingo) que contiene ese día (requiere sales.read).
    async salesWeek(day: string): Promise<SalesPeriod> {
      return (await request('GET', `sales/period${queryString({ period: 'week', date: day })}`)) as SalesPeriod;
    },
    // Ticket con QR del pedido (requiere tickets.issue). Si nada cambió, la PC devuelve el mismo.
    async issueTicket(orderId: number): Promise<Ticket> {
      return (await post(`orders/${orderId}/tickets`, { kind: 'order' })) as Ticket;
    },
    // Registra un gasto del taller. Reenviar el mismo cuerpo devuelve el mismo gasto.
    async addExpense(payload: ExpensePayload): Promise<{ id: number }> {
      return (await post('sales/expenses', payload)) as { id: number };
    },
    async cash(day: string): Promise<CashState> {
      return (await request('GET', `cash${queryString({ date: day })}`)) as CashState;
    },
    // Sin request_key en la PC: solo en línea, nunca por la cola.
    async closeCash(payload: CashClosePayload): Promise<CashState> {
      return (await post('cash', payload)) as CashState;
    },
    async approveCash(payload: CashApprovePayload): Promise<CashState> {
      return (await post('cash/approve', payload)) as CashState;
    },
    async logout(): Promise<void> {
      try {
        await post('logout', {});
      } finally {
        csrf = null;
        closed = true;
      }
    },
  };
}

export type NcClient = ReturnType<typeof createClient>;
