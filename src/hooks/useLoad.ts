import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { errorText } from '../auth/AuthProvider';

interface LoadState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  refreshing: boolean;
}

interface Options {
  // Vuelve a pedir los datos cada tantos milisegundos mientras la pantalla está abierta.
  intervalMs?: number;
  // Al cambiar (por ejemplo, tras sincronizar), recarga sin borrar lo que se ve.
  refresh?: number;
  // Al recuperar la conexión, la pantalla visible vuelve a leer de la PC.
  offline?: boolean;
  // El gesto manual puede comprobar la conexión mientras se devuelve la copia local.
  reconnect?: () => void;
}

type LoadKey = string | number;
type LoadMode = 'silent' | 'pull' | 'retry';

interface Focus {
  key: LoadKey;
  refresh: number | undefined;
  offline: boolean | undefined;
  reading: boolean;
  queued: boolean;
}

const INITIAL_STATE = { data: null, error: null, loading: true, refreshing: false };

// Una lectura por clave y foco. Las actualizaciones de la copia que ocurren durante
// una lectura se agrupan en una sola lectura posterior.
export function useLoad<T>(load: () => Promise<T>, key: LoadKey, options: Options = {}) {
  const { intervalMs, refresh, offline, reconnect } = options;
  const [state, setState] = useState<{ key: LoadKey; result: LoadState<T> }>({ key, result: INITIAL_STATE });
  const latest = useRef({ load, refresh, offline, reconnect });
  const focus = useRef<Focus | null>(null);
  useLayoutEffect(() => {
    latest.current = { load, refresh, offline, reconnect };
  }, [load, refresh, offline, reconnect]);

  const run = useCallback(async function runForFocus(active: Focus, mode: LoadMode) {
    if (focus.current !== active) return;
    const reading = active.reading;
    if (reading && mode === 'silent') return;

    active.reading = true;
    setState((current) => {
      const previous = current.key === active.key ? current.result : INITIAL_STATE;
      const error = mode === 'silent' ? previous.error : null;
      const loading = previous.data === null;
      const refreshing = mode === 'pull';
      if (
        current.key === active.key && previous.error === error &&
        previous.loading === loading && previous.refreshing === refreshing
      ) return current;
      return { key: active.key, result: { data: previous.data, error, loading, refreshing } };
    });
    if (reading) return;

    try {
      const data = await latest.current.load();
      if (focus.current === active) {
        setState({ key: active.key, result: { data, error: null, loading: false, refreshing: false } });
      }
    } catch (error) {
      if (focus.current === active) {
        setState((current) => ({
          key: active.key,
          result: { data: current.result.data, error: errorText(error), loading: false, refreshing: false },
        }));
      }
    } finally {
      active.reading = false;
      if (focus.current === active && active.queued) {
        active.queued = false;
        void runForFocus(active, 'silent');
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      const active: Focus = {
        key, refresh: latest.current.refresh, offline: latest.current.offline, reading: false, queued: false,
      };
      focus.current = active;
      void run(active, 'silent');
      const timer = intervalMs ? setInterval(() => void run(active, 'silent'), intervalMs) : undefined;
      return () => {
        focus.current = null;
        if (timer !== undefined) clearInterval(timer);
      };
    }, [run, intervalMs, key]),
  );

  useEffect(() => {
    const active = focus.current;
    if (!active) return;
    const changed = active.refresh !== refresh;
    const reconnected = active.offline === true && offline === false;
    active.refresh = refresh;
    active.offline = offline;
    if (!changed && !reconnected) return;
    if (active.reading) active.queued = true;
    else void run(active, 'silent');
  }, [offline, refresh, run]);

  const runManual = useCallback((mode: 'pull' | 'retry') => {
    const active = focus.current;
    if (!active) return;
    void run(active, mode);
    if (latest.current.offline) latest.current.reconnect?.();
  }, [run]);
  const reload = useCallback(() => runManual('pull'), [runManual]);
  const retry = useCallback(() => runManual('retry'), [runManual]);
  const result = state.key === key ? state.result : INITIAL_STATE;
  return { ...result, reload, retry };
}
// Devuelve `value` después de que deje de cambiar por `delayMs`.
export function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
