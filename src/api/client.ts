import { ApiError, kindFromStatus } from './errors';

export type Role = 'admin' | 'nancy' | 'planchado' | 'sin_acceso';

export interface NcUser {
  id: number;
  username: string;
  name: string;
  role: Role;
}

export interface SessionInfo {
  user: NcUser;
  csrf: string | null;
}

export interface ClientOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const API_PATH = '/api/operativo/';
const CSRF_HEADER = 'X-NC-CSRF';

// Lee la respuesta de login y de me. Es el único lugar que conoce su forma.
export function parseSession(body: unknown): SessionInfo {
  const root = (body ?? {}) as Record<string, unknown>;
  const raw = (root.user ?? root) as Record<string, unknown>;
  if (typeof raw.id !== 'number' || typeof raw.username !== 'string') {
    throw new ApiError('server', null, 'La respuesta del servidor no trae el usuario.');
  }
  const csrf = typeof root.csrf === 'string' ? root.csrf : null;
  return {
    user: {
      id: raw.id,
      username: raw.username,
      name: typeof raw.name === 'string' ? raw.name : raw.username,
      role: raw.role as Role,
    },
    csrf,
  };
}

export function createClient({ baseUrl, fetchImpl = fetch, timeoutMs = 10000 }: ClientOptions) {
  let csrf: string | null = null;

  async function request(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      // El servidor rechaza con 403 un origen distinto al configurado.
      Origin: baseUrl,
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && csrf) headers[CSRF_HEADER] = csrf;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${API_PATH}${path}`, {
        method,
        headers,
        credentials: 'include',
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new ApiError('timeout', null, 'Tiempo de espera agotado.');
      }
      throw new ApiError('network', null, error instanceof Error ? error.message : 'Sin conexión.');
    } finally {
      clearTimeout(timer);
    }

    let payload: unknown = null;
    const text = await response.text();
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }
    if (!response.ok) {
      const detail = (payload as { error?: unknown } | null)?.error;
      throw new ApiError(
        kindFromStatus(response.status),
        response.status,
        typeof detail === 'string' ? detail : `Error ${response.status}`,
      );
    }
    return payload;
  }

  return {
    async login(username: string, password: string): Promise<SessionInfo> {
      csrf = null;
      const session = parseSession(await request('POST', 'login', { username, password }));
      csrf = session.csrf;
      return session;
    },
    async me(): Promise<SessionInfo> {
      const session = parseSession(await request('GET', 'me'));
      csrf = session.csrf ?? csrf;
      return session;
    },
    async logout(): Promise<void> {
      try {
        await request('POST', 'logout', {});
      } finally {
        csrf = null;
      }
    },
  };
}

export type NcClient = ReturnType<typeof createClient>;
