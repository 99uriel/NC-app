// AuthProvider: entrar sin conexión con el último usuario, sincronizar al entrar y cerrar sesión.
import React, { useLayoutEffect } from 'react';
import { AppState } from 'react-native';
import { act, create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';

import { ApiError } from '../src/api/errors';
import type { NcUser, NewOrderPayload } from '../src/api/types';
import type { Db } from '../src/db/types';
import { CACHE_USER_KEY } from '../src/db/local';
import { readLastUser, saveLastUser, saveServerUrl, writeMeta } from '../src/db/meta';
import { enqueueOrder, outboxItem } from '../src/sync/outbox';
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
  reportQueue: jest.fn(),
};

jest.mock('../src/db', () => ({
  openDatabase: async () => mockDb,
  readServerUrl: async (d: Db) => (await d.first<{ value: string }>("SELECT value FROM local_meta WHERE key = 'server_url'"))?.value ?? null,
  saveServerUrl: async () => {},
}));
jest.mock('../src/api/client', () => ({ createClient: () => mockApi }));

/* eslint-disable import/first */
import { AuthProvider, useAuth, useSync } from '../src/auth/AuthProvider';
/* eslint-enable import/first */

const USER: NcUser = { id: 1, username: 'demo', name: 'Usuario Demo', role: 'nancy', roleLabel: 'Demo', permissions: {}, notices: false };
const offlineError = () => new ApiError('network', null, 'sin red');

let state: ReturnType<typeof useAuth>;
let sync: ReturnType<typeof useSync>;
function SyncProbe() {
  const info = useSync();
  useLayoutEffect(() => { sync = info; }, [info]);
  return null;
}
let renders = 0;
function Probe() {
  const auth = useAuth();
  renders += 1;
  useLayoutEffect(() => { state = auth; }, [auth]);
  return null;
}

