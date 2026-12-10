// Lectura con respaldo: primero la PC; si no hay conexión, la copia local del celular.
import { ApiError } from '../api/errors';

export const isOffline = (error: unknown) =>
  error instanceof ApiError && (error.kind === 'network' || error.kind === 'timeout');

export async function withFallback<T>(
  online: () => Promise<T>,
  offline: () => Promise<T | null>,
): Promise<{ data: T; fromCache: boolean }> {
  try {
    return { data: await online(), fromCache: false };
  } catch (error) {
    if (!isOffline(error)) throw error;
    const cached = await offline();
    // Sin copia local de eso, se muestra el error de conexión.
    if (cached === null) throw error;
    return { data: cached, fromCache: true };
  }
}
