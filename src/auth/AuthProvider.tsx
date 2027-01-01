import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AppState } from 'react-native';

import { createClient } from '../api/client';
import type { NcClient, NcUser } from '../api/client';
import { ApiError, messageForUser } from '../api/errors';
import { normalizeServerUrl, ServerUrlError } from '../config/serverUrl';
import { openDatabase } from '../db';
import type { Db } from '../db';
import { LAST_USER_KEY } from '../db/local';
import { deleteMeta, readCacheUser, readLastSync, readLastUser, saveLastUser } from '../db/meta';
import { openServers } from '../db/servers';
import type { ServerStore } from '../db/servers';
import { dayInZone } from '../format';
import type { CacheContext } from '../sync/cache';
import { queueReport, syncAll } from '../sync/engine';
import { listTicketsDue } from '../sync/tickets';
import { isOffline, withFallback } from '../sync/fallback';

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
  // Tickets con QR por mandar de los pedidos capturados en este celular.
  tickets: number;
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
  startupError: string | null;
  // La última llamada a la PC no llegó: se está mostrando la copia local.
  offline: boolean;
  db: Db | null;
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
// Aparte: cambia en cada sincronización y solo unas pantallas lo muestran.
const SyncContext = createContext<SyncInfo | null>(null);

// Mientras haya algo por enviar o no haya conexión, se vuelve a intentar cada minuto.
const RETRY_MS = 60_000;
const OFFLINE_RESUME_MS = 2_500;

