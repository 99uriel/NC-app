// Sincronización con la PC: primero sube la cola de envíos en orden y luego descarga lo nuevo.
// La PC es la fuente de verdad: un envío rechazado o en conflicto no borra nada del servidor,
// se marca para revisarlo.
import type { NcClient, QueueReport } from '../api/client';
import { ApiError, refused } from '../api/errors';
import type { NewOrderPayload, OrderSummary } from '../api/types';
import { CACHE_USER_KEY, FULL_SYNC_KEY, SYNC_SINCE_KEY } from '../db/local';
import { readMeta, saveLastSync, writeMeta } from '../db/meta';
import type { Db } from '../db/types';
import { clearCache, saveConfig, saveDetail, saveSummaries } from './cache';
import { countByStatus, markAttempt, markFailed, markSent, MAX_ATTEMPTS, pendingItems } from './outbox';
import { listPendingExpenses, sendExpense } from './expenses';
import { listPendingDeliveries, sendDelivery } from './deliveries';
import { listPending, sendPayment } from './payments';

export type SyncApi = Pick<NcClient, 'me' | 'config' | 'orders' | 'order' | 'createOrder' | 'addPayment' | 'addExpense' | 'deliver'> &
  Partial<Pick<NcClient, 'reportQueue'>>;

// Pedidos, cobros, gastos y entregas que esperan subir a la PC, y los que la PC rechazó y esperan revisión.
export async function queueReport(db: Db, userId: number): Promise<QueueReport> {
  const counts = await countByStatus(db, userId);
  const held = [...(await listPending(db, userId)), ...(await listPendingExpenses(db, userId)), ...(await listPendingDeliveries(db, userId))];
  const failed = held.filter((item) => item.error).length;
  return { pending: counts.pending + held.length - failed, review: counts.needsReview + failed };
}

// Todo lo que falta por subir en este archivo, de cualquier usuario: se avisa antes de cambiar de PC.
export async function unsentCount(db: Db): Promise<number> {
  const row = await db.first<{ total: number }>(
    `SELECT (SELECT COUNT(*) FROM outbox WHERE status <> 'sent')
          + (SELECT COUNT(*) FROM local_meta WHERE key LIKE 'pending_payment:%' OR key LIKE 'pending_expense:%'
              OR key LIKE 'pending_delivery:%') AS total`,
  );
  return row?.total ?? 0;
}

export interface SyncOptions {
  db: Db;
  api: SyncApi;
  userId: number;
  now?: () => Date;
  // Descarga lo nuevo después de subir. Falso: solo sube la cola.
  pull?: boolean;
  // Primer envío de una sesión que el mismo cliente acaba de validar.
  sessionVerified?: boolean;
  concurrency?: number;
  // Con una PC que no manda la versión del pedido, un detalle más nuevo que esto no se vuelve a pedir.
  freshMs?: number;
}

export interface SyncResult {
  sent: number;
  rejected: number;
  conflicts: number;
  // Cobros por confirmar que la PC confirmó en esta vuelta.
  payments: number;
  expenses: number;
  deliveries: number;
  pulled: boolean;
  // Por qué se detuvo antes de terminar, si pasó: sin conexión, PC ocupada u otro error.
  stoppedBy: 'offline' | 'busy' | 'error' | null;
  error?: string;
}

const MAX_PAGES = 20;
// Entre vueltas completas solo se pide lo que cambió; la completa corrige lo que se haya escapado
// (por ejemplo, un pedido que dejó de estar asignado a este usuario).
const FULL_EVERY_MS = 6 * 60 * 60 * 1000;
// Un detalle con la misma versión solo se vuelve a bajar pasado este tiempo.
const DETAIL_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const KEEP_CLOSED_MS = 30 * 24 * 60 * 60 * 1000;
const CLOSED = ['delivered', 'cancelled'];

type CachedRow = Pick<OrderSummary, 'id' | 'state' | 'due_local' | 'locations' | 'summary' | 'name'> & { detail_at: string | null; version: number | null };

// La copia local es de un solo usuario: si entra otro, se borra la copia (la cola no).
export async function claimCache(db: Db, userId: number): Promise<void> {
  const owner = await readMeta(db, CACHE_USER_KEY);
  if (owner !== String(userId)) {
    if (owner !== null) await clearCache(db);
    await writeMeta(db, CACHE_USER_KEY, String(userId));
  }
}

async function mapLimit<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  let failure: { error: unknown } | undefined;
  const count = Number.isFinite(limit) ? Math.max(1, Math.trunc(limit)) : 1;
  const runners = Array.from({ length: Math.min(count, items.length) }, async () => {
    while (!failure && next < items.length) {
      try {
        await work(items[next++]);
      } catch (error) {
        failure ??= { error };
      }
    }
  });
  // Una descarga en curso todavía puede escribir en SQLite después de un fallo.
  await Promise.all(runners);
  if (failure) throw failure.error;
}

