import { useFocusEffect, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import AlarmClock from 'lucide-react-native/icons/alarm-clock';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import Plus from 'lucide-react-native/icons/plus';
import { useCallback } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import type { OrderSummary } from '../../src/api/types';
import { useAuth, useSync } from '../../src/auth/AuthProvider';
import { Text } from '../../src/components/Text';
import { Card, ErrorBox, lift, Rise } from '../../src/components/ui';
import { isDone, longDay } from '../../src/format';
import { homeFromCache, listOrders } from '../../src/sync/cache';
import { useLoad } from '../../src/hooks/useLoad';
import { canRegisterSale } from '../../src/orders/draft';
import { nextNavigationToken } from '../../src/orders/filters';
import { colors } from '../../src/theme/colors';

// Costura dorada del encabezado. Quieta: animarla competía con la sincronización al abrir.
function Thread() {
  return (
    <Svg pointerEvents="none" width="100%" height={170} viewBox="0 0 390 170" preserveAspectRatio="none" style={{ position: 'absolute', top: 40, left: 0 }}>
      <Path
        d="M-10 70 C 90 18, 170 128, 260 64 S 380 18, 410 48"
        fill="none"
        stroke={colors.dorado}
        strokeOpacity={0.45}
        strokeWidth={1.5}
        strokeDasharray="7 6"
        strokeLinecap="round"
      />
    </Svg>
  );
}

// Cuenta: cómo va la sincronización y la inicial de quien usa el celular.
function AccountButton({ name, onPress }: { name: string; onPress: () => void }) {
  const { offline } = useAuth();
  const { pending } = useSync();
  const status = offline ? 'Sin conexión' : pending > 0 ? `${pending} por enviar` : 'Al día';
  const dot = offline ? '#D98C7F' : pending > 0 ? colors.dorado : '#9DBB8F';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Tu cuenta"
      accessibilityValue={{ text: status }}
      className="h-11 flex-row items-center rounded-full bg-marfil/10 pl-3 pr-[5px] active:opacity-80">
      <View className="h-[7px] w-[7px] rounded-full" style={{ backgroundColor: dot }} />
      <Text className="ml-2 text-xs text-marfil">{status}</Text>
      <View className="ml-2 h-[34px] w-[34px] items-center justify-center rounded-full bg-dorado">
        <Text className="text-sm font-semibold text-cafe">{name.trim().charAt(0).toUpperCase()}</Text>
      </View>
    </Pressable>
  );
}

const RING = 2 * Math.PI * 36;