export function errorText(error: unknown): string {
  if (error instanceof ServerUrlError) return error.message;
  if (error instanceof ApiError) return messageForUser(error);
  // Con la causa a la vista, una captura de pantalla basta para saber qué falló.
  const detail = error instanceof Error ? error.message.trim().slice(0, 200) : '';
  return detail ? `Ocurrió un error inesperado. Detalle: ${detail}` : 'Ocurrió un error inesperado.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<NcUser | null>(null);
  const [serverUrl, setServerUrl] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [timezone, setTimezone] = useState<string | null>(null);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [db, setDb] = useState<Db | null>(null);
  const [lastUser, setLastUser] = useState<LastUser | null>(null);
  const [sync, setSync] = useState<SyncInfo>({ running: false, pending: 0, needsReview: 0, tickets: 0, lastSync: null, error: null, version: 0 });
  const servers = useRef<ServerStore | null>(null);
  const client = useRef<NcClient | null>(null);
  const verifiedClient = useRef<NcClient | null>(null);
  const connectionOffline = useRef(false);
  const onlineRevision = useRef(0);
  const closing = useRef(false);
  // `done` dice si la vuelta terminó sin detenerse.
  const running = useRef<{ client: NcClient; done: Promise<boolean> } | null>(null);
  const live = useRef({ db, user, pending: 0 });
  useEffect(() => {
    live.current = { db, user, pending: sync.pending };
  }, [db, user, sync.pending]);

  const setConnectionOffline = useCallback((value: boolean) => {
    if (!value) onlineRevision.current += 1;
    connectionOffline.current = value;
    setOffline(value);
  }, []);

  const enter = useCallback((c: NcClient, d: Db | null, u: NcUser, tz: string | null, today: string | null, noNetwork: boolean) => {
    client.current = c;
    // Cliente y archivo cambian juntos: nada de una PC puede salir con el cliente de otra.
    live.current = { db: d, user: u, pending: 0 };
    setDb(d);
    verifiedClient.current = noNetwork ? null : c;
    setUser(u);
    setTimezone(tz);
    setDay(today ?? dayInZone(new Date(), tz));
    setConnectionOffline(noNetwork);
    setStatus('signedIn');
  }, [setConnectionOffline]);

  const signOutLocal = useCallback(() => {
    client.current = null;
    verifiedClient.current = null;
    setConnectionOffline(false);
    setUser(null);
    setSync((s) => ({ running: false, pending: 0, needsReview: 0, tickets: 0, lastSync: null, error: null, version: s.version + 1 }));
    setStatus('signedOut');
  }, [setConnectionOffline]);

  const remember = useCallback(async (opened: Db | null, u: NcUser, tz: string | null) => {
    const saved: LastUser = { user: u, timezone: tz };
    setLastUser(saved);
    if (opened) await saveLastUser(opened, saved);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const store = await openServers(openDatabase);
        const saved = store.saved;
        servers.current = store;
        const opened = saved ? await store.dbFor(saved) : store.main;
        const last = await readLastUser<LastUser>(opened);
        if (!active) return;
        setDb(opened);
        setServerUrl(saved);
        setLastUser(last?.user ? last : null);
        if (saved) {
          // La sesión puede seguir vigente (dura 12 horas): se comprueba con la PC.
          const c = createClient({ baseUrl: saved });
          try {
            // Con una copia, se puede abrir pronto y reintentar la conexión en segundo plano.
            const session = await c.me(last?.user ? OFFLINE_RESUME_MS : undefined);
            if (!active) return;
            await remember(opened, session.user, session.timezone);
            if (!active) return;
            enter(c, opened, session.user, session.timezone, session.day, false);
            return;
          } catch (error) {
            // Sin conexión y con un usuario guardado: se abre con la copia local.
            if (active && isOffline(error) && last?.user) {
              enter(c, opened, last.user, last.timezone, null, true);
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
      const store = servers.current;
      const own = store ? await store.dbFor(url) : null;
      await remember(own, session.user, session.timezone);
      await store?.choose(url);
      setServerUrl(url);
      enter(c, own, session.user, session.timezone, session.day, false);
    },
    [enter, remember],
  );

  // Sin contraseña: solo abre la copia local. La PC pide la sesión real al sincronizar.
  const loginOffline = useCallback(() => {
    if (!lastUser || !serverUrl) return;
    enter(createClient({ baseUrl: serverUrl }), db, lastUser.user, lastUser.timezone, null, true);
  }, [db, enter, lastUser, serverUrl]);

  const logout = useCallback(async () => {
    const c = client.current;
    if (!c || closing.current) return;
    closing.current = true;
    setLastUser(null);
    const [forgotten] = await Promise.allSettled([db && deleteMeta(db, LAST_USER_KEY), c.logout()]);
    if (forgotten.status === 'rejected') {
      setStartupError('No se pudo eliminar la última sesión de la copia local.');
    }
    closing.current = false;
    if (client.current === c) signOutLocal();
  }, [db, signOutLocal]);

  const request = useCallback(
    async <T,>(call: (c: NcClient) => Promise<T>): Promise<T> => {
      const c = client.current;
      if (!c || closing.current) throw new ApiError('unauthorized', 401, 'Sin sesión.');
      try {
        const data = await call(c);
        if (client.current !== c || closing.current) throw new ApiError('unauthorized', 401, 'La sesión cambió.');
        return data;
      } catch (error) {
        if (client.current === c && !closing.current && error instanceof ApiError && error.kind === 'unauthorized') signOutLocal();
        throw error;
      }
    },
    [signOutLocal],
  );

  const userId = user?.id;
  const read = useCallback(
    async <T,>(online: (c: NcClient) => Promise<T>, fromCache: (d: Db, ctx: CacheContext) => Promise<T | null>) => {
      const c = client.current;
      const checkedRead = async () => {
        if (!db || userId === undefined || (await readCacheUser(db)) !== userId) return null;
        const now = new Date();
        const data = await fromCache(db, { now, today: dayInZone(now, timezone) });
        if (client.current !== c || closing.current) throw new ApiError('unauthorized', 401, 'La sesión cambió.');
        return data;
      };
      if (connectionOffline.current) {
        const data = await checkedRead();
        if (data !== null) return data;
      }
      const revision = onlineRevision.current;
      try {
        const result = await withFallback(
          () => {
            if (client.current !== c) throw new ApiError('unauthorized', 401, 'La sesión cambió.');
            return request(online);
          },
          checkedRead,
        );
        if (client.current === c && (!result.fromCache || revision === onlineRevision.current)) {
          setConnectionOffline(result.fromCache);
        }
        return result.data;
      } catch (error) {
        if (client.current === c && revision === onlineRevision.current && isOffline(error)) {
          setConnectionOffline(true);
        }
        throw error;
      }
    },
    [db, request, setConnectionOffline, timezone, userId],
  );

  const refreshQueue = useCallback(async () => {
    const { db: d, user: u } = live.current;
    const c = client.current;
    if (!d || !u || !c) return;
    const [report, tickets, lastSync] = await Promise.all([queueReport(d, u.id), listTicketsDue(d, u.id), readLastSync(d)]);
    if (client.current !== c) return;
    c.reportQueue(report);
    setSync((s) => ({
      ...s,
      pending: report.pending,
      needsReview: report.review,
      tickets: tickets.length,
      lastSync,
      version: s.version + 1,
    }));
  }, []);

  const syncNow = useCallback(
    async (pull = true) => {
      const { db: d, user: u } = live.current;
      const c = client.current;
      if (!d || !u || !c || closing.current) return;
      while (running.current) {
        // La vuelta anterior debe terminar de escribir antes de cambiar el dueño de la copia.
        const { client: owner, done: finished } = running.current;
        const complete = await finished;
        if (client.current !== c || closing.current) return;
        if (owner !== c) continue;
        // Lo que se guardó cuando esa vuelta ya había subido la cola sale ahora, no en el siguiente minuto.
        if (!complete || (await queueReport(d, u.id)).pending === 0) return;
        pull = false;
      }

      const sessionVerified = verifiedClient.current === c;
      verifiedClient.current = null;
      const revision = onlineRevision.current;
      setSync((s) => ({ ...s, running: true }));
      const done = (async () => {
        let error: string | null = null;
        let complete = false;
        try {
          const result = await syncAll({ db: d, api: c, userId: u.id, pull, sessionVerified });
          if (client.current !== c) return false;
          complete = result.stoppedBy === null;
          const noNetwork = result.stoppedBy === 'offline';
          if (!noNetwork || revision === onlineRevision.current) setConnectionOffline(noNetwork);
          if (result.stoppedBy && result.stoppedBy !== 'offline') error = result.error ?? 'No se terminó de sincronizar.';
        } catch (e) {
          if (client.current !== c) return false;
          if (e instanceof ApiError && e.kind === 'unauthorized' && !closing.current) signOutLocal();
          else error = errorText(e);
        }
        if (client.current === c) {
          try {
            await refreshQueue();
          } catch (e) {
            error ??= errorText(e);
          }
          if (client.current === c) setSync((s) => ({ ...s, running: false, error }));
        }
        return complete;
      })().finally(() => {
        running.current = null;
      });
      running.current = { client: c, done };
      await done;
    },
    [refreshQueue, setConnectionOffline, signOutLocal],
  );

  // Al entrar (con o sin conexión), al volver a la app y cada minuto si hay algo pendiente.
  useEffect(() => {
    if (status !== 'signedIn' || userId === undefined) return undefined;
    void syncNow();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      // Si la app quedó abierta de un día para otro, "hoy" se vuelve a calcular.
      setDay(dayInZone(new Date(), timezone));
      void syncNow();
    });
    const timer = setInterval(() => {
      if (connectionOffline.current || live.current.pending > 0) void syncNow();
    }, RETRY_MS);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, [status, userId, timezone, syncNow]);

  const can = useCallback(
    (permission: string) => Boolean(user && Object.prototype.hasOwnProperty.call(user.permissions, permission)),
    [user],
  );

  const lastUserName = lastUser && serverUrl ? lastUser.user.name : null;
  const value = useMemo<AuthState>(
    () => ({
      status, user, day, timezone, serverUrl, startupError, offline, db, lastUserName,
      login, loginOffline, logout, request, read, can, syncNow, refreshQueue,
    }),
    [status, user, day, timezone, serverUrl, startupError, offline, db, lastUserName,
      login, loginOffline, logout, request, read, can, syncNow, refreshQueue],
  );

  return (
    <AuthContext.Provider value={value}>
      <SyncContext.Provider value={sync}>{children}</SyncContext.Provider>
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth debe usarse dentro de AuthProvider.');
  return value;
}

// Estado de la sincronización. Quien lo usa se vuelve a dibujar en cada vuelta.
export function useSync(): SyncInfo {
  const value = useContext(SyncContext);
  if (!value) throw new Error('useSync debe usarse dentro de AuthProvider.');
  return value;
}