const signature = (o: Pick<OrderSummary, 'state' | 'due_local' | 'locations' | 'summary' | 'name'>) =>
  [o.state, o.due_local, o.locations ?? '', o.summary ?? '', o.name].join('\u0001');

// La versión del pedido sube con cada cobro, cambio de estado o de lugar: basta compararla. La
// firma cubre el nombre de la clienta, que se corrige sin cambiar la versión.
function needsDetail(row: CachedRow | undefined, listed: OrderSummary, now: Date, freshMs: number): boolean {
  if (!row?.detail_at || signature(row) !== signature(listed)) return true;
  const known = listed.version !== undefined && row.version !== null;
  if (known && row.version !== listed.version) return true;
  return now.getTime() - Date.parse(row.detail_at) > (known ? DETAIL_MAX_AGE_MS : freshMs);
}

function isTransient(error: ApiError): boolean {
  return ['network', 'timeout', 'busy', 'rate_limited'].includes(error.kind);
}

function stopReason(error: ApiError): 'offline' | 'busy' | 'error' {
  if (error.kind === 'network' || error.kind === 'timeout') return 'offline';
  if (error.kind === 'busy' || error.kind === 'rate_limited') return 'busy';
  return 'error';
}

async function refreshDetail(db: Db, api: SyncApi, id: number, at: string): Promise<void> {
  try {
    await saveDetail(db, await api.order(id), at);
  } catch (error) {
    // Si la PC ya no lo entrega a este usuario, se quita de la copia.
    if (error instanceof ApiError && error.kind === 'not_found') {
      await db.run('DELETE FROM cache_orders WHERE id = ?', [id]);
    } else {
      throw error;
    }
  }
}

// Pedidos que cambiaron después de `since`. null si la PC no entiende el filtro (versión anterior).
async function listChanges(api: SyncApi, since: string): Promise<{ orders: OrderSummary[]; next: string } | null> {
  const orders: OrderSummary[] = [];
  let next: string | undefined;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    let found;
    try {
      found = await api.orders({ since, page });
    } catch (error) {
      // Un sello que la PC ya no acepta no debe trabar la sincronización: se hace la vuelta completa.
      if (error instanceof ApiError && error.kind === 'invalid') return null;
      throw error;
    }
    if (!found.next_since) return null;
    next ??= found.next_since;
    orders.push(...found.orders);
    if (!found.more) break;
  }
  return next ? { orders, next } : null;
}

// El sello solo se guarda al terminar: si la vuelta se corta, la siguiente repite desde el anterior.
async function finishPull(db: Db, at: string, next: string | undefined, fullAt: string | null): Promise<void> {
  if (next) await writeMeta(db, SYNC_SINCE_KEY, next);
  if (fullAt) await writeMeta(db, FULL_SYNC_KEY, fullAt);
  await saveLastSync(db, at);
}

