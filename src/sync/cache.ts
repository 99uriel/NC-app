// Copia local de consulta: lo último que la PC respondió. Sin conexión, las pantallas leen de
// aquí con las mismas reglas de filtro y orden que usa el servidor (operativo_orders.py).
import type {
  Balances,
  ClientHit,
  ConfigData,
  HomeData,
  OrderDetail,
  OrderState,
  OrderSummary,
  ProductionStage,
  ReadyOrder,
} from '../api/types';
import type { Db } from '../db/types';
import { addDays } from '../format';

export const PAGE_SIZE = 50;

const STAGE: Record<string, ProductionStage> = {
  pending: 'received',
  work: 'sewing',
  ironing: 'sewing',
  review: 'sewing',
  ready: 'ready',
  delivered: 'delivered',
};

// Igual que clean_name del servidor: sin acentos, sin mayúsculas, espacios simples.
export function normalizeName(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

const isOpen = (state: string) => state !== 'delivered' && state !== 'cancelled';
const isLate = (state: string, dueAt: string, now: Date) => isOpen(state) && Date.parse(dueAt) < now.getTime();

interface Row {
  id: number;
  folio: string;
  state: OrderState;
  due_local: string;
  due_at: string;
  created_at: string;
  name: string;
  name_normalized: string;
  phone: string | null;
  summary: string | null;
  locations: string | null;
}

const LIST_COLUMNS = 'id, folio, state, due_local, due_at, created_at, name, name_normalized, phone, summary, locations';

function toSummary(row: Row, now: Date): OrderSummary {
  return {
    id: row.id,
    folio: row.folio,
    state: row.state,
    production_stage: STAGE[row.state] ?? null,
    late: isLate(row.state, row.due_at, now),
    due_local: row.due_local,
    due_at: row.due_at,
    created_at: row.created_at,
    name: row.name,
    summary: row.summary,
    locations: row.locations,
  };
}

async function allRows(db: Db): Promise<Row[]> {
  return db.all<Row>(`SELECT ${LIST_COLUMNS} FROM cache_orders`);
}

// ---------- escritura ----------

export async function saveSummaries(db: Db, orders: OrderSummary[], nowIso: string): Promise<void> {
  await db.transaction(async () => {
    for (const o of orders) {
      await db.run(
        `INSERT INTO cache_orders (id, folio, state, due_local, due_at, created_at, name, name_normalized,
                                   summary, locations, listed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET folio = excluded.folio, state = excluded.state,
           due_local = excluded.due_local, due_at = excluded.due_at, created_at = excluded.created_at,
           name = excluded.name, name_normalized = excluded.name_normalized, summary = excluded.summary,
           locations = excluded.locations, listed_at = excluded.listed_at`,
        [o.id, o.folio, o.state, o.due_local, o.due_at, o.created_at, o.name, normalizeName(o.name),
          o.summary, o.locations, nowIso],
      );
    }
  });
}

export async function saveDetail(db: Db, order: OrderDetail, nowIso: string): Promise<void> {
  await db.transaction(async () => {
    await db.run(
      `INSERT INTO cache_orders (id, folio, state, due_local, due_at, created_at, name, name_normalized, phone,
                                 client_id, summary, locations, detail, detail_at, listed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET folio = excluded.folio, state = excluded.state,
         due_local = excluded.due_local, due_at = excluded.due_at, created_at = excluded.created_at,
         name = excluded.name, name_normalized = excluded.name_normalized,
         phone = COALESCE(excluded.phone, cache_orders.phone), client_id = excluded.client_id,
         summary = COALESCE(excluded.summary, cache_orders.summary), locations = excluded.locations,
         detail = excluded.detail, detail_at = excluded.detail_at`,
      [order.id, order.folio, order.state, order.due_local, order.due_at, order.created_at, order.name,
        normalizeName(order.name), order.phone ?? null, order.client_id, order.summary, order.locations,
        JSON.stringify(order), nowIso, nowIso],
    );
    if (order.client_id) {
      await db.run(
        `INSERT INTO cache_clients (id, name, name_normalized, phone, measurements, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, name_normalized = excluded.name_normalized,
           phone = COALESCE(excluded.phone, cache_clients.phone),
           measurements = COALESCE(excluded.measurements, cache_clients.measurements),
           updated_at = excluded.updated_at`,
        [order.client_id, order.name, normalizeName(order.name), order.phone ?? null,
          order.measurements ?? null, nowIso],
      );
    }
  });
}

export async function saveClients(db: Db, hits: ClientHit[], nowIso: string): Promise<void> {
  await db.transaction(async () => {
    for (const c of hits) {
      await db.run(
        `INSERT INTO cache_clients (id, name, name_normalized, phone, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, name_normalized = excluded.name_normalized,
           phone = excluded.phone, updated_at = excluded.updated_at`,
        [c.id, c.name, normalizeName(c.name), c.phone, nowIso],
      );
    }
  });
}

export async function saveConfig(db: Db, config: ConfigData, nowIso: string): Promise<void> {
  await db.run('INSERT OR REPLACE INTO cache_config (key, value, fetched_at) VALUES (?, ?, ?)', [
    'config',
    JSON.stringify(config),
    nowIso,
  ]);
}

export async function readConfig(db: Db): Promise<ConfigData | null> {
  const row = await db.first<{ value: string }>("SELECT value FROM cache_config WHERE key = 'config'");
  return row ? (JSON.parse(row.value) as ConfigData) : null;
}

export async function clearCache(db: Db): Promise<void> {
  await db.transaction(async () => {
    await db.run('DELETE FROM cache_orders');
    await db.run('DELETE FROM cache_clients');
    await db.run('DELETE FROM cache_config');
  });
}

export async function cachedOpenOrderIds(db: Db): Promise<number[]> {
  const rows = await db.all<{ id: number }>(
    "SELECT id FROM cache_orders WHERE state NOT IN ('delivered', 'cancelled')",
  );
  return rows.map((r) => r.id);
}

export async function detailAge(db: Db, id: number): Promise<string | null> {
  const row = await db.first<{ detail_at: string | null }>('SELECT detail_at FROM cache_orders WHERE id = ?', [id]);
  return row?.detail_at ?? null;
}

// ---------- lectura (mismas reglas que el servidor) ----------

export interface CacheContext {
  now: Date;
  today: string; // día del taller, "2026-12-09"
}

const STATE_GROUPS: Record<string, string[]> = {
  received: ['pending'],
  sewing: ['work', 'ironing', 'review'],
  ready: ['ready'],
  delivered: ['delivered'],
};

export async function listOrders(
  db: Db,
  query: { q?: string; state?: string; page?: number },
  ctx: CacheContext,
): Promise<{ orders: OrderSummary[]; more: boolean }> {
  const search = (query.q ?? '').trim();
  const state = query.state ?? 'all';
  const tomorrow = addDays(ctx.today, 1);
  const idMatch = /^(?:NC-)?(\d{1,12})$/i.exec(search);
  const needle = normalizeName(search);

  let rows = await allRows(db);
  if (search) {
    rows = rows.filter(
      (r) =>
        r.name_normalized.includes(needle) ||
        (r.phone !== null && r.phone.includes(search)) ||
        (idMatch !== null && r.id === Number(idMatch[1])),
    );
  }
  rows = rows.filter((r) => {
    const open = isOpen(r.state);
    if (state === 'pending') return open && r.state !== 'ready';
    if (state === 'unassigned') return open && r.state !== 'ready' && !r.locations;
    if (state in STATE_GROUPS) return STATE_GROUPS[state].includes(r.state);
    if (state === 'late') return isLate(r.state, r.due_at, ctx.now);
    if (state === 'today') return open && r.due_local.slice(0, 10) === ctx.today;
    if (state === 'tomorrow') return open && r.due_local.slice(0, 10) === tomorrow;
    if (state === 'overdue') return open && r.due_local < ctx.today;
    return true;
  });

  const rank = (r: Row) => (!isOpen(r.state) ? 2 : isLate(r.state, r.due_at, ctx.now) ? 0 : 1);
  rows.sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (rank(a) === 2 && a.created_at !== b.created_at) return a.created_at < b.created_at ? 1 : -1;
    if (a.due_at !== b.due_at) return Date.parse(a.due_at) - Date.parse(b.due_at);
    return a.id - b.id;
  });

  const page = Math.max(1, query.page ?? 1);
  const window = rows.slice((page - 1) * PAGE_SIZE, (page - 1) * PAGE_SIZE + PAGE_SIZE + 1);
  return { orders: window.slice(0, PAGE_SIZE).map((r) => toSummary(r, ctx.now)), more: window.length > PAGE_SIZE };
}