// Anillo de avance: cuántas entregas de hoy ya están listas.
function Progress({ done, total }: { done: number; total: number }) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${done} de ${total} entregas listas`} className="h-24 w-24 items-center justify-center">
      <Svg width={96} height={96} viewBox="0 0 96 96" style={{ position: 'absolute' }}>
        <Circle cx={48} cy={48} r={36} fill="none" stroke={colors.marfil} strokeOpacity={0.14} strokeWidth={7} />
        {done > 0 ? (
          <Circle
            cx={48}
            cy={48}
            r={36}
            fill="none"
            stroke={colors.dorado}
            strokeWidth={7}
            strokeLinecap="round"
            strokeDasharray={RING}
            strokeDashoffset={RING * (1 - done / total)}
            transform="rotate(-90 48 48)"
          />
        ) : null}
      </Svg>
      <Text className="text-lg font-semibold text-marfil">{`${done}/${total}`}</Text>
      <Text className="text-[11px] text-marfil/75">listas</Text>
    </View>
  );
}

// Etiqueta de cada entrega en la línea del día.
const LOOK = {
  Entregada: { dot: 'bg-[#C9BBA4]', badge: 'bg-cafe/5', text: 'text-cafe/70' },
  Lista: { dot: 'bg-olivo', badge: 'bg-olivo/15', text: 'text-olivo' },
  'En taller': { dot: 'bg-dorado', badge: 'bg-crema', text: 'text-cafe' },
};

function badgeOf(order: OrderSummary): keyof typeof LOOK {
  if (order.state === 'delivered' || order.production_stage === 'delivered') return 'Entregada';
  if (isDone(order.state) || order.production_stage === 'ready') return 'Lista';
  return 'En taller';
}

function Timeline({ orders, onOpen }: { orders: OrderSummary[]; onOpen: (id: number) => void }) {
  return (
    <View className="mx-5 gap-2.5">
      {/* Costura vertical que une las horas; Android solo puntea bordes completos. */}
      <View
        className="absolute bottom-2 top-2"
        style={{ left: 63, width: 0, borderWidth: 0.75, borderStyle: 'dashed', borderColor: colors.dorado, borderRadius: 1 }}
      />
      {orders.map((order) => {
        const badge = badgeOf(order);
        const look = LOOK[badge];
        return (
          <Pressable key={order.id} onPress={() => onOpen(order.id)} className="flex-row items-center active:opacity-80">
            <Text className="w-11 text-right text-sm font-semibold text-cafe/70">{order.due_local.slice(11, 16)}</Text>
            <View className={`mx-[11px] h-[17px] w-[17px] rounded-full border-[3px] border-marfil ${look.dot}`} />
            <View className="flex-1 flex-row items-center rounded-[18px] bg-papel py-2.5 pl-3.5 pr-3" style={lift}>
              <View className="mr-2 flex-1">
                <Text className="text-[15px] font-semibold text-cafe" numberOfLines={1}>{order.name}</Text>
                {order.summary ? <Text className="text-xs text-cafe/70" numberOfLines={1}>{order.summary}</Text> : null}
              </View>
              <View className={`rounded-full px-[9px] py-1 ${look.badge}`}>
                <Text className={`text-[11px] font-semibold ${look.text}`}>{badge}</Text>
              </View>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function InicioScreen() {
  const router = useRouter();
  const { user, day, timezone, can, read, offline, syncNow } = useAuth();
  const canOrders = can('orders.read');
  const home = useLoad(
    () => read((c) => c.home(), (db, ctx) => homeFromCache(db, ctx, timezone ?? 'America/Monterrey')),
    'home',
    { offline, reconnect: syncNow },
  );
  // Entregas de hoy para la línea por hora; la reconexión ya la pide la carga de arriba.
  const due = useLoad(
    async () =>
      canOrders
        ? read((c) => c.orders({ state: 'today', page: 1 }), (db, ctx) => listOrders(db, { state: 'today', page: 1 }, ctx))
        : null,
    'today',
    { offline },
  );

  // Íconos del celular en claro sobre el encabezado café; al salir vuelven a oscuro.
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('light');
      return () => setStatusBarStyle('dark');
    }, []),
  );

  const metrics = home.data?.metrics;
  const today = home.data?.day ?? day;
  const overdue = canOrders ? (metrics?.overdue ?? 0) : 0;
  const error = home.error ?? due.error;
  const orders = due.data ? [...due.data.orders].sort((a, b) => a.due_local.localeCompare(b.due_local)) : null;
  const total = orders?.length ?? 0;
  const done = orders?.filter((o) => badgeOf(o) !== 'En taller').length ?? 0;
  const canSell = canRegisterSale(can);

  const reload = () => {
    home.reload();
    due.reload();
  };

  return (
    <View className="flex-1 bg-marfil">
      <ScrollView
        contentContainerClassName={canSell ? 'pb-28' : 'pb-8'}
        refreshControl={<RefreshControl refreshing={home.refreshing || due.refreshing} onRefresh={reload} />}>
        <SafeAreaView edges={['top']} className="bg-cafe px-6 pb-4 pt-5">
          <Thread />
          <View className="flex-row items-center justify-between">
            <Text className="text-[11px] font-semibold uppercase tracking-[3px] text-dorado">Nancy Couture</Text>
            <AccountButton name={user?.name ?? ''} onPress={() => router.push('/cuenta')} />
          </View>
          <Rise>
            <Text className="mt-3 font-serif text-[38px] leading-[42px] text-marfil">Hola, {user?.name ?? ''}</Text>
            <Text className="text-sm text-marfil/75">{today ? longDay(today) : ' '}</Text>
          </Rise>
          {canOrders ? (
            <Rise delay={80}>
              <View className="mt-4 flex-row items-center justify-between">
                <View>
                  <Text className="text-[11px] font-semibold uppercase tracking-[2px] text-dorado">Entregas de hoy</Text>
                  <Text className="font-serif text-[68px] leading-[72px] text-marfil">{metrics?.today ?? '—'}</Text>
                  {total > 0 ? (
                    <Text className="text-[13px] text-marfil/75">{`${done} ${done === 1 ? 'lista' : 'listas'} · ${total - done} en taller`}</Text>
                  ) : null}
                </View>
                {total > 0 ? <Progress done={done} total={total} /> : null}
              </View>
            </Rise>
          ) : null}
        </SafeAreaView>
        {/* Orilla curva del encabezado. */}
        <Svg width="100%" height={36} viewBox="0 0 390 36" preserveAspectRatio="none">
          <Path d="M0 0H390Q195 72 0 0Z" fill={colors.cafe} />
        </Svg>

        {/* Aviso sobre la orilla: solo cuando hay entregas de días pasados sin cerrar. */}
        {overdue > 0 ? (
          <Rise delay={120} style={{ marginTop: -36 }}>
            <Pressable
              onPress={() => router.navigate({ pathname: '/pedidos', params: { state: 'overdue', t: nextNavigationToken() } })}
              accessibilityRole="button"
              className="mx-5 h-16 flex-row items-center rounded-[22px] bg-papel pl-3 pr-4 active:opacity-80"
              style={lift}>
              <View className="h-10 w-10 items-center justify-center rounded-full bg-vino/10">
                <AlarmClock color={colors.vino} size={20} strokeWidth={1.9} />
              </View>
              <View className="ml-3 flex-1">
                <Text className="text-[15px] font-semibold text-vino">{`${overdue} ${overdue === 1 ? 'entrega atrasada' : 'entregas atrasadas'}`}</Text>
                <Text className="text-xs text-cafe/70">Ya pasó su fecha · toca para ver</Text>
              </View>
              <ChevronRight color={colors.vino} size={18} strokeWidth={2} />
            </Pressable>
          </Rise>
        ) : null}

        {error ? <ErrorBox message={error} /> : null}

        {canOrders ? (
          <Rise delay={160}>
            <View className={`mx-6 mb-2.5 flex-row items-baseline justify-between ${overdue > 0 ? 'mt-5' : 'mt-1'}`}>
              <Text className="font-serif text-2xl text-cafe">Hoy, por hora</Text>
              {metrics ? (
                <Text className="text-xs text-cafe/70">{`Mañana: ${metrics.tomorrow} ${metrics.tomorrow === 1 ? 'entrega' : 'entregas'}`}</Text>
              ) : null}
            </View>
            {orders && orders.length > 0 ? <Timeline orders={orders} onOpen={(id) => router.push(`/pedido/${id}`)} /> : null}
            {orders && orders.length === 0 ? <Text className="mx-6 text-sm text-cafe/70">Hoy no hay entregas.</Text> : null}
          </Rise>
        ) : (
          <View className="mx-5 mt-1">
            <Card>
              <Text className="text-base text-cafe/70">Tu usuario no tiene pedidos para consultar.</Text>
            </Card>
          </View>
        )}
      </ScrollView>

      {canSell ? (
        <Pressable
          onPress={() => router.push('/nuevo-pedido')}
          accessibilityRole="button"
          className="absolute bottom-4 right-5 h-14 flex-row items-center rounded-full bg-dorado pl-[7px] pr-[18px] active:opacity-80"
          style={{ boxShadow: '0px 12px 24px -12px rgba(125, 100, 64, 0.95)' }}>
          <View className="h-[42px] w-[42px] items-center justify-center rounded-full bg-cafe">
            <Plus color={colors.marfil} size={20} strokeWidth={2} />
          </View>
          <Text className="ml-2.5 text-[15px] font-semibold text-cafe">Nuevo pedido</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
