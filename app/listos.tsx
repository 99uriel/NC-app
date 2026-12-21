import { useRouter } from 'expo-router';
import { FlatList, RefreshControl, View } from 'react-native';
import { Text } from '../src/components/Text';

import { useAuth } from '../src/auth/AuthProvider';
import { Card, Empty, ErrorBox, Loading, Screen, ScreenHeader } from '../src/components/ui';
import { useLoad } from '../src/hooks/useLoad';
import { readyFromCache } from '../src/sync/cache';

// Se actualiza sola cada 15 segundos mientras está abierta, como el mostrador de la web.
const REFRESH_MS = 15000;

export default function ListosScreen() {
  const { read, offline, syncNow } = useAuth();
  const router = useRouter();
  const { data, error, loading, refreshing, reload, retry } = useLoad(() => read((c) => c.ready(), (db) => readyFromCache(db)), 'ready', {
    intervalMs: REFRESH_MS,
    offline,
    reconnect: syncNow,
  });

  return (
    <Screen bottom>
      <ScreenHeader title="Listos para recoger" back />
      {error && !data ? (
        <ErrorBox message={error} onRefresh={retry} />
      ) : loading || !data ? (
        <Loading />
      ) : (
        <FlatList
          data={data}
          keyExtractor={(order) => String(order.id)}
          renderItem={({ item }) => (
            <Card onPress={() => router.push(`/pedido/${item.id}`)}>
              <Text className="text-base font-semibold text-cafe">{item.folio}</Text>
              <Text className="text-sm text-cafe/80">{item.name}</Text>
            </Card>
          )}
          ItemSeparatorComponent={() => <View className="h-3" />}
          contentContainerClassName="px-5 pb-10"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}
          ListHeaderComponent={error ? <ErrorBox message={error} /> : null}
          ListEmptyComponent={<Empty text="No hay pedidos listos para recoger." />}
        />
      )}
    </Screen>
  );
}
