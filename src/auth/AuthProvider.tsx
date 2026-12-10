import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AppState } from 'react-native';

import { createClient } from '../api/client';
import type { NcClient, NcUser } from '../api/client';
import { ApiError, messageForUser } from '../api/errors';
import { normalizeServerUrl, ServerUrlError } from '../config/serverUrl';
import { countTables, openDatabase, readServerUrl, saveServerUrl } from '../db';
import type { Db } from '../db';
import { LAST_USER_KEY } from '../db/local';
import { deleteMeta, readLastSync, readLastUser, saveLastUser } from '../db/meta';
import { dayInZone } from '../format';
import type { CacheContext } from '../sync/cache';
import { syncAll } from '../sync/engine';
import { isOffline, withFallback } from '../sync/fallback';
import { countByStatus } from '../sync/outbox';
import { listPendingExpenses } from '../sync/expenses';
import { listPending } from '../sync/payments';

type Status = 'loading' | 'signedOut' | 'signedIn';

// Lo que se guarda del último usuario para abrir sin conexión. Nunca contraseña ni token.
interface LastUser {
  user: NcUser;
  timezone: string | null;
}

export interface SyncInfo {
  running: boolean;
  pending: number;
  needsReview: number;
  lastSync: string | null;
  error: string | null;
  // Cambia cada vez que la cola o la copia local cambian: sirve de llave para recargar pantallas.
  version: number;
}

interface AuthState {
  status: Status;
  user: NcUser | null;
  // Hoy en la zona del taller, según el servidor (o el reloj del celular sin conexión).
  day: string | null;
  timezone: string | null;
  serverUrl: string | null;
  tableCount: number | null;
  startupError: string | null;
  // La última llamada a la PC no llegó: se está mostrando la copia local.
  offline: boolean;
  db: Db | null;
  sync: SyncInfo;
  // Nombre del último usuario, si se puede entrar sin conexión.
  lastUserName: string | null;
  login: (serverUrl: string, username: string, password: string) => Promise<void>;
  loginOffline: () => void;
  logout: () => Promise<void>;
  // Ejecuta una llamada a la PC. Si la sesión venció (401), cierra la sesión local.
  request: <T,>(call: (client: NcClient) => Promise<T>) => Promise<T>;
  // Lectura: la PC y, si no hay conexión, la copia local.
  read: <T,>(online: (client: NcClient) => Promise<T>, offline: (db: Db, ctx: CacheContext) => Promise<T | null>) => Promise<T>;
  can: (permission: string) => boolean;
  syncNow: (pull?: boolean) => Promise<void>;
  refreshQueue: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

// Mientras haya algo por enviar o no haya conexión, se vuelve a intentar cada minuto.
const RETRY_MS = 60_000;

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
  const [offline, setOffline] = useState(false);
  const [db, setDb] = useState<Db | null>(null);
  const [lastUser, setLastUser] = useState<LastUser | null>(null);
  const [sync, setSync] = useState<SyncInfo>({ running: false, pending: 0, needsReview: 0, lastSync: null, error: null, version: 0 });
  const client = useRef<NcClient | null>(null);
  const running = useRef(false);
  const live = useRef({ db, user, offline, pending: 0 });
  useEffect(() => {
    live.current = { db, user, offline, pending: sync.pending };
  }, [db, user, offline, sync.pending]);

  const enter = useCallback((c: NcClient, u: NcUser, tz: string | null, today: string | null, noNetwork: boolean) => {
    client.current = c;
    setUser(u);
    setTimezone(tz);
    setDay(today ?? dayInZone(new Date(), tz));
    setOffline(noNetwork);
    setStatus('signedIn');
  }, []);

  const signOutLocal = useCallback(() => {
    client.current = null;
    setUser(null);
    setStatus('signedOut');
  }, []);

