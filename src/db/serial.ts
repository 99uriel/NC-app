import type { Db } from './types';

// Fila de espera para transacciones: una conexión SQLite solo admite una transacción abierta a la
// vez. Sin esto, dos descargas en paralelo del motor de sincronización podrían chocar en el
// celular ("cannot start a transaction within a transaction").
// No anidar: una transacción que espera a otra dentro de sí misma se quedaría esperando.
export function createTransactionQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return function enqueue<T>(run: () => Promise<T>): Promise<T> {
    const result = tail.then(run);
    tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
}

// Base compartida por toda la app: las escrituras sueltas esperan en la misma fila que las
// transacciones. Si no, un cobro o un pedido guardado a media descarga entraría en la transacción
// de la descarga y se borraría con ella si falla o si se cierra la app antes de confirmarla.
export function queuedDb(raw: Db): Db {
  const enqueue = createTransactionQueue();
  return {
    exec: (sql) => enqueue(() => raw.exec(sql)),
    run: (sql, params) => enqueue(() => raw.run(sql, params)),
    all: raw.all,
    first: raw.first,
    transaction: (work) => enqueue(() => raw.transaction(work)),
  };
}
