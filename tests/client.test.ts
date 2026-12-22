import { createClient, parseSession, queryString } from '../src/api/client';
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

  it('si abrió sin conexión, pide el token antes de la primera escritura', async () => {
    const session = { user: { id: 1, username: 'demo', name: 'D', role: 'nancy' }, csrf: 'abc123' };
    const fetchImpl = jest.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith('/me')) return reply(200, session);
      // Como la PC: sin token, 403.
      return (init.headers as Record<string, string>)['X-NC-CSRF'] === 'abc123' ? reply(200, { id: 7 }) : reply(403, { error: 'Vuelve a cargar la oficina antes de guardar.' });
    });
    const client = createClient({ baseUrl: BASE, fetchImpl: fetchImpl as unknown as typeof fetch });
    const payment = { kind: 'partial', method: 'cash', amount_minor: 100, reference: '', version: 1, request_key: 'nc-prueba-token-0001' } as const;
    await expect(client.addPayment(7, payment)).resolves.toEqual({ id: 7 });
    await client.addPayment(7, payment);
    expect(fetchImpl.mock.calls.map(([url]) => url.replace(`${BASE}/api/operativo/`, ''))).toEqual(['me', 'orders/7/payment', 'orders/7/payment']);
  });

  it('después de cerrar sesión no escribe nada, aunque ya haya entrado otra persona', async () => {
    const other = { user: { id: 2, username: 'otra', name: 'Otra', role: 'nancy' }, csrf: 'de-otra-persona' };
    const fetchImpl = jest.fn(async () => reply(200, other));
    const client = createClient({ baseUrl: BASE, fetchImpl: fetchImpl as unknown as typeof fetch });
    await client.login('demo', 'x');
    await client.logout();
    fetchImpl.mockClear();
    await expect(client.addExpense({} as never)).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('manda el conteo de pendientes en cada llamada, solo cuando lo hay', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(reply(200, { user: { id: 1, username: 'demo', name: 'D', role: 'nancy' } }));
    const client = createClient({ baseUrl: BASE, fetchImpl });
    await client.me();
    expect(fetchImpl.mock.calls[0][1].headers['X-NC-Pendientes']).toBeUndefined(); // app sin conteo: igual que antes
    client.reportQueue({ pending: 2, review: 1 });
    await client.me();
    expect(fetchImpl.mock.calls[1][1].headers).toMatchObject({ 'X-NC-Pendientes': '2', 'X-NC-Revisar': '1' });
    client.reportQueue(null);
    await client.me();
    expect(fetchImpl.mock.calls[2][1].headers['X-NC-Revisar']).toBeUndefined();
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

  it('limita también el tiempo para leer la respuesta después de recibir las cabeceras', async () => {
    const text = jest.fn(() => new Promise<string>(() => {}));
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, status: 200, text });
    const client = createClient({ baseUrl: BASE, fetchImpl, timeoutMs: 60_000 });

    await expect(client.me(20)).rejects.toMatchObject({ kind: 'timeout' });
    expect(text).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('respeta el rechazo de sesión aunque la PC no termine de enviar su cuerpo', async () => {
    const text = () => new Promise<string>(() => {});
    const fetchImpl = jest.fn().mockResolvedValue({ ok: false, status: 401, text });
    const client = createClient({ baseUrl: BASE, fetchImpl });

    await expect(client.me(20)).rejects.toMatchObject({ kind: 'unauthorized', status: 401 });
  });

  it('rechaza una respuesta sin usuario', () => {
    expect(() => parseSession({ nada: true })).toThrow(ApiError);
  });

  it('parseSession lee permisos, etiqueta del rol y día del taller', () => {
    const session = parseSession({
      user: {
        id: 2, username: 'demo', name: 'Demo', role: 'nancy', roleLabel: 'Dirección operativa',
        permissions: { 'orders.read': 'Consultar pedidos' }, notices: true,
      },
      csrf: 'abc', day: '2026-12-09', timezone: 'America/Monterrey',
    });
    expect(session.user.permissions).toEqual({ 'orders.read': 'Consultar pedidos' });
    expect(session.user.roleLabel).toBe('Dirección operativa');
    expect(session.day).toBe('2026-12-09');
    expect(parseSession({ user: { id: 1, username: 'x', role: 'admin' } }).user.permissions).toEqual({});
  });

  describe('lecturas de la Fase 1', () => {
    const sample = (body: unknown) => jest.fn().mockResolvedValue(reply(200, body));

    it('arma la dirección con parámetros codificados y omite los vacíos', () => {
      expect(queryString({ q: 'Ana López', state: 'late', page: 2 })).toBe('?q=Ana%20L%C3%B3pez&state=late&page=2');
      expect(queryString({ q: '', state: undefined })).toBe('');
    });

    it('orders manda búsqueda, filtro y página', async () => {
      const fetchImpl = sample({ orders: [], more: false });
      await createClient({ baseUrl: BASE, fetchImpl }).orders({ q: 'NC-000012', state: 'today', page: 3 });
      expect(fetchImpl.mock.calls[0][0]).toBe(`${BASE}/api/operativo/orders?q=NC-000012&state=today&page=3`);
      expect(fetchImpl.mock.calls[0][1].method).toBe('GET');
      expect(fetchImpl.mock.calls[0][1].body).toBeUndefined();
    });

    it('order, ready, agenda y home usan sus rutas', async () => {
      const fetchImpl = jest
        .fn()
        .mockResolvedValueOnce(reply(200, { id: 7 }))
        .mockResolvedValueOnce(reply(200, { orders: [{ id: 1, folio: 'NC-000001', name: 'Clienta Ficticia' }] }))
        .mockResolvedValueOnce(reply(200, []))
        .mockResolvedValueOnce(reply(200, { metrics: {}, day: '2026-12-09', timezone: 'America/Monterrey' }));
      const client = createClient({ baseUrl: BASE, fetchImpl });
      await client.order(7);
      expect(await client.ready()).toEqual([{ id: 1, folio: 'NC-000001', name: 'Clienta Ficticia' }]);
      await client.agenda('2026-12-07', '2026-12-14');
      await client.home();
      expect(fetchImpl.mock.calls.map((c) => c[0])).toEqual([
        `${BASE}/api/operativo/orders/7`,
        `${BASE}/api/operativo/ready`,
        `${BASE}/api/operativo/agenda?from=2026-12-07&to=2026-12-14`,
        `${BASE}/api/operativo/home`,
      ]);
    });

    it('el modo demo cambia solo la ruta base', async () => {
      const fetchImpl = sample({ metrics: {}, day: '2026-12-09', timezone: 'x' });
      await createClient({ baseUrl: BASE, fetchImpl, apiPath: '/api/operativo-demo/' }).home();
      expect(fetchImpl.mock.calls[0][0]).toBe(`${BASE}/api/operativo-demo/home`);
    });
  });
});