export async function syncAll(options: SyncOptions): Promise<SyncResult> {
  const { db, api, userId, now = () => new Date(), pull = true, sessionVerified = false,
    concurrency = 4, freshMs = 10 * 60 * 1000 } = options;
  const result: SyncResult = { sent: 0, rejected: 0, conflicts: 0, payments: 0, expenses: 0, deliveries: 0, pulled: false, stoppedBy: null };
  const stamp = () => now().toISOString();

  // La PC anota el conteo en cada llamada: así la oficina sabe qué falta por llegar.
  const before = await queueReport(db, userId);
  api.reportQueue?.(before);

  // Valida la sesión y renueva el token CSRF que piden las escrituras.
  if (!sessionVerified) {
    try {
      const session = await api.me();
      if (session.user.id !== userId) throw new ApiError('unauthorized', 401, 'La sesión pertenece a otro usuario.');
    } catch (error) {
      if (!(error instanceof ApiError) || error.kind === 'unauthorized') throw error;
      result.stoppedBy = stopReason(error);
      result.error = error.message;
      return result;
    }
  }
  await claimCache(db, userId);

  // 1) Subir la cola, en orden.
  for (const item of await pendingItems(db, userId)) {
    try {
      const order = await api.createOrder(JSON.parse(item.payload) as NewOrderPayload);
      await saveDetail(db, order, stamp());
      await markSent(db, item.id, order.id, order.folio, stamp());
      result.sent += 1;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.kind === 'unauthorized') throw error;
      if (!refused(error)) {
        const attempts = await markAttempt(db, item.id, error.message, stamp());
        if (!isTransient(error) && attempts >= MAX_ATTEMPTS) {
          await markFailed(db, item.id, 'rejected', error.message, stamp());
          result.rejected += 1;
          continue;
        }
        result.stoppedBy = stopReason(error);
        result.error = error.message;
        return result; // se conserva el orden: nada se salta
      }
      if (error.kind === 'conflict') {
        await markFailed(db, item.id, 'conflict', error.message, stamp());
        result.conflicts += 1;
      } else {
        await markFailed(db, item.id, 'rejected', error.message, stamp());
        result.rejected += 1;
      }
    }
  }

  // 1b) Cobros por confirmar, con su cuerpo original: la PC no los duplica.
  for (const pending of await listPending(db, userId)) {
    if (pending.error) continue; // rechazado: espera revisión
    const sent = await sendPayment(db, api, pending, stamp());
    if (sent.status === 'sent') result.payments += 1;
    if (sent.status === 'pending') {
      result.stoppedBy = stopReason(sent.error);
      result.error = sent.error.message;
      return result;
    }
  }

  // 1c) Gastos por confirmar, igual que los cobros.
  for (const item of await listPendingExpenses(db, userId)) {
    if (item.error) continue;
    const sent = await sendExpense(db, api, item);
    if (sent.status === 'sent') result.expenses += 1;
    if (sent.status === 'pending') {
      result.stoppedBy = stopReason(sent.error);
      result.error = sent.error.message;
      return result;
    }
  }

  // 1d) Entregas por confirmar, al final: la PC pide que el cobro del pedido haya llegado antes.
  for (const item of await listPendingDeliveries(db, userId)) {
    if (item.error) continue;
    const sent = await sendDelivery(db, api, item, stamp());
    if (sent.status === 'sent') result.deliveries += 1;
    if (sent.status === 'pending') {
      result.stoppedBy = stopReason(sent.error);
      result.error = sent.error.message;
      return result;
    }
  }

  const after = await queueReport(db, userId);
  api.reportQueue?.(after);
  if (!pull) {
    // Sin descarga no habría otra llamada que lleve el conteo nuevo: se avisa con una consulta ligera.
    if (api.reportQueue && (after.pending !== before.pending || after.review !== before.review)) {
      await api.me().catch(() => undefined);
    }
    return result;
  }

  // 2) Descargar lo nuevo.
  try {
    await saveConfig(db, await api.config(), stamp());

    const since = await readMeta(db, SYNC_SINCE_KEY);
    const fullAt = await readMeta(db, FULL_SYNC_KEY);
    const changes = since ? await listChanges(api, since) : null;
    if (changes) {
      // Todo lo que llega cambió en la PC: se guarda y se baja su detalle.
      await saveSummaries(db, changes.orders, stamp());
      await mapLimit(changes.orders.map((o) => o.id), concurrency, (id) => refreshDetail(db, api, id, stamp()));
    }
    if (changes && fullAt && now().getTime() - Date.parse(fullAt) < FULL_EVERY_MS) {
      await finishPull(db, stamp(), changes.next, null);
      result.pulled = true;
      return result;
    }

    // Vuelta completa: se listan todos los abiertos y solo se baja el detalle que falta o cambió.
    const listed: OrderSummary[] = [];
    let next = changes?.next;
    for (const state of ['pending', 'ready']) {
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const found = await api.orders({ state, page });
        next ??= found.next_since;
        listed.push(...found.orders);
        if (!found.more) break;
      }
    }

    // Lo que el celular ya tiene, en una sola consulta.
    const cached = new Map(
      (await db.all<CachedRow>(`SELECT id, state, due_local, locations, summary, name, detail_at,
        json_extract(detail, '$.version') AS version FROM cache_orders`)).map((r) => [r.id, r]),
    );
    const wanted = new Set(listed.map((o) => o.id));
    // Pedidos que estaban abiertos y ya no aparecen (entregados o cancelados): se actualizan.
    const toFetch = new Set(
      [...cached.values()].filter((r) => !CLOSED.includes(r.state) && !wanted.has(r.id)).map((r) => r.id),
    );
    for (const o of listed) {
      if (needsDetail(cached.get(o.id), o, now(), freshMs)) toFetch.add(o.id);
    }

    await saveSummaries(db, listed, stamp());
    await mapLimit([...toFetch], concurrency, (id) => refreshDetail(db, api, id, stamp()));

    // Entregados y cancelados de hace más de 30 días salen de la copia: la PC los conserva todos.
    await db.run(
      `DELETE FROM cache_orders WHERE state IN ('delivered', 'cancelled') AND COALESCE(detail_at, listed_at) < ?`,
      [new Date(now().getTime() - KEEP_CLOSED_MS).toISOString()],
    );

    await finishPull(db, stamp(), next, stamp());
    result.pulled = true;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.kind === 'unauthorized') throw error;
    result.stoppedBy = stopReason(error);
    result.error = error.message;
  }
  return result;
}
