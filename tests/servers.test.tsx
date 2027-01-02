// Dos PC con el mismo número de usuario (la real y una copia de prueba): nada pasa de una a otra.
import React, { useLayoutEffect } from 'react';
import { Alert } from 'react-native';
import { act, create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';

import { ApiError } from '../src/api/errors';
import type { NcUser, NewOrderPayload } from '../src/api/types';
import type { Db } from '../src/db/types';
import { readServerUrl, saveLastUser, saveServerUrl } from '../src/db/meta';
import { sameServer, serverDbName } from '../src/db/servers';
import { savePendingDelivery } from '../src/sync/deliveries';
import { savePendingExpense } from '../src/sync/expenses';
import { enqueueOrder, listOutbox, pendingItems } from '../src/sync/outbox';
import { savePending } from '../src/sync/payments';
import { unsentCount } from '../src/sync/engine';
import { createTestDb } from './helpers/testDb';

const REAL = 'https://192.168.1.50:8443';
const COPY = 'https://192.168.1.50:8444';
const user = (name: string): NcUser => ({ id: 1, username: 'demo', name, role: 'admin', roleLabel: 'Demo', permissions: {}, notices: false });

const mockFiles = new Map<string, Db>();
const mockFile = async (name = 'principal') => {
  if (!mockFiles.has(name)) mockFiles.set(name, await createTestDb());
  return mockFiles.get(name)!;
};
const mockMakePc = (name: string) => {
  const session = { user: user(name), csrf: 'x', day: '2026-12-29', timezone: 'America/Monterrey' };
  const order = async () => ({ id: 5, folio: 'NC-000005', state: 'pending', due_local: '2026-12-30T12:00', due_at: '2026-12-30T18:00:00+00:00',
    created_at: '2026-12-29T16:00:00+00:00', name: 'Clienta Ficticia', summary: null, locations: null, client_id: null });
  return {
    session,
    me: jest.fn(async () => session),
    login: jest.fn(async () => session),
    logout: jest.fn(async () => {}),
    config: jest.fn(async () => ({ locations: [], catalog: [], workers: [] })),
    orders: jest.fn(async () => ({ orders: [], more: false })),
    order: jest.fn(),
    createOrder: jest.fn(order),
    addPayment: jest.fn(order),
    addExpense: jest.fn(async () => ({ id: 3 })),
    deliver: jest.fn(order),
    reportQueue: jest.fn(),
  };
};
let mockPcs: Record<string, ReturnType<typeof mockMakePc>>;

jest.mock('../src/db', () => ({ openDatabase: jest.fn((name?: string) => mockFile(name)) }));
jest.mock('../src/api/client', () => ({ createClient: ({ baseUrl }: { baseUrl: string }) => mockPcs[baseUrl] }));

/* eslint-disable import/first */
import { AuthProvider, errorText, useAuth } from '../src/auth/AuthProvider';
import { confirmServerChange } from '../src/auth/confirmServerChange';
import { openDatabase } from '../src/db';
/* eslint-enable import/first */

let state: ReturnType<typeof useAuth>;
function Probe() {
  const auth = useAuth();
  useLayoutEffect(() => { state = auth; }, [auth]);
  return null;
}
const mounted: ReactTestRenderer[] = [];
async function start() {
  await act(async () => { mounted.push(create(<AuthProvider><Probe /></AuthProvider>)); });
  await act(async () => {});
}
const login = (url: string) => act(async () => { await state.login(url, 'demo', 'inventada'); });
const logout = () => act(async () => { await state.logout(); });
const capture = (db: Db, key: string) =>
  enqueueOrder(db, 1, { request_key: key } as NewOrderPayload, 'Clienta Ficticia', '2026-12-29T16:00:00.000Z');

beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.clear();
  mockPcs = { [REAL]: mockMakePc('Real'), [COPY]: mockMakePc('Copia') };
});
afterEach(() => { for (const tree of mounted.splice(0)) act(() => tree.unmount()); });

const waiting = async (db: Db) => {
  await capture(db, 'nc-pedido-real-0001');
  await savePending(db, { userId: 1, orderId: 7, folio: 'NC-000007', payload: { request_key: 'nc-cobro-real-0001', version: 1 } } as never);
  await savePendingExpense(db, { userId: 1, payload: { request_key: 'nc-gasto-real-0001' } } as never);
  await savePendingDelivery(db, { userId: 1, orderId: 8, folio: 'NC-000008', name: 'Clienta Ficticia', version: 2, reason: '' });
};

