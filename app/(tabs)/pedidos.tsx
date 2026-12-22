import { useLocalSearchParams, useRouter } from 'expo-router';
import type { LucideIcon } from 'lucide-react-native';
import HandCoins from 'lucide-react-native/icons/hand-coins';
import MapPinOff from 'lucide-react-native/icons/map-pin-off';
import PackageCheck from 'lucide-react-native/icons/package-check';
import Scissors from 'lucide-react-native/icons/scissors';
import Search from 'lucide-react-native/icons/search';
import { memo, useMemo, useState } from 'react';
import { FlatList, LayoutAnimation, Pressable, RefreshControl, TextInput, View } from 'react-native';

import { useAuth } from '../../src/auth/AuthProvider';
import { OrderCard } from '../../src/components/OrderCard';
import { Text } from '../../src/components/Text';
import { Card, Chip, Empty, ErrorBox, lift, Loading, Screen, ScreenHeader } from '../../src/components/ui';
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
      <View className="mx-5 h-12 flex-row items-center rounded-full bg-papel px-5" style={lift}>
        <Search color={colors.cafe} size={18} strokeWidth={1.9} />
        <TextInput
          className="ml-2.5 flex-1 font-sans text-[15px] text-cafe"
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
      <View className="mt-4 flex-row flex-wrap justify-between px-5">
        {board.map(([key, label]) => {
          const Icon = ICONS[key];
          const active = filter === key;
          // "Por asignar" lleva borde de hilván: sus prendas todavía no tienen lugar.
          const look = active ? 'bg-cafe' : key === 'unassigned' ? 'border-[1.5px] border-dashed border-dorado bg-papel' : 'bg-papel';
          return (
            <Pressable
              key={key}
              onPress={() => {
                LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                setFilter(active ? 'all' : key);
              }}
              accessibilityState={{ selected: active }}
              className={`mb-2.5 w-[48.5%] rounded-[26px] px-4 py-4 active:opacity-80 ${look}`}
              style={active ? { boxShadow: '0px 16px 28px -16px rgba(57, 43, 36, 0.8)' } : lift}>
              <Icon color={active ? colors.dorado : colors.cafe} size={22} strokeWidth={1.75} />
              <Text className={`mt-3 text-[15px] font-semibold leading-5 ${active ? 'text-marfil' : 'text-cafe'}`}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      {delivery ? (
        <View className="flex-row px-5">
          <Chip label={`${delivery[1]}  ✕`} active onPress={() => setFilter('all')} />
        </View>
      ) : null}

      {filter === 'unpaid' ? (
        <UnpaidList query={query} />
      ) : (
        <OrdersList key={JSON.stringify([filter, query])} filter={filter} query={query} mark={mark} />
      )}
    </Screen>
  );
}

// memo: al escribir en el buscador la lista no se vuelve a dibujar en cada letra.
const OrdersList = memo(function OrdersList({ filter, query, mark }: { filter: string; query: string; mark: string }) {
  const { read, offline, syncNow } = useAuth();
  // Una entrada desde Inicio reinicia la página sin descartar una primera página ya cargada.
  const [pagination, setPagination] = useState({ mark, page: 1 });
  const page = pagination.mark === mark ? pagination.page : 1;
  if (pagination.mark !== mark) setPagination({ mark, page: 1 });
  const setPage = (next: number) => setPagination({ mark, page: next });
  const { data, error, loading, refreshing, reload, retry } = useLoad(() => {
    const q = { q: query, state: filter === 'all' ? undefined : filter, page };
    const fromCache = (db: Parameters<typeof listOrders>[0], ctx: Parameters<typeof listOrders>[2]) => listOrders(db, q, ctx);
    if (filter === 'unassigned') return read((c) => unassignedOrders(c, query), fromCache);
    return read((c) => c.orders(q), fromCache);
  }, page, { offline, reconnect: syncNow });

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
});

// Pendientes de cobro: la PC da los saldos por pedido; sin conexión, la copia local.
const UnpaidList = memo(function UnpaidList({ query }: { query: string }) {
  const { read, offline, syncNow } = useAuth();
  const router = useRouter();
  const { data, error, loading, refreshing, reload, retry } = useLoad(
    () => read((c) => c.balances(), (db) => unpaidFromCache(db)),
    'unpaid',
    { offline, reconnect: syncNow },
  );
  const { rows, total } = useMemo(() => {
    const rows = data ? unpaidRows(data, query) : [];
    return { rows, total: rows.reduce((sum, row) => sum + row.balance_minor, 0) };
  }, [data, query]);

  if (error && !data) return <ErrorBox message={error} onRefresh={retry} />;
  if (loading || !data) return <Loading />;
  return (
    <FlatList
      className="mt-1"
      data={rows}
      keyExtractor={(row) => String(row.id)}
      renderItem={({ item }) => (
        <Card onPress={() => router.push(`/pedido/${item.id}`)}>
          <Text className="text-xs text-cafe/60">{item.folio}</Text>
          <View className="mt-1 flex-row items-baseline justify-between">
            <Text className="flex-1 text-base font-semibold text-cafe">{item.name}</Text>
            <Text className="font-serif text-2xl text-vino">{money(item.balance_minor)}</Text>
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
});
