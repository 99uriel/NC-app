import { useRouter } from 'expo-router';
import type { LucideIcon } from 'lucide-react-native';
import Banknote from 'lucide-react-native/icons/banknote';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import Receipt from 'lucide-react-native/icons/receipt';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { Text } from '../../src/components/Text';

import type { Balances, SalesPeriod } from '../../src/api/types';
import { useAuth } from '../../src/auth/AuthProvider';
import { GoalBar } from '../../src/components/GoalCard';
import { Card, ErrorBox, lift, Loading, Screen, ScreenHeader, Seam } from '../../src/components/ui';
import { addDays, dayInZone, dueCaption, longDay, money, weekStart, WEEKDAYS_INITIAL } from '../../src/format';
import { useLoad } from '../../src/hooks/useLoad';
import { weekGoal } from '../../src/orders/goal';
import { nextNavigationToken, unpaidRows } from '../../src/orders/filters';
import { unpaidFromCache } from '../../src/sync/cache';
import { colors } from '../../src/theme/colors';

const BAR_HEIGHT = 96;
const TOP_UNPAID = 4;

const orders = (count: number) => `${count} ${count === 1 ? 'pedido' : 'pedidos'}`;
// "2026-12-29" → "29 dic"
const shortDay = (day: string) => dueCaption(`${day}T12:00`).split(' · ')[0];

function Tile({ icon: Icon, title, detail, onPress }: { icon: LucideIcon; title: string; detail: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" className="flex-1 rounded-[26px] bg-papel p-4 active:opacity-80" style={lift}>
      <View className="h-10 w-10 items-center justify-center rounded-full bg-crema">
        <Icon color={colors.cafe} size={20} strokeWidth={1.75} />
      </View>
      <Text className="mt-3 text-[15px] font-semibold text-cafe">{title}</Text>
      <Text className="mt-0.5 text-[13px] text-cafe/70">{detail}</Text>
    </Pressable>
  );
}

// Lo vendido cada día de la semana. Tocar una barra dice cuánto fue ese día.
function WeekSales({ sales, start, today, onWeek }: { sales: SalesPeriod | null; start: string; today: string; onWeek: (start: string) => void }) {
  const current = weekStart(today) === start;
  const [picked, setPicked] = useState(current ? today : start);
  const days = useMemo(() => {
    const known = new Map(sales?.days.map((d) => [d.day, d]));
    return Array.from({ length: 7 }, (_, i) => {
      const day = addDays(start, i);
      return { day, sold: known.get(day)?.contracted_minor ?? 0, count: known.get(day)?.new_orders ?? 0 };
    });
  }, [sales, start]);
  const top = Math.max(1, ...days.map((d) => d.sold));
  const goal = weekGoal(sales);
  const chosen = days.find((d) => d.day === picked) ?? days[0];

  return (
    <View className="rounded-[30px] bg-cafe p-5" style={lift}>
      <View className="flex-row items-center justify-between">
        <Text className="text-[11px] font-semibold uppercase tracking-[2px] text-dorado">{current ? 'Vendido esta semana' : 'Vendido en la semana'}</Text>
        <View className="-mr-2 flex-row">
          <Pressable onPress={() => onWeek(addDays(start, -7))} accessibilityRole="button" accessibilityLabel="Semana anterior" className="h-11 w-11 items-center justify-center active:opacity-60">
            <ChevronLeft color={colors.marfil} size={20} strokeWidth={2} />
          </Pressable>
          <Pressable onPress={() => onWeek(addDays(start, 7))} disabled={current} accessibilityRole="button" accessibilityLabel="Semana siguiente" className={`h-11 w-11 items-center justify-center active:opacity-60 ${current ? 'opacity-30' : ''}`}>
            <ChevronRight color={colors.marfil} size={20} strokeWidth={2} />
          </Pressable>
        </View>
      </View>
      {sales ? (
        <>
          <Text className="font-serif text-[42px] leading-[46px] text-marfil">{money(sales.contracted_minor)}</Text>
          <Text className="mt-0.5 text-sm text-marfil/75">{orders(sales.new_orders)} · {shortDay(start)} al {shortDay(addDays(start, 6))}</Text>
          {goal ? (
            <View className="mt-3">
              <GoalBar percent={goal.percent} done={goal.done} dark />
              <View className="mt-1.5 flex-row justify-between">
                <Text className="text-xs font-semibold text-dorado">{goal.done ? goal.cheer : `Faltan ${money(goal.missing)}`}</Text>
                <Text className="text-xs text-marfil/75">{goal.percent} % de {money(goal.goal)}</Text>
              </View>
            </View>
          ) : null}
          <View className="mt-4 flex-row">
            {days.map((d, i) => {
              const active = d.day === chosen.day;
              return (
                <Pressable
                  key={d.day}
                  onPress={() => setPicked(d.day)}
                  accessibilityRole="button"
                  accessibilityLabel={`${longDay(d.day)}: ${money(d.sold)}, ${orders(d.count)}`}
                  accessibilityState={{ selected: active }}
                  className="flex-1 items-center">
                  <View className="w-full items-center justify-end border-b border-marfil/25" style={{ height: BAR_HEIGHT }}>
                    {d.sold > 0 ? (
                      <View className={`w-6 rounded-t ${active ? 'bg-marfil' : 'bg-dorado'}`} style={{ height: Math.max(4, Math.round((d.sold / top) * BAR_HEIGHT)) }} />
                    ) : null}
                  </View>
                  <Text className={`mt-1.5 text-xs ${active ? 'font-semibold text-marfil' : 'text-marfil/70'}`}>{WEEKDAYS_INITIAL[i]}</Text>
                </Pressable>
              );
            })}
          </View>
          <View className="mt-3 flex-row items-center justify-between rounded-2xl bg-marfil/10 px-4 py-2.5">
            <Text className="text-sm text-marfil/80">{longDay(chosen.day).split(' de ')[0].replace(/^./, (c) => c.toUpperCase())}</Text>
            <Text className="text-sm font-semibold text-marfil">{chosen.count > 0 ? `${money(chosen.sold)} · ${orders(chosen.count)}` : 'Sin ventas'}</Text>
          </View>
        </>
      ) : (
        <Text className="mt-2 text-sm text-marfil/80">Las ventas de la semana necesitan conexión con la PC.</Text>
      )}
    </View>
  );
}

