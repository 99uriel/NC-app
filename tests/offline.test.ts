/**
 * @jest-environment node
 */
// Copia local, cola de envíos y sincronización con SQLite de verdad (node:sqlite) y una PC falsa.
import { ApiError } from '../src/api/errors';
import type { ConfigData, NewOrderPayload, OrderDetail, OrderState, OrderSummary } from '../src/api/types';
import { readCacheUser, readLastSync, saveLastSync } from '../src/db/meta';
import type { Db } from '../src/db/types';
import * as cache from '../src/sync/cache';
import { claimCache, queueReport, syncAll } from '../src/sync/engine';
import { withFallback } from '../src/sync/fallback';
import type { SyncApi } from '../src/sync/engine';
import * as outbox from '../src/sync/outbox';
import { createTestDb } from './helpers/testDb';

const NOW = new Date('2026-12-09T16:00:00Z'); // miércoles 10:00 en Monterrey
const CTX = { now: NOW, today: '2026-12-09' };
const USER = 1;

const summary = (id: number, over: Partial<OrderSummary> = {}): OrderSummary => ({
  id,
  folio: `NC-${String(id).padStart(6, '0')}`,
  state: 'pending',
  production_stage: 'received',
  late: false,
  due_local: '2026-12-11T12:00',
  due_at: '2026-12-11T18:00:00.000000+00:00',
  created_at: '2026-12-08T17:00:00.000000+00:00',
  name: `Clienta Ficticia ${id}`,
  summary: 'Ajuste de cintura',
  locations: 'DEMO-01',
  ...over,
});

const detail = (id: number, over: Partial<OrderDetail> = {}): OrderDetail => ({
  ...summary(id),
  client_id: 100 + id,
  created_by: 1,
  updated_at: '2026-12-08T17:00:00.000000+00:00',
  version: 1,
  notes: '',
  garments: [],
  units: [],
  phone: `810000000${id}`,
  measurements: 'Cintura: 70 cm',
  total_minor: 45000,
  paid_minor: 0,
  balance_minor: 45000,
  ...over,
});

async function seed(db: Db) {
  const rows: OrderSummary[] = [
    summary(1, { name: 'María López', state: 'pending' }),
    summary(2, { name: 'Ana García', state: 'work', production_stage: 'sewing', due_local: '2026-12-09T15:00', due_at: '2026-12-09T21:00:00.000000+00:00' }),
    summary(3, { name: 'Lupita Ríos', state: 'ready', production_stage: 'ready', due_local: '2026-12-10T10:00', due_at: '2026-12-10T16:00:00.000000+00:00' }),
    summary(4, { name: 'Carmen Soto', state: 'pending', due_local: '2026-12-07T12:00', due_at: '2026-12-07T18:00:00.000000+00:00' }), // atrasado
    summary(5, { name: 'Rosa Vega', state: 'delivered', production_stage: 'delivered', due_local: '2026-12-05T12:00', due_at: '2026-12-05T18:00:00.000000+00:00', created_at: '2026-12-01T17:00:00.000000+00:00' }),
    summary(6, { name: 'Eva Cruz', state: 'cancelled', production_stage: null, due_local: '2026-12-10T12:00', due_at: '2026-12-10T18:00:00.000000+00:00' }),
  ];
  await cache.saveSummaries(db, rows, NOW.toISOString());
}

