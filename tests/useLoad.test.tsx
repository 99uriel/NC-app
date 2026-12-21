import { useLayoutEffect } from 'react';
import { act, create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';

import { useLoad } from '../src/hooks/useLoad';

let mockFocused = true;

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useFocusEffect: (callback: () => void | (() => void)) => {
      const focused = mockFocused;
      useEffect(() => (focused ? callback() : undefined), [callback, focused]);
    },
  };
});
jest.mock('../src/auth/AuthProvider', () => ({ errorText: () => 'Error de prueba' }));

interface Props {
  load: () => Promise<string>;
  queryKey: string;
  refresh?: number;
  intervalMs?: number;
  offline?: boolean;
  reconnect?: () => void;
}

let result: ReturnType<typeof useLoad<string>>;
let tree: ReactTestRenderer | undefined;
const renders: { queryKey: string; data: string | null; loading: boolean }[] = [];

function Probe({ load, queryKey, refresh, intervalMs, offline, reconnect }: Props) {
  const view = useLoad(load, queryKey, { refresh, intervalMs, offline, reconnect });
  useLayoutEffect(() => {
    result = view;
    renders.push({ queryKey, data: view.data, loading: view.loading });
  });
  return null;
}

async function show(props: Props) {
  await act(async () => {
    if (tree) tree.update(<Probe {...props} />);
    else tree = create(<Probe {...props} />);
  });
}

function deferred() {
  let resolve!: (value: string) => void;
  const promise = new Promise<string>((accept) => { resolve = accept; });
  return { promise, resolve };
}

beforeEach(() => {
  mockFocused = true;
  renders.length = 0;
});

afterEach(async () => {
  await act(async () => tree?.unmount());
  tree = undefined;
  jest.useRealTimers();
});

it('aplaza recargas de sincronización hasta que la pantalla recupere el foco', async () => {
  const load = jest.fn().mockResolvedValue('pedidos');
  const props = { load, queryKey: 'pedidos' };
  await show({ ...props, refresh: 0 });

  mockFocused = false;
  await show({ ...props, refresh: 1 });
  await show({ ...props, refresh: 2 });
  expect(load).toHaveBeenCalledTimes(1);

  mockFocused = true;
  await show({ ...props, refresh: 2 });
  expect(load).toHaveBeenCalledTimes(2);
});

it('evita solapar sondeos y unifica avisos de sincronización durante una lectura', async () => {
  jest.useFakeTimers();
  const first = deferred();
  const load = jest.fn().mockResolvedValue('reciente').mockReturnValueOnce(first.promise);
  const props = { load, queryKey: 'listos', intervalMs: 1000 };
  await show({ ...props, refresh: 0 });
  await act(async () => jest.advanceTimersByTime(3000));
  await show({ ...props, refresh: 1 });
  await show({ ...props, refresh: 2 });
  expect(load).toHaveBeenCalledTimes(1);

  await act(async () => first.resolve('anterior'));
  expect(load).toHaveBeenCalledTimes(2);
  expect(result.data).toBe('reciente');
});

it('solo hace una lectura si cambian la clave y la versión en el mismo render', async () => {
  const load = jest.fn().mockResolvedValue('primera');
  await show({ load, queryKey: 'primera', refresh: 0 });
  await show({ load, queryKey: 'segunda', refresh: 1 });
  expect(load).toHaveBeenCalledTimes(2);
});

it('oculta la página anterior desde el primer render de búsqueda o paginación', async () => {
  const load = jest.fn().mockResolvedValue('primera');
  await show({ load, queryKey: 'primera' });

  const second = deferred();
  load.mockReturnValueOnce(second.promise);
  await show({ load, queryKey: 'segunda' });
  expect(renders.find((entry) => entry.queryKey === 'segunda')).toEqual({
    queryKey: 'segunda',
    data: null,
    loading: true,
  });
  await act(async () => second.resolve('segunda'));
  expect(result.data).toBe('segunda');
});

it('descarta una respuesta que llega después de que la pantalla pierde el foco', async () => {
  const first = deferred();
  const load = jest.fn().mockResolvedValue('con foco').mockReturnValueOnce(first.promise);
  const props = { load, queryKey: 'pedidos' };
  await show(props);

  mockFocused = false;
  await show(props);
  await act(async () => first.resolve('sin foco'));
  expect(result.data).toBeNull();

  mockFocused = true;
  await show(props);
  expect(result.data).toBe('con foco');
});

it('reutiliza la consulta en curso para actualizar al deslizar', async () => {
  const pending = deferred();
  const load = jest.fn().mockResolvedValue('actual').mockReturnValueOnce(pending.promise);
  await show({ load, queryKey: 'pedidos' });

  await act(async () => result.reload());
  expect(load).toHaveBeenCalledTimes(1);
  expect(result.refreshing).toBe(true);

  await act(async () => pending.resolve('resultado'));
  expect(result.data).toBe('resultado');
  expect(result.refreshing).toBe(false);
});

it('revalida la consulta al reconectar y conserva la copia local mientras llega la PC', async () => {
  const remote = deferred();
  const load = jest.fn().mockResolvedValueOnce('copia local').mockReturnValueOnce(remote.promise);
  const props = { load, queryKey: 'pedidos' };
  await show({ ...props, offline: true, refresh: 0 });
  expect(load).toHaveBeenCalledTimes(1);

  await show({ ...props, offline: false, refresh: 1 });
  expect(load).toHaveBeenCalledTimes(2);
  expect(result.data).toBe('copia local');
  expect(result.loading).toBe(false);

  await act(async () => remote.resolve('actualizado'));
  expect(result.data).toBe('actualizado');
  await show({ ...props, offline: true, refresh: 1 });
  expect(load).toHaveBeenCalledTimes(2);
});

it.each(['reload', 'retry'] as const)('al usar %s sin conexión lee la copia y comprueba la PC en paralelo', async (method) => {
  const reconnect = jest.fn();
  const cached = deferred();
  const load = jest.fn()
    .mockResolvedValueOnce('copia anterior')
    .mockReturnValueOnce(cached.promise)
    .mockResolvedValue('datos de la PC');
  const props = { load, queryKey: 'entregas', reconnect };
  await show({ ...props, offline: true });
  expect(reconnect).not.toHaveBeenCalled();

  await act(async () => result[method]());
  expect(load).toHaveBeenCalledTimes(2);
  expect(reconnect).toHaveBeenCalledTimes(1);
  expect(result.data).toBe('copia anterior');

  await act(async () => cached.resolve('copia local'));
  expect(result.data).toBe('copia local');
  await show({ ...props, offline: false });
  expect(result.data).toBe('datos de la PC');
  await act(async () => result[method]());
  expect(reconnect).toHaveBeenCalledTimes(1);
});
