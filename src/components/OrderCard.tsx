import { useRouter } from 'expo-router';
import { View } from 'react-native';

import type { OrderSummary } from '../api/types';
import { dueCaption } from '../format';
import { Text } from './Text';
import { Card, Seam, StatusBadge } from './ui';

// "Clienta Ficticia" -> "CF"
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('');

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
        <View className={`ml-2 rounded-full px-2.5 py-1 ${order.late ? 'bg-vino/10' : 'bg-crema'}`}>
          <Text className={`text-xs font-semibold ${order.late ? 'text-vino' : 'text-cafe'}`}>{dueCaption(order.due_local)}</Text>
        </View>
      </View>
      <View className="my-3">
        <Seam />
      </View>
      <View className="flex-row items-center justify-between">
        <StatusBadge order={order} />
        <Text className="text-xs text-cafe/70">{place}</Text>
      </View>
    </Card>
  );
}
