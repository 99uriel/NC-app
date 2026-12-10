/**
 * @jest-environment node
 */
// Gastos del taller: reglas y que un reintento no duplique el gasto en la PC.
import { ApiError } from '../src/api/errors';
import type { ExpensePayload } from '../src/api/types';
import { buildExpense } from '../src/orders/expense';
import { syncAll } from '../src/sync/engine';
import type { SyncApi } from '../src/sync/engine';
import { listPendingExpenses, savePendingExpense, sendExpense } from '../src/sync/expenses';
import { createTestDb } from './helpers/testDb';

const TODAY = '2026-12-10';
const KEY = 'nc-gasto-prueba-0001';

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
    expect(buildExpense({ category: '  Hilos   y botones ', date: TODAY, amount: '1,250.5' }, TODAY, KEY)).toEqual({
      category: 'Hilos y botones', date: TODAY, amount_minor: 125050, request_key: KEY,
    });
  });

  it.each([
    [{ category: '', date: TODAY, amount: '10' }, /concepto/],
    [{ category: 'x'.repeat(81), date: TODAY, amount: '10' }, /concepto/],
    [{ category: 'Luz', date: '10/12/2026', amount: '10' }, /fecha/],
    [{ category: 'Luz', date: '2026-12-11', amount: '10' }, /futura/],
    [{ category: 'Luz', date: TODAY, amount: '0' }, /monto/],
    [{ category: 'Luz', date: TODAY, amount: 'diez' }, /monto/],
  ])('rechaza %o', (form, message) => {
    expect(() => buildExpense(form, TODAY, KEY)).toThrow(message);
  });
});

describe('gasto sin duplicados', () => {
  const item = { userId: 1, payload: buildExpense({ category: 'Hilos', date: TODAY, amount: '150' }, TODAY, KEY) };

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

    const api = { me: async () => ({}), addExpense: pc.addExpense } as unknown as SyncApi;
    const sync = await syncAll({ db, api, userId: 1, pull: false });
    expect(sync.expenses).toBe(1);
    expect(pc.rows).toHaveLength(1);
    expect(await listPendingExpenses(db, 1)).toEqual([]);
  });

  it('si la PC lo rechaza queda para revisar y no se reintenta solo', async () => {
    const db = await createTestDb();
    await savePendingExpense(db, item);
    const refuse = { addExpense: async () => { throw new ApiError('forbidden', 403, 'Sin permiso.'); } };
    expect((await sendExpense(db, refuse, item)).status).toBe('failed');
    const addExpense = jest.fn();
    await syncAll({ db, api: { me: async () => ({}), addExpense } as unknown as SyncApi, userId: 1, pull: false });
    expect(addExpense).not.toHaveBeenCalled();
    expect((await listPendingExpenses(db, 1))[0].error).toBe('Sin permiso.');
  });
});
