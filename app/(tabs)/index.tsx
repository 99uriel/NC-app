import { useFocusEffect, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { CalendarDays, PackageCheck, Plus, Scissors } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { useAuth } from '../../src/auth/AuthProvider';
import { SyncStatus } from '../../src/components/SyncStatus';
import { Text } from '../../src/components/Text';
import { Card, ErrorBox, lift, Rise } from '../../src/components/ui';
import { longDay } from '../../src/format';
import { homeFromCache } from '../../src/sync/cache';
import { useLoad } from '../../src/hooks/useLoad';
import { canRegisterSale } from '../../src/orders/draft';
import { nextNavigationToken } from '../../src/orders/filters';
import { colors } from '../../src/theme/colors';

const AnimatedPath = Animated.createAnimatedComponent(Path);

// Costura dorada del encabezado: al abrir Inicio las puntadas corren un momento y se detienen.
function Thread() {
  const [offset] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (active && !reduce) {
        Animated.timing(offset, { toValue: -120, duration: 2400, easing: Easing.out(Easing.quad), useNativeDriver: false }).start();
      }
    });
    return () => {
      active = false;
    };
  }, [offset]);
  return (
    <Svg pointerEvents="none" width="100%" height={170} viewBox="0 0 390 170" preserveAspectRatio="none" style={{ position: 'absolute', top: 40, left: 0 }}>
      <AnimatedPath
        d="M-10 70 C 90 18, 170 128, 260 64 S 380 18, 410 48"
        fill="none"
        stroke={colors.dorado}
        strokeOpacity={0.45}
        strokeWidth={1.5}
        strokeDasharray="7 6"
        strokeLinecap="round"
        strokeDashoffset={offset}
      />
    </Svg>
  );
}

function Tile({ icon: Icon, value, label, onPress, tone = 'papel' }: { icon: LucideIcon; value: number | string; label: string; onPress: () => void; tone?: 'papel' | 'crema' }) {
  return (
    <Pressable onPress={onPress} className={`flex-1 rounded-[26px] p-4 active:opacity-80 ${tone === 'papel' ? 'bg-papel' : 'bg-crema'}`} style={tone === 'papel' ? lift : undefined}>
      <View className={`h-9 w-9 items-center justify-center rounded-full ${tone === 'papel' ? 'bg-crema' : 'bg-marfil'}`}>
        <Icon color={colors.cafe} size={18} strokeWidth={1.75} />
      </View>
      <Text className="mt-2.5 font-serif text-[36px] leading-[38px] text-cafe">{value}</Text>
      <Text className="text-[13px] font-medium text-cafe">{label}</Text>
    </Pressable>
  );
}

