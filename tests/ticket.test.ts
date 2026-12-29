// Comprobante provisional con SQLite de verdad y datos inventados.
import type { NewOrderPayload, OrderDetail } from '../src/api/types';
import type { Db } from '../src/db/types';
import { noteFromCache, noteFromOutbox } from '../src/orders/ticket';
import { listOrders, saveDetail } from '../src/sync/cache';
import { enqueueOrder, markSent } from '../src/sync/outbox';
import { savePending } from '../src/sync/payments';
import { clearTicketDue, listTicketsDue } from '../src/sync/tickets';
import { createFakePc } from './helpers/fakePc';
import { createTestDb } from './helpers/testDb';

const CTX = { now: new Date('2026-12-10T17:00:00Z'), today: '2026-12-10' };
const payload: NewOrderPayload = {
  client: { id: null, name: 'Clienta Ficticia', phone: '8100000009', confirm_new: false },
  items: [{ description: 'Bastilla', quantity: 2, unit_minor: 30000, catalog_id: null }],
  garments: ['Prenda 1', 'Prenda 2'], due_local: '2030-01-07T12:00', notes: 'Nota interna del taller', schedule_reason: '', location_id: null,
  payment: { kind: 'advance', method: 'cash', amount_minor: 25000 }, request_key: 'nc-prueba-ticket-0001',
};

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});

it('pedido que sigue en el celular: importes del pedido, sin folio ni código', () => {
  const note = noteFromOutbox({ payload: JSON.stringify(payload), created_at: CTX.now.toISOString() });
  expect(note).toMatchObject({ token: null, folio: null, total_minor: 60000, paid_minor: 25000, balance_minor: 35000, garments: 2 });
  expect(note.payments).toEqual([{ amount_minor: 25000, method: 'cash', received_at: CTX.now.toISOString() }]);
  expect(JSON.stringify(note)).not.toContain('Nota interna');
  const unpaid = { ...payload, payment: { ...payload.payment, kind: 'pending', amount_minor: 0 } };
  expect(noteFromOutbox({ payload: JSON.stringify(unpaid), created_at: '' })).toMatchObject({ paid_minor: 0, payments: [] });
});

describe('pedido que ya está en la PC', () => {
  const unit = { garment_id: null, assigned_to: null, started_at: null, completed_at: null, notes: '', garment: null, worker: null, completed_name: null };
  const detail = (over: Partial<OrderDetail> = {}): OrderDetail => ({
    ...createFakePc().order(),
    units: [{ id: 1, description: 'Bastilla', ...unit }, { id: 2, description: 'Bastilla', ...unit }, { id: 3, description: 'Cierre', ...unit }],
    payments: [
      { id: 1, amount_minor: 20000, method: 'cash', kind: 'partial', received_at: '2026-12-09T17:00:00Z', reference: '', reversed_at: null },
      { id: 2, amount_minor: 5000, method: 'cash', kind: 'partial', received_at: '2026-12-09T17:00:00Z', reference: '', reversed_at: '2026-12-09T18:00:00Z' },
    ],
    ...over,
  });
  const pending = (error?: string) => ({
    userId: 1, orderId: 7, folio: 'NC-000007', ...(error ? { error } : {}),
    payload: { kind: 'partial' as const, method: 'transfer' as const, amount_minor: 10000, reference: '', version: 1, request_key: 'nc-prueba-cobro-0001' },
  });

  it('agrupa servicios y no cuenta cobros revertidos', async () => {
    await saveDetail(db, detail(), CTX.now.toISOString());
    const note = await noteFromCache(db, 1, 7, CTX);
    expect(note).toMatchObject({ token: null, folio: 'NC-000007', paid_minor: 20000, balance_minor: 40000 });
    expect(note?.items).toEqual([{ description: 'Bastilla', quantity: 2, unit_minor: null }, { description: 'Cierre', quantity: 1, unit_minor: null }]);
  });

  it('suma el cobro por confirmar de este celular, pero no uno rechazado', async () => {
    await saveDetail(db, detail(), CTX.now.toISOString());
    await savePending(db, pending());
    expect(await noteFromCache(db, 1, 7, CTX)).toMatchObject({ paid_minor: 30000, balance_minor: 30000 });
    expect(await noteFromCache(db, 2, 7, CTX)).toMatchObject({ paid_minor: 20000 }); // cobro de otra persona
    await db.run('UPDATE local_meta SET value = ? WHERE key = ?', [JSON.stringify(pending('No aceptado')), 'pending_payment:7']);
    expect(await noteFromCache(db, 1, 7, CTX)).toMatchObject({ paid_minor: 20000 });
  });

  it('no cuenta dos veces un cobro que la PC ya sumó aunque el celular siga esperando respuesta', async () => {
    await savePending(db, pending());
    await saveDetail(db, detail({ version: 2 }), CTX.now.toISOString());
    expect(await noteFromCache(db, 1, 7, CTX)).toMatchObject({ paid_minor: 20000, balance_minor: 40000 });
  });

  it('sin copia, sin permiso de importes o cancelado no hay comprobante', async () => {
    expect(await noteFromCache(db, 1, 7, CTX)).toBeNull();
    await saveDetail(db, detail({ state: 'cancelled' }), CTX.now.toISOString());
    expect(await noteFromCache(db, 1, 7, CTX)).toBeNull();
    const hidden = detail();
    delete hidden.total_minor;
    await saveDetail(db, hidden, CTX.now.toISOString());
    expect(await noteFromCache(db, 1, 7, CTX)).toBeNull();
  });
});

