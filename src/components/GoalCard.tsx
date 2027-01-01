import { useRouter } from 'expo-router';
import Target from 'lucide-react-native/icons/target';
import Trophy from 'lucide-react-native/icons/trophy';
import { Pressable, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { useLoad } from '../hooks/useLoad';
import { weekGoal } from '../orders/goal';
import { colors } from '../theme/colors';
import { Text } from './Text';
import { lift } from './ui';

export function GoalBar({ percent, done, dark = false }: { percent: number; done: boolean; dark?: boolean }) {
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel="Meta de la semana"
      accessibilityValue={{ min: 0, max: 100, now: Math.min(100, percent) }}
      className={`h-2.5 overflow-hidden rounded-full ${dark ? 'bg-marfil/20' : 'bg-crema'}`}>
      <View className={`h-full rounded-full ${done && !dark ? 'bg-olivo' : dark ? 'bg-dorado' : 'bg-cafe'}`} style={{ width: `${Math.min(100, percent)}%` }} />
    </View>
  );
}

// Motivador de Inicio. Solo dice el porcentaje: el mostrador puede estar a la vista de las clientas.
// Sin meta en la PC o sin conexión no ocupa lugar.
export function GoalCard({ today }: { today: string | null }) {
  const router = useRouter();
  const { can, read, offline, syncNow } = useAuth();
  const allowed = can('sales.read') && today !== null;
  const { data } = useLoad(
    async () => (allowed ? { sales: await read((c) => c.salesWeek(today), async () => null) } : null),
    allowed ? `meta:${today}` : 'sin-permiso',
    { offline, reconnect: syncNow },
  );
  const goal = weekGoal(data?.sales);
  if (!goal) return null;
  const Icon = goal.done ? Trophy : Target;
  return (
    <Pressable onPress={() => router.navigate('/ventas')} accessibilityRole="button" className="mx-5 mt-3 rounded-[26px] bg-papel p-4 active:opacity-80" style={lift}>
      <View className="mb-3 flex-row items-center">
        <View className={`h-9 w-9 items-center justify-center rounded-full ${goal.done ? 'bg-dorado' : 'bg-crema'}`}>
          <Icon color={colors.cafe} size={18} strokeWidth={1.75} />
        </View>
        <View className="ml-3 flex-1">
          <Text className="text-[15px] font-semibold text-cafe">{goal.cheer}</Text>
          <Text className="text-[13px] text-cafe/70">Meta de la semana</Text>
        </View>
        <Text className={`font-serif text-[28px] leading-[32px] ${goal.done ? 'text-olivo' : 'text-cafe'}`}>{goal.percent} %</Text>
      </View>
      <GoalBar percent={goal.percent} done={goal.done} />
    </Pressable>
  );
}