  const remember = useCallback(async (opened: Db | null, u: NcUser, tz: string | null) => {
    const saved: LastUser = { user: u, timezone: tz };
    setLastUser(saved);
    if (opened) await saveLastUser(opened, saved);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const opened = await openDatabase();
        const tables = await countTables(opened);
        const saved = await readServerUrl(opened);
        const last = await readLastUser<LastUser>(opened);
        if (!active) return;
        setDb(opened);
        setTableCount(tables);
        setServerUrl(saved);
        setLastUser(last?.user ? last : null);
        if (saved) {
          // La sesión puede seguir vigente (dura 12 horas): se comprueba con la PC.
          const c = createClient({ baseUrl: saved });
          try {
            const session = await c.me();
            if (!active) return;
            await remember(opened, session.user, session.timezone);
            enter(c, session.user, session.timezone, session.day, false);
            return;
          } catch (error) {
            // Sin conexión y con un usuario guardado: se abre con la copia local.
            if (active && isOffline(error) && last?.user) {
              enter(c, last.user, last.timezone, null, true);
              return;
            }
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
  }, [enter, remember]);

  const login = useCallback(
    async (address: string, username: string, password: string) => {
      const url = normalizeServerUrl(address);
      const c = createClient({ baseUrl: url });
      const session = await c.login(username.trim(), password);
      if (db) await saveServerUrl(db, url);
      await remember(db, session.user, session.timezone);
      setServerUrl(url);
      enter(c, session.user, session.timezone, session.day, false);
    },
    [db, enter, remember],
  );

  // Sin contraseña: solo abre la copia local. La PC pide la sesión real al sincronizar.
  const loginOffline = useCallback(() => {
    if (!lastUser || !serverUrl) return;
    enter(createClient({ baseUrl: serverUrl }), lastUser.user, lastUser.timezone, null, true);
  }, [enter, lastUser, serverUrl]);

  const logout = useCallback(async () => {
    try {
      await client.current?.logout();
    } catch {
      // Aunque la PC no responda, la sesión local se cierra.
    }
    // Cerrar sesión a propósito quita la entrada sin conexión.
    setLastUser(null);
    if (db) await deleteMeta(db, LAST_USER_KEY);
    signOutLocal();
  }, [db, signOutLocal]);

  const request = useCallback(
    async <T,>(call: (c: NcClient) => Promise<T>): Promise<T> => {
      const c = client.current;
      if (!c) throw new ApiError('unauthorized', 401, 'Sin sesión.');
      try {
        return await call(c);
      } catch (error) {
        if (error instanceof ApiError && error.kind === 'unauthorized') signOutLocal();
        throw error;
      }
    },
    [signOutLocal],
  );

  const read = useCallback(
    async <T,>(online: (c: NcClient) => Promise<T>, fromCache: (d: Db, ctx: CacheContext) => Promise<T | null>) => {
      const result = await withFallback(
        () => request(online),
        async () => {
          if (!db) return null;
          const now = new Date();
          return fromCache(db, { now, today: dayInZone(now, timezone) });
        },
      );
      setOffline(result.fromCache);
      return result.data;
    },
    [db, request, timezone],
  );

  const refreshQueue = useCallback(async () => {
    const { db: d, user: u } = live.current;
    if (!d || !u) return;
    const counts = await countByStatus(d, u.id);
    const payments = [...(await listPending(d, u.id)), ...(await listPendingExpenses(d, u.id))];
    const failed = payments.filter((p) => p.error).length;
    const lastSync = await readLastSync(d);
    setSync((s) => ({
      ...s,
      pending: counts.pending + payments.length - failed,
      needsReview: counts.needsReview + failed,
      lastSync,
      version: s.version + 1,
    }));
  }, []);

  const syncNow = useCallback(
    async (pull = true) => {
      const { db: d, user: u } = live.current;
      const c = client.current;
      if (!d || !u || !c || running.current) return;
      running.current = true;
      setSync((s) => ({ ...s, running: true }));
      let error: string | null = null;
      try {
        const result = await syncAll({ db: d, api: c, userId: u.id, pull });
        setOffline(result.stoppedBy === 'offline');
        if (result.stoppedBy && result.stoppedBy !== 'offline') error = result.error ?? 'No se terminó de sincronizar.';
      } catch (e) {
        if (e instanceof ApiError && e.kind === 'unauthorized') signOutLocal();
        else error = errorText(e);
      } finally {
        running.current = false;
        setSync((s) => ({ ...s, running: false, error }));
        await refreshQueue();
      }
    },
    [refreshQueue, signOutLocal],
  );

  // Al entrar (con o sin conexión), al volver a la app y cada minuto si hay algo pendiente.
  const userId = user?.id;
  useEffect(() => {
    if (status !== 'signedIn' || userId === undefined) return undefined;
    void syncNow();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void syncNow();
    });
    const timer = setInterval(() => {
      if (live.current.offline || live.current.pending > 0) void syncNow();
    }, RETRY_MS);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, [status, userId, syncNow]);

  const can = useCallback(
    (permission: string) => Boolean(user && Object.prototype.hasOwnProperty.call(user.permissions, permission)),
    [user],
  );

  const lastUserName = lastUser && serverUrl ? lastUser.user.name : null;
  const value = useMemo<AuthState>(
    () => ({
      status, user, day, timezone, serverUrl, tableCount, startupError, offline, db, sync, lastUserName,
      login, loginOffline, logout, request, read, can, syncNow, refreshQueue,
    }),
    [status, user, day, timezone, serverUrl, tableCount, startupError, offline, db, sync, lastUserName,
      login, loginOffline, logout, request, read, can, syncNow, refreshQueue],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth debe usarse dentro de AuthProvider.');
  return value;
}
