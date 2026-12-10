import { useRouter } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { useAuth } from '../../src/auth/AuthProvider';
import { SyncStatus } from '../../src/components/SyncStatus';
import { Card, ErrorBox, Screen } from '../../src/components/ui';
import { longDay } from '../../src/format';
import { homeFromCache } from '../../src/sync/cache';
import { useLoad } from '../../src/hooks/useLoad';
import { canRegisterSale } from '../../src/orders/draft';
import { nextNavigationToken } from '../../src/orders/filters';

function Count({ value }: { value: number | undefined }) {
  return <Text className="text-3xl font-semibold text-cafe">{value ?? '—'}</Text>;
}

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

        <View className="mb-3">
          <SyncStatus />
        </View>

        {canRegisterSale(can) ? (
          <Pressable onPress={() => router.push('/nuevo-pedido')} className="mb-3 items-center rounded-lg bg-cafe py-3">
            <Text className="text-base font-semibold text-marfil">Nuevo pedido</Text>
          </Pressable>
        ) : null}

        {error ? <ErrorBox message={error} onRetry={retry} /> : null}

        {canOrders ? (
          <>
            <View className="flex-row gap-3">
              {(
                [
                  ['today', 'Entregas de hoy'],
                  ['tomorrow', 'Entregas de mañana'],
                  ['overdue', 'Entregas atrasadas'],
                ] as const
              ).map(([key, label]) => (
                <View key={key} className="flex-1">
                  <Card onPress={() => goOrders(key)}>
                    <Text
                      className={`text-3xl font-semibold ${key === 'overdue' && (metrics?.overdue ?? 0) > 0 ? 'text-red-800' : 'text-cafe'}`}>
                      {metrics?.[key] ?? '—'}
                    </Text>
                    <Text className="mt-1 text-xs text-cafe/70">{label}</Text>
                  </Card>
                </View>
              ))}
            </View>

            <View className="mt-3 flex-row gap-3">
              <View className="flex-1">
                <Card onPress={() => goOrders('pending')}>
                  <Count value={metrics?.pending} />
                  <Text className="mt-1 text-xs text-cafe/70">Pedidos pendientes</Text>
                </Card>
              </View>
              <View className="flex-1">
                <Card onPress={() => router.push('/listos')}>
                  <Count value={metrics?.ready} />
                  <Text className="mt-1 text-xs text-cafe/70">Listos para recoger</Text>
                </Card>
              </View>
            </View>
          </>
        ) : (
          <Card>
            <Text className="text-base text-cafe/70">Tu usuario no tiene pedidos para consultar.</Text>
          </Card>
        )}

        {can('agenda.read') ? (
          <View className="mt-3">
            <Card onPress={() => router.navigate('/agenda')}>
              <Text className="text-base font-semibold text-cafe">Agenda de entregas</Text>
              <Text className="mt-0.5 text-sm text-cafe/70">Consultar próximos compromisos</Text>
            </Card>
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
