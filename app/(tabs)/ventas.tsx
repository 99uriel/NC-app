import { useRouter } from 'expo-router';
import Banknote from 'lucide-react-native/icons/banknote';
import Receipt from 'lucide-react-native/icons/receipt';
import { useMemo } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { Text } from '../../src/components/Text';

import { useAuth } from '../../src/auth/AuthProvider';
import { Card, ErrorBox, lift, Loading, Screen } from '../../src/components/ui';
import { longDay, money } from '../../src/format';
import { useLoad } from '../../src/hooks/useLoad';
import { unpaidRows } from '../../src/orders/filters';
import { unpaidFromCache } from '../../src/sync/cache';
import { colors } from '../../src/theme/colors';

// Sección Caja: lo que falta cobrar, corte de caja y gastos.
export default function VentasScreen() {
  const router = useRouter();
  const { user, day, can, read, offline, syncNow } = useAuth();
  const owes = can('sales.read');
  // Saldos: la PC los da por pedido; sin conexión, la copia local.
  const { data, error, loading, refreshing, reload } = useLoad(
    () => (owes ? read((c) => c.balances(), (db) => unpaidFromCache(db)) : Promise.resolve(null)),
    'unpaid',
    { offline, reconnect: syncNow },
  );
  const { rows, total, clients } = useMemo(() => {
    const rows = data ? unpaidRows(data, '') : [];
    return {
      rows,
      total: rows.reduce((sum, row) => sum + row.balance_minor, 0),
      clients: new Set(data?.clients.map((c) => c.id)).size,
    };
  }, [data]);

  const options = [
    {
      show: can('cash.close') || user?.role === 'admin',
      title: 'Corte de caja',
      icon: Banknote,
      detail: 'Efectivo contado y gastos del día',
      path: '/corte' as const,
    },
    {
      show: can('expenses.manage'),
      title: 'Registrar gasto',
      icon: Receipt,
      detail: 'Gastos del taller por periodo',
      path: '/gasto' as const,
    },
  ].filter((o) => o.show);

  return (
    <Screen>
      <View className="flex-row items-baseline justify-between px-5 pt-3">
        <Text className="font-serif text-[34px] leading-[38px] text-cafe">Caja</Text>
        {day ? <Text className="text-[13px] text-cafe/70">{longDay(day).split(' de ')[0].replace(/^./, (c) => c.toUpperCase())}</Text> : null}
      </View>
      <ScrollView
        contentContainerClassName="pb-10 pt-3.5"
        refreshControl={owes ? <RefreshControl refreshing={refreshing} onRefresh={reload} /> : undefined}>
        {owes && error ? <ErrorBox message={error} /> : null}
        {owes && (data || loading) ? (
          <View className="mx-5 rounded-[28px] bg-cafe px-[18px] pb-2 pt-[18px]" style={{ boxShadow: '0px 16px 30px -16px rgba(57, 43, 36, 0.8)' }}>
            <Text className="text-[11px] font-semibold tracking-[2px] text-dorado">POR COBRAR</Text>
            {data ? (
              <>
                <View className="flex-row items-baseline justify-between">
                  <Text className="font-serif text-5xl leading-[52px] text-marfil">{money(total)}</Text>
                  {clients > 0 ? <Text className="text-[13px] text-marfil/80">{`${clients} ${clients === 1 ? 'clienta' : 'clientas'}`}</Text> : null}
                </View>
                <View className="mt-2">
                  {rows.map((row) => (
                    <Pressable
                      key={row.id}
                      onPress={() => router.push(`/pedido/${row.id}`)}
                      accessibilityRole="button"
                      className="h-[46px] flex-row items-center border-t border-marfil/10 active:opacity-70">
                      <View className="flex-1 flex-row items-baseline pr-3">
                        <Text className="shrink text-sm font-semibold text-marfil" numberOfLines={1}>{row.name}</Text>
                        <Text className="ml-2 text-xs text-marfil/70">{row.folio}</Text>
                      </View>
                      <Text className="text-[15px] font-semibold text-[#E9C9C3]">{money(row.balance_minor)}</Text>
                    </Pressable>
                  ))}
                  {rows.length === 0 ? <Text className="border-t border-marfil/10 py-3.5 text-sm text-marfil/70">Sin saldos por cobrar</Text> : null}
                </View>
              </>
            ) : (
              <Loading />
            )}
          </View>
        ) : null}

        {options.length > 0 ? (
          <View className="mx-5 mt-3.5 flex-row gap-3">
            {options.map(({ path, title, detail, icon: Icon }) => (
              <Pressable
                key={path}
                onPress={() => router.push(path)}
                accessibilityRole="button"
                className="flex-1 rounded-[26px] bg-papel p-4 active:opacity-80"
                style={lift}>
                <View className="h-10 w-10 items-center justify-center rounded-full bg-crema">
                  <Icon color={colors.cafe} size={20} strokeWidth={1.75} />
                </View>
                <Text className="mt-3 text-base font-semibold text-cafe">{title}</Text>
                <Text className="mt-0.5 text-xs text-cafe/70">{detail}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {options.length === 0 && !owes ? (
          <View className="mx-5">
            <Card>
              <Text className="text-base text-cafe/70">Tu usuario no tiene opciones de ventas.</Text>
            </Card>
          </View>
        ) : null}
        <Text className="mx-6 mt-4 text-xs text-cafe/60">Ventas del día y reportes llegan en la Fase 5.</Text>
      </ScrollView>
    </Screen>
  );
}
