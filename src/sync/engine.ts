// Sincronización con la PC: primero sube la cola de envíos en orden y luego descarga lo nuevo.
// La PC es la fuente de verdad: un envío rechazado o en conflicto no borra nada del servidor,
// se marca para revisarlo.
import type { NcClient } from '../api/client';
import { ApiError } from '../api/errors';
import type { NewOrderPayload, OrderSummary } from '../api/types';
import { CACHE_USER_KEY } from '../db/local';
import { readMeta, saveLastSync, writeMeta } from '../db/meta';
import type { Db } from '../db/types';
import { cachedOpenOrderIds, clearCache, detailAge, saveConfig, saveDetail, saveSummaries } from './cache';
import { markAttempt, markFailed, markSent, MAX_ATTEMPTS, pendingItems } from './outbox';
import { listPendingExpenses, sendExpense } from './expenses';
import { listPending, sendPayment } from './payments';

export type SyncApi = Pick<NcClient, 'me' | 'config' | 'orders' | 'order' | 'createOrder' | 'addPayment' | 'addExpense'>;

export interface SyncOptions {
  db: Db;
  api: SyncApi;
  userId: number;
  now?: () => Date;
  // Descarga lo nuevo después de subir. Falso: solo sube la cola.
  pull?: boolean;
  concurrency?: number;
  // Un detalle descargado hace menos que esto no se vuelve a pedir si el resumen no cambió.
  freshMs?: number;
}

export interface SyncResult {
  sent: number;
  rejected: number;
  conflicts: number;
  // Cobros por confirmar que la PC confirmó en esta vuelta.
  payments: number;
  expenses: number;
  pulled: boolean;
  // Por qué se detuvo antes de terminar, si pasó: sin conexión, PC ocupada u otro error.
  stoppedBy: 'offline' | 'busy' | 'error' | null;
  error?: string;
}

const MAX_PAGES = 20;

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
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await work(item);
    }
  });
  await Promise.all(runners);
}

const signature = (o: Pick<OrderSummary, 'state' | 'due_local' | 'locations' | 'summary' | 'name'>) =>
  [o.state, o.due_local, o.locations ?? '', o.summary ?? '', o.name].join('\u0001');

function isTransient(error: ApiError): boolean {
  return ['network', 'timeout', 'busy', 'rate_limited'].includes(error.kind);
}

function stopReason(error: ApiError): 'offline' | 'busy' | 'error' {
  if (error.kind === 'network' || error.kind === 'timeout') return 'offline';
  if (error.kind === 'busy' || error.kind === 'rate_limited') return 'busy';
  return 'error';
}

export async function syncAll(options: SyncOptions): Promise<SyncResult> {
  const { db, api, userId, now = () => new Date(), pull = true, concurrency = 4, freshMs = 10 * 60 * 1000 } = options;
  const result: SyncResult = { sent: 0, rejected: 0, conflicts: 0, payments: 0, expenses: 0, pulled: false, stoppedBy: null };
  const stamp = () => now().toISOString();

  await claimCache(db, userId);

  // Valida la sesión y renueva el token CSRF que piden las escrituras.
  try {
    await api.me();
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'unauthorized') throw error;
    if (error instanceof ApiError) {
      result.stoppedBy = stopReason(error);
      result.error = error.message;
      return result;
    }
    throw error;
  }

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
      if (isTransient(error) || error.kind === 'server') {
        const attempts = await markAttempt(db, item.id, error.message, stamp());
        if (error.kind === 'server' && attempts >= MAX_ATTEMPTS) {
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

  if (!pull) return result;

  // 2) Descargar lo nuevo.
  try {
    await saveConfig(db, await api.config(), stamp());

    const listed: OrderSummary[] = [];
    for (const state of ['pending', 'ready']) {
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const found = await api.orders({ state, page });
        listed.push(...found.orders);
        if (!found.more) break;
      }
    }

    const known = new Map<number, string>();
    for (const o of listed) {
      const row = await db.first<{ state: string; due_local: string; locations: string | null; summary: string | null; name: string }>(
        'SELECT state, due_local, locations, summary, name FROM cache_orders WHERE id = ?',
        [o.id],
      );
      if (row) known.set(o.id, signature(row as OrderSummary));
    }
    const wanted = new Set(listed.map((o) => o.id));
    const vanished = (await cachedOpenOrderIds(db)).filter((id) => !wanted.has(id));

    await saveSummaries(db, listed, stamp());

    // Pedidos que estaban abiertos y ya no aparecen (entregados o cancelados): se actualizan.
    const toFetch = new Set<number>(vanished);
    for (const o of listed) {
      const age = await detailAge(db, o.id);
      const stale = age === null || now().getTime() - Date.parse(age) > freshMs;
      if (stale || known.get(o.id) !== signature(o)) toFetch.add(o.id);
    }
    await mapLimit([...toFetch], concurrency, async (id) => {
      try {
        await saveDetail(db, await api.order(id), stamp());
      } catch (error) {
        // Si la PC ya no lo entrega a este usuario, se quita de la copia.
        if (error instanceof ApiError && error.kind === 'not_found') {
          await db.run('DELETE FROM cache_orders WHERE id = ?', [id]);
        } else {
          throw error;
        }
      }
    });

    await saveLastSync(db, stamp());
    result.pulled = true;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.kind === 'unauthorized') throw error;
    result.stoppedBy = stopReason(error);
    result.error = error.message;
  }
  return result;
}
