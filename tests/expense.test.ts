/**
 * @jest-environment node
 */
// Gastos del taller: reglas y que un reintento no duplique el gasto en la PC.
import { ApiError } from '../src/api/errors';
import type { ExpensePayload } from '../src/api/types';
import { buildExpense } from '../src/orders/expense';
import { syncAll } from '../src/sync/engine';
import type { SyncApi } from '../src/sync/engine';
import { clearPendingExpense, listPendingExpenses, savePendingExpense, sendExpense } from '../src/sync/expenses';
import { createTestDb } from './helpers/testDb';

const TODAY = '2026-12-10';
const KEY = 'nc-gasto-prueba-0001';
const FORM = { category: 'materials', method: 'transfer', concept: 'Hilos', date: TODAY, amount: '150' };

// Copia de record_expense: misma clave y mismo cuerpo -> mismo gasto; otro cuerpo -> 409.
function fakePc() {
  const rows: { id: number; key: string; body: string }[] = [];
  return {
    rows,
    async addExpense(payload: ExpensePayload) {
      const body = JSON.stringify(payload, Object.keys(payload).sort());
      const prior = rows.find((r) => r.key === payload.request_key);
      if (prior) {
        if (prior.body !== body) throw new ApiError('conflict', 409, 'Ese intento ya corresponde a otro gasto.');
        return { id: prior.id };
      }
      rows.push({ id: rows.length + 1, key: payload.request_key, body });
      return { id: rows.length };
    },
  };
}

describe('reglas del gasto', () => {
  it('limpia el concepto y convierte el monto a centavos', () => {
    expect(buildExpense({ ...FORM, concept: '  Hilos   y botones ', amount: '1,250.5' }, TODAY, KEY)).toEqual({
      category: 'materials', method: 'transfer', concept: 'Hilos y botones', date: TODAY, amount_minor: 125050, request_key: KEY,
    });
  });

  it.each([
    [{ category: 'Hilos' }, /categoría/],
    [{ method: 'cash' }, /corte/],
    [{ concept: 'x'.repeat(151) }, /concepto/],
    [{ date: '10/12/2026' }, /fecha/],
    [{ date: '2026-02-30' }, /fecha/],
    [{ date: '2026-12-11' }, /futura/],
    [{ amount: '0' }, /monto/],
    [{ amount: 'diez' }, /monto/],
    [{ amount: '10000000' }, /máximo/],
  ])('rechaza %o', (form, message) => {
    expect(() => buildExpense({ ...FORM, ...form }, TODAY, KEY)).toThrow(message);
  });
});

describe('gasto sin duplicados', () => {
  const item = { userId: 1, payload: buildExpense(FORM, TODAY, KEY) };

  it('un gasto previo al catálogo se reenvía con su cuerpo original', async () => {
    const db = await createTestDb();
    const legacy = { userId: 1, payload: { category: 'Hilos', date: TODAY, amount_minor: 15000, request_key: KEY } };
    await savePendingExpense(db, legacy);
    const addExpense = jest.fn(async () => ({ id: 1 }));
    await syncAll({ db, api: { me: async () => ({ user: { id: 1 } }), addExpense } as unknown as SyncApi, userId: 1, pull: false });
    expect(addExpense).toHaveBeenCalledWith(legacy.payload);
    expect(await listPendingExpenses(db, 1)).toEqual([]);
  });

  it('si se corta después de que la PC lo guardó, al sincronizar no se duplica', async () => {
    const db = await createTestDb();
    const pc = fakePc();
    await savePendingExpense(db, item);
    const flaky = {
      addExpense: async (p: ExpensePayload) => {
        await pc.addExpense(p);
        throw new ApiError('network', null, 'se cortó');
      },
    };
    expect((await sendExpense(db, flaky, item)).status).toBe('pending');
    expect(await listPendingExpenses(db, 1)).toHaveLength(1);

    const api = { me: async () => ({ user: { id: 1 } }), addExpense: pc.addExpense } as unknown as SyncApi;
    const sync = await syncAll({ db, api, userId: 1, pull: false });
    expect(sync.expenses).toBe(1);
    expect(pc.rows).toHaveLength(1);
    expect(await listPendingExpenses(db, 1)).toEqual([]);
  });

  it('un rechazo que llega tarde no revive un gasto que ya se envió o se descartó', async () => {
    const db = await createTestDb();
    await savePendingExpense(db, item);
    const late = { addExpense: async () => {
      await clearPendingExpense(db, KEY); // otra vuelta ya lo confirmó
      throw new ApiError('forbidden', 403, 'Sin permiso.');
    } };
    await sendExpense(db, late, item);
    expect(await listPendingExpenses(db, 1)).toEqual([]);
  });

  it('si la PC lo rechaza queda para revisar y no se reintenta solo', async () => {
    const db = await createTestDb();
    await savePendingExpense(db, item);
    const refuse = { addExpense: async () => { throw new ApiError('forbidden', 403, 'Sin permiso.'); } };
    expect((await sendExpense(db, refuse, item)).status).toBe('failed');
    const addExpense = jest.fn();
    await syncAll({ db, api: { me: async () => ({ user: { id: 1 } }), addExpense } as unknown as SyncApi, userId: 1, pull: false });
    expect(addExpense).not.toHaveBeenCalled();
    expect((await listPendingExpenses(db, 1))[0].error).toBe('Sin permiso.');
  });
});
