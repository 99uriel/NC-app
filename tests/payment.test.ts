/**
 * @jest-environment node
 */
// Cobros (abonos): reglas, y que un reintento tras perder la conexión no duplique el cobro.
import { ApiError } from '../src/api/errors';
import { buildPayment } from '../src/orders/payment';
import { syncAll } from '../src/sync/engine';
import type { SyncApi } from '../src/sync/engine';
import { clearPending, listPending, pendingFor, savePending, sendPayment } from '../src/sync/payments';
import { createFakePc } from './helpers/fakePc';
import { createTestDb } from './helpers/testDb';

const NOW = '2026-12-10T17:00:00.000Z';
const ORDER = { state: 'pending' as const, version: 4, balance_minor: 60000 };
const KEY = 'nc-cobro-prueba-0001';

describe('reglas del cobro', () => {
  it('un abono lleva la versión del pedido, tipo partial y la clave del intento', () => {
    expect(buildPayment(ORDER, { amount: '300', method: 'transfer', reference: ' SPEI 123 ' }, KEY)).toEqual({
      kind: 'partial', method: 'transfer', amount_minor: 30000, reference: 'SPEI 123', version: 4, request_key: KEY,
    });
  });

  it.each([
    ['', /importe/],
    ['0', /importe/],
    ['12.345', /importe/],
    ['600.01', /mayor que el saldo/],
  ])('rechaza el importe "%s"', (amount, message) => {
    expect(() => buildPayment(ORDER, { amount, method: 'cash', reference: '' }, KEY)).toThrow(message);
  });

  it('el saldo exacto se envía como liquidación', () => {
    expect(buildPayment(ORDER, { amount: '600', method: 'cash', reference: '' }, KEY)).toEqual(
      expect.objectContaining({ kind: 'settlement', amount_minor: 60000 }),
    );
    expect(buildPayment(ORDER, { amount: '599.99', method: 'cash', reference: '' }, KEY).kind).toBe('partial');
  });

  it('abono y luego liquidación dejan el saldo en cero, sin duplicar', async () => {
    const db = await createTestDb();
    const pc = createFakePc(60000);
    const first = { userId: 1, orderId: 7, folio: 'NC-000007', payload: buildPayment(pc.order(), { amount: '300', method: 'transfer', reference: '' }, 'nc-cobro-prueba-0101') };
    expect((await sendPayment(db, pc, first, NOW)).status).toBe('sent');
    const second = { ...first, payload: buildPayment(pc.order(), { amount: '300', method: 'cash', reference: '' }, 'nc-cobro-prueba-0102') };
    expect(second.payload.kind).toBe('settlement');
    expect((await sendPayment(db, pc, second, NOW)).status).toBe('sent');
    expect((await sendPayment(db, pc, second, NOW)).status).toBe('sent'); // reintento
    expect(pc.payments.map((p) => p.kind)).toEqual(['partial', 'settlement']);
    expect(pc.order().balance_minor).toBe(0);
  });

  it('no cobra pedidos cancelados, sin saldo, ni referencias largas', () => {
    expect(() => buildPayment({ ...ORDER, state: 'cancelled' }, { amount: '1', method: 'cash', reference: '' }, KEY)).toThrow(/cancelado/);
    expect(() => buildPayment({ ...ORDER, balance_minor: 0 }, { amount: '1', method: 'cash', reference: '' }, KEY)).toThrow(/saldo/);
    expect(() => buildPayment(ORDER, { amount: '1', method: 'cash', reference: 'x'.repeat(121) }, KEY)).toThrow(/120/);
  });
});