describe('copia local: lectura sin conexión', () => {
  let db: Db;
  beforeEach(async () => {
    db = await createTestDb();
    await seed(db);
  });

  it('lista y ordena como el servidor: atrasados, luego por entrega, cerrados al final', async () => {
    const { orders, more } = await cache.listOrders(db, {}, CTX);
    // Entre los cerrados, el más reciente primero: el cancelado (6) se creó después que el entregado (5).
    expect(orders.map((o) => o.id)).toEqual([4, 2, 3, 1, 6, 5]);
    expect(more).toBe(false);
    expect(orders.find((o) => o.id === 4)?.late).toBe(true);
    expect(orders.find((o) => o.id === 1)?.late).toBe(false);
    expect(orders.find((o) => o.id === 2)?.production_stage).toBe('sewing');
  });

  it('filtra por etapa, entrega y atraso', async () => {
    const ids = async (state: string) => (await cache.listOrders(db, { state }, CTX)).orders.map((o) => o.id);
    expect(await ids('pending')).toEqual([4, 2, 1]);
    expect(await ids('received')).toEqual([4, 1]);
    expect(await ids('sewing')).toEqual([2]);
    expect(await ids('ready')).toEqual([3]);
    expect(await ids('delivered')).toEqual([5]);
    expect(await ids('late')).toEqual([4]); // el 2 vence hoy 15:00 locales (21:00Z): aún no
  });

  it('"late" respeta la hora exacta', async () => {
    // Pedido 2 vence a las 21:00Z: a las 22:00Z ya está atrasado.
    const later = { now: new Date('2026-12-09T22:00:00Z'), today: '2026-12-09' };
    const ids = (await cache.listOrders(db, { state: 'late' }, later)).orders.map((o) => o.id);
    expect(ids.sort()).toEqual([2, 4]);
    const early = (await cache.listOrders(db, { state: 'late' }, CTX)).orders.map((o) => o.id);
    expect(early).toEqual([4]);
  });

  it('compara vencimientos con zona horaria y la misma precisión de milisegundos que el detalle', async () => {
    await cache.saveSummaries(db, [
      summary(30, { due_at: '2026-12-09T10:00:00.000999-06:00' }),
      summary(31, { due_at: '2026-12-09T15:59:59.999999+00:00' }),
      summary(32, { due_at: '2026-12-09T10:00:00.1-06:00' }),
    ], NOW.toISOString());
    const page = await cache.listOrders(db, {}, CTX);
    expect(page.orders.slice(0, 4).map(({ id, late }) => [id, late])).toEqual([[4, true], [31, true], [30, false], [32, false]]);
    expect((await cache.listOrders(db, { state: 'late' }, CTX)).orders.map((o) => o.id)).toEqual([4, 31]);
    expect((await cache.homeFromCache(db, CTX, 'America/Monterrey')).metrics.late).toBe(2);
  });

  it('por asignar: sin hacer y sin ninguna prenda ubicada', async () => {
    await cache.saveSummaries(db, [summary(7, { name: 'Sin lugar', locations: null }), summary(8, { state: 'ready', locations: null })], NOW.toISOString());
    expect((await cache.listOrders(db, { state: 'unassigned' }, CTX)).orders.map((o) => o.id)).toEqual([7]);
  });

  it('pendientes de cobro sin conexión: detalles con saldo, sin cancelados', async () => {
    await cache.saveDetail(db, detail(1, { name: 'María López', balance_minor: 30000 }), NOW.toISOString());
    await cache.saveDetail(db, detail(2, { balance_minor: 0 }), NOW.toISOString());
    await cache.saveDetail(db, detail(6, { state: 'cancelled', balance_minor: 10000 }), NOW.toISOString());
    const owing = await cache.unpaidFromCache(db);
    expect(owing.balance_minor).toBe(30000);
    expect(owing.clients).toEqual([{ id: 101, name: 'María López', balance_minor: 30000, orders: [{ id: 1, folio: 'NC-000001', balance_minor: 30000 }] }]);
  });

  it('filtra entregas de hoy, mañana y atrasadas', async () => {
    const ids = async (state: string) => (await cache.listOrders(db, { state }, CTX)).orders.map((o) => o.id);
    expect(await ids('today')).toEqual([2]);
    expect(await ids('tomorrow')).toEqual([3]);
    expect(await ids('overdue')).toEqual([4]);
  });

  it('busca por nombre sin acentos, teléfono y folio', async () => {
    const ids = async (q: string) => (await cache.listOrders(db, { q }, CTX)).orders.map((o) => o.id);
    expect(await ids('maria')).toEqual([1]);
    expect(await ids('  LÓPEZ ')).toEqual([1]);
    expect(await ids('NC-000003')).toEqual([3]);
    expect(await ids('3')).toEqual([3]);
    expect(await ids('zzz')).toEqual([]);
    await cache.saveDetail(db, detail(1, { name: 'María López' }), NOW.toISOString());
    expect(await ids('8100000001')).toEqual([1]);
  });

  it('pagina de 50 en 50', async () => {
    const many = Array.from({ length: 60 }, (_, i) => summary(100 + i, { due_at: `2026-12-2${i % 10}T18:00:00.000000+00:00`, due_local: '2026-12-20T12:00' }));
    await cache.saveSummaries(db, many, NOW.toISOString());
    const first = await cache.listOrders(db, { state: 'received' }, CTX);
    expect(first.orders).toHaveLength(50);
    expect(first.more).toBe(true);
    const second = await cache.listOrders(db, { state: 'received', page: 2 }, CTX);
    expect(second.orders).toHaveLength(12); // 62 pendientes en total
    expect(second.more).toBe(false);
  });

  it('guarda 161 resúmenes en tres llamadas y lleva solo 51 filas a la primera página', async () => {
    await cache.saveDetail(db, detail(100, { phone: '8100000010' }), NOW.toISOString());
    const writes: (number | undefined)[] = [];
    const transaction = db.transaction;
    jest.spyOn(db, 'transaction').mockImplementation((work) => transaction((tx) => work({
      ...tx,
      run: (sql, params) => {
        writes.push(params?.length);
        return tx.run(sql, params);
      },
    })));
    const read = jest.spyOn(db, 'all');
    const many = Array.from({ length: 161 }, (_, i) => summary(100 + i));

    await cache.saveSummaries(db, many, NOW.toISOString());
    expect(writes).toEqual([880, 880, 11]);
    expect(await db.first('SELECT COUNT(*) AS total FROM cache_orders')).toEqual({ total: 167 });
    expect(await cache.orderFromCache(db, 100, CTX)).toMatchObject({ phone: '8100000010' });

    const first = await cache.listOrders(db, {}, CTX);
    expect(first).toMatchObject({ more: true });
    expect(first.orders).toHaveLength(50);
    expect(await read.mock.results[0].value).toHaveLength(51);
  });

  it('calcula Inicio, Listos y Agenda', async () => {
    const home = await cache.homeFromCache(db, CTX, 'America/Monterrey');
    expect(home.metrics).toEqual({ pending: 3, today: 1, tomorrow: 1, overdue: 1, ready: 1, late: 1 });
    expect(home.day).toBe('2026-12-09');
    expect(await cache.readyFromCache(db)).toEqual([{ id: 3, folio: 'NC-000003', name: 'Lupita Ríos' }]);
    const agenda = await cache.agendaFromCache(db, '2026-12-07', '2026-12-14', CTX);
    expect(agenda.map((o) => o.id)).toEqual([4, 2, 3, 1]); // sin cancelados ni fuera de rango
  });

  it('el detalle solo existe si se descargó, y recalcula "atrasado"', async () => {
    expect(await cache.orderFromCache(db, 1, CTX)).toBeNull();
    await cache.saveDetail(db, detail(4, { name: 'Carmen Soto', state: 'pending', due_at: '2026-12-07T18:00:00.000000+00:00', late: false }), NOW.toISOString());
    const stored = await cache.orderFromCache(db, 4, CTX);
    expect(stored?.late).toBe(true);
    expect(stored?.total_minor).toBe(45000);
  });

  it('buscar clientas sin conexión usa las reglas del servidor', async () => {
    await cache.saveDetail(db, detail(1, { name: 'María López' }), NOW.toISOString());
    await cache.saveClients(db, [{ id: 300, name: 'María Pérez', phone: '8111111111' }], NOW.toISOString());
    const names = async (term: string) => (await cache.searchClientsCache(db, term)).map((c) => c.name);
    expect(await names('mari')).toEqual(['María López', 'María Pérez']);
    expect(await names('m')).toEqual([]); // menos de 2 letras
    expect(await names('81')).toEqual([]); // menos de 3 dígitos
    expect(await names('811')).toEqual(['María Pérez']);
    expect((await cache.searchClientsCache(db, 'lópez'))[0].measurements).toBe('Cintura: 70 cm');
  });

  it('la copia es de un solo usuario', async () => {
    await claimCache(db, 1);
    await cache.saveDetail(db, detail(1), NOW.toISOString());
    await saveLastSync(db, NOW.toISOString());
    await claimCache(db, 1);
    expect((await cache.listOrders(db, {}, CTX)).orders.length).toBeGreaterThan(0);
    await claimCache(db, 2); // entra otra persona
    expect((await cache.listOrders(db, {}, CTX)).orders).toEqual([]);
    expect(await cache.searchClientsCache(db, 'maría')).toEqual([]);
    expect(await readLastSync(db)).toBeNull();
  });
});

