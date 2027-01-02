/**
 * @jest-environment node
 */
// Entregas sin conexión: salen una sola vez, detrás de su cobro, y lo rechazado queda para revisar.
import { ApiError } from '../src/api/errors';
import type { Db } from '../src/db/types';
import { buildPayment } from '../src/orders/payment';
import { clearPendingDelivery, listPendingDeliveries, pendingDeliveryFor, savePendingDelivery } from '../src/sync/deliveries';
import { queueReport, syncAll, unsentCount } from '../src/sync/engine';
import type { SyncApi } from '../src/sync/engine';
import { savePending } from '../src/sync/payments';
import { createFakePc } from './helpers/fakePc';
import { createTestDb } from './helpers/testDb';

type Pc = ReturnType<typeof createFakePc>;
const ITEM = { userId: 1, orderId: 7, folio: 'NC-000007', name: 'Clienta Ficticia', version: 1, reason: '' };

const sync = (db: Db, pc: Pick<Pc, 'addPayment' | 'deliver'>) =>
  syncAll({ db, api: { me: async () => ({ user: { id: 1 } }), addPayment: pc.addPayment, deliver: pc.deliver } as unknown as SyncApi, userId: 1, pull: false });
const settle = (db: Db, pc: Pc) =>
  savePending(db, { userId: 1, orderId: 7, folio: 'NC-000007', payload: buildPayment(pc.order(), { amount: '600', method: 'cash', reference: '' }, 'nc-cobro-entrega-01') });
const state = async (db: Db) => (await db.first<{ state: string }>('SELECT state FROM cache_orders WHERE id = 7'))?.state;

it('se guarda sin conexión, cuenta por enviar y al volver sale una sola vez', async () => {
  const db = await createTestDb();
  const pc = createFakePc(0, 'ready');
  await savePendingDelivery(db, ITEM);
  const offline = async () => { throw new ApiError('network', null, 'sin red'); };
  expect(await sync(db, { ...pc, deliver: offline })).toMatchObject({ deliveries: 0, stoppedBy: 'offline' });
  expect(await queueReport(db, 1)).toEqual({ pending: 1, review: 0 });
  expect(await unsentCount(db)).toBe(1);

  expect(await sync(db, pc)).toMatchObject({ deliveries: 1, stoppedBy: null });
  expect(await queueReport(db, 1)).toEqual({ pending: 0, review: 0 });
  expect(pc.deliveries).toEqual(['']);
  expect(await state(db)).toBe('delivered');
});

it('si la PC la guardó y la respuesta se perdió, repetirla no la duplica', async () => {
  const db = await createTestDb();
  const pc = createFakePc(0, 'ready');
  await savePendingDelivery(db, ITEM);
  const lost: Pc['deliver'] = async (...args) => {
    await pc.deliver(...args);
    throw new ApiError('timeout', null, 'lento');
  };
  expect((await sync(db, { ...pc, deliver: lost })).stoppedBy).toBe('offline');
  expect(await sync(db, pc)).toMatchObject({ deliveries: 1 });
  expect(pc.deliveries).toHaveLength(1);
  expect(await listPendingDeliveries(db, 1)).toEqual([]);
});

it.each(['antes', 'después'])('cobro capturado %s de la entrega: entran los dos, primero el cobro', async (order) => {
  const db = await createTestDb();
  const pc = createFakePc(60000, 'ready');
  if (order === 'antes') await settle(db, pc);
  await savePendingDelivery(db, ITEM);
  if (order === 'después') await settle(db, pc);
  expect(await sync(db, pc)).toMatchObject({ payments: 1, deliveries: 1, stoppedBy: null });
  expect(pc.order()).toMatchObject({ state: 'delivered', balance_minor: 0, version: 3 });
});

it('si se pierde la respuesta del cobro, la entrega espera y luego lleva la versión correcta', async () => {
  const db = await createTestDb();
  const pc = createFakePc(60000, 'ready');
  await settle(db, pc);
  await savePendingDelivery(db, ITEM);
  const lost: Pc['addPayment'] = async (...args) => {
    await pc.addPayment(...args);
    throw new ApiError('timeout', null, 'lento');
  };
  expect(await sync(db, { ...pc, addPayment: lost })).toMatchObject({ payments: 0, deliveries: 0, stoppedBy: 'offline' });
  expect(await sync(db, pc)).toMatchObject({ payments: 1, deliveries: 1 });
  expect(pc.payments).toHaveLength(1);
  expect(pc.deliveries).toHaveLength(1);
});

it('si el pedido cambió en la PC, cobro y entrega quedan para revisar y no se reintentan solos', async () => {
  const db = await createTestDb();
  const pc = createFakePc(60000, 'ready');
  await settle(db, pc);
  await savePendingDelivery(db, ITEM);
  pc.touch();
  expect(await sync(db, pc)).toMatchObject({ payments: 0, deliveries: 0, stoppedBy: null });
  expect(pc.deliveries).toEqual([]);
  expect(await queueReport(db, 1)).toEqual({ pending: 0, review: 2 });
  expect((await pendingDeliveryFor(db, 1, 7))?.error).toMatch(/cambió/);

  const deliver = jest.fn(pc.deliver);
  await sync(db, { ...pc, deliver });
  expect(deliver).not.toHaveBeenCalled();
});

it('una por pedido: no se pisa la que va en camino ni la de otra persona; la rechazada sí', async () => {
  const db = await createTestDb();
  await savePendingDelivery(db, ITEM);
  await expect(savePendingDelivery(db, { ...ITEM, version: 2 })).rejects.toMatchObject({ status: 409 });
  expect(await pendingDeliveryFor(db, 2, 7)).toBeNull();
  await clearPendingDelivery(db, 2, 7); // otra persona no la borra
  await expect(sync(db, { ...createFakePc(0, 'ready'), deliver: async () => { throw new ApiError('conflict', 409, 'El pedido cambió.'); } })).resolves.toMatchObject({ deliveries: 0 });
  await expect(savePendingDelivery(db, { ...ITEM, userId: 2 })).rejects.toMatchObject({ status: 409 });
  await savePendingDelivery(db, { ...ITEM, version: 2 });
  expect(await pendingDeliveryFor(db, 1, 7)).toEqual({ ...ITEM, version: 2 });
});
