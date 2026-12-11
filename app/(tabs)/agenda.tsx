import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { Text } from '../../src/components/Text';

import { useAuth } from '../../src/auth/AuthProvider';
import { Card, Empty, ErrorBox, Loading, Screen, ScreenHeader, StatusBadge } from '../../src/components/ui';
import { addDays, longDay, monthYear, WEEKDAYS_INITIAL, weekStart } from '../../src/format';
import { useLoad } from '../../src/hooks/useLoad';
import { agendaFromCache } from '../../src/sync/cache';

export default function AgendaScreen() {
  const router = useRouter();
  const { read, day: serverDay } = useAuth();
  const [selected, setSelected] = useState(serverDay ?? new Date().toISOString().slice(0, 10));
  const start = weekStart(selected);

  const { data, error, loading, refreshing, reload, retry } = useLoad(
    () => read((c) => c.agenda(start, addDays(start, 7)), (db, ctx) => agendaFromCache(db, start, addDays(start, 7), ctx)),
    start,
  );

  const week = Array.from({ length: 7 }, (_, index) => addDays(start, index));
  const orders = data ?? [];
  const ofDay = orders.filter((order) => order.due_local.startsWith(selected));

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
          const has = orders.some((order) => order.due_local.startsWith(day));
          return (
            <Pressable
              key={day}
              onPress={() => setSelected(day)}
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
        <ScrollView
          className="mt-2"
          contentContainerClassName="px-5 pb-10"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}>
          {ofDay.length === 0 ? (
            <Empty text="Sin entregas programadas" />
          ) : (
            ofDay.map((order) => (
              <View key={order.id} className="mb-3 flex-row items-start">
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
            ))
          )}
        </ScrollView>
      )}
    </Screen>
  );
}
