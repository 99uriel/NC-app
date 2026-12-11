import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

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
}

// Carga datos de la PC cuando la pantalla se abre, cuando cambia `key` y al jalar para
// actualizar. Al volver a una pantalla ya cargada refresca sin borrar lo que se ve.
export function useLoad<T>(load: () => Promise<T>, key: string | number, options: Options = {}) {
  const [state, setState] = useState<LoadState<T>>({ data: null, error: null, loading: true, refreshing: false });
  const loadRef = useRef(load);
  loadRef.current = load;
  const sequence = useRef(0);
  const lastKey = useRef<string | number | null>(null);

  const run = useCallback(async (mode: 'fresh' | 'silent' | 'pull') => {
    const id = ++sequence.current;
    setState((s) => ({
      data: mode === 'fresh' ? null : s.data,
      error: mode === 'silent' ? s.error : null,
      loading: mode === 'fresh',
      refreshing: mode === 'pull',
    }));
    try {
      const data = await loadRef.current();
      if (id === sequence.current) setState({ data, error: null, loading: false, refreshing: false });
    } catch (error) {
      if (id === sequence.current) {
        setState((s) => ({ data: s.data, error: errorText(error), loading: false, refreshing: false }));
      }
    }
  }, []);

  const { intervalMs, refresh } = options;
  useFocusEffect(
    useCallback(() => {
      const same = lastKey.current === key;
      lastKey.current = key;
      void run(same ? 'silent' : 'fresh');
      if (!intervalMs) return undefined;
      const timer = setInterval(() => void run('silent'), intervalMs);
      return () => clearInterval(timer);
    }, [run, intervalMs, key]),
  );

  const firstRefresh = useRef(refresh);
  useEffect(() => {
    if (refresh !== firstRefresh.current) void run('silent');
  }, [refresh, run]);

  const reload = useCallback(() => void run('pull'), [run]);
  const retry = useCallback(() => void run('fresh'), [run]);
  return { ...state, reload, retry };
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