it('la copia recuerda la ubicación nueva aunque el detalle de la PC no traiga el resumen', async () => {
  const moved: Partial<OrderDetail> = {
    ...createFakePc().order(),
    garments: [{ id: 1, label: 'Prenda 1', location_id: 4, delivered_at: null, location: 'Lunes', code: 'P-LUN' }],
  };
  delete moved.locations;
  delete moved.summary;
  await saveDetail(db, moved as OrderDetail, CTX.now.toISOString());
  expect((await listOrders(db, {}, CTX)).orders[0].locations).toBe('P-LUN');
});

describe('tickets con QR por mandar', () => {
  const sent = async (userId: number, orderId: number) => {
    const id = await enqueueOrder(db, userId, { ...payload, request_key: `nc-prueba-aviso-${orderId}` }, `Clienta ${orderId}`, CTX.now.toISOString());
    await markSent(db, id, orderId, `NC-00000${orderId}`, CTX.now.toISOString());
    return id;
  };

  it('quedan anotados por usuario al llegar a la PC y se quitan al mandarlos', async () => {
    const id = await sent(1, 7);
    await sent(1, 8);
    await sent(2, 9);
    await markSent(db, id, 7, 'NC-000007', CTX.now.toISOString()); // repetir no lo duplica
    expect(await listTicketsDue(db, 1)).toEqual([
      { userId: 1, orderId: 7, folio: 'NC-000007', label: 'Clienta 7' },
      { userId: 1, orderId: 8, folio: 'NC-000008', label: 'Clienta 8' },
    ]);
    await clearTicketDue(db, 2, 7); // otra persona no lo quita
    await clearTicketDue(db, 1, 8);
    expect((await listTicketsDue(db, 1)).map((t) => t.orderId)).toEqual([7]);
  });

  it('un pedido cancelado o entregado deja de avisar', async () => {
    await sent(1, 7);
    for (const state of ['delivered', 'cancelled'] as const) {
      await saveDetail(db, { ...createFakePc().order(), state }, CTX.now.toISOString());
      expect(await listTicketsDue(db, 1)).toEqual([]);
    }
    await saveDetail(db, createFakePc().order(), CTX.now.toISOString());
    expect(await listTicketsDue(db, 1)).toHaveLength(1);
  });
});
