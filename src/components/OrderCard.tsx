import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';

import type { OrderSummary } from '../api/types';
import { dueCaption } from '../format';
import { Card, StatusBadge } from './ui';

export function OrderCard({ order }: { order: OrderSummary }) {
  const router = useRouter();
  const place = order.locations || (order.state === 'delivered' ? 'Salida' : 'Sin asignar');
  return (
    <Card onPress={() => router.push(`/pedido/${order.id}`)}>
      <View className="flex-row items-center justify-between">
        <Text className="text-xs text-cafe/60">{order.folio}</Text>
        <StatusBadge order={order} />
      </View>
      <Text className="mt-1 text-lg font-semibold text-cafe">{order.name}</Text>
      {order.summary ? <Text className="mt-0.5 text-sm text-cafe/80">{order.summary}</Text> : null}
      <View className="mt-3 flex-row items-center justify-between border-t border-dorado/50 pt-2">
        <Text className="text-xs text-cafe/70">{dueCaption(order.due_local)}</Text>
        <Text className="text-xs text-cafe/70">{place}</Text>
      </View>
    </Card>
  );
}
