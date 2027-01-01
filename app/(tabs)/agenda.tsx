import { useRouter } from 'expo-router';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { Pressable, RefreshControl, ScrollView, useWindowDimensions, View } from 'react-native';
import { Text } from '../../src/components/Text';

import type { OrderSummary } from '../../src/api/types';
import { useAuth } from '../../src/auth/AuthProvider';
import { Empty, ErrorBox, lift, Loading, Screen, StatusBadge } from '../../src/components/ui';
import { addDays, isDone, longDay, monthYear, WEEKDAYS_INITIAL, weekStart } from '../../src/format';
import { useLoad } from '../../src/hooks/useLoad';
import { agendaFromCache } from '../../src/sync/cache';
import { colors } from '../../src/theme/colors';

const NO_ORDERS: OrderSummary[] = [];
// Alto de la barrita del día con más entregas de la semana; las demás, en proporción.
const BAR = 28;
// Semana anterior, la que se ve y la siguiente.
const PAGES = [-7, 0, 7];
const dot = (o: OrderSummary) => (o.late ? 'bg-vino' : isDone(o.state) ? 'bg-olivo' : 'bg-dorado');

export default function AgendaScreen() {
  const router = useRouter();
  const { read, day: serverDay, offline, syncNow } = useAuth();
  const today = serverDay ?? new Date().toISOString().slice(0, 10);
  const [selected, setSelected] = useState(today);
  const start = weekStart(selected);
  const end = addDays(start, 7);

  const { data, error, loading, refreshing, reload, retry } = useLoad(
    () => read((c) => c.agenda(start, end), (db, ctx) => agendaFromCache(db, start, end, ctx)),
    start,
    { offline, reconnect: syncNow },
  );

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
  const busiest = Math.max(1, ...Array.from(byDay.values(), (group) => group.length));

  // Tira de tres semanas. Al soltar en una orilla cambia la semana y vuelve al centro sin
  // animación, así siempre se puede seguir deslizando. Dentro del deslizador de secciones,
  // la tira se queda con el gesto horizontal.
  const strip = useRef<ScrollView>(null);
  const screen = useWindowDimensions().width;
  const [width, setWidth] = useState(screen - 32); // la tarjeta deja 16 de cada lado; luego se mide
  useLayoutEffect(() => {
    strip.current?.scrollTo({ x: width, animated: false });
  }, [start, width]);
  const onSwipe = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const page = width ? Math.round(e.nativeEvent.contentOffset.x / width) : 1;
    if (page !== 1) setSelected(addDays(selected, (page - 1) * 7));
  };

  return (
    <Screen>
      <View className="flex-row items-baseline justify-between px-5 pt-3">
        <Text className="font-serif text-[34px] leading-[38px] text-cafe">Agenda</Text>
        <Text className="font-serif text-[19px] italic text-cafe/70">{monthYear(selected)}</Text>
      </View>

      <View className="mx-4 mt-3 rounded-[26px] bg-papel pb-2.5 pt-3.5" style={lift}>
        <ScrollView
          ref={strip}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          contentOffset={{ x: width, y: 0 }}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          onMomentumScrollEnd={onSwipe}>
          {PAGES.map((offset) => (
            <View
              key={offset}
              className="flex-row px-2.5"
              style={{ width }}
              importantForAccessibility={offset ? 'no-hide-descendants' : 'auto'}>
              {WEEKDAYS_INITIAL.map((initial, index) => {
                const day = addDays(start, offset + index);
                // Las semanas de los lados solo asoman al deslizar: van sin cuentas.
                const count = offset ? 0 : (byDay.get(day)?.length ?? 0);
                const active = !offset && day === selected;
                return (
                  <Pressable
                    key={index}
                    disabled={!!offset}
                    onPress={() => setSelected(day)}
                    accessibilityRole="button"
                    accessibilityLabel={`${longDay(day)}: ${count} ${count === 1 ? 'entrega' : 'entregas'}`}
                    accessibilityState={{ selected: active }}
                    className="flex-1 items-center">
                    <View className="h-12 items-center justify-end">
                      {count > 0 ? (
                        <>
                          <Text className={`text-[11px] font-semibold ${active ? 'text-cafe' : 'text-cafe/70'}`}>{count}</Text>
                          <View
                            className={`mt-1 w-3 rounded-md ${active ? 'bg-dorado' : 'bg-crema'}`}
                            style={{ height: Math.max(6, Math.round((BAR * count) / busiest)) }}
                          />
                        </>
                      ) : null}
                    </View>
                    <View className={`mt-1.5 h-[52px] w-11 max-w-full items-center justify-center rounded-2xl ${active ? 'bg-cafe' : 'bg-marfil'}`}>
                      <Text className={`text-[11px] ${active ? 'text-marfil/80' : 'text-cafe/80'}`}>{initial}</Text>
                      <Text className={`text-[17px] font-semibold ${active ? 'text-marfil' : 'text-cafe'}`}>{Number(day.slice(8))}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </ScrollView>
        <View className="mt-2.5 flex-row items-center justify-center">
          <ChevronLeft color={colors.cafe} size={14} strokeWidth={2} opacity={0.6} />
          <Text className="mx-1 text-xs text-cafe/70">desliza la semana</Text>
          <ChevronRight color={colors.cafe} size={14} strokeWidth={2} opacity={0.6} />
          {start !== weekStart(today) ? (
            <Pressable
              onPress={() => setSelected(today)}
              accessibilityRole="button"
              accessibilityLabel="Volver a hoy"
              hitSlop={8}
              className="absolute right-3 rounded-full bg-crema px-3 py-1 active:opacity-70">
              <Text className="text-xs font-semibold text-cafe">Hoy</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <View className="mx-6 mb-2.5 mt-5 flex-row items-baseline justify-between">
        <Text className="font-serif text-2xl text-cafe">{longDay(selected).split(' de ')[0].replace(/^./, (c) => c.toUpperCase())}</Text>
        <Text className="text-xs text-cafe/70">{data ? `${ofDay.length} ${ofDay.length === 1 ? 'entrega' : 'entregas'}` : ''}</Text>
      </View>

      {error && !data ? (
        <ErrorBox message={error} onRefresh={retry} />
      ) : loading || !data ? (
        <Loading />
      ) : (
        <ScrollView
          key={selected}
          contentContainerClassName="pb-10"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}>
          {error ? <ErrorBox message={error} /> : null}
          {ofDay.length === 0 ? (
            <Empty text="Sin entregas programadas" />
          ) : (
            <View className="mx-5 gap-2.5">
              {/* Costura vertical que une las horas; Android solo puntea bordes completos. */}
              <View
                className="absolute bottom-2 top-2"
                style={{ left: 63, width: 0, borderWidth: 0.75, borderStyle: 'dashed', borderColor: colors.dorado, borderRadius: 1 }}
              />
              {ofDay.map((order) => (
                <Pressable key={order.id} onPress={() => router.push(`/pedido/${order.id}`)} className="flex-row items-center active:opacity-80">
                  <Text className="w-11 text-right text-sm font-semibold text-dorado">{order.due_local.slice(11, 16)}</Text>
                  <View className={`mx-[11px] h-[17px] w-[17px] rounded-full border-[3px] border-marfil ${dot(order)}`} />
                  <View className="flex-1 rounded-[18px] bg-papel py-2.5 pl-3.5 pr-3" style={lift}>
                    <Text className="text-[15px] font-semibold text-cafe" numberOfLines={1}>{order.name}</Text>
                    {order.summary ? <Text className="text-xs text-cafe/70" numberOfLines={1}>{order.summary}</Text> : null}
                    <View className="mt-0.5">
                      <StatusBadge order={order} />
                    </View>
                  </View>
                </Pressable>
              ))}
            </View>
          )}
        </ScrollView>
      )}
    </Screen>
  );
}