describe('transacciones', () => {
  it('las concurrentes se ejecutan una por una, sin mezclarse', async () => {
    const db = await createTestDb();
    const log: string[] = [];
    const slow = (name: string, ms: number) =>
      db.transaction(async (tx) => {
        log.push(`${name}:inicio`);
        await new Promise((resolve) => setTimeout(resolve, ms));
        await tx.run('INSERT OR REPLACE INTO local_meta (key, value) VALUES (?, ?)', [name, 'ok']);
        log.push(`${name}:fin`);
      });
    await Promise.all([slow('a', 30), slow('b', 5), slow('c', 1)]);
    expect(log).toEqual(['a:inicio', 'a:fin', 'b:inicio', 'b:fin', 'c:inicio', 'c:fin']);
  });

  it('un error deshace todo y no bloquea a las siguientes', async () => {
    const db = await createTestDb();
    const failing = db.transaction(async (tx) => {
      await tx.run("INSERT INTO local_meta (key, value) VALUES ('x', '1')");
      throw new Error('falla a propósito');
    });
    await expect(failing).rejects.toThrow('falla a propósito');
    await db.transaction(async (tx) => {
      await tx.run("INSERT INTO local_meta (key, value) VALUES ('y', '2')");
    });
    expect((await db.all<{ key: string }>('SELECT key FROM local_meta')).map((r) => r.key)).toEqual(['y']);
  });

  it('un pedido capturado mientras otra transacción falla no se pierde', async () => {
    const db = await createTestDb();
    let release!: () => void;
    const paused = new Promise<void>((resolve) => { release = resolve; });
    const download = db.transaction(async () => {
      await paused;
      throw new Error('se cortó la descarga');
    });
    const failed = expect(download).rejects.toThrow('se cortó la descarga');
    await new Promise((resolve) => setImmediate(resolve)); // la transacción ya está abierta
    const saved = db.run("INSERT INTO local_meta (key, value) VALUES ('pending_payment:7', '{}')");
    release();
    await failed;
    await saved;
    expect(await db.first("SELECT key FROM local_meta WHERE key = 'pending_payment:7'")).not.toBeNull();
  });

  it('descargar varios pedidos en paralelo guarda todos', async () => {
    const db = await createTestDb();
    const many = Array.from({ length: 12 }, (_, i) => detail(200 + i, { name: `Clienta Paralela ${i}` }));
    await Promise.all(many.map((o) => cache.saveDetail(db, o, NOW.toISOString())));
    expect((await cache.listOrders(db, { q: 'paralela' }, CTX)).orders).toHaveLength(12);
  });
});