export async function homeFromCache(db: Db, ctx: CacheContext, timezone: string): Promise<HomeData> {
  const tomorrow = addDays(ctx.today, 1);
  const open = (await allRows(db)).filter((r) => isOpen(r.state));
  return {
    metrics: {
      pending: open.filter((r) => r.state !== 'ready').length,
      today: open.filter((r) => r.due_local.slice(0, 10) === ctx.today).length,
      tomorrow: open.filter((r) => r.due_local.slice(0, 10) === tomorrow).length,
      overdue: open.filter((r) => r.due_local < ctx.today).length,
      ready: open.filter((r) => r.state === 'ready').length,
      late: open.filter((r) => isLate(r.state, r.due_at, ctx.now)).length,
    },
    day: ctx.today,
    timezone,
  };
}

export async function readyFromCache(db: Db): Promise<ReadyOrder[]> {
  const rows = (await allRows(db)).filter((r) => r.state === 'ready');
  rows.sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at) || a.id - b.id);
  return rows.map((r) => ({ id: r.id, folio: r.folio, name: r.name }));
}

export async function agendaFromCache(db: Db, from: string, to: string, ctx: CacheContext): Promise<OrderSummary[]> {
  const rows = (await allRows(db)).filter((r) => r.state !== 'cancelled' && r.due_local >= from && r.due_local < to);
  rows.sort((a, b) => (a.due_local < b.due_local ? -1 : a.due_local > b.due_local ? 1 : a.id - b.id));
  return rows.map((r) => toSummary(r, ctx.now));
}

