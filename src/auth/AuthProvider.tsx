import type { SQLiteDatabase } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { createClient } from '../api/client';
import type { NcClient, NcUser } from '../api/client';
import { ApiError, messageForUser } from '../api/errors';
import { normalizeServerUrl, ServerUrlError } from '../config/serverUrl';
import { countTables, openDatabase, readServerUrl, saveServerUrl } from '../db';

type Status = 'loading' | 'signedOut' | 'signedIn';

interface AuthState {
  status: Status;
  user: NcUser | null;
  // Hoy en la zona del taller, según el servidor.
  day: string | null;
  timezone: string | null;
  serverUrl: string | null;
  tableCount: number | null;
  startupError: string | null;
  login: (serverUrl: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  // Ejecuta una llamada a la PC. Si la sesión venció (401), cierra la sesión local.
  request: <T,>(call: (client: NcClient) => Promise<T>) => Promise<T>;
  can: (permission: string) => boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function errorText(error: unknown): string {
  if (error instanceof ServerUrlError) return error.message;
  if (error instanceof ApiError) return messageForUser(error);
  return 'Ocurrió un error inesperado.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<NcUser | null>(null);
  const [serverUrl, setServerUrl] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [timezone, setTimezone] = useState<string | null>(null);
  const [tableCount, setTableCount] = useState<number | null>(null);
  const [startupError, setStartupError] = useState<string | null>(null);
  const db = useRef<SQLiteDatabase | null>(null);
  const client = useRef<NcClient | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const opened = await openDatabase();
        db.current = opened;
        const tables = await countTables(opened);
        const saved = await readServerUrl(opened);
        if (!active) return;
        setTableCount(tables);
        setServerUrl(saved);
        if (saved) {
          // La sesión puede seguir vigente (dura 12 horas): se comprueba con la PC.
          try {
            const c = createClient({ baseUrl: saved });
            const session = await c.me();
            if (!active) return;
            client.current = c;
            setUser(session.user);
            setDay(session.day);
            setTimezone(session.timezone);
            setStatus('signedIn');
            return;
          } catch {
            // Sin sesión o sin conexión: se pide iniciar sesión.
          }
        }
        if (active) setStatus('signedOut');
      } catch {
        if (!active) return;
        setStartupError('No se pudo abrir la base de datos del celular.');
        setStatus('signedOut');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (address: string, username: string, password: string) => {
    const url = normalizeServerUrl(address);
    const c = createClient({ baseUrl: url });
    const session = await c.login(username.trim(), password);
    client.current = c;
    if (db.current) await saveServerUrl(db.current, url);
    setServerUrl(url);
    setUser(session.user);
    setDay(session.day);
    setTimezone(session.timezone);
    setStatus('signedIn');
  }, []);

  const logout = useCallback(async () => {
    try {
      await client.current?.logout();
    } catch {
      // Aunque la PC no responda, la sesión local se cierra.
    }
    client.current = null;
    setUser(null);
    setStatus('signedOut');
  }, []);

  const request = useCallback(async <T,>(call: (c: NcClient) => Promise<T>): Promise<T> => {
    const c = client.current;
    if (!c) throw new ApiError('unauthorized', 401, 'Sin sesión.');
    try {
      return await call(c);
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'unauthorized') {
        client.current = null;
        setUser(null);
        setStatus('signedOut');
      }
      throw error;
    }
  }, []);

  const can = useCallback(
    (permission: string) => Boolean(user && Object.prototype.hasOwnProperty.call(user.permissions, permission)),
    [user],
  );

  const value = useMemo<AuthState>(
    () => ({ status, user, day, timezone, serverUrl, tableCount, startupError, login, logout, request, can }),
    [status, user, day, timezone, serverUrl, tableCount, startupError, login, logout, request, can],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth debe usarse dentro de AuthProvider.');
  return value;
}
