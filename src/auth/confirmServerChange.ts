import { Alert } from 'react-native';

import { normalizeServerUrl } from '../config/serverUrl';
import { sameServer } from '../db/servers';
import type { Db } from '../db/types';
import { unsentCount } from '../sync/engine';

// Cada PC tiene su propio archivo: lo que falta por subir a la anterior se queda esperándola. Antes de
// cambiar de dirección con algo pendiente se avisa. Devuelve si se sigue adelante.
export async function confirmServerChange(db: Db | null, current: string | null, address: string): Promise<boolean> {
  const next = normalizeServerUrl(address);
  if (!db || !current || sameServer(current, next)) return true;
  const left = await unsentCount(db);
  if (left === 0) return true;
  return new Promise((resolve) => {
    Alert.alert(
      'Cambiar de PC',
      `${left === 1 ? 'Falta 1 captura' : `Faltan ${left} capturas`} por subir a ${current}. Se ${left === 1 ? 'queda' : 'quedan'} en este celular y solo se ${left === 1 ? 'sube' : 'suben'} cuando vuelvas a entrar con esa dirección.`,
      [
        { text: 'Cancelar', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Cambiar', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: false },
    );
  });
}
