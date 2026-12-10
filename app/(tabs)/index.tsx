import { useRouter } from 'expo-router';
import { CalendarDays, ClipboardList, PackageCheck, Plus } from 'lucide-react-native';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { useAuth } from '../../src/auth/AuthProvider';
import { SyncStatus } from '../../src/components/SyncStatus';
import { Card, ErrorBox, MenuRow, Screen, Seam } from '../../src/components/ui';
import { longDay } from '../../src/format';
import { homeFromCache } from '../../src/sync/cache';
import { useLoad } from '../../src/hooks/useLoad';
import { canRegisterSale } from '../../src/orders/draft';
import { nextNavigationToken } from '../../src/orders/filters';
import { colors } from '../../src/theme/colors';

export default function InicioScreen() {
  const router = useRouter();
  const { user, day, timezone, can, read } = useAuth();
  const { data, error, refreshing, reload, retry } = useLoad(
    () => read((c) => c.home(), (db, ctx) => homeFromCache(db, ctx, timezone ?? 'America/Monterrey')),
    'home',
  );

  const metrics = data?.metrics;
  const canOrders = can('orders.read');
  const today = data?.day ?? day;

  const goOrders = (state: string) =>
    router.navigate({ pathname: '/pedidos', params: { state, t: nextNavigationToken() } });

  return (
    <Screen>
      <ScrollView
        contentContainerClassName="p-5 pb-10"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}>
        <Text className="text-2xl font-semibold text-cafe">Hola, {user?.name ?? ''}</Text>
        <Text className="mb-5 mt-0.5 text-sm text-cafe/60">{today ? longDay(today) : ' '}</Text>

        {error ? <ErrorBox message={error} onRetry={retry} /> : null}

        {canOrders ? (
          <>
            {/* Lo único fuerte de la pantalla: lo que sale hoy. */}
            <Pressable onPress={() => goOrders('today')} className="rounded-2xl bg-cafe px-5 pb-4 pt-5 active:opacity-90">
              <Text className="text-sm text-dorado">Entregas de hoy</Text>
              <Text className="mt-1 text-6xl font-semibold text-marfil">{metrics?.today ?? '—'}</Text>
              <View className="mt-4 flex-row gap-3">
                <Pressable onPress={() => goOrders('tomorrow')} className="flex-1 rounded-xl border border-dorado/50 px-3 py-2 active:opacity-70">
                  <Text className="text-xl font-semibold text-marfil">{metrics?.tomorrow ?? '—'}</Text>
                  <Text className="text-xs text-marfil/70">Entregas de mañana</Text>
                </Pressable>
                <Pressable
                  onPress={() => goOrders('overdue')}
                  className={`flex-1 rounded-xl px-3 py-2 active:opacity-70 ${(metrics?.overdue ?? 0) > 0 ? 'bg-vino' : 'border border-dorado/50'}`}>
                  <Text className="text-xl font-semibold text-marfil">{metrics?.overdue ?? '—'}</Text>
                  <Text className="text-xs text-marfil/70">Entregas atrasadas</Text>
                </Pressable>
              </View>
            </Pressable>

            {canRegisterSale(can) ? (
              <Pressable onPress={() => router.push('/nuevo-pedido')} className="mt-3 flex-row items-center justify-center gap-2 rounded-xl bg-dorado py-3.5 active:opacity-80">
                <Plus color={colors.cafe} size={20} strokeWidth={2} />
                <Text className="text-base font-semibold text-cafe">Nuevo pedido</Text>
              </Pressable>
            ) : null}

            <View className="mt-4">
              <MenuRow icon={ClipboardList} title="Pedidos pendientes" value={metrics?.pending ?? '—'} onPress={() => goOrders('pending')} />
              <Seam />
              <MenuRow icon={PackageCheck} title="Listos para recoger" value={metrics?.ready ?? '—'} onPress={() => router.push('/listos')} />
              {can('agenda.read') ? (
                <>
                  <Seam />
                  <MenuRow icon={CalendarDays} title="Agenda de entregas" detail="Consultar próximos compromisos" onPress={() => router.navigate('/agenda')} />
                </>
              ) : null}
            </View>
          </>
        ) : (
          <>
            {canRegisterSale(can) ? (
              <Pressable onPress={() => router.push('/nuevo-pedido')} className="mb-3 items-center rounded-xl bg-dorado py-3.5 active:opacity-80">
                <Text className="text-base font-semibold text-cafe">Nuevo pedido</Text>
              </Pressable>
            ) : null}
            <Card>
              <Text className="text-base text-cafe/70">Tu usuario no tiene pedidos para consultar.</Text>
            </Card>
            {can('agenda.read') ? (
              <View className="mt-3">
                <MenuRow icon={CalendarDays} title="Agenda de entregas" detail="Consultar próximos compromisos" onPress={() => router.navigate('/agenda')} />
              </View>
            ) : null}
          </>
        )}

        <View className="mt-6">
          <SyncStatus />
        </View>
      </ScrollView>
    </Screen>
  );
}