describe('cobro sin duplicados', () => {
  const pendingOf = (pc: ReturnType<typeof createFakePc>) => ({
    userId: 1,
    orderId: 7,
    folio: 'NC-000007',
    payload: buildPayment(pc.order(), { amount: '300', method: 'transfer' as const, reference: '' }, KEY),
  });

  it('folio de $600, anticipo de $300 por transferencia: un cobro y saldo de $300', async () => {
    const db = await createTestDb();
    const pc = createFakePc(60000);
    const item = pendingOf(pc);
    await savePending(db, item);
    const result = await sendPayment(db, pc, item, NOW);
    expect(result.status).toBe('sent');
    expect(pc.payments).toHaveLength(1);
    expect(pc.order()).toEqual(expect.objectContaining({ paid_minor: 30000, balance_minor: 30000 }));
    expect(await listPending(db, 1)).toEqual([]);
  });

  it('si se corta después de que la PC lo guardó, el reintento no lo duplica', async () => {
    const db = await createTestDb();
    const pc = createFakePc(60000);
    // La PC guarda el cobro, pero la respuesta nunca llega al celular.
    const flaky = {
      addPayment: async (id: number, body: Parameters<typeof pc.addPayment>[1]) => {
        await pc.addPayment(id, body);
        throw new ApiError('network', null, 'se cortó la conexión');
      },
    };
    const item = pendingOf(pc);
    await savePending(db, item);
    expect((await sendPayment(db, flaky, item, NOW)).status).toBe('pending');
    expect(await pendingFor(db, 1, 7)).toEqual(item); // sigue guardado con su cuerpo original
    expect(pc.payments).toHaveLength(1);

    // La app reintenta al sincronizar: misma clave, mismo cuerpo.
    const api = {
      me: async () => ({ user: { id: 1 } }),
      addPayment: pc.addPayment,
      config: jest.fn(),
      orders: jest.fn(),
      order: jest.fn(),
      createOrder: jest.fn(),
    } as unknown as SyncApi;
    const sync = await syncAll({ db, api, userId: 1, pull: false });
    expect(sync.payments).toBe(1);
    expect(pc.payments).toHaveLength(1);
    expect(pc.order()).toEqual(expect.objectContaining({ paid_minor: 30000, balance_minor: 30000 }));
    expect(await listPending(db, 1)).toEqual([]);

    // Un reintento extra (por ejemplo, otro toque en "Reintentar") tampoco duplica.
    expect((await sendPayment(db, pc, item, NOW)).status).toBe('sent');
    expect(pc.payments).toHaveLength(1);
  });

  it('sin conexión queda por confirmar y la sincronización se detiene sin perderlo', async () => {
    const db = await createTestDb();
    const pc = createFakePc(60000);
    const item = pendingOf(pc);
    await savePending(db, item);
    const offline = { addPayment: async () => { throw new ApiError('timeout', null, 'lento'); } };
    expect((await sendPayment(db, offline, item, NOW)).status).toBe('pending');
    const api = { me: async () => ({ user: { id: 1 } }), ...offline } as unknown as SyncApi;
    const sync = await syncAll({ db, api, userId: 1, pull: false });
    expect(sync.stoppedBy).toBe('offline');
    expect(await listPending(db, 1)).toHaveLength(1);
  });

  it('si el pedido cambió antes de llegar, la PC lo rechaza y queda para revisar (no se reintenta solo)', async () => {
    const db = await createTestDb();
    const pc = createFakePc(60000);
    const item = pendingOf(pc);
    await savePending(db, item);
    pc.touch();
    const result = await sendPayment(db, pc, item, NOW);
    expect(result.status).toBe('failed');
    expect(pc.payments).toHaveLength(0);
    expect((await pendingFor(db, 1, 7))?.error).toMatch(/cambió/);

    const addPayment = jest.fn(pc.addPayment);
    const api = { me: async () => ({ user: { id: 1 } }), addPayment } as unknown as SyncApi;
    await syncAll({ db, api, userId: 1, pull: false });
    expect(addPayment).not.toHaveBeenCalled();
  });

  it('los cobros por confirmar son de cada usuario', async () => {
    const db = await createTestDb();
    const pc = createFakePc(60000);
    await savePending(db, pendingOf(pc));
    expect(await listPending(db, 2)).toEqual([]);
  });

  it('una captura concurrente de otra cuenta no sobrescribe el cobro en cola', async () => {
    const db = await createTestDb();
    const item = pendingOf(createFakePc(60000));
    await savePending(db, item);
    await expect(savePending(db, { ...item, userId: 2 })).rejects.toMatchObject({ kind: 'conflict' });
    expect(await pendingFor(db, 1, item.orderId)).toEqual(item);
  });

  it.each(['sent', 'failed'] as const)('una respuesta %s anterior deja intacta la nueva captura', async (status) => {
    const db = await createTestDb();
    const pc = createFakePc(60000);
    const item = pendingOf(pc);
    await savePending(db, item);
    let resume!: () => void;
    const paused = new Promise<void>((resolve) => { resume = resolve; });
    const original = sendPayment(db, { addPayment: async () => {
      await paused;
      if (status === 'failed') throw new ApiError('conflict', 409, 'cambió');
      return pc.order();
    } }, item, NOW);

    await clearPending(db, item.orderId, item);
    const replacement = { ...item, payload: { ...item.payload, request_key: 'nc-cobro-prueba-0002' } };
    await savePending(db, replacement);
    await clearPending(db, item.orderId, item); // descartar desde un aviso anterior tampoco la quita
    resume();

    expect((await original).status).toBe(status);
    expect(await pendingFor(db, item.userId, item.orderId)).toEqual(replacement);
  });
});