it('lo capturado para la PC real no se sube a la copia y sale al volver a la real', async () => {
  // Celular ya instalado con la versión anterior: solo tiene la dirección guardada.
  const main = await mockFile();
  await saveServerUrl(main, REAL);
  await waiting(main);
  mockPcs[REAL].me.mockRejectedValue(new ApiError('unauthorized', 401, 'vencida'));
  await start();
  expect(state.db).toBe(main);

  await login(COPY);
  await act(async () => state.syncNow());
  expect(state.user?.name).toBe('Copia');
  expect(state.db).not.toBe(main);
  for (const send of ['createOrder', 'addPayment', 'addExpense', 'deliver'] as const) expect(mockPcs[COPY][send]).not.toHaveBeenCalled();
  expect(await unsentCount(main)).toBe(4);

  // Al revés: lo inventado en la copia tampoco llega a la real.
  mockPcs[COPY].me.mockRejectedValue(new ApiError('network', null, 'sin red'));
  await capture(state.db!, 'nc-pedido-copia-001');
  await logout();
  mockPcs[REAL].me.mockResolvedValue(mockPcs[REAL].session);
  await login(REAL);
  expect(state.db).toBe(main);
  expect(mockPcs[REAL].createOrder.mock.calls).toEqual([[{ request_key: 'nc-pedido-real-0001' }]]);
  expect(mockPcs[REAL].addPayment).toHaveBeenCalledTimes(1);
  expect(mockPcs[REAL].addExpense).toHaveBeenCalledTimes(1);
  expect(mockPcs[REAL].deliver.mock.calls).toEqual([[8, 2, '']]);
  expect(await pendingItems(main, 1)).toHaveLength(0);
});

it('al reabrir sin conexión usa el archivo y el usuario de la última PC', async () => {
  await start();
  await login(REAL);
  await logout();
  await login(COPY);
  await saveLastUser(await mockFile(), { user: user('Real'), timezone: null });
  act(() => mounted.pop()!.unmount());
  mockPcs[COPY].me.mockRejectedValue(new ApiError('network', null, 'sin red'));
  await start();
  expect(await readServerUrl(await mockFile())).toBe(COPY);
  expect(state).toMatchObject({ status: 'signedIn', offline: true, serverUrl: COPY });
  expect(state.user?.name).toBe('Copia');
  expect(state.db).toBe(await mockFile(serverDbName(COPY)));
});

it('si no se puede abrir el archivo de la otra PC, no entra ni cambia de dirección', async () => {
  await start();
  await login(REAL);
  await logout();
  jest.mocked(openDatabase).mockRejectedValueOnce(new Error('disco lleno'));
  await act(async () => { await expect(state.login(COPY, 'demo', 'inventada')).rejects.toThrow('disco lleno'); });
  expect(state).toMatchObject({ status: 'signedOut', serverUrl: REAL });
  expect(await readServerUrl(await mockFile())).toBe(REAL);
  await login(COPY); // el siguiente intento sí lo abre
  expect(state.status).toBe('signedIn');
});

it('avisa antes de cambiar de PC solo si falta algo por subir', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const db = await createTestDb();
  await expect(confirmServerChange(db, REAL, COPY)).resolves.toBe(true);
  await waiting(db);
  await expect(confirmServerChange(db, REAL, '192.168.1.50:8443/')).resolves.toBe(true);
  expect(alert).not.toHaveBeenCalled();
  for (const [button, answer] of [[0, false], [1, true]] as const) {
    const asked = confirmServerChange(db, REAL, COPY);
    await act(async () => {});
    expect(alert.mock.lastCall![1]).toContain('Faltan 4 capturas por subir a https://192.168.1.50:8443');
    alert.mock.lastCall![2]![button].onPress!();
    await expect(asked).resolves.toBe(answer);
  }
  expect(await listOutbox(db, 1)).toHaveLength(1);
});

it('cada dirección tiene su archivo y el puerto 443 es el de siempre', () => {
  expect(serverDbName(REAL)).toBe('nc-operativo-192.168.1.50_3a8443.db');
  expect(serverDbName(COPY)).not.toBe(serverDbName(REAL));
  expect(sameServer('https://PC.local', 'https://pc.local:443')).toBe(true);
});

it('un error inesperado dice su causa', () => {
  expect(errorText(new Error('database disk image is malformed'))).toBe('Ocurrió un error inesperado. Detalle: database disk image is malformed');
});
