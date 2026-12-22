import { Alert } from 'react-native';

import type { Db } from '../db/types';
import { queueReport } from '../sync/engine';

// Cerrar sesión no borra lo capturado, pero solo lo sube el usuario que lo capturó: antes de salir
// con algo sin subir se avisa.
export async function confirmLogout(db: Db | null, userId: number | undefined, logout: () => Promise<void>): Promise<void> {
  const report = db && userId !== undefined ? await queueReport(db, userId).catch(() => null) : null;
  const left = report ? report.pending + report.review : 0;
  if (left === 0) return logout();
  Alert.alert(
    'Cerrar sesión',
    `${left === 1 ? 'Falta 1 captura' : `Faltan ${left} capturas`} por subir a la PC. Se ${left === 1 ? 'queda' : 'quedan'} en este celular y solo se ${left === 1 ? 'sube' : 'suben'} cuando vuelvas a entrar con tu usuario.`,
    [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Cerrar sesión', style: 'destructive', onPress: () => void logout() },
    ],
  );
}
