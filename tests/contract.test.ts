/**
 * @jest-environment node
 */
// Prueba de contrato contra el servidor REAL de office-8-bit (modo demo y base temporal).
// Se salta sola si no hay servidor: define NC_CONTRACT_URL=http://127.0.0.1:8080 para correrla.
// Usa solo datos ficticios. Nunca apuntar a la PC con datos reales.
import { createClient } from '../src/api/client';
import type { NcClient } from '../src/api/client';
import { ApiError } from '../src/api/errors';
import { dayInZone, pesos } from '../src/format';
import { buildPayload, emptyDraft } from '../src/orders/draft';
import { savePendingDelivery } from '../src/sync/deliveries';
import { queueReport, syncAll } from '../src/sync/engine';
import { savePending } from '../src/sync/payments';
import { createTestDb } from './helpers/testDb';

const URL_BASE = process.env.NC_CONTRACT_URL;
// Cada corrida usa sus propios nombres, celulares y claves: así se puede repetir sin reiniciar
// el servidor (el modo demo conserva lo de corridas anteriores).
const RUN = Array.from({ length: 6 }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)]).join('');
const PHONE = String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
const key = (name: string) => `nc-contrato-${RUN}-${name}`;
const maybe = URL_BASE ? describe : describe.skip;

// Node no guarda cookies: este envoltorio hace lo que hace el celular.
function cookieFetch(): typeof fetch {
  const jar = new Map<string, string>();
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    if (jar.size) headers.set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    const response = await fetch(input, { ...init, headers });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const [name, ...rest] = pair.split('=');
      const value = rest.join('=');
      if (value === '') jar.delete(name);
      else jar.set(name, value);
    }
    return response;
  }) as typeof fetch;
}