describe('cola de envíos', () => {
  const payload = (key: string): NewOrderPayload => ({
    client: { id: null, name: 'Clienta Ficticia', phone: '8100000001', confirm_new: false, measurements: '' },
    items: [{ description: 'Ajuste', quantity: 1, unit_minor: 45000, catalog_id: null }],
    garments: ['Prenda 1'],
    due_local: '2026-12-11T12:00',
    notes: '',
    schedule_reason: '',
    location_id: null,
    payment: { kind: 'pending', method: 'cash', amount_minor: 0 },
    request_key: key,
  });

  it('guarda en orden, cuenta por estado y no repite la misma clave', async () => {
    const db = await createTestDb();
    await outbox.enqueueOrder(db, USER, payload('nc-clave-prueba-aaaa1'), 'A', NOW.toISOString());
    await outbox.enqueueOrder(db, USER, payload('nc-clave-prueba-aaaa2'), 'B', NOW.toISOString());
    await expect(outbox.enqueueOrder(db, USER, payload('nc-clave-prueba-aaaa1'), 'A', NOW.toISOString())).rejects.toThrow();
    expect((await outbox.pendingItems(db, USER)).map((i) => i.label)).toEqual(['A', 'B']);
    expect(await outbox.countByStatus(db, USER)).toEqual({ pending: 2, needsReview: 0 });
    expect(await outbox.countByStatus(db, 99)).toEqual({ pending: 0, needsReview: 0 });
  });

  it('reintentar y descartar solo aplican a lo que necesita revisión', async () => {
    const db = await createTestDb();
    const id = await outbox.enqueueOrder(db, USER, payload('nc-clave-prueba-bbbb1'), 'A', NOW.toISOString());
    await outbox.discardItem(db, id); // pendiente: no se puede descartar
    expect(await outbox.pendingItems(db, USER)).toHaveLength(1);
    await outbox.markFailed(db, id, 'rejected', 'Revisa el campo celular.', NOW.toISOString());
    expect(await outbox.countByStatus(db, USER)).toEqual({ pending: 0, needsReview: 1 });
    await outbox.retryItem(db, id, NOW.toISOString());
    expect((await outbox.pendingItems(db, USER))[0].error).toBeNull();
    await outbox.markFailed(db, id, 'conflict', 'Ya hay un cliente.', NOW.toISOString());
    await outbox.discardItem(db, id);
    expect(await outbox.listOutbox(db, USER)).toEqual([]);
  });

  it('clienta duplicada: se reenvía como nueva con otra clave, solo si la PC dijo eso', async () => {
    const db = await createTestDb();
    const id = await outbox.enqueueOrder(db, USER, payload('nc-clave-prueba-cccc1'), 'A', NOW.toISOString());
    // Otros conflictos no se pueden reenviar así.
    await outbox.markFailed(db, id, 'conflict', 'Ese intento ya corresponde a otro pedido.', NOW.toISOString());
    expect(await outbox.resendAsNewClient(db, id, 'nc-clave-prueba-cccc2', NOW.toISOString())).toBe(false);

    await outbox.markFailed(db, id, 'conflict', 'Ya hay un cliente con ese nombre o celular.', NOW.toISOString());
    expect(await outbox.resendAsNewClient(db, id, 'nc-clave-prueba-cccc2', NOW.toISOString())).toBe(true);
    const [item] = await outbox.pendingItems(db, USER);
    expect(item.request_key).toBe('nc-clave-prueba-cccc2');
    const sent = JSON.parse(item.payload) as NewOrderPayload;
    expect(sent.request_key).toBe('nc-clave-prueba-cccc2');
    expect(sent.client.confirm_new).toBe(true);
    expect(item.attempts).toBe(0);
  });
});

// ---- PC falsa para el motor de sincronización ----
interface Mocks {
  me: jest.Mock;
  config: jest.Mock;
  orders: jest.Mock;
  order: jest.Mock;
  createOrder: jest.Mock;
}

function fakeApi(over: Partial<Mocks> = {}) {
  const created: NewOrderPayload[] = [];
  const server = new Map<number, OrderDetail>();
  let nextId = 50;
  const base: Mocks = {
    me: jest.fn(async () => ({ user: { id: USER }, csrf: 'x', day: '2026-12-09', timezone: 'America/Monterrey' })),
    config: jest.fn(async (): Promise<ConfigData> => ({ locations: [{ id: 1, code: 'DEMO-01', label: 'Mesa', kind: 'pending', active: 1 }], catalog: [{ id: 3, name: 'Ajuste de cintura', active: 1 }], workers: [] })),
    orders: jest.fn(async (q: { state?: string; page?: number }) => {
      const all = [...server.values()].filter((o) => (q.state === 'ready' ? o.state === 'ready' : o.state !== 'ready' && o.state !== 'delivered' && o.state !== 'cancelled'));
      return { orders: all as OrderSummary[], more: false };
    }),
    order: jest.fn(async (id: number) => {
      const found = server.get(id);
      if (!found) throw new ApiError('not_found', 404, 'No encontré el pedido.');
      return found;
    }),
    createOrder: jest.fn(async (payload: NewOrderPayload) => {
      created.push(payload);
      const id = nextId++;
      const order = detail(id, { name: payload.client.name, state: 'pending' as OrderState });
      server.set(id, order);
      return order;
    }),
  };
  const api = { ...base, ...over } as unknown as SyncApi & Mocks;
  return { api, created, server };
}

