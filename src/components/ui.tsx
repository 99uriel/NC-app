import { useRouter } from 'expo-router';
import type { LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { OrderSummary } from '../api/types';
import { stageLabel } from '../format';
import { colors } from '../theme/colors';

export function Screen({ children, bottom = false }: { children: ReactNode; bottom?: boolean }) {
  return (
    <SafeAreaView className="flex-1 bg-marfil" edges={bottom ? ['top', 'bottom'] : ['top']}>
      {children}
    </SafeAreaView>
  );
}

export function ScreenHeader({ title, subtitle, back = false }: { title: string; subtitle?: string; back?: boolean }) {
  const router = useRouter();
  return (
    <View className="px-5 pb-2 pt-3">
      {back && (
        <Pressable onPress={() => router.back()} hitSlop={12} className="mb-1 self-start">
          <Text className="text-base text-cafe/70">‹ Volver</Text>
        </Pressable>
      )}
      <Text className="text-2xl font-semibold text-cafe">{title}</Text>
      {subtitle ? <Text className="mt-0.5 text-sm text-cafe/60">{subtitle}</Text> : null}
    </View>
  );
}

export function Card({ children, onPress }: { children: ReactNode; onPress?: () => void }) {
  const style = 'rounded-xl border border-dorado bg-crema p-4';
  if (!onPress) return <View className={style}>{children}</View>;
  return (
    <Pressable onPress={onPress} className={`${style} active:opacity-70`}>
      {children}
    </Pressable>
  );
}

// Separador como una costura: línea punteada dorada. Android solo puntea bordes completos,
// por eso es una vista de alto 0 con borde en los cuatro lados.
export function Seam() {
  return <View style={{ height: 0, borderWidth: 0.75, borderStyle: 'dashed', borderColor: colors.dorado, borderRadius: 1 }} />;
}

// Renglón de menú: texto a la izquierda, dato a la derecha, sin caja.
export function MenuRow({
  title,
  detail,
  value,
  icon: Icon,
  onPress,
}: {
  title: string;
  detail?: string;
  value?: ReactNode;
  icon?: LucideIcon;
  onPress?: () => void;
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} className="flex-row items-center py-3.5 active:opacity-60">
      {Icon ? (
        <View className="mr-3 h-10 w-10 items-center justify-center rounded-full bg-crema">
          <Icon color={colors.cafe} size={20} strokeWidth={1.75} />
        </View>
      ) : null}
      <View className="flex-1 pr-3">
        <Text className="text-base font-semibold text-cafe">{title}</Text>
        {detail ? <Text className="mt-0.5 text-sm text-cafe/60">{detail}</Text> : null}
      </View>
      {value !== undefined ? <Text className="text-2xl font-semibold text-cafe">{value}</Text> : null}
      {onPress ? <Text className="ml-3 text-xl text-dorado">›</Text> : null}
    </Pressable>
  );
}

export function Loading() {
  return (
    <View className="flex-1 items-center justify-center p-6">
      <ActivityIndicator color={colors.dorado} size="large" />
    </View>
  );
}

// Sin botón: se vuelve a intentar deslizando hacia abajo. Con onRefresh (cuando el aviso ocupa
// la pantalla) el aviso mismo se puede deslizar; dentro de una lista, ya lo hace la lista.
export function ErrorBox({ message, onRefresh }: { message: string; onRefresh?: () => void }) {
  const box = (
    <View className="m-5 rounded-xl border border-red-800/40 bg-red-50 p-4">
      <Text className="text-sm text-red-900">{message}</Text>
      <Text className="mt-2 text-xs text-red-900/70">Desliza hacia abajo para volver a intentar.</Text>
    </View>
  );
  if (!onRefresh) return box;
  return (
    <ScrollView contentContainerClassName="flex-grow" refreshControl={<RefreshControl refreshing={false} onRefresh={onRefresh} />}>
      {box}
    </ScrollView>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <View className="items-center p-8">
      <Text className="text-center text-base text-cafe/60">{text}</Text>
    </View>
  );
}

export function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityState={{ selected: active }}
      className={`mr-2 rounded-full border px-3 py-1.5 ${active ? 'border-cafe bg-cafe' : 'border-dorado bg-crema'}`}>
      <Text className={`text-sm ${active ? 'font-semibold text-marfil' : 'text-cafe'}`}>{label}</Text>
    </Pressable>
  );
}

export function StatusBadge({ order }: { order: Pick<OrderSummary, 'state' | 'production_stage' | 'late'> }) {
  const done = order.state === 'ready' || order.state === 'delivered';
  return (
    <Text className={`text-sm font-semibold ${done ? 'text-green-800' : 'text-amber-800'}`}>
      {stageLabel(order)}
      {order.late ? <Text className="text-red-800"> · Atrasado</Text> : null}
    </Text>
  );
}
