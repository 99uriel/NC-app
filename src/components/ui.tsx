import { useRouter } from 'expo-router';
import type { LucideIcon } from 'lucide-react-native';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { ViewStyle } from 'react-native';
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { OrderSummary } from '../api/types';
import { stageLabel } from '../format';
import { colors } from '../theme/colors';
import { Text } from './Text';

// Sombra suave: las tarjetas flotan sobre el marfil en lugar de llevar borde.
export const lift = { boxShadow: '0px 10px 24px -14px rgba(57, 43, 36, 0.35)' };

// Entra subiendo y aclarándose; `delay` escalona los bloques. Si el celular pide menos movimiento, aparece quieto.
export function Rise({ delay = 0, style, children }: { delay?: number; style?: ViewStyle; children: ReactNode }) {
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!active) return;
      if (reduce) shown.setValue(1);
      else Animated.timing(shown, { toValue: 1, duration: 450, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    });
    return () => {
      active = false;
    };
  }, [shown, delay]);
  const rise = shown.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });
  return <Animated.View style={[style, { opacity: shown, transform: [{ translateY: rise }] }]}>{children}</Animated.View>;
}

export function Screen({ children, bottom = false }: { children: ReactNode; bottom?: boolean }) {
  return (
    <SafeAreaView className="flex-1 bg-marfil" edges={bottom ? ['top', 'bottom'] : ['top']}>
      {children}
    </SafeAreaView>
  );
}

// onBack: para las pantallas por pasos, donde la flecha regresa un paso antes de salir.
export function ScreenHeader({ title, subtitle, back = false, onBack }: { title: string; subtitle?: string; back?: boolean; onBack?: () => void }) {
  const router = useRouter();
  return (
    <View className="px-5 pb-3 pt-3">
      {back && (
        <Pressable
          onPress={onBack ?? (() => router.back())}
          accessibilityRole="button"
          accessibilityLabel="Volver"
          className="mb-2 h-11 w-11 items-center justify-center rounded-full bg-papel active:opacity-70"
          style={lift}>
          <ChevronLeft color={colors.cafe} size={22} strokeWidth={2} />
        </Pressable>
      )}
      <Text className="font-serif text-[34px] leading-[38px] text-cafe">{title}</Text>
      {subtitle ? <Text className="mt-0.5 text-sm text-cafe/70">{subtitle}</Text> : null}
    </View>
  );
}

export function Card({ children, onPress }: { children: ReactNode; onPress?: () => void }) {
  const style = 'rounded-3xl bg-papel p-4';
  if (!onPress)
    return (
      <View className={style} style={lift}>
        {children}
      </View>
    );
  return (
    <Pressable onPress={onPress} className={`${style} active:opacity-80`} style={lift}>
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
      {value !== undefined ? <Text className="font-serif text-3xl text-cafe">{value}</Text> : null}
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
    <View className="m-5 rounded-3xl border border-red-800/30 bg-red-50 p-4">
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
      className={`mr-2 rounded-full border px-3.5 py-2 ${active ? 'border-cafe bg-cafe' : 'border-dorado/60 bg-papel'}`}>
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
