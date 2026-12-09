import { createClient, parseSession } from '../src/api/client';
import { ApiError, kindFromStatus, messageForUser } from '../src/api/errors';

const BASE = 'https://192.168.1.50:8443';

function reply(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, text: async () => (body === null ? '' : JSON.stringify(body)) } as Response;
}

describe('cliente de la API de NC', () => {
  it('inicia sesión contra /api/operativo/login con cookies y origen', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      reply(200, { user: { id: 1, username: 'demo', name: 'Usuario Demo', role: 'admin' }, csrf: 'token-ficticio' }),
    );
    const client = createClient({ baseUrl: BASE, fetchImpl });
    const session = await client.login('demo', 'contraseña-ficticia');

    expect(session.user.role).toBe('admin');
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`${BASE}/api/operativo/login`);
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(init.headers.Origin).toBe(BASE);
    expect(init.headers['X-NC-CSRF']).toBeUndefined(); // aún no hay sesión
    expect(JSON.parse(init.body)).toEqual({ username: 'demo', password: 'contraseña-ficticia' });
  });

  it('manda X-NC-CSRF solo en escrituras, después de iniciar sesión', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(reply(200, { user: { id: 1, username: 'demo', name: 'D', role: 'nancy' }, csrf: 'abc123' }))
      .mockResolvedValueOnce(reply(200, { user: { id: 1, username: 'demo', name: 'D', role: 'nancy' } }))
      .mockResolvedValueOnce(reply(200, {}));
    const client = createClient({ baseUrl: BASE, fetchImpl });
    await client.login('demo', 'x');
    await client.me();
    await client.logout();

    expect(fetchImpl.mock.calls[1][1].headers['X-NC-CSRF']).toBeUndefined(); // GET
    expect(fetchImpl.mock.calls[2][1].headers['X-NC-CSRF']).toBe('abc123'); // POST logout
  });

  it('traduce los códigos HTTP del contrato', () => {
    expect(kindFromStatus(400)).toBe('invalid');
    expect(kindFromStatus(401)).toBe('unauthorized');
    expect(kindFromStatus(403)).toBe('forbidden');
    expect(kindFromStatus(404)).toBe('not_found');
    expect(kindFromStatus(409)).toBe('conflict');
    expect(kindFromStatus(429)).toBe('rate_limited');
    expect(kindFromStatus(503)).toBe('busy');
    expect(kindFromStatus(500)).toBe('server');
  });

  it('lanza ApiError unauthorized con 401 y mensaje en español', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(reply(401, { error: 'bad credentials' }));
    const client = createClient({ baseUrl: BASE, fetchImpl });
    const error = await client.login('demo', 'mala').catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.kind).toBe('unauthorized');
    expect(messageForUser(error)).toMatch(/Usuario o contraseña/);
  });

  it('marca network cuando no hay conexión o el certificado no es confiable', async () => {
    const fetchImpl = jest.fn().mockRejectedValue(new TypeError('Network request failed'));
    const client = createClient({ baseUrl: BASE, fetchImpl });
    const error = await client.me().catch((e) => e);
    expect(error.kind).toBe('network');
    expect(messageForUser(error)).toMatch(/certificado/);
  });

  it('marca timeout cuando el servidor no responde', async () => {
    const fetchImpl = jest.fn(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('abort')));
        }),
    ) as unknown as typeof fetch;
    const client = createClient({ baseUrl: BASE, fetchImpl, timeoutMs: 20 });
    const error = await client.me().catch((e) => e);
    expect(error.kind).toBe('timeout');
  });

  it('rechaza una respuesta sin usuario', () => {
    expect(() => parseSession({ nada: true })).toThrow(ApiError);
  });
});