describe('sincronización', () => {
  const payload = (key: string): NewOrderPayload => ({
    client: { id: null, name: `Clienta ${key}`, phone: '8100000001', confirm_new: false, measurements: '' },
    items: [{ description: 'Ajuste', quantity: 1, unit_minor: 45000, catalog_id: null }],
    garments: ['Prenda 1'],
    due_local: '2026-12-11T12:00',
    notes: '',
    schedule_reason: '',
    location_id: null,
    payment: { kind: 'pending', method: 'cash', amount_minor: 0 },
    request_key: key,
  });
  const run = (db: Db, api: SyncApi, extra: object = {}) => syncAll({ db, api, userId: USER, now: () => NOW, ...extra });

  it('sube la cola en orden y descarga el pedido nuevo a la copia local', async () => {
    const db = await createTestDb();
    const { api, created } = fakeApi();
    await outbox.enqueueOrder(db, USER, payload('nc-clave-sync-000001'), 'uno', NOW.toISOString());
    await outbox.enqueueOrder(db, USER, payload('nc-clave-sync-000002'), 'dos', NOW.toISOString());
    const result = await run(db, api);
    expect(result).toMatchObject({ sent: 2, rejected: 0, conflicts: 0, pulled: true, stoppedBy: null });
    expect(created.map((p) => p.request_key)).toEqual(['nc-clave-sync-000001', 'nc-clave-sync-000002']);
    const items = await outbox.listOutbox(db, USER);
    expect(items.map((i) => [i.status, i.folio])).toEqual([['sent', 'NC-000051'], ['sent', 'NC-000050']]);
    expect((await cache.listOrders(db, {}, CTX)).orders.map((o) => o.id).sort()).toEqual([50, 51]);
    expect(await readLastSync(db)).toBe(NOW.toISOString());
    expect(await cache.readConfig(db)).not.toBeNull();
  });

  it('aprovecha una sesión ya verificada y evita la segunda consulta al entrar', async () => {
    const db = await createTestDb();
    const { api } = fakeApi();
    await outbox.enqueueOrder(db, USER, payload('nc-clave-sync-000031'), 'uno', NOW.toISOString());
    expect(await run(db, api, { sessionVerified: true })).toMatchObject({ sent: 1, pulled: true });
    expect(api.me).not.toHaveBeenCalled();
  });

  it('si la PC responde con otro usuario conserva el dueño de la copia y la cola', async () => {
    const db = await createTestDb();
    await claimCache(db, 2);
    const { api } = fakeApi({ me: jest.fn(async () => ({ user: { id: 2 } })) });
    await outbox.enqueueOrder(db, USER, payload('nc-clave-sync-000032'), 'uno', NOW.toISOString());

    await expect(run(db, api)).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(api.createOrder).not.toHaveBeenCalled();
    expect(await readCacheUser(db)).toBe(2);
    expect(await outbox.pendingItems(db, USER)).toHaveLength(1);
  });

  it('le dice a la PC cuántos paquetes faltan antes y después de subirlos', async () => {
    const db = await createTestDb();
    const { api } = fakeApi();
    const reportQueue = jest.fn();
    await outbox.enqueueOrder(db, USER, payload('nc-clave-sync-000021'), 'uno', NOW.toISOString());
    await outbox.enqueueOrder(db, USER, payload('nc-clave-sync-000022'), 'dos', NOW.toISOString());
    await run(db, { ...api, reportQueue } as SyncApi);
    expect(reportQueue.mock.calls).toEqual([[{ pending: 2, review: 0 }], [{ pending: 0, review: 0 }]]);
    expect(await queueReport(db, USER)).toEqual({ pending: 0, review: 0 });
  });

  it('sin descarga, avisa el conteo nuevo con una consulta ligera', async () => {
    const db = await createTestDb();
    const { api } = fakeApi();
    await outbox.enqueueOrder(db, USER, payload('nc-clave-sync-000023'), 'uno', NOW.toISOString());
    await run(db, { ...api, reportQueue: jest.fn() } as SyncApi, { pull: false });
    expect(api.me).toHaveBeenCalledTimes(2); // la de siempre y la que lleva el conteo en cero
    await run(db, { ...api, reportQueue: jest.fn() } as SyncApi, { pull: false });
    expect(api.me).toHaveBeenCalledTimes(3); // sin cambios no hay consulta extra
  });

  it('sin conexión no pierde nada: la cola queda pendiente y en el mismo orden', async () => {
    const db = await createTestDb();
    const offline = fakeApi({ me: jest.fn(async () => { throw new ApiError('network', null, 'Network request failed'); }) });
    await outbox.enqueueOrder(db, USER, payload('nc-clave-sync-000003'), 'uno', NOW.toISOString());
    expect(await run(db, offline.api)).toMatchObject({ sent: 0, pulled: false, stoppedBy: 'offline' });
    expect(offline.created).toEqual([]);
    expect((await outbox.pendingItems(db, USER))).toHaveLength(1);
  });

  it('si se cae la conexión a media subida, se detiene sin saltarse pedidos', async () => {
    const db = await createTestDb();
    const { api, created, server } = fakeApi();
    let calls = 0;
    api.createOrder.mockImplementation(async (p: NewOrderPayload) => {
      calls += 1;
      if (calls === 2) throw new ApiError('timeout', null, 'Tiempo de espera agotado.');
      created.push(p);
      const order = detail(60 + calls, { name: p.client.name });
      server.set(order.id, order);
      return order;
    });
    for (const n of [4, 5, 6]) await outbox.enqueueOrder(db, USER, payload(`nc-clave-sync-00000${n}`), `p${n}`, NOW.toISOString());
    const result = await run(db, api);
    expect(result).toMatchObject({ sent: 1, stoppedBy: 'offline', pulled: false });
    expect(created).toHaveLength(1);
    const pending = await outbox.pendingItems(db, USER);
    expect(pending.map((i) => i.label)).toEqual(['p5', 'p6']);
    expect(pending[0].attempts).toBe(1);
    // al volver, continúa donde se quedó y con la misma clave
    api.createOrder.mockImplementation(async (p: NewOrderPayload) => {
      created.push(p);
      const order = detail(70 + created.length, { name: p.client.name });
      server.set(order.id, order);
      return order;
    });
    expect(await run(db, api)).toMatchObject({ sent: 2, stoppedBy: null });
    expect(created.map((p) => p.request_key)).toEqual(['nc-clave-sync-000004', 'nc-clave-sync-000005', 'nc-clave-sync-000006']);
  });

  it('un rechazo o conflicto se marca para revisar y no bloquea al siguiente', async () => {
    const db = await createTestDb();
    const { api } = fakeApi();
    api.createOrder
      .mockRejectedValueOnce(new ApiError('conflict', 409, 'Ya hay un cliente con ese nombre o celular.'))
      .mockRejectedValueOnce(new ApiError('invalid', 400, 'Revisa el campo celular.'))
      .mockResolvedValueOnce(detail(80, { name: 'Clienta buena' }));
    for (const n of [7, 8, 9]) await outbox.enqueueOrder(db, USER, payload(`nc-clave-sync-00000${n}`), `p${n}`, NOW.toISOString());
    expect(await run(db, api)).toMatchObject({ sent: 1, rejected: 1, conflicts: 1 });
    const byLabel = Object.fromEntries((await outbox.listOutbox(db, USER)).map((i) => [i.label, [i.status, i.error]]));
    expect(byLabel.p7).toEqual(['conflict', 'Ya hay un cliente con ese nombre o celular.']);
    expect(byLabel.p8).toEqual(['rejected', 'Revisa el campo celular.']);
    expect(byLabel.p9[0]).toBe('sent');
    expect(await outbox.countByStatus(db, USER)).toEqual({ pending: 0, needsReview: 2 });
  });

  it('un 422 es un rechazo de la PC: se marca para revisar y no detiene pedidos ni cobros', async () => {
    const db = await createTestDb();
    const { api } = fakeApi();
    api.createOrder
      .mockRejectedValueOnce(new ApiError('server', 422, 'La entrega queda fuera del horario del taller.'))
      .mockResolvedValueOnce(detail(81));
    for (const n of [1, 2]) await outbox.enqueueOrder(db, USER, payload(`nc-clave-sync-00004${n}`), `p${n}`, NOW.toISOString());
    expect(await run(db, api)).toMatchObject({ sent: 1, rejected: 1, stoppedBy: null });
  });

  it('un error del servidor se reintenta y a los 5 intentos se marca para revisar', async () => {
    const db = await createTestDb();
    const { api } = fakeApi();
    api.createOrder.mockRejectedValue(new ApiError('server', 500, 'Error 500'));
    await outbox.enqueueOrder(db, USER, payload('nc-clave-sync-000010'), 'p10', NOW.toISOString());
    for (let i = 0; i < 4; i += 1) expect(await run(db, api)).toMatchObject({ stoppedBy: 'error', error: 'Error 500' });
    expect(await run(db, api)).toMatchObject({ rejected: 1 });
    expect((await outbox.listOutbox(db, USER))[0].status).toBe('rejected');
  });

  it('si la sesión venció, avisa y no toca la cola', async () => {
    const db = await createTestDb();
    const { api } = fakeApi({ me: jest.fn(async () => { throw new ApiError('unauthorized', 401, 'Inicia sesión.'); }) });
    await outbox.enqueueOrder(db, USER, payload('nc-clave-sync-000011'), 'p11', NOW.toISOString());
    await expect(run(db, api)).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(await outbox.pendingItems(db, USER)).toHaveLength(1);
  });

  it('solo sube lo del usuario que inició sesión', async () => {
    const db = await createTestDb();
    const { api, created } = fakeApi();
    await outbox.enqueueOrder(db, 2, payload('nc-clave-sync-000012'), 'de otro usuario', NOW.toISOString());
    expect(await run(db, api)).toMatchObject({ sent: 0 });
    expect(created).toEqual([]);
    expect(await outbox.countByStatus(db, 2)).toEqual({ pending: 1, needsReview: 0 });
  });

  it('actualiza pedidos que ya no están abiertos (entregados) y no repite descargas frescas', async () => {
    const db = await createTestDb();
    const { api, server } = fakeApi();
    server.set(10, detail(10, { name: 'Clienta Diez', state: 'work' }));
    await run(db, api);
    expect(api.order).toHaveBeenCalledTimes(1);
    api.order.mockClear();
    await run(db, api); // sin cambios y detalle reciente: no vuelve a pedir el detalle
    expect(api.order).not.toHaveBeenCalled();
    server.set(10, detail(10, { name: 'Clienta Diez', state: 'delivered' })); // la PC lo entregó
    await run(db, api);
    expect(api.order).toHaveBeenCalledWith(10);
    expect((await cache.listOrders(db, { state: 'delivered' }, CTX)).orders.map((o) => o.id)).toEqual([10]);
  });

  it('un cobro hecho en la PC se baja aunque el resumen sea igual y el detalle sea reciente', async () => {
    const db = await createTestDb();
    const { api, server } = fakeApi();
    server.set(11, detail(11));
    await run(db, api);
    server.set(11, detail(11, { version: 2, paid_minor: 45000, balance_minor: 0 }));
    await run(db, api);
    expect(await cache.orderFromCache(db, 11, CTX)).toMatchObject({ version: 2, balance_minor: 0 });
  });

  it('si la descarga se corta después de guardar los resúmenes, la siguiente vuelta baja el detalle que faltó', async () => {
    const db = await createTestDb();
    const { api, server } = fakeApi();
    server.set(12, detail(12));
    await run(db, api);
    server.set(12, detail(12, { version: 2, state: 'ready', balance_minor: 0 }));
    api.order.mockRejectedValueOnce(new ApiError('network', null, 'sin red'));
    expect(await run(db, api)).toMatchObject({ pulled: false, stoppedBy: 'offline' });
    expect(await run(db, api)).toMatchObject({ pulled: true });
    expect(await cache.orderFromCache(db, 12, CTX)).toMatchObject({ version: 2, state: 'ready', balance_minor: 0 });
  });

  it('la vuelta completa no vuelve a bajar los detalles que no cambiaron', async () => {
    const db = await createTestDb();
    const { api, server } = fakeApi();
    for (let id = 1; id <= 200; id += 1) server.set(id, detail(id));
    await run(db, api);
    expect(api.order).toHaveBeenCalledTimes(200);
    api.order.mockClear();
    server.set(7, detail(7, { version: 2 }));
    await syncAll({ db, api, userId: USER, now: () => new Date(NOW.getTime() + 7 * 3600 * 1000) });
    expect(api.order.mock.calls).toEqual([[7]]);
  });

  it('un pedido que la PC ya no entrega se quita de la copia sin dar error', async () => {
    const db = await createTestDb();
    const { api, server } = fakeApi();
    server.set(20, detail(20, { name: 'Clienta Veinte', state: 'work' }));
    await run(db, api);
    server.delete(20); // la PC ya no lo entrega
    const result = await run(db, api);
    expect(result).toMatchObject({ pulled: true, stoppedBy: null });
    expect((await cache.listOrders(db, {}, CTX)).orders).toEqual([]);
  });

  it('al fallar una descarga espera las que empezaron y no arranca otras ni marca la vuelta completa', async () => {
    const db = await createTestDb();
    const { api, server } = fakeApi();
    for (const id of [21, 22, 23]) server.set(id, detail(id));
    let signalStarted!: () => void;
    let resume!: () => void;
    const started = new Promise<void>((resolve) => { signalStarted = resolve; });
    const paused = new Promise<void>((resolve) => { resume = resolve; });
    api.order.mockImplementation(async (id: number) => {
      if (id === 21) {
        await started;
        throw new ApiError('timeout', null, 'Se agotó la espera.');
      }
      signalStarted();
      await paused;
      return detail(id);
    });

    let finished = false;
    const sync = run(db, api, { concurrency: 2 }).then((result) => {
      finished = true;
      return result;
    });
    await started;
    await new Promise<void>((resolve) => setImmediate(resolve));
    try {
      expect(finished).toBe(false);
    } finally {
      resume();
    }
    expect(await sync).toMatchObject({ pulled: false, stoppedBy: 'offline' });
    expect(api.order.mock.calls).toEqual([[21], [22]]);
    expect(await cache.orderFromCache(db, 22, CTX)).toMatchObject({ id: 22 });
    expect(await readLastSync(db)).toBeNull();
  });

  it('quita de la copia los entregados y cancelados de hace más de 30 días', async () => {
    const db = await createTestDb();
    const { api } = fakeApi();
    const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 3600 * 1000).toISOString();
    await cache.saveDetail(db, detail(30, { state: 'delivered' }), daysAgo(40));
    await cache.saveDetail(db, detail(31, { state: 'cancelled' }), daysAgo(40));
    await cache.saveDetail(db, detail(32, { state: 'delivered' }), daysAgo(10));
    expect(await run(db, api)).toMatchObject({ pulled: true });
    const left = await db.all<{ id: number }>('SELECT id FROM cache_orders ORDER BY id');
    expect(left.map((r) => r.id)).toEqual([32]);
    expect(await db.first('SELECT id FROM cache_clients WHERE id = 130')).not.toBeNull(); // la clienta se conserva
  });

  it('entre vueltas completas baja solo lo que cambió en la PC', async () => {
    const db = await createTestDb();
    const { api, server } = fakeApi();
    let clock = 1;
    const touched = new Map<number, number>();
    const touch = (o: OrderDetail) => { server.set(o.id, o); touched.set(o.id, ++clock); };
    const full = api.orders.getMockImplementation()!;
    api.orders.mockImplementation(async (q: { state?: string; since?: string }) => {
      if (q.since === undefined) return { ...(await full(q)), next_since: String(clock) };
      const changed = [...server.values()].filter((o) => (touched.get(o.id) ?? 0) > Number(q.since));
      return { orders: changed as OrderSummary[], more: false, next_since: String(clock) };
    });
    touch(detail(40, { name: 'Clienta Cuarenta', state: 'work' }));
    touch(detail(41, { name: 'Clienta Cuarentaiuno', state: 'work' }));
    let at = NOW;
    const go = () => syncAll({ db, api, userId: USER, now: () => at });
    await go(); // primera vuelta: completa
    expect(api.orders.mock.calls.map(([q]) => q.state)).toEqual(['pending', 'ready']);
    api.orders.mockClear();
    api.order.mockClear();
    touch(detail(41, { name: 'Clienta Cuarentaiuno', state: 'delivered' })); // la PC entregó uno
    expect(await go()).toMatchObject({ pulled: true, stoppedBy: null });
    expect(api.orders.mock.calls.map(([q]) => q.since)).toEqual(['3']);
    expect(api.order.mock.calls).toEqual([[41]]); // solo el que cambió
    expect((await cache.listOrders(db, { state: 'delivered' }, CTX)).orders.map((o) => o.id)).toEqual([41]);
    api.orders.mockClear();
    at = new Date(NOW.getTime() + 7 * 3600 * 1000); // pasadas 6 horas vuelve a ser completa
    await go();
    // Primero lo que cambió y después la revisión completa.
    expect(api.orders.mock.calls.map(([q]) => q.since ?? q.state)).toEqual(['4', 'pending', 'ready']);
  });

  it('si la PC no entiende «since» o lo rechaza, hace la vuelta completa', async () => {
    const db = await createTestDb();
    const { api, server } = fakeApi();
    server.set(42, detail(42, { name: 'Clienta Cuarentaidós', state: 'work' }));
    await run(db, api); // PC anterior: sin next_since, nunca guarda sello
    api.orders.mockClear();
    await run(db, api);
    expect(api.orders.mock.calls.every(([q]) => q.since === undefined)).toBe(true);
    const full = api.orders.getMockImplementation()!;
    api.orders.mockImplementation(async (q: { since?: string }) => {
      if (q.since) throw new ApiError('invalid', 400, 'El filtro de cambios no es válido.');
      return { ...(await full(q)), next_since: 'sello-viejo' };
    });
    await run(db, api); // guarda un sello
    api.orders.mockClear();
    expect(await run(db, api)).toMatchObject({ pulled: true, stoppedBy: null });
    expect(api.orders.mock.calls.map(([q]) => q.since ?? q.state)).toEqual(['sello-viejo', 'pending', 'ready']);
  });

  it('pull: false solo sube la cola', async () => {
    const db = await createTestDb();
    const { api } = fakeApi();
    await outbox.enqueueOrder(db, USER, payload('nc-clave-sync-000013'), 'p13', NOW.toISOString());
    expect(await run(db, api, { pull: false })).toMatchObject({ sent: 1, pulled: false });
    expect(api.config).not.toHaveBeenCalled();
  });
});