// Pendientes de cobro sin conexión: los detalles guardados con saldo (la copia solo trae
// detalles de pedidos abiertos y de los que ya se abrieron en el celular).
export async function unpaidFromCache(db: Db): Promise<Balances> {
  const rows = await db.all<{ detail: string }>('SELECT detail FROM cache_orders WHERE detail IS NOT NULL ORDER BY name_normalized, id');
  const owing = rows
    .map((r) => JSON.parse(r.detail) as OrderDetail)
    .filter((o) => o.state !== 'cancelled' && (o.balance_minor ?? 0) > 0);
  return {
    balance_minor: owing.reduce((sum, o) => sum + (o.balance_minor ?? 0), 0),
    clients: owing.map((o) => ({
      id: o.client_id,
      name: o.name,
      balance_minor: o.balance_minor ?? 0,
      orders: [{ id: o.id, folio: o.folio, balance_minor: o.balance_minor ?? 0 }],
    })),
  };
}

export async function orderFromCache(db: Db, id: number, ctx: CacheContext): Promise<OrderDetail | null> {
  const row = await db.first<{ detail: string | null }>('SELECT detail FROM cache_orders WHERE id = ?', [id]);
  if (!row?.detail) return null;
  const detail = JSON.parse(row.detail) as OrderDetail;
  // "Atrasado" depende de la hora actual: se recalcula.
  return { ...detail, late: isLate(detail.state, detail.due_at, ctx.now) };
}

// Nombre normalizado y celular de las clientas conocidas, para el aviso de duplicado.
export const knownClients = (db: Db) =>
  db.all<{ name_normalized: string; phone: string | null }>('SELECT name_normalized, phone FROM cache_clients');

interface ClientRow {
  id: number;
  name: string;
  name_normalized: string;
  phone: string | null;
  measurements: string | null;
}

// Igual que search_clients del servidor: 2+ letras o 3+ dígitos, hasta 10 resultados.
export async function searchClientsCache(db: Db, term: string): Promise<(ClientHit & { measurements: string | null })[]> {
  const text = term.trim();
  const digits = text.replace(/\D/g, '');
  if (text.length < 2 || (/^\d/.test(text) && digits.length < 3)) return [];
  const needle = normalizeName(text);
  const rows = (await db.all<ClientRow>('SELECT id, name, name_normalized, phone, measurements FROM cache_clients'))
    .filter((c) => c.name_normalized.includes(needle) || (digits.length >= 3 && (c.phone ?? '').includes(digits)))
    .sort((a, b) => (a.name_normalized < b.name_normalized ? -1 : a.name_normalized > b.name_normalized ? 1 : a.id - b.id))
    .slice(0, 10);
  return rows.map((c) => ({ id: c.id, name: c.name, phone: c.phone ?? '', measurements: c.measurements }));
}