export default function InicioScreen() {
  const router = useRouter();
  const { user, day, timezone, can, read } = useAuth();
  const { data, error, refreshing, reload } = useLoad(
    () => read((c) => c.home(), (db, ctx) => homeFromCache(db, ctx, timezone ?? 'America/Monterrey')),
    'home',
  );

  // Íconos del celular en claro sobre el encabezado café; al salir vuelven a oscuro.
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('light');
      return () => setStatusBarStyle('dark');
    }, []),
  );

  const metrics = data?.metrics;
  const canOrders = can('orders.read');
  const today = data?.day ?? day;
  const late = (metrics?.overdue ?? 0) > 0;

  const goOrders = (state: string) =>
    router.navigate({ pathname: '/pedidos', params: { state, t: nextNavigationToken() } });

  const newOrder = canRegisterSale(can) ? (
    <Rise delay={160}>
      <Pressable
        onPress={() => router.push('/nuevo-pedido')}
        className="mx-5 mt-4 h-[58px] flex-row items-center rounded-full bg-dorado px-2 active:opacity-80"
        style={{ boxShadow: '0px 12px 24px -14px rgba(125, 100, 64, 0.9)' }}>
        <View className="h-[42px] w-[42px] items-center justify-center rounded-full bg-cafe">
          <Plus color={colors.marfil} size={20} strokeWidth={2} />
        </View>
        <Text className="ml-3 text-base font-semibold text-cafe">Nuevo pedido</Text>
      </Pressable>
    </Rise>
  ) : null;

  const agenda = can('agenda.read') ? (
    <Pressable onPress={() => router.navigate('/agenda')} className="mx-5 mt-3 flex-row items-center rounded-[26px] bg-papel p-4 active:opacity-80" style={lift}>
      <View className="h-9 w-9 items-center justify-center rounded-full bg-crema">
        <CalendarDays color={colors.cafe} size={18} strokeWidth={1.75} />
      </View>
      <View className="ml-3 flex-1">
        <Text className="text-[15px] font-semibold text-cafe">Agenda de entregas</Text>
        <Text className="text-[13px] text-cafe/70">Consultar próximos compromisos</Text>
      </View>
      <Text className="text-xl text-dorado">›</Text>
    </Pressable>
  ) : null;

  return (
    <View className="flex-1 bg-marfil">
      <ScrollView
        contentContainerClassName="pb-8"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}>
        <SafeAreaView edges={['top']} className="bg-cafe px-6 pb-4 pt-5">
          <Thread />
          <Text className="text-[11px] font-semibold uppercase tracking-[3px] text-dorado">Nancy Couture</Text>
          <Rise>
            <Text className="mt-3 font-serif text-[38px] leading-[42px] text-marfil">Hola, {user?.name ?? ''}</Text>
            <Text className="text-sm text-marfil/75">{today ? longDay(today) : ' '}</Text>
          </Rise>
          {canOrders ? (
            <Rise delay={80}>
              <Pressable onPress={() => goOrders('today')} className="mt-5 self-start active:opacity-80">
                <Text className="text-[11px] font-semibold uppercase tracking-[2px] text-dorado">Entregas de hoy</Text>
                <Text className="font-serif text-[68px] leading-[72px] text-marfil">{metrics?.today ?? '—'}</Text>
              </Pressable>
            </Rise>
          ) : null}
        </SafeAreaView>
        {/* Orilla curva del encabezado. */}
        <Svg width="100%" height={36} viewBox="0 0 390 36" preserveAspectRatio="none">
          <Path d="M0 0H390Q195 72 0 0Z" fill={colors.cafe} />
        </Svg>

        {canOrders ? (
          <>
            <Rise delay={80} style={{ marginTop: -36 }}>
              <View className="flex-row gap-3 px-5">
                <Pressable onPress={() => goOrders('tomorrow')} className="flex-1 rounded-3xl bg-papel px-4 py-3 active:opacity-80" style={lift}>
                  <Text className="text-xs text-cafe/70">Entregas de mañana</Text>
                  <Text className="font-serif text-[32px] leading-[36px] text-cafe">{metrics?.tomorrow ?? '—'}</Text>
                </Pressable>
                <Pressable onPress={() => goOrders('overdue')} className="flex-1 rounded-3xl bg-papel px-4 py-3 active:opacity-80" style={lift}>
                  <Text className={`text-xs ${late ? 'text-vino' : 'text-cafe/70'}`}>Entregas atrasadas</Text>
                  <Text className={`font-serif text-[32px] leading-[36px] ${late ? 'text-vino' : 'text-cafe'}`}>{metrics?.overdue ?? '—'}</Text>
                </Pressable>
              </View>
            </Rise>

            {newOrder}
            {error ? <ErrorBox message={error} /> : null}

            <Rise delay={240}>
              <Text className="mx-6 mb-2.5 mt-6 font-serif text-2xl text-cafe">Tu taller</Text>
              <View className="flex-row gap-3 px-5">
                <Tile icon={Scissors} value={metrics?.pending ?? '—'} label="Pedidos pendientes" onPress={() => goOrders('pending')} />
                <Tile icon={PackageCheck} value={metrics?.ready ?? '—'} label="Listos para recoger" tone="crema" onPress={() => router.push('/listos')} />
              </View>
              {agenda}
            </Rise>
          </>
        ) : (
          <>
            {newOrder}
            {error ? <ErrorBox message={error} /> : null}
            <View className="mx-5 mt-4">
              <Card>
                <Text className="text-base text-cafe/70">Tu usuario no tiene pedidos para consultar.</Text>
              </Card>
            </View>
            {agenda}
          </>
        )}

        <View className="mx-5 mt-6">
          <SyncStatus />
        </View>
      </ScrollView>
    </View>
  );
}
