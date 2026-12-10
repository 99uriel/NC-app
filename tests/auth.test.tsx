// AuthProvider: entrar sin conexión con el último usuario, sincronizar al entrar y cerrar sesión.
import React from 'react';
import { act, create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';

import { ApiError } from '../src/api/errors';
import type { NcUser } from '../src/api/types';
import type { Db } from '../src/db/types';
import { readLastUser, saveLastUser, saveServerUrl } from '../src/db/meta';
import { createTestDb } from './helpers/testDb';

let mockDb: Db;
const mockApi = {
  me: jest.fn(),
  login: jest.fn(),
  logout: jest.fn(async () => {}),
  config: jest.fn(),
  orders: jest.fn(),
  order: jest.fn(),
  createOrder: jest.fn(),
};

jest.mock('../src/db', () => ({
  openDatabase: async () => mockDb,
  countTables: async () => 0,
  readServerUrl: async (d: Db) => (await d.first<{ value: string }>("SELECT value FROM local_meta WHERE key = 'server_url'"))?.value ?? null,
  saveServerUrl: async () => {},
}));
jest.mock('../src/api/client', () => ({ createClient: () => mockApi }));

/* eslint-disable import/first */
import { AuthProvider, useAuth } from '../src/auth/AuthProvider';
/* eslint-enable import/first */

const USER: NcUser = { id: 1, username: 'demo', name: 'Usuario Demo', role: 'nancy', roleLabel: 'Demo', permissions: {}, notices: false };
const offlineError = () => new ApiError('network', null, 'sin red');

let state: ReturnType<typeof useAuth>;
function Probe() {
  state = useAuth();
  return null;
}

const mounted: ReactTestRenderer[] = [];
async function start() {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
  });
  mounted.push(tree);
  await act(async () => {});
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockDb = await createTestDb();
});

afterEach(() => {
  for (const tree of mounted.splice(0)) act(() => tree.unmount());
});

describe('sesión y sincronización', () => {
  it('sin conexión entra con el último usuario guardado y lo marca', async () => {
    await saveServerUrl(mockDb, 'https://192.168.1.50:8443');
    await saveLastUser(mockDb, { user: USER, timezone: 'America/Monterrey' });
    mockApi.me.mockRejectedValue(offlineError());
    await start();
    expect(state.status).toBe('signedIn');
    expect(state.user?.name).toBe('Usuario Demo');
    expect(state.offline).toBe(true);
    expect(state.day).toMatch(/^\d{4}-\d\d-\d\d$/);
    // Intentó sincronizar al entrar y siguió sin conexión.
    expect(mockApi.me.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(state.sync.running).toBe(false);
  });

  it('sin usuario guardado y sin conexión pide iniciar sesión', async () => {
    await saveServerUrl(mockDb, 'https://192.168.1.50:8443');
    mockApi.me.mockRejectedValue(offlineError());
    await start();
    expect(state.status).toBe('signedOut');
    expect(state.lastUserName).toBeNull();
  });

  it('la sesión vencida no deja entrar sin conexión (la PC sí respondió)', async () => {
    await saveServerUrl(mockDb, 'https://192.168.1.50:8443');
    await saveLastUser(mockDb, { user: USER, timezone: 'America/Monterrey' });
    mockApi.me.mockRejectedValue(new ApiError('unauthorized', 401, 'vencida'));
    await start();
    expect(state.status).toBe('signedOut');
    // Pero el botón para seguir sin conexión queda disponible.
    expect(state.lastUserName).toBe('Usuario Demo');
    // Después se queda sin red y entra con la copia local.
    mockApi.me.mockRejectedValue(offlineError());
    await act(async () => state.loginOffline());
    expect(state.status).toBe('signedIn');
    expect(state.offline).toBe(true);
  });

  it('con conexión guarda el usuario (sin contraseña) y descarga la copia', async () => {
    await saveServerUrl(mockDb, 'https://192.168.1.50:8443');
    mockApi.me.mockResolvedValue({ user: USER, csrf: 'x', day: '2026-12-09', timezone: 'America/Monterrey' });
    mockApi.config.mockResolvedValue({ locations: [], catalog: [], workers: [] });
    mockApi.orders.mockResolvedValue({ orders: [], more: false });
    await start();
    expect(state.status).toBe('signedIn');
    expect(state.offline).toBe(false);
    expect(state.sync.lastSync).not.toBeNull();
    const saved = await readLastUser<Record<string, unknown>>(mockDb);
    expect(saved).toEqual({ user: USER, timezone: 'America/Monterrey' });
    expect(JSON.stringify(saved)).not.toMatch(/password|csrf/);
  });

  it('cerrar sesión quita la entrada sin conexión', async () => {
    await saveServerUrl(mockDb, 'https://192.168.1.50:8443');
    await saveLastUser(mockDb, { user: USER, timezone: 'America/Monterrey' });
    mockApi.me.mockRejectedValue(offlineError());
    await start();
    await act(async () => {
      await state.logout();
    });
    expect(state.status).toBe('signedOut');
    expect(state.lastUserName).toBeNull();
    expect(await readLastUser(mockDb)).toBeNull();
  });
});