function Unpaid({ balances, onOrder, onAll }: { balances: Balances; onOrder: (id: number) => void; onAll: () => void }) {
  const rows = useMemo(() => unpaidRows(balances, '').sort((a, b) => b.balance_minor - a.balance_minor), [balances]);
  return (
    <Card>
      <View className="flex-row items-end justify-between">
        <View>
          <Text className="text-[15px] font-semibold text-cafe">Por cobrar</Text>
          <Text className="text-[13px] text-cafe/70">{rows.length > 0 ? `${orders(rows.length)} con saldo` : 'Sin saldos pendientes'}</Text>
        </View>
        <Text className={`font-serif text-[32px] leading-[36px] ${rows.length > 0 ? 'text-vino' : 'text-olivo'}`}>{money(balances.balance_minor)}</Text>
      </View>
      {rows.slice(0, TOP_UNPAID).map((row, i) => (
        <View key={row.id}>
          {i > 0 ? <Seam /> : <View className="h-2" />}
          <Pressable onPress={() => onOrder(row.id)} accessibilityRole="button" className="min-h-[52px] flex-row items-center active:opacity-60">
            <View className="flex-1 pr-3">
              <Text numberOfLines={1} className="text-sm font-semibold text-cafe">{row.name}</Text>
              <Text className="text-xs text-cafe/70">{row.folio}</Text>
            </View>
            <Text className="text-sm font-semibold text-vino">{money(row.balance_minor)}</Text>
          </Pressable>
        </View>
      ))}
      {rows.length > TOP_UNPAID ? (
        <Pressable onPress={onAll} accessibilityRole="button" className="mt-1 min-h-[44px] items-center justify-center rounded-full border border-cafe active:opacity-70">
          <Text className="text-sm font-semibold text-cafe">Ver los {rows.length} pedidos</Text>
        </Pressable>
      ) : null}
    </Card>
  );
}

export default function VentasScreen() {
  const router = useRouter();
  const { user, day, timezone, can, read, offline, syncNow } = useAuth();
  const today = day ?? dayInZone(new Date(), timezone);
  const [start, setStart] = useState(() => weekStart(today));
  const allowed = can('sales.read');
  const admin = user?.role === 'admin';
  const { data, error, loading, refreshing, reload } = useLoad(
    async () => {
      if (!allowed) return null;
      return read<{ sales: SalesPeriod | null; balances: Balances }>(
        async (c) => {
          const [sales, balances] = await Promise.all([c.salesWeek(start), c.balances()]);
          return { sales, balances };
        },
        async (db) => ({ sales: null, balances: await unpaidFromCache(db) }),
      );
    },
    allowed ? start : 'sin-permiso',
    { offline, reconnect: syncNow },
  );

  const cash = can('cash.close') || admin;
  const expense = can('expenses.manage');

  return (
    <Screen>
      <ScreenHeader title="Ventas" />
      <ScrollView contentContainerClassName="px-5 pb-10" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}>
        {error ? <ErrorBox message={error} /> : null}
        {allowed && loading && !data ? <View className="h-64"><Loading /></View> : null}
        {data ? <WeekSales key={start} sales={data.sales} start={start} today={today} onWeek={setStart} /> : null}

        {/* Lo cobrado solo lo ve Administración: el corte de caja es a ciegas para quien cuenta el efectivo. */}
        {admin && data?.sales ? (
          <View className="mt-3 flex-row gap-3">
            {([['Cobrado', data.sales.received_minor], ['Gastos', data.sales.expense_minor], ['Ganancia', data.sales.profit_minor]] as const).map(([label, minor]) => (
              <View key={label} className="flex-1 rounded-3xl bg-papel px-3 py-3" style={lift}>
                <Text className="text-xs text-cafe/70">{label}</Text>
                <Text numberOfLines={1} adjustsFontSizeToFit className={`mt-0.5 text-base font-semibold ${minor < 0 ? 'text-vino' : 'text-cafe'}`}>{money(minor)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {cash || expense ? (
          <View className="mt-3 flex-row gap-3">
            {cash ? <Tile icon={Banknote} title="Corte de caja" detail="Contar el efectivo" onPress={() => router.push('/corte')} /> : null}
            {expense ? <Tile icon={Receipt} title="Registrar gasto" detail="Materiales, renta, luz…" onPress={() => router.push('/gasto')} /> : null}
          </View>
        ) : null}

        {data ? (
          <View className="mt-3">
            <Unpaid
              balances={data.balances}
              onOrder={(id) => router.push(`/pedido/${id}`)}
              onAll={() => router.navigate({ pathname: '/pedidos', params: { state: 'unpaid', t: nextNavigationToken() } })}
            />
          </View>
        ) : null}

        {!allowed && !cash && !expense ? (
          <Card>
            <Text className="text-base text-cafe/70">Tu usuario no tiene opciones de ventas.</Text>
          </Card>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
