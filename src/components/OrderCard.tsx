import { useRouter } from 'expo-router';
import { View } from 'react-native';

import type { OrderSummary } from '../api/types';
import { dueCaption } from '../format';
import { Text } from './Text';
import { Card } from './ui';

// "Clienta Ficticia" -> "CF"
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('');

const STEPS = ['Recibido', 'Costura', 'Listo', 'Entregado'];
// Tramo de cada etapa de la PC; si no la trae, el del estado del pedido.
const STEP: Record<string, number> = { received: 0, sewing: 1, ready: 2, delivered: 3, pending: 0, work: 1, ironing: 1, review: 1 };

// Cuatro tramos de avance con la etapa actual en negritas. Cancelado: tramos vacíos y apagados.
function StageBar({ order }: { order: OrderSummary }) {
  const at = order.state === 'cancelled' ? -1 : (STEP[order.production_stage ?? ''] ?? STEP[order.state] ?? 0);
  const fill = at >= 2 ? 'bg-olivo' : 'bg-dorado';
  return (
    <View className="mt-3.5">
      <View className={`flex-row ${at < 0 ? 'opacity-50' : ''}`}>
        {STEPS.map((label, i) => (
          <View key={label} className={`h-[5px] flex-1 rounded-full ${i ? 'ml-1' : ''} ${i <= at ? fill : 'bg-crema'}`} />
        ))}
      </View>
      {at < 0 ? (
        <Text className="mt-1 text-[10px] font-semibold text-cafe/60">Cancelado</Text>
      ) : (
        <View className="mt-1 flex-row">
          {STEPS.map((label, i) => (
            <Text key={label} className={`flex-1 text-[10px] ${i ? 'ml-1' : ''} ${i === at ? 'font-semibold text-cafe' : 'text-cafe/60'}`}>
              {label}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}

export function OrderCard({ order }: { order: OrderSummary }) {
  const router = useRouter();
  const place = order.locations || (order.state === 'delivered' ? 'Salida' : 'Sin asignar');
  return (
    <Card onPress={() => router.push(`/pedido/${order.id}`)}>
      <View className="flex-row items-center">
        <View className="h-10 w-10 items-center justify-center rounded-full bg-crema">
          <Text className="font-serif text-[17px] text-cafe">{initials(order.name)}</Text>
        </View>
        <View className="ml-3 flex-1">
          <Text className="text-[15px] font-semibold text-cafe" numberOfLines={1}>
            {order.name}
          </Text>
          <Text className="text-xs text-cafe/70" numberOfLines={1}>
            {order.folio}
            {order.summary ? ` · ${order.summary}` : ''}
          </Text>
        </View>
        <View className="ml-2 items-end">
          <View className={`rounded-full px-2.5 py-1 ${order.late ? 'bg-vino/10' : 'bg-crema'}`}>
            <Text className={`text-xs font-semibold ${order.late ? 'text-vino' : 'text-cafe'}`}>{dueCaption(order.due_local)}</Text>
          </View>
          <Text className="mt-1 text-[11px] text-cafe/60" numberOfLines={1}>
            {place}
          </Text>
        </View>
      </View>
      <StageBar order={order} />
    </Card>
  );
}
