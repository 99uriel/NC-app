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
