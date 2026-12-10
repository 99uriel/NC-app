import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';

import { useAuth } from '../../src/auth/AuthProvider';
import { OrderCard } from '../../src/components/OrderCard';
import { Chip, Empty, ErrorBox, Loading, Screen, ScreenHeader } from '../../src/components/ui';
import { useDebounced, useLoad } from '../../src/hooks/useLoad';
import { listOrders } from '../../src/sync/cache';
import { DELIVERY_FILTERS, STATE_FILTERS, validFilter } from '../../src/orders/filters';

export default function PedidosScreen() {
  const { read } = useAuth();
  const params = useLocalSearchParams<{ state?: string; t?: string }>();
  const [filter, setFilter] = useState(validFilter(params.state));
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  const query = useDebounced(text.trim(), 350);

  // Inicio manda el filtro (hoy, mañana, atrasadas, pendientes) con una marca distinta cada vez.
  const [seenMark, setSeenMark] = useState(`${params.state}|${params.t}`);
  const mark = `${params.state}|${params.t}`;
  if (mark !== seenMark) {
    setSeenMark(mark);
    setFilter(validFilter(params.state));
    setPage(1);
  }

  const { data, error, loading, refreshing, reload, retry } = useLoad(
    () => {
      const q = { q: query, state: filter === 'all' ? undefined : filter, page };
      return read((c) => c.orders(q), (db, ctx) => listOrders(db, q, ctx));
    },
    `${query}|${filter}|${page}`,
  );

  const choose = (key: string) => {
    setFilter(key);
    setPage(1);
  };

  return (
    <Screen>
      <ScreenHeader title="Pedidos" />
      <View className="px-5">
        <TextInput
          className="rounded-lg border border-dorado bg-crema px-3 py-2.5 text-cafe"
          value={text}
          onChangeText={(value) => {
            setText(value);
            setPage(1);
          }}
          placeholder="Buscar cliente, teléfono o folio..."
          placeholderTextColor="#392B2480"
          maxLength={100}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-3 max-h-11 grow-0" contentContainerClassName="px-5">
        {STATE_FILTERS.map(([key, label]) => (
          <Chip key={key} label={label} active={filter === key} onPress={() => choose(key)} />
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-2 max-h-11 grow-0" contentContainerClassName="px-5">
        {DELIVERY_FILTERS.map(([key, label]) => (
          <Chip key={key} label={label} active={filter === key} onPress={() => choose(key)} />
        ))}
      </ScrollView>

      {error && !data ? (
        <ErrorBox message={error} onRetry={retry} />
      ) : loading || !data ? (
        <Loading />
      ) : (
        <FlatList
          className="mt-3"
          data={data.orders}
          keyExtractor={(order) => String(order.id)}
          renderItem={({ item }) => <OrderCard order={item} />}
          ItemSeparatorComponent={() => <View className="h-3" />}
          contentContainerClassName="px-5 pb-10"
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}
          ListHeaderComponent={error ? <ErrorBox message={error} onRetry={retry} /> : null}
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
      )}
    </Screen>
  );
}
