/**
 * @jest-environment node
 */
// Prueba de contrato contra el servidor REAL de office-8-bit (modo demo y base temporal).
// Se salta sola si no hay servidor: define NC_CONTRACT_URL=http://127.0.0.1:8080 para correrla.
// Usa solo datos ficticios. Nunca apuntar a la PC con datos reales.
import { createClient } from '../src/api/client';
import type { NcClient } from '../src/api/client';
import { ApiError } from '../src/api/errors';

const URL_BASE = process.env.NC_CONTRACT_URL;
const maybe = URL_BASE ? describe : describe.skip;

// Node no guarda cookies: este envoltorio hace lo que hace el celular.
function cookieFetch(): typeof fetch {
  const jar = new Map<string, string>();
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    if (jar.size) headers.set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    const response = await fetch(input, { ...init, headers });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const [name, ...rest] = pair.split('=');
      const value = rest.join('=');
      if (value === '') jar.delete(name);
      else jar.set(name, value);
    }
    return response;
  }) as typeof fetch;
}

async function post(path: string, body: unknown, fetchImpl: typeof fetch) {
  return fetchImpl(`${URL_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: URL_BASE as string },
    body: JSON.stringify(body),
  });
}

maybe('contrato con el servidor real', () => {
  describe('modo demo (usuario nancy, pedidos ficticios)', () => {
    let client: NcClient;
    beforeAll(async () => {
      const jar = cookieFetch();
      const started = await post('/api/operativo-demo/start', {}, jar);
      expect(started.status).toBe(200);
      client = createClient({ baseUrl: URL_BASE as string, fetchImpl: jar, apiPath: '/api/operativo-demo/' });
    });

    it('me trae usuario, permisos y el día del taller', async () => {
      const session = await client.me();
      expect(session.user.role).toBe('nancy');
      expect(session.user.roleLabel).toBe('Dirección operativa');
      expect(Object.keys(session.user.permissions)).toEqual(expect.arrayContaining(['orders.read', 'agenda.read']));
      expect(session.csrf).toMatch(/.{16,}/);
      expect(session.day).toMatch(/^\d{4}-\d\d-\d\d$/);
      expect(session.timezone).toBe('America/Monterrey');
    });

    it('home trae los contadores', async () => {
      const home = await client.home();
      for (const key of ['pending', 'today', 'tomorrow', 'overdue', 'ready', 'late'] as const) {
        expect(typeof home.metrics[key]).toBe('number');
      }
      expect(home.metrics.pending).toBeGreaterThanOrEqual(2);
      expect(home.day).toMatch(/^\d{4}-\d\d-\d\d$/);
    });

    it('orders lista y filtra', async () => {
      const list = await client.orders();
      expect(list.orders.length).toBeGreaterThanOrEqual(2);
      expect(typeof list.more).toBe('boolean');
      const first = list.orders[0];
      expect(first.folio).toMatch(/^NC-\d{6}$/);
      expect(typeof first.name).toBe('string');
      expect(typeof first.due_local).toBe('string');
      expect(typeof first.late).toBe('boolean');
      expect(['received', 'sewing', 'ready', 'delivered']).toContain(first.production_stage);

      const found = await client.orders({ q: 'práctica A' });
      expect(found.orders.map((o) => o.name)).toEqual(['Clienta de práctica A']);
      const none = await client.orders({ q: 'no-existe-xyz' });
      expect(none.orders).toEqual([]);
      const received = await client.orders({ state: 'received' });
      expect(received.orders.length).toBeGreaterThanOrEqual(2);
    });

    it('order trae el detalle completo', async () => {
      const list = await client.orders();
      const detail = await client.order(list.orders[0].id);
      expect(detail.folio).toBe(list.orders[0].folio);
      expect(detail.garments.length).toBeGreaterThan(0);
      expect(detail.garments[0]).toEqual(expect.objectContaining({ label: expect.any(String) }));
      expect(detail.units.length).toBeGreaterThan(0);
      expect(typeof detail.total_minor).toBe('number');
      expect(typeof detail.paid_minor).toBe('number');
      expect(detail.balance_minor).toBe((detail.total_minor as number) - (detail.paid_minor as number));
      expect(typeof detail.phone).toBe('string');
      expect(typeof detail.measurements).toBe('string');
      expect(Array.isArray(detail.movements)).toBe(true);
    });

    it('un folio inexistente da not_found', async () => {
      const error = await client.order(999999).catch((e) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect(error.kind).toBe('not_found');
    });

    it('ready y agenda responden con su forma', async () => {
      const ready = await client.ready();
      expect(Array.isArray(ready)).toBe(true);
      const { day } = await client.home();
      const plus = new Date(`${day}T12:00:00Z`);
      plus.setUTCDate(plus.getUTCDate() + 7);
      const agenda = await client.agenda(day, plus.toISOString().slice(0, 10));
      expect(agenda.length).toBeGreaterThanOrEqual(2);
      expect(agenda[0].due_local >= day).toBe(true);
      const error = await client.agenda(day, day).catch((e) => e);
      expect(error.kind).toBe('invalid'); // el rango debe ser de 1 a 31 días
    });
  });

  describe('inicio de sesión real (cuenta de prueba en base temporal)', () => {
    const credentials = { username: 'admin-prueba', password: 'contraseña-ficticia-123' };

    beforeAll(async () => {
      // La primera cuenta se crea en la PC, nunca en la APK; aquí solo se prepara la prueba.
      const response = await post('/api/operativo/setup', { ...credentials, name: 'Admin de prueba' }, cookieFetch());
      expect([200, 409]).toContain(response.status);
    });

    it('login, me, permisos de admin y logout', async () => {
      const client = createClient({ baseUrl: URL_BASE as string, fetchImpl: cookieFetch() });
      const session = await client.login(credentials.username, credentials.password);
      expect(session.user.role).toBe('admin');
      expect(session.user.permissions['office.admin']).toBeDefined();
      expect(session.csrf).toMatch(/.{16,}/);

      const again = await client.me();
      expect(again.user.id).toBe(session.user.id);
      expect(again.csrf).toBe(session.csrf);

      await client.logout();
      const error = await client.me().then(() => null, (e) => e);
      // Tras cerrar sesión, me responde sin usuario: el cliente lo reporta como error de servidor.
      expect(error).toBeInstanceOf(ApiError);
    });

    it('contraseña incorrecta da unauthorized', async () => {
      const client = createClient({ baseUrl: URL_BASE as string, fetchImpl: cookieFetch() });
      const error = await client.login(credentials.username, 'otra-contraseña-123').catch((e) => e);
      expect(error.kind).toBe('unauthorized');
    });

    it('una lectura sin sesión da unauthorized', async () => {
      const client = createClient({ baseUrl: URL_BASE as string, fetchImpl: cookieFetch() });
      const error = await client.home().catch((e) => e);
      expect(error.kind).toBe('unauthorized');
    });
  });
});
