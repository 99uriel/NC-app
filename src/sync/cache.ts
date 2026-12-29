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
import { FULL_SYNC_KEY, LAST_SYNC_KEY, SYNC_SINCE_KEY } from '../db/local';
import type { Db, SqlValue } from '../db/types';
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
  summary: string | null;
  locations: string | null;
}

const LIST_COLUMNS = 'id, folio, state, due_local, due_at, created_at, name, summary, locations';

const OPEN = "state NOT IN ('delivered', 'cancelled')";
const PENDING = `${OPEN} AND state <> 'ready'`;
// La PC envía ISO 8601 con hasta seis decimales. Date.parse trunca a milisegundos,
// mientras SQLite redondea; se conserva la misma precisión antes de comparar.
const DUE_INSTANT = `julianday(CASE WHEN substr(due_at, 20, 5) GLOB '.[0-9][0-9][0-9][0-9]'
  THEN substr(due_at, 1, 23) || ltrim(substr(due_at, 24), '0123456789') ELSE due_at END)`;
const LATE = `${DUE_INSTANT} < julianday(?)`;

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

// ---------- escritura ----------

// 80 filas x 11 parámetros quedan por debajo del límite de 999 de SQLite antiguo.
const SUMMARY_BATCH_SIZE = 80;

export async function saveSummaries(db: Db, orders: OrderSummary[], nowIso: string): Promise<void> {
  if (orders.length === 0) return;
  await db.transaction(async (tx) => {
    for (let start = 0; start < orders.length; start += SUMMARY_BATCH_SIZE) {
      const batch = orders.slice(start, start + SUMMARY_BATCH_SIZE);
      const placeholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
      await tx.run(
        `INSERT INTO cache_orders (id, folio, state, due_local, due_at, created_at, name, name_normalized,
                                   summary, locations, listed_at)
         VALUES ${placeholders}
         ON CONFLICT(id) DO UPDATE SET folio = excluded.folio, state = excluded.state,
           due_local = excluded.due_local, due_at = excluded.due_at, created_at = excluded.created_at,
           name = excluded.name, name_normalized = excluded.name_normalized, summary = excluded.summary,
           locations = excluded.locations, listed_at = excluded.listed_at`,
        batch.flatMap((o) => [o.id, o.folio, o.state, o.due_local, o.due_at, o.created_at, o.name,
          normalizeName(o.name), o.summary, o.locations, nowIso]),
      );
    }
  });
}

