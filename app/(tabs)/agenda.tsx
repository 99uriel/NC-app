import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { Text } from '../../src/components/Text';

import type { OrderSummary } from '../../src/api/types';
import { useAuth } from '../../src/auth/AuthProvider';
import { Card, Empty, ErrorBox, Loading, Screen, ScreenHeader, StatusBadge } from '../../src/components/ui';
import { addDays, longDay, monthYear, WEEKDAYS_INITIAL, weekStart } from '../../src/format';
import { useLoad } from '../../src/hooks/useLoad';
import { agendaFromCache } from '../../src/sync/cache';

const NO_ORDERS: OrderSummary[] = [];

export default function AgendaScreen() {
  const router = useRouter();
  const { read, day: serverDay, offline, syncNow } = useAuth();
  const [selected, setSelected] = useState(serverDay ?? new Date().toISOString().slice(0, 10));
  const start = weekStart(selected);
  const end = addDays(start, 7);

  const { data, error, loading, refreshing, reload, retry } = useLoad(
    () => read((c) => c.agenda(start, end), (db, ctx) => agendaFromCache(db, start, end, ctx)),
    start,
    { offline, reconnect: syncNow },
  );

  const week = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(start, index)), [start]);
  const byDay = useMemo(() => {
    const grouped = new Map<string, OrderSummary[]>();
    for (const order of data ?? NO_ORDERS) {
      const day = order.due_local.slice(0, 10);
      const group = grouped.get(day);
      if (group) group.push(order);
      else grouped.set(day, [order]);
    }
    return grouped;
  }, [data]);
  const ofDay = byDay.get(selected) ?? NO_ORDERS;

  return (
    <Screen>
      <ScreenHeader title="Agenda de entregas" />
      <View className="flex-row items-center justify-between px-5">
        <Pressable onPress={() => setSelected(addDays(selected, -7))} hitSlop={12} accessibilityLabel="Semana anterior">
          <Text className="px-2 text-2xl text-cafe">‹</Text>
        </Pressable>
        <Text className="text-base font-semibold capitalize text-cafe">{monthYear(selected)}</Text>
        <Pressable onPress={() => setSelected(addDays(selected, 7))} hitSlop={12} accessibilityLabel="Semana siguiente">
          <Text className="px-2 text-2xl text-cafe">›</Text>
        </Pressable>
      </View>

      <View className="mt-3 flex-row justify-between px-4">
        {week.map((day, index) => {
          const active = day === selected;
          const has = byDay.has(day);
          return (
            <Pressable
              key={day}
              onPress={() => setSelected(day)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              className={`w-11 items-center rounded-xl py-2 ${active ? 'bg-cafe' : 'bg-crema'}`}>
              <Text className={`text-xs ${active ? 'text-marfil' : 'text-cafe/70'}`}>{WEEKDAYS_INITIAL[index]}</Text>
              <Text className={`text-lg font-semibold ${active ? 'text-marfil' : 'text-cafe'}`}>{Number(day.slice(8))}</Text>
              <View className={`mt-0.5 h-1.5 w-1.5 rounded-full ${has ? (active ? 'bg-dorado' : 'bg-cafe') : 'bg-transparent'}`} />
            </Pressable>
          );
        })}
      </View>

      <View className="mt-4 flex-row items-baseline justify-between px-5">
        <Text className="text-base font-semibold text-cafe">{longDay(selected).replace(/^./, (c) => c.toUpperCase())}</Text>
        <Text className="text-xs text-cafe/60">{data ? `${ofDay.length} ${ofDay.length === 1 ? 'entrega' : 'entregas'}` : ''}</Text>
      </View>

      {error && !data ? (
        <ErrorBox message={error} onRefresh={retry} />
      ) : loading || !data ? (
        <Loading />
      ) : (
        <FlatList
          key={selected}
          className="mt-2"
          data={ofDay}
          keyExtractor={(order) => String(order.id)}
          contentContainerClassName="px-5 pb-10"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}
          ListHeaderComponent={error ? <ErrorBox message={error} /> : null}
          ListEmptyComponent={<Empty text="Sin entregas programadas" />}
          renderItem={({ item: order }) => (
            <View className="mb-3 flex-row items-start">
              <Text className="mr-3 mt-4 w-12 text-base font-semibold text-dorado">{order.due_local.slice(11, 16)}</Text>
              <View className="flex-1">
                <Card onPress={() => router.push(`/pedido/${order.id}`)}>
                  <Text className="text-base font-semibold text-cafe">{order.name}</Text>
                  {order.summary ? <Text className="text-sm text-cafe/80">{order.summary}</Text> : null}
                  <View className="mt-1">
                    <StatusBadge order={order} />
                  </View>
                </Card>
              </View>
            </View>
          )}
        />
      )}
    </Screen>
  );
}