describe('lectura con respaldo', () => {
  it('usa la PC si responde', async () => {
    const offline = jest.fn(async () => 'copia');
    await expect(withFallback(async () => 'pc', offline)).resolves.toEqual({ data: 'pc', fromCache: false });
    expect(offline).not.toHaveBeenCalled();
  });

  it('sin conexión usa la copia local', async () => {
    const down = async () => { throw new ApiError('network', null, 'sin red'); };
    await expect(withFallback(down, async () => 'copia')).resolves.toEqual({ data: 'copia', fromCache: true });
    const slow = async () => { throw new ApiError('timeout', null, 'lento'); };
    await expect(withFallback(slow, async () => 'copia')).resolves.toEqual({ data: 'copia', fromCache: true });
  });

  it('sin copia de eso, muestra el error de conexión', async () => {
    const down = async () => { throw new ApiError('network', null, 'sin red'); };
    await expect(withFallback(down, async () => null)).rejects.toMatchObject({ kind: 'network' });
  });

  it('otros errores (permiso, sesión) no se tapan con la copia', async () => {
    const forbidden = async () => { throw new ApiError('forbidden', 403, 'no'); };
    const offline = jest.fn(async () => 'copia');
    await expect(withFallback(forbidden, offline)).rejects.toMatchObject({ kind: 'forbidden' });
    expect(offline).not.toHaveBeenCalled();
  });

  it('las clientas conocidas sirven para el aviso de duplicado', async () => {
    const db = await createTestDb();
    await cache.saveClients(db, [{ id: 5, name: 'María López', phone: '8100000001' }], NOW.toISOString());
    expect(await cache.knownClients(db)).toEqual([{ name_normalized: 'maria lopez', phone: '8100000001' }]);
  });
});
