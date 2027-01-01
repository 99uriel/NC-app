import { View } from 'react-native';
import { Text } from './Text';

import { useAuth, useSync } from '../auth/AuthProvider';
import { syncCaption } from '../format';

// "Sin conexión · 2 por enviar · Última sincronización: hoy 10:32". Va arriba de Pendientes, donde
// jalar la lista hacia abajo sincroniza en ese momento.
export function SyncStatus() {
  const { offline, timezone } = useAuth();
  const sync = useSync();
  const parts = [offline ? 'Sin conexión' : 'En línea'];
  if (sync.pending > 0) parts.push(`${sync.pending} por enviar`);
  if (sync.needsReview > 0) parts.push(`${sync.needsReview} por revisar`);
  const attention = offline || sync.needsReview > 0;

  return (
    <View className={`rounded-xl border p-3 ${attention ? 'border-amber-700/50 bg-amber-50' : 'border-dorado bg-crema'}`}>
      <Text className={`text-sm font-semibold ${attention ? 'text-amber-900' : 'text-cafe'}`}>{parts.join(' · ')}</Text>
      <Text className="mt-0.5 text-xs text-cafe/70">
        {sync.running ? 'Sincronizando…' : `Última sincronización: ${syncCaption(sync.lastSync, new Date(), timezone)}`}
      </Text>
      {offline ? (
        <Text className="mt-0.5 text-xs text-amber-900">
          Revisa que Tailscale esté encendido en el celular. Lo que captures se guarda aquí y se envía al volver la conexión.
        </Text>
      ) : null}
      {sync.error ? <Text className="mt-0.5 text-xs text-red-800">{sync.error}</Text> : null}
      <Text className="mt-0.5 text-xs text-cafe/70">Jala la lista hacia abajo para sincronizar ahora.</Text>
    </View>
  );
}
