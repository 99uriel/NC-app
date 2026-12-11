import { useLocalSearchParams, useRouter } from 'expo-router';
import { HandCoins, MapPinOff, PackageCheck, Scissors } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';

import { useAuth } from '../../src/auth/AuthProvider';
import { OrderCard } from '../../src/components/OrderCard';
import { Card, Chip, Empty, ErrorBox, Loading, Screen, ScreenHeader } from '../../src/components/ui';
import { money } from '../../src/format';
import { useDebounced, useLoad } from '../../src/hooks/useLoad';
import { BOARD, DELIVERY_FILTERS, unassignedOrders, unpaidRows, validFilter } from '../../src/orders/filters';
import { listOrders, unpaidFromCache } from '../../src/sync/cache';
import { colors } from '../../src/theme/colors';

const ICONS: Record<string, LucideIcon> = { unassigned: MapPinOff, pending: Scissors, unpaid: HandCoins, ready: PackageCheck };

export default function PedidosScreen() {
  const { can } = useAuth();
  const params = useLocalSearchParams<{ state?: string; t?: string }>();
  const [filter, setFilter] = useState(validFilter(params.state));
  const [text, setText] = useState('');
  const query = useDebounced(text.trim(), 350);

  // Inicio manda el filtro (hoy, mañana, atrasadas, pendientes) con una marca distinta cada vez.
  const mark = `${params.state}|${params.t}`;
  const [seenMark, setSeenMark] = useState(mark);
  if (mark !== seenMark) {
    setSeenMark(mark);
    setFilter(validFilter(params.state));
  }

  const board = BOARD.filter(([key]) => key !== 'unpaid' || can('sales.read'));
  const delivery = DELIVERY_FILTERS.find(([key]) => key === filter);

  return (
    <Screen>
      <ScreenHeader title="Pedidos" />
      <View className="px-5">
        <TextInput
          className="rounded-lg border border-dorado bg-crema px-3 py-2.5 text-cafe"
          value={text}
          onChangeText={setText}
          placeholder="Buscar cliente, teléfono o folio..."
          placeholderTextColor="#392B2480"
          maxLength={100}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
        />
      </View>

      {/* Cuatro recuadros: tocar uno filtra; tocarlo otra vez muestra todos. */}
      <View className="mt-3 flex-row flex-wrap justify-between px-5">
        {board.map(([key, label]) => {
          const Icon = ICONS[key];
          const active = filter === key;
          return (
            <Pressable
              key={key}
              onPress={() => setFilter(active ? 'all' : key)}
              accessibilityState={{ selected: active }}
              className={`mb-2 w-[48.5%] rounded-xl px-3 py-3.5 active:opacity-80 ${active ? 'bg-cafe' : 'border border-dorado bg-crema'}`}>
              <Icon color={active ? colors.dorado : colors.cafe} size={22} strokeWidth={1.75} />
              <Text className={`mt-2 text-base font-semibold ${active ? 'text-marfil' : 'text-cafe'}`}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      {delivery ? (
        <View className="flex-row px-5">
          <Chip label={`${delivery[1]}  ✕`} active onPress={() => setFilter('all')} />
        </View>
      ) : null}

      {filter === 'unpaid' ? <UnpaidList query={query} /> : <OrdersList key={`${filter}|${query}|${mark}`} filter={filter} query={query} />}
    </Screen>
  );
}

function OrdersList({ filter, query }: { filter: string; query: string }) {
  const { read } = useAuth();
  const [page, setPage] = useState(1);
  const { data, error, loading, refreshing, reload, retry } = useLoad(() => {
    const q = { q: query, state: filter === 'all' ? undefined : filter, page };
    const offline = (db: Parameters<typeof listOrders>[0], ctx: Parameters<typeof listOrders>[2]) => listOrders(db, q, ctx);
    if (filter === 'unassigned') return read((c) => unassignedOrders(c, query), offline);
    return read((c) => c.orders(q), offline);
  }, page);

  if (error && !data) return <ErrorBox message={error} onRefresh={retry} />;
  if (loading || !data) return <Loading />;
  return (
    <FlatList
      className="mt-1"
      data={data.orders}
      keyExtractor={(order) => String(order.id)}
      renderItem={({ item }) => <OrderCard order={item} />}
      ItemSeparatorComponent={() => <View className="h-3" />}
      contentContainerClassName="px-5 pb-10"
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}
      ListHeaderComponent={error ? <ErrorBox message={error} /> : null}
      ListEmptyComponent={<Empty text="Sin coincidencias" />}
      ListFooterComponent={
        page > 1 || data.more ? (
          <View className="mt-4 flex-row justify-between">
            {page > 1 ? (
              <Pressable onPress={() => setPage(page - 1)} className="rounded-lg border border-cafe px-4 py-2">
                <Text className="text-sm font-semibold text-cafe">Anterior</Text>
              </Pressable>
            ) : (
              <View />
            )}
            {data.more ? (
              <Pressable onPress={() => setPage(page + 1)} className="rounded-lg border border-cafe px-4 py-2">
                <Text className="text-sm font-semibold text-cafe">Siguiente</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null
      }
    />
  );
}

// Pendientes de cobro: la PC da los saldos por pedido; sin conexión, la copia local.
function UnpaidList({ query }: { query: string }) {
  const { read } = useAuth();
  const router = useRouter();
  const { data, error, loading, refreshing, reload, retry } = useLoad(
    () => read((c) => c.balances(), (db) => unpaidFromCache(db)),
    'unpaid',
  );

  if (error && !data) return <ErrorBox message={error} onRefresh={retry} />;
  if (loading || !data) return <Loading />;
  const rows = unpaidRows(data, query);
  const total = rows.reduce((sum, row) => sum + row.balance_minor, 0);
  return (
    <FlatList
      className="mt-1"
      data={rows}
      keyExtractor={(row) => String(row.id)}
      renderItem={({ item }) => (
        <Card onPress={() => router.push(`/pedido/${item.id}`)}>
          <Text className="text-xs text-cafe/60">{item.folio}</Text>
          <View className="mt-1 flex-row items-baseline justify-between">
            <Text className="flex-1 text-lg font-semibold text-cafe">{item.name}</Text>
            <Text className="text-lg font-semibold text-vino">{money(item.balance_minor)}</Text>
          </View>
        </Card>
      )}
      ItemSeparatorComponent={() => <View className="h-3" />}
      contentContainerClassName="px-5 pb-10"
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}
      ListHeaderComponent={
        error ? <ErrorBox message={error} /> : rows.length > 0 ? <Text className="mb-2 text-sm text-cafe/70">Por cobrar: {money(total)}</Text> : null
      }
      ListEmptyComponent={<Empty text="Sin saldos por cobrar" />}
    />
  );
}