const mounted: ReactTestRenderer[] = [];
async function start() {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      <AuthProvider>
        <Probe />
        <SyncProbe />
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
    expect(mockApi.me.mock.calls[0]).toEqual([2500]);
    expect(sync.running).toBe(false);
  });

  it('al volver a la app al día siguiente, "hoy" ya es el día nuevo', async () => {
    // Solo se adelanta el reloj (Date); los temporizadores siguen reales.
    jest.useFakeTimers({
      doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame',
        'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval',
        'setTimeout', 'clearTimeout'],
    });
    jest.setSystemTime(new Date('2026-12-11T23:00:00Z')); // 17:00 en Monterrey
    try {
      await saveServerUrl(mockDb, 'https://192.168.1.50:8443');
      await saveLastUser(mockDb, { user: USER, timezone: 'America/Monterrey' });
      mockApi.me.mockRejectedValue(offlineError());
      await start();
      expect(state.day).toBe('2026-12-11');
      jest.setSystemTime(new Date('2026-12-12T15:00:00Z')); // 9:00 del día siguiente
      // AppState ya viene simulado: se toma el último aviso que registró la app.
      const onChange = (AppState.addEventListener as jest.Mock).mock.calls.at(-1)[1] as (next: string) => void;
      await act(async () => onChange('active'));
      expect(state.day).toBe('2026-12-12');
    } finally {
      jest.useRealTimers();
    }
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
    expect(sync.lastSync).not.toBeNull();
    expect(mockApi.me).toHaveBeenCalledTimes(1);
    const saved = await readLastUser<Record<string, unknown>>(mockDb);
    expect(saved).toEqual({ user: USER, timezone: 'America/Monterrey' });
    expect(JSON.stringify(saved)).not.toMatch(/password|csrf/);
  });

  it('lee la copia del usuario desconectado sin iniciar una petición por pantalla', async () => {
    await saveServerUrl(mockDb, 'https://192.168.1.50:8443');
    await saveLastUser(mockDb, { user: USER, timezone: 'America/Monterrey' });
    await writeMeta(mockDb, CACHE_USER_KEY, String(USER.id));
    mockApi.me.mockRejectedValue(offlineError());
    await start();

    const online = jest.fn();
    const fromCache = jest.fn(async () => ['pedido ficticio']);
    await expect(state.read(online, fromCache)).resolves.toEqual(['pedido ficticio']);
    expect(fromCache).toHaveBeenCalledTimes(1);
    expect(online).not.toHaveBeenCalled();
  });

  it('omite la copia de otra cuenta y vuelve a usar el servidor si responde', async () => {
    await saveServerUrl(mockDb, 'https://192.168.1.50:8443');
    await saveLastUser(mockDb, { user: USER, timezone: 'America/Monterrey' });
    await writeMeta(mockDb, CACHE_USER_KEY, '2');
    mockApi.me.mockRejectedValue(offlineError());
    await start();

    const fromCache = jest.fn(async () => ['pedido de otra cuenta']);
    const online = jest.fn(async () => ['pedido de esta cuenta']);
    await act(async () => {
      expect(await state.read(online, fromCache)).toEqual(['pedido de esta cuenta']);
    });
    expect(fromCache).not.toHaveBeenCalled();
    expect(online).toHaveBeenCalledTimes(1);
    expect(state.offline).toBe(false);
  });

  it('un fallo anterior no vuelve a marcar sin conexión si ya hubo una respuesta de la PC', async () => {
    await saveServerUrl(mockDb, 'https://192.168.1.50:8443');
    mockApi.me.mockResolvedValue({ user: USER, day: '2026-12-09', timezone: 'America/Monterrey' });
    mockApi.config.mockResolvedValue({ locations: [], catalog: [], workers: [] });
    mockApi.orders.mockResolvedValue({ orders: [], more: false });
    await start();

    let failEarlier!: (error: ApiError) => void;
    const earlier = state.read(() => new Promise<string>((_, reject) => { failEarlier = reject; }), async () => 'copia local');
    await act(async () => {
      expect(await state.read(async () => 'respuesta de la PC', async () => null)).toBe('respuesta de la PC');
      failEarlier(offlineError());
      expect(await earlier).toBe('copia local');
    });
    expect(state.offline).toBe(false);
  });

  it('un pedido guardado mientras se descarga sale al terminar, sin esperar el siguiente minuto', async () => {
    await saveServerUrl(mockDb, 'https://192.168.1.50:8443');
    mockApi.me.mockResolvedValue({ user: USER, day: '2026-12-09', timezone: 'America/Monterrey' });
    mockApi.orders.mockResolvedValue({ orders: [], more: false });
    mockApi.createOrder.mockResolvedValue({ id: 5, folio: 'NC-000005', state: 'pending', due_local: '2026-12-11T12:00',
      due_at: '2026-12-11T18:00:00+00:00', created_at: '2026-12-09T16:00:00+00:00', name: 'Clienta Ficticia', summary: null, locations: null, client_id: null });
    let finishDownload!: (config: unknown) => void;
    mockApi.config.mockImplementationOnce(() => new Promise((resolve) => { finishDownload = resolve; }));
    await start(); // la primera vuelta ya subió la cola (vacía) y está descargando
    await enqueueOrder(mockDb, USER.id, { request_key: 'nc-clave-tarde-0001' } as NewOrderPayload, 'Clienta Ficticia', new Date().toISOString());
    await act(async () => {
      const uploads = [state.syncNow(false), state.syncNow(false)];
      finishDownload({ locations: [], catalog: [], workers: [] });
      await Promise.all(uploads);
    });
    expect(mockApi.createOrder).toHaveBeenCalledTimes(1);
    expect((await outboxItem(mockDb, 1, 'nc-clave-tarde-0001'))?.order_id).toBe(5);
    expect(sync).toMatchObject({ running: false, pending: 0 });
  });

  it('sincronizar no vuelve a dibujar las pantallas que no muestran la sincronización', async () => {
    await saveServerUrl(mockDb, 'https://192.168.1.50:8443');
    mockApi.me.mockResolvedValue({ user: USER, day: '2026-12-09', timezone: 'America/Monterrey' });
    mockApi.config.mockResolvedValue({ locations: [], catalog: [], workers: [] });
    mockApi.orders.mockResolvedValue({ orders: [], more: false });
    await start();
    renders = 0;
    await act(async () => state.syncNow());
    expect(renders).toBe(0);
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
