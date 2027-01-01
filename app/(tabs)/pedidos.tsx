import { useLocalSearchParams } from 'expo-router';
import Search from 'lucide-react-native/icons/search';
import { memo, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, TextInput, View } from 'react-native';

import type { OrderList, OrderSummary } from '../../src/api/types';
import { errorText, useAuth } from '../../src/auth/AuthProvider';
import { OrderCard } from '../../src/components/OrderCard';
import { Text } from '../../src/components/Text';
import { Empty, ErrorBox, lift, Loading, Screen, ScreenHeader } from '../../src/components/ui';
import { useDebounced, useLoad } from '../../src/hooks/useLoad';
import { EXTRA_FILTERS, FILTER_CHIPS, unassignedOrders, validFilter } from '../../src/orders/filters';
import { listOrders } from '../../src/sync/cache';
import { colors } from '../../src/theme/colors';

export default function PedidosScreen() {
  const params = useLocalSearchParams<{ state?: string; t?: string }>();
  const [filter, setFilter] = useState(validFilter(params.state));
  const [text, setText] = useState('');
  const query = useDebounced(text.trim(), 350);

  // Hoy manda el filtro (hoy, mañana, atrasados, en taller) con una marca distinta cada vez.
  const mark = `${params.state}|${params.t}`;
  const [seenMark, setSeenMark] = useState(mark);
  if (mark !== seenMark) {
    setSeenMark(mark);
    setFilter(validFilter(params.state));
  }

  const extra = EXTRA_FILTERS.find(([key]) => key === filter);
  // Tocar el chip activo vuelve a Todos.
  const pick = (key: string) => setFilter(filter === key ? 'all' : key);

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

      {/* Una fila de filtros que se desliza de lado; el que llega de Hoy sin chip propio va primero. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        className="mt-3.5 grow-0"
        contentContainerClassName="px-5">
        {extra ? <FilterChip label={`${extra[1]} ✕`} active onPress={() => setFilter('all')} /> : null}
        {FILTER_CHIPS.map(([key, label]) => (
          <FilterChip key={key} label={label} active={filter === key} tone={key} onPress={() => pick(key)} />
        ))}
      </ScrollView>

      <OrdersList key={JSON.stringify([filter, query])} filter={filter} query={query} mark={mark} />
    </Screen>
  );
}

// "Atrasados" va en vino; "Sin lugar" lleva borde de hilván: sus prendas todavía no tienen lugar.
function FilterChip({ label, active, tone, onPress }: { label: string; active: boolean; tone?: string; onPress: () => void }) {
  const look = active ? 'border-cafe bg-cafe' : tone === 'unassigned' ? 'border-dashed border-dorado bg-papel' : 'border-transparent bg-papel';
  const ink = active ? 'text-marfil' : tone === 'overdue' ? 'text-vino' : 'text-cafe';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      className={`mr-2 h-10 justify-center rounded-full border-[1.5px] px-3.5 active:opacity-80 ${look}`}>
      <Text className={`text-sm font-semibold ${ink}`}>{label}</Text>
    </Pressable>
  );
}

const renderOrder = ({ item }: { item: OrderSummary }) => <OrderCard order={item} />;
const Gap = () => <View className="h-3" />;

// Páginas que se suman al llegar al final. `round` cambia cada vez que se vuelve a la primera
// (deslizar hacia abajo o una entrada desde Hoy); lo que llegue de una vuelta anterior se descarta.
interface Pages {
  mark: string;
  round: number;
  page: number;
  orders: OrderSummary[];
  more: boolean;
  busy: boolean;
  error: string | null;
}
const FIRST = { page: 1, orders: [], more: false, busy: false, error: null };

// memo: al escribir en el buscador la lista no se vuelve a dibujar en cada letra.
const OrdersList = memo(function OrdersList({ filter, query, mark }: { filter: string; query: string; mark: string }) {
  const { read, offline, syncNow } = useAuth();
  const load = (page: number): Promise<OrderList> => {
    const q = { q: query, state: filter === 'all' ? undefined : filter, page };
    const fromCache = (db: Parameters<typeof listOrders>[0], ctx: Parameters<typeof listOrders>[2]) => listOrders(db, q, ctx);
    if (filter === 'unassigned') return read((c) => unassignedOrders(c, query), fromCache);
    return read((c) => c.orders(q), fromCache);
  };
  // La primera página la lleva useLoad (foco, reconexión, deslizar); las siguientes se suman aquí.
  const { data, error, loading, refreshing, reload, retry } = useLoad(() => load(1), 'orders', { offline, reconnect: syncNow });

  // Una entrada desde Hoy vuelve a la primera página sin descartarla ni pedirla otra vez.
  const [pages, setPages] = useState<Pages>({ mark, round: 0, ...FIRST });
  if (pages.mark !== mark) setPages({ mark, round: pages.round + 1, ...FIRST });
  const more = pages.page > 1 ? pages.more : !!data?.more;

  // Si un pedido cambió de página entre una lectura y otra, no se repite.
  const orders = useMemo(() => {
    if (!data || !pages.orders.length) return data?.orders ?? [];
    const seen = new Set<number>();
    return [...data.orders, ...pages.orders].filter((o) => !seen.has(o.id) && seen.add(o.id));
  }, [data, pages.orders]);

  // Cada página se pide una sola vez por vuelta, aunque el final se alcance varias veces seguidas.
  const asked = useRef('');
  const loadMore = async () => {
    const { round, page } = pages;
    const ask = `${round}:${page + 1}`;
    if (!more || pages.error || asked.current === ask) return;
    asked.current = ask;
    const same = (p: Pages) => p.round === round;
    setPages((p) => (same(p) ? { ...p, busy: true } : p));
    try {
      const found = await load(page + 1);
      setPages((p) => (same(p) ? { ...p, page: page + 1, orders: [...p.orders, ...found.orders], more: found.more, busy: false } : p));
    } catch (e) {
      setPages((p) => (same(p) ? { ...p, busy: false, error: errorText(e) } : p));
    }
  };
  // Deslizar hacia abajo vuelve a leer desde la primera página.
  const refresh = () => {
    setPages((p) => ({ mark, round: p.round + 1, ...FIRST }));
    reload();
  };

  if (error && !data) return <ErrorBox message={error} onRefresh={retry} />;
  if (loading || !data) return <Loading />;
  // key: al llegar desde Hoy la lista empieza arriba.
  return (
    <FlatList
      key={mark}
      className="mt-4"
      data={orders}
      keyExtractor={(order) => String(order.id)}
      renderItem={renderOrder}
      ItemSeparatorComponent={Gap}
      contentContainerClassName="px-5 pb-10"
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      onEndReached={() => void loadMore()}
      onEndReachedThreshold={0.5}
      ListHeaderComponent={error ? <ErrorBox message={error} /> : null}
      ListEmptyComponent={<Empty text="Sin coincidencias" />}
      ListFooterComponent={
        pages.busy ? (
          <View className="py-4">
            <ActivityIndicator color={colors.dorado} />
          </View>
        ) : pages.error ? (
          <ErrorBox message={pages.error} />
        ) : null
      }
    />
  );
});