async function post(path: string, body: unknown, fetchImpl: typeof fetch) {
  return fetchImpl(`${URL_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: URL_BASE as string },
    body: JSON.stringify(body),
  });
}

maybe('contrato con el servidor real', () => {
  describe('modo demo (usuario nancy, pedidos ficticios)', () => {
    let client: NcClient;
    let jar: typeof fetch;
    beforeAll(async () => {
      jar = cookieFetch();
      const started = await post('/api/operativo-demo/start', {}, jar);
      expect(started.status).toBe(200);
      client = createClient({ baseUrl: URL_BASE as string, fetchImpl: jar, apiPath: '/api/operativo-demo/' });
    });

    it('me trae usuario, permisos y el día del taller', async () => {
      const session = await client.me();
      expect(session.user.role).toBe('nancy');
      expect(session.user.roleLabel).toBe('Dirección operativa');
      expect(Object.keys(session.user.permissions)).toEqual(expect.arrayContaining(['orders.read', 'agenda.read']));
      expect(session.csrf).toMatch(/.{16,}/);
      expect(session.day).toMatch(/^\d{4}-\d\d-\d\d$/);
      expect(session.timezone).toBe('America/Monterrey');
    });

    it('home trae los contadores', async () => {
      const home = await client.home();
      for (const key of ['pending', 'today', 'tomorrow', 'overdue', 'ready', 'late'] as const) {
        expect(typeof home.metrics[key]).toBe('number');
      }
      expect(home.metrics.pending).toBeGreaterThanOrEqual(2);
      expect(home.day).toMatch(/^\d{4}-\d\d-\d\d$/);
    });

    it('orders lista y filtra', async () => {
      const list = await client.orders();
      expect(list.orders.length).toBeGreaterThanOrEqual(2);
      expect(typeof list.more).toBe('boolean');
      const first = list.orders[0];
      expect(first.folio).toMatch(/^NC-\d{6}$/);
      expect(typeof first.name).toBe('string');
      expect(typeof first.due_local).toBe('string');
      expect(typeof first.late).toBe('boolean');
      expect(['received', 'sewing', 'ready', 'delivered']).toContain(first.production_stage);

      const found = await client.orders({ q: 'práctica A' });
      expect(new Set(found.orders.map((o) => o.name))).toEqual(new Set(['Clienta de práctica A']));
      const none = await client.orders({ q: 'no-existe-xyz' });
      expect(none.orders).toEqual([]);
      const received = await client.orders({ state: 'received' });
      expect(received.orders.length).toBeGreaterThanOrEqual(2);
    });

    it('order trae el detalle completo', async () => {
      const list = await client.orders();
      const detail = await client.order(list.orders[0].id);
      expect(detail.folio).toBe(list.orders[0].folio);
      expect(detail.garments.length).toBeGreaterThan(0);
      expect(detail.garments[0]).toEqual(expect.objectContaining({ label: expect.any(String) }));
      expect(detail.units.length).toBeGreaterThan(0);
      expect(typeof detail.total_minor).toBe('number');
      expect(typeof detail.paid_minor).toBe('number');
      expect(detail.balance_minor).toBe((detail.total_minor as number) - (detail.paid_minor as number));
      expect(typeof detail.phone).toBe('string');
      expect(Array.isArray(detail.movements)).toBe(true);
    });

    // Próximo día hábil (lunes a viernes) a las 12:00, para respetar el horario del taller.
    const nextWorkday = (day: string): string => {
      const date = new Date(`${day}T12:00:00Z`);
      do date.setUTCDate(date.getUTCDate() + 1);
      while ([0, 6].includes(date.getUTCDay()));
      return `${date.toISOString().slice(0, 10)}T12:00`;
    };
    const newOrder = (due: string, key: string, over: Record<string, unknown> = {}) => ({
      client: { id: null, name: `Clienta Contrato ${RUN}`, phone: `8199${PHONE}`, confirm_new: false },
      items: [{ description: 'Ajuste de contrato', quantity: 1, unit_minor: 45000, catalog_id: null }],
      garments: ['Vestido de contrato'],
      due_local: due,
      notes: 'Observación ficticia del taller',
      schedule_reason: '',
      location_id: null,
      payment: { kind: 'advance', method: 'cash', amount_minor: 20000 },
      request_key: key,
      ...over,
    });

    it('config trae ubicaciones y catálogo', async () => {
      const config = await client.config();
      expect(config.locations.map((l) => l.code)).toEqual(expect.arrayContaining(['DEMO-01', 'DEMO-02']));
      expect(Array.isArray(config.catalog)).toBe(true);
      expect(Array.isArray(config.workers)).toBe(true);
    });

    it('clients/search encuentra clientas por nombre y exige 2 letras', async () => {
      const hits = await client.searchClients('práctica');
      expect([...new Set(hits.map((c) => c.name))].sort()).toEqual(['Clienta de práctica A', 'Clienta de práctica B']);
      expect(hits[0]).toEqual(expect.objectContaining({ id: expect.any(Number), phone: expect.stringMatching(/^\d{10}$/) }));
      expect(await client.searchClients('p')).toEqual([]);
    });

    it('createOrder crea el pedido y reenviar la misma clave no lo duplica', async () => {
      const { day } = await client.home();
      const payload = newOrder(nextWorkday(day), key('pedido-0001')) as never;
      const first = await client.createOrder(payload);
      expect(first.folio).toMatch(/^NC-\d{6}$/);
      expect(first.state).toBe('pending');
      expect(first.total_minor).toBe(45000);
      expect(first.paid_minor).toBe(20000);
      expect(first.balance_minor).toBe(25000);
      expect(first.garments.map((g) => g.label)).toEqual(['Vestido de contrato']);
      expect(first.notes).toBe('Observación ficticia del taller');

      const again = await client.createOrder(payload); // el reintento de la cola
      expect(again.id).toBe(first.id);
      const named = await client.orders({ q: `Clienta Contrato ${RUN}` });
      expect(named.orders).toHaveLength(1);
    });

    it('precio distinto al del catálogo: la PC pide el motivo y con él lo acepta', async () => {
      const { day, timezone } = await client.home();
      const service = (await client.config()).catalog.find((c) => c.active && c.unit_minor != null)!;
      expect(service.unit_minor).toBeGreaterThan(100);
      const draft = {
        ...emptyDraft(day), clientName: `Clienta Precio ${RUN}`, clientPhone: `8193${PHONE}`, kind: 'pending' as const,
        dueDay: nextWorkday(day).slice(0, 10), dueTime: '12:00',
        lines: [{ description: service.name, quantity: '1', price: pesos(service.unit_minor! - 100), notes: '', reason: 'Clienta frecuente' }],
      };
      const context = { catalog: [service], now: new Date(), timezone, requestKey: key('pedido-0020') };
      const { price_reason: reason, ...bare } = buildPayload(draft, context).items[0];
      expect(reason).toBe('Clienta frecuente');
      const refusal = await client.createOrder({ ...buildPayload(draft, context), items: [bare] }).catch((e) => e);
      expect(refusal).toMatchObject({ kind: 'invalid', message: expect.stringContaining('motivo del precio') });
      expect((await client.createOrder(buildPayload(draft, context))).total_minor).toBe(service.unit_minor! - 100);
    });

    it('la misma clave con otro contenido da conflict', async () => {
      const { day } = await client.home();
      const due = nextWorkday(day);
      const twoKey = key('pedido-0002');
      await client.createOrder(newOrder(due, twoKey, { client: { id: null, name: `Clienta Dos ${RUN}`, phone: `8198${PHONE}`, confirm_new: false, measurements: '' } }) as never);
      const error = await client
        .createOrder(newOrder(due, twoKey, { client: { id: null, name: `Clienta Dos ${RUN}`, phone: `8198${PHONE}`, confirm_new: false, measurements: '' }, notes: 'cambió' }) as never)
        .catch((e) => e);
      expect(error.kind).toBe('conflict');
    });

    it('una clienta repetida sin confirmar da conflict y con confirm_new se crea', async () => {
      const { day } = await client.home();
      const due = nextWorkday(day);
      const dup = { id: null, name: 'Clienta de práctica A', phone: `8197${PHONE}`, confirm_new: false, measurements: '' };
      const error = await client.createOrder(newOrder(due, key('pedido-0003'), { client: dup }) as never).catch((e) => e);
      expect(error.kind).toBe('conflict');
      expect(error.message).toMatch(/Ya hay un cliente/);
      const created = await client.createOrder(newOrder(due, key('pedido-0004'), { client: { ...dup, confirm_new: true } }) as never);
      expect(created.folio).toMatch(/^NC-/);
    });

    it('datos inválidos dan invalid y fuera de horario da 422 (server)', async () => {
      const { day } = await client.home();
      const bad = await client.createOrder(newOrder(nextWorkday(day), key('pedido-0005'), { client: { id: null, name: 'X', phone: '123', confirm_new: false, measurements: '' } }) as never).catch((e) => e);
      expect(bad.kind).toBe('invalid');
      const late = await client.createOrder(newOrder(`${nextWorkday(day).slice(0, 10)}T22:00`, key('pedido-0006')) as never).catch((e) => e);
      expect(late.status).toBe(422);
    });

    it('cobro: folio de $600, abono de $300 por transferencia y reintento sin duplicar', async () => {
      const { day } = await client.home();
      const created = await client.createOrder(
        newOrder(nextWorkday(day), key('pedido-0007'), {
          client: { id: null, name: `Clienta Cobro ${RUN}`, phone: `8196${PHONE}`, confirm_new: false, measurements: '' },
          items: [{ description: 'Ajuste de cobro', quantity: 1, unit_minor: 60000, catalog_id: null }],
          payment: { kind: 'pending', method: 'cash', amount_minor: 0 },
        }) as never,
      );
      expect(created.balance_minor).toBe(60000);
      const payload = { kind: 'partial' as const, method: 'transfer' as const, amount_minor: 30000, reference: '', version: created.version, request_key: key('cobro-0001') };
      const paid = await client.addPayment(created.id, payload);
      const again = await client.addPayment(created.id, payload); // reintento tras perder la respuesta
      for (const order of [paid, again]) {
        expect(order.paid_minor).toBe(30000);
        expect(order.balance_minor).toBe(30000);
        expect(order.payments).toHaveLength(1);
        expect(order.payments?.[0]).toEqual(expect.objectContaining({ amount_minor: 30000, method: 'transfer', kind: 'partial' }));
      }
      // Misma clave con otro importe: conflicto. Versión vieja con otra clave: conflicto.
      expect((await client.addPayment(created.id, { ...payload, amount_minor: 100 }).catch((e) => e)).kind).toBe('conflict');
      expect((await client.addPayment(created.id, { ...payload, request_key: key('cobro-0002') }).catch((e) => e)).kind).toBe('conflict');
      // Liquidación: el saldo exacto con la versión vigente deja el pedido en cero.
      const settled = await client.addPayment(created.id, { kind: 'settlement', method: 'cash', amount_minor: 30000, reference: '', version: again.version, request_key: key('cobro-0003') });
      expect(settled.balance_minor).toBe(0);
      expect(settled.payments?.map((p) => p.kind)).toEqual(['partial', 'settlement']);
    });

    it('cobro guardado sin respuesta: al reabrir la app sin conexión y reintentar, la PC lo reconoce', async () => {
      const { day } = await client.home();
      const created = await client.createOrder(
        newOrder(nextWorkday(day), key('pedido-0009'), {
          client: { id: null, name: `Clienta Reabrir ${RUN}`, phone: `8194${PHONE}`, confirm_new: false },
          payment: { kind: 'pending', method: 'cash', amount_minor: 0 },
        }) as never,
      );
      const payload = { kind: 'partial' as const, method: 'cash' as const, amount_minor: 10000, reference: '', version: created.version, request_key: key('cobro-0009') };
      await client.addPayment(created.id, payload); // la respuesta nunca llegó al celular
      // Cliente nuevo con la misma sesión (cookie), como al abrir la app sin conexión: todavía no llama a `me`.
      const reopened = createClient({ baseUrl: URL_BASE as string, fetchImpl: jar, apiPath: '/api/operativo-demo/' });
      const again = await reopened.addPayment(created.id, payload);
      expect(again.payments).toHaveLength(1);
      expect(again.paid_minor).toBe(10000);
    });

    it('detalle del servicio, asignación con versión, saldo y ticket', async () => {
      const { day } = await client.home();
      const created = await client.createOrder(
        newOrder(nextWorkday(day), key('pedido-0008'), {
          client: { id: null, name: `Clienta Ubicar ${RUN}`, phone: `8195${PHONE}`, confirm_new: false },
          items: [{ description: 'Bastilla de contrato', quantity: 1, unit_minor: 30000, catalog_id: null, notes: 'Acabado a mano' }],
        }) as never,
      );
      expect(created.units.map((u) => u.notes)).toEqual(['Acabado a mano']);
      const listed = await client.orders({ state: 'pending', q: `Clienta Ubicar ${RUN}` });
      expect(listed.orders[0].locations).toBeNull(); // lo que usa "Por asignar"

      const spot = (await client.config()).locations[0];
      const moved = await client.moveGarments(created.id, spot.id, created.version);
      expect(moved.garments.every((g) => g.location_id === spot.id)).toBe(true);
      expect((await client.moveGarments(created.id, spot.id, created.version).catch((e) => e)).kind).toBe('conflict'); // versión vieja

      const owing = (await client.balances()).clients.flatMap((c) => c.orders).find((o) => o.id === created.id);
      expect((await client.orders({ state: 'pending', q: `Clienta Ubicar ${RUN}` })).orders[0].version).toBe(moved.version); // decide si se baja el detalle
      expect(owing).toEqual({ id: created.id, folio: created.folio, balance_minor: 10000 });

      const week = await client.salesWeek(dayInZone(new Date(created.created_at), 'America/Monterrey'));
      expect(week.new_orders).toBeGreaterThan(0);
      expect(week.contracted_minor).toBe(week.days.reduce((sum, d) => sum + d.contracted_minor, 0));
      expect(week.goal_minor).not.toBeUndefined(); // null si la PC no tiene meta del mes
      expect(week.days[0]).toMatchObject({ day: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), new_orders: expect.any(Number) });

      // Ticket con QR: pedirlo otra vez sin cambios devuelve el mismo código.
      const ticket = await client.issueTicket(created.id);
      expect(ticket).toMatchObject({ order_id: created.id, folio: created.folio, kind: 'order', balance_minor: 10000, garments: 1 });
      expect(ticket.token.length).toBeGreaterThan(20);
      expect(ticket.items).toEqual([{ description: 'Bastilla de contrato', quantity: 1, unit_minor: 30000, notes: 'Acabado a mano' }]);
      expect((await client.issueTicket(created.id)).token).toBe(ticket.token);
    });

    it('avance completo: terminar, revisar, marcar listo, liquidar y entregar', async () => {
      const { day } = await client.home();
      let order = await client.createOrder(
        newOrder(nextWorkday(day), key('pedido-0030'), {
          client: { id: null, name: `Clienta Entrega ${RUN}`, phone: `8186${PHONE}`, confirm_new: false },
          items: [{ description: 'Bastilla de contrato', quantity: 2, unit_minor: 30000, catalog_id: null }],
          payment: { kind: 'pending', method: 'cash', amount_minor: 0 },
        }) as never,
      );
      const id = order.id;
      const refused = (call: Promise<unknown>) => call.then(() => null, (e: ApiError) => e.status);

      expect(await refused(client.approveReview(id, order.version))).toBe(409); // faltan servicios
      const stale = order.version;
      for (const unit of order.units) order = await client.changeUnit(id, unit.id, 'complete', order.version);
      expect(order.state).toBe('work');
      // Repetir algo que ya se guardó no lo cuenta dos veces; reabrir con una versión vieja se rechaza.
      expect((await client.changeUnit(id, order.units[0].id, 'complete', stale)).version).toBe(order.version);
      expect(await refused(client.changeUnit(id, order.units[0].id, 'reopen', stale))).toBe(409);

      order = await client.approveReview(id, order.version);
      expect(order.state).toBe('review');
      expect(await refused(client.markReady(id, null, order.version))).toBe(422); // sin ubicación
      const spot = (await client.config()).locations[0];
      order = await client.markReady(id, spot.id, order.version);
      expect(order.state).toBe('ready');
      expect(order.garments.every((g) => g.location_id === spot.id)).toBe(true);

      expect(await refused(client.deliver(id, order.version))).toBe(422); // con saldo pide motivo
      // Liquidado y entregado sin conexión: la entrega sigue la versión que deja el cobro.
      const db = await createTestDb();
      const userId = (await client.me()).user.id;
      await savePendingDelivery(db, { userId, orderId: id, folio: order.folio, name: order.name, version: order.version, reason: '' });
      await savePending(db, { userId, orderId: id, folio: order.folio, payload: {
        kind: 'settlement', method: 'cash', amount_minor: order.balance_minor as number, reference: '', version: order.version, request_key: key('cobro-0030'),
      } });
      expect(await syncAll({ db, api: client, userId, pull: false })).toMatchObject({ payments: 1, deliveries: 1, stoppedBy: null });
      expect(await queueReport(db, userId)).toEqual({ pending: 0, review: 0 });
      order = await client.order(id);
      expect(order).toMatchObject({ state: 'delivered', balance_minor: 0 });
      const again = await client.deliver(id, order.version - 1); // la respuesta se perdió y se repite
      expect(again.version).toBe(order.version);
      expect(again.movements?.filter((m) => m.event === 'deliver')).toHaveLength(1);
    });

    it('reabrir un servicio regresa a costura y la excepción entrega con motivo', async () => {
      const { day } = await client.home();
      let order = await client.createOrder(
        newOrder(nextWorkday(day), key('pedido-0021'), {
          client: { id: null, name: `Clienta Excepcion ${RUN}`, phone: `8187${PHONE}`, confirm_new: false },
          items: [{ description: 'Bastilla de contrato', quantity: 1, unit_minor: 30000, catalog_id: null }],
          payment: { kind: 'pending', method: 'cash', amount_minor: 0 },
        }) as never,
      );
      order = await client.changeUnit(order.id, order.units[0].id, 'complete', order.version);
      order = await client.approveReview(order.id, order.version);
      order = await client.changeUnit(order.id, order.units[0].id, 'reopen', order.version);
      expect(order.state).toBe('work');
      order = await client.deliver(order.id, order.version, 'Motivo de prueba');
      expect(order.state).toBe('delivered');
    });

    it('gasto del taller: reenviar la misma clave no lo duplica y otra cantidad da conflict', async () => {
      const { day } = await client.me();
      const payload = { category: 'materials', method: 'transfer' as const, concept: 'Hilos de prueba', date: day as string, amount_minor: 2000, request_key: key('gasto-0001') };
      const first = await client.addExpense(payload);
      expect(first.id).toBeGreaterThan(0);
      expect(await client.addExpense(payload)).toEqual(first);
      expect((await client.addExpense({ ...payload, amount_minor: 2100 }).catch((e) => e)).kind).toBe('conflict');
    });

    it('corte de caja ciego: la colaboradora no ve lo esperado y no puede enviar dos veces', async () => {
      const { day } = await client.me();
      const before = await client.cash(day as string);
      expect(['new', 'mismatch', 'review', 'locked', 'approved']).toContain(before.status);
      expect(before.expected_minor).toBeUndefined();
      if (before.status === 'new' || before.status === 'mismatch') {
        const after = await client.closeCash({ day: day as string, counted_minor: 0, expenses: [{ concept: 'Hilos de prueba', amount_minor: 2000 }], notes: '' });
        expect(['review', 'mismatch', 'locked']).toContain(after.status);
        expect(after.expected_minor).toBeUndefined();
        expect(after.expenses).toEqual([{ concept: 'Hilos de prueba', amount_minor: 2000 }]);
      }
      const now = await client.cash(day as string);
      if (now.status === 'review' || now.status === 'locked' || now.status === 'approved') {
        const error = await client.closeCash({ day: day as string, counted_minor: 0, expenses: [], notes: '' }).catch((e) => e);
        expect(error.kind).toBe('conflict');
      }
    });

    it('un folio inexistente da not_found', async () => {
      const error = await client.order(999999).catch((e) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect(error.kind).toBe('not_found');
    });

    it('ready y agenda responden con su forma', async () => {
      const ready = await client.ready();
      expect(Array.isArray(ready)).toBe(true);
      const { day } = await client.home();
      const plus = new Date(`${day}T12:00:00Z`);
      plus.setUTCDate(plus.getUTCDate() + 7);
      const agenda = await client.agenda(day, plus.toISOString().slice(0, 10));
      expect(agenda.length).toBeGreaterThanOrEqual(2);
      expect(agenda[0].due_local >= day).toBe(true);
      const error = await client.agenda(day, day).catch((e) => e);
      expect(error.kind).toBe('invalid'); // el rango debe ser de 1 a 31 días
    });
  });

  describe('inicio de sesión real (cuenta de prueba en base temporal)', () => {
    const credentials = { username: 'admin-prueba', password: 'contraseña-ficticia-123' };

    beforeAll(async () => {
      // La primera cuenta se crea en la PC, nunca en la APK; aquí solo se prepara la prueba.
      // Con HTTPS la PC rechaza crearla por la red (403): debe existir ya, creada por HTTP local.
      const response = await post('/api/operativo/setup', { ...credentials, name: 'Admin de prueba' }, cookieFetch());
      expect([200, 409, 403]).toContain(response.status);
    });

    it('login, me, permisos de admin y logout', async () => {
      const client = createClient({ baseUrl: URL_BASE as string, fetchImpl: cookieFetch() });
      const session = await client.login(credentials.username, credentials.password);
      expect(session.user.role).toBe('admin');
      expect(session.user.permissions['office.admin']).toBeDefined();
      expect(session.csrf).toMatch(/.{16,}/);

      const again = await client.me();
      expect(again.user.id).toBe(session.user.id);
      expect(again.csrf).toBe(session.csrf);

      await client.logout();
      const error = await client.me().then(() => null, (e) => e);
      // Tras cerrar sesión, me responde sin usuario: el cliente lo reporta como error de servidor.
      expect(error).toBeInstanceOf(ApiError);
    });

    it('contraseña incorrecta da unauthorized', async () => {
      const client = createClient({ baseUrl: URL_BASE as string, fetchImpl: cookieFetch() });
      const error = await client.login(credentials.username, 'otra-contraseña-123').catch((e) => e);
      expect(error.kind).toBe('unauthorized');
    });

    it('una lectura sin sesión da unauthorized', async () => {
      const client = createClient({ baseUrl: URL_BASE as string, fetchImpl: cookieFetch() });
      const error = await client.home().catch((e) => e);
      expect(error.kind).toBe('unauthorized');
    });
  });
});