export async function saveDetail(db: Db, order: OrderDetail, nowIso: string): Promise<void> {
  // El detalle de la PC no trae el resumen de ubicaciones de las listas: sale de las prendas.
  const placed = (order.garments ?? []).filter((g) => !g.delivered_at && g.code).map((g) => g.code);
  const codes = order.locations ?? (placed.length ? [...new Set(placed)].join(',') : null);
  await db.transaction(async (tx) => {
    await tx.run(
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
        normalizeName(order.name), order.phone ?? null, order.client_id, order.summary ?? null, codes,
        JSON.stringify(order), nowIso, nowIso],
    );
    if (order.client_id) {
      await tx.run(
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
  await db.transaction(async (tx) => {
    for (const c of hits) {
      await tx.run(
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
  await db.transaction(async (tx) => {
    await tx.run('DELETE FROM cache_orders');
    await tx.run('DELETE FROM cache_clients');
    await tx.run('DELETE FROM cache_config');
    // Sin copia, la siguiente vuelta tiene que ser completa.
    await tx.run('DELETE FROM local_meta WHERE key IN (?, ?, ?)', [SYNC_SINCE_KEY, FULL_SYNC_KEY, LAST_SYNC_KEY]);
  });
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
  const where: string[] = [];
  const params: SqlValue[] = [];
  if (search) {
    const idMatch = /^(?:NC-)?(\d{1,12})$/i.exec(search);
    where.push('(instr(name_normalized, ?) > 0 OR instr(phone, ?) > 0 OR id = ?)');
    params.push(normalizeName(search), search, idMatch ? Number(idMatch[1]) : null);
  }
  const now = ctx.now.toISOString();
  if (state === 'pending') {
    where.push(PENDING);
  } else if (state === 'unassigned') {
    where.push(`${PENDING} AND COALESCE(locations, '') = ''`);
  } else if (Object.hasOwn(STATE_GROUPS, state)) {
    const states = STATE_GROUPS[state];
    where.push(`state IN (${states.map(() => '?').join(', ')})`);
    params.push(...states);
  } else if (state === 'late') {
    where.push(`${OPEN} AND ${LATE}`);
    params.push(now);
  } else if (state === 'today' || state === 'tomorrow') {
    const date = state === 'today' ? ctx.today : addDays(ctx.today, 1);
    where.push(`${OPEN} AND due_local >= ? AND due_local < ?`);
    params.push(date, addDays(date, 1));
  } else if (state === 'overdue') {
    where.push(`${OPEN} AND due_local < ?`);
    params.push(ctx.today);
  }

  const offset = Math.max(0, Math.trunc(((query.page ?? 1) - 1) * PAGE_SIZE));
  if (!Number.isSafeInteger(offset)) return { orders: [], more: false };
  const window = await db.all<Row>(
    `SELECT ${LIST_COLUMNS} FROM cache_orders
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY CASE WHEN NOT (${OPEN}) THEN 2 WHEN ${LATE} THEN 0 ELSE 1 END,
              CASE WHEN NOT (${OPEN}) THEN created_at END DESC, ${DUE_INSTANT}, id
     LIMIT ? OFFSET ?`,
    [...params, now, PAGE_SIZE + 1, offset],
  );
  return { orders: window.slice(0, PAGE_SIZE).map((r) => toSummary(r, ctx.now)), more: window.length > PAGE_SIZE };
}

export async function homeFromCache(db: Db, ctx: CacheContext, timezone: string): Promise<HomeData> {
  const tomorrow = addDays(ctx.today, 1);
  const metrics = await db.first<HomeData['metrics']>(
    `SELECT COUNT(CASE WHEN state <> 'ready' THEN 1 END) AS pending,
            COUNT(CASE WHEN due_local >= ? AND due_local < ? THEN 1 END) AS today,
            COUNT(CASE WHEN due_local >= ? AND due_local < ? THEN 1 END) AS tomorrow,
            COUNT(CASE WHEN due_local < ? THEN 1 END) AS overdue,
            COUNT(CASE WHEN state = 'ready' THEN 1 END) AS ready,
            COUNT(CASE WHEN ${LATE} THEN 1 END) AS late
     FROM cache_orders WHERE ${OPEN}`,
    [ctx.today, tomorrow, tomorrow, addDays(tomorrow, 1), ctx.today, ctx.now.toISOString()],
  );
  return { metrics: metrics!, day: ctx.today, timezone };
}

export function readyFromCache(db: Db): Promise<ReadyOrder[]> {
  return db.all<ReadyOrder>(`SELECT id, folio, name FROM cache_orders WHERE state = 'ready' ORDER BY ${DUE_INSTANT}, id`);
}

export async function agendaFromCache(db: Db, from: string, to: string, ctx: CacheContext): Promise<OrderSummary[]> {
  const rows = await db.all<Row>(
    `SELECT ${LIST_COLUMNS} FROM cache_orders
     WHERE state <> 'cancelled' AND due_local >= ? AND due_local < ? ORDER BY due_local, id`,
    [from, to],
  );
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
  phone: string | null;
  measurements: string | null;
}

// Igual que search_clients del servidor: 2+ letras o 3+ dígitos, hasta 10 resultados.
export async function searchClientsCache(db: Db, term: string): Promise<(ClientHit & { measurements: string | null })[]> {
  const text = term.trim();
  const digits = text.replace(/\D/g, '');
  if (text.length < 2 || (/^\d/.test(text) && digits.length < 3)) return [];
  const rows = await db.all<ClientRow>(
    `SELECT id, name, phone, measurements FROM cache_clients
     WHERE instr(name_normalized, ?) > 0 OR instr(phone, ?) > 0 ORDER BY name_normalized, id LIMIT 10`,
    [normalizeName(text), digits.length >= 3 ? digits : null],
  );
  return rows.map((c) => ({ id: c.id, name: c.name, phone: c.phone ?? '', measurements: c.measurements }));
}
