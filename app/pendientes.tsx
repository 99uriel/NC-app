import { useRouter } from 'expo-router';
import { Alert, FlatList, Pressable, RefreshControl, View } from 'react-native';
import { Text } from '../src/components/Text';

import { useAuth } from '../src/auth/AuthProvider';
import { SyncStatus } from '../src/components/SyncStatus';
import { Card, Empty, ErrorBox, Loading, Screen, ScreenHeader } from '../src/components/ui';
import { useLoad } from '../src/hooks/useLoad';
import { makeRequestKey } from '../src/orders/draft';
import { discardItem, isDuplicateClient, listOutbox, resendAsNewClient, retryItem } from '../src/sync/outbox';
import type { OutboxItem } from '../src/sync/outbox';

const STATUS: Record<OutboxItem['status'], string> = {
  pending: 'Por enviar',
  sent: 'Enviado',
  conflict: 'Conflicto: la PC no lo aceptó así',
  rejected: 'Rechazado por la PC',
};

export default function PendientesScreen() {
  const { db, user, sync, syncNow, refreshQueue, can } = useAuth();
  const router = useRouter();
  const { data, error, loading, retry } = useLoad(
    async () => (db && user ? listOutbox(db, user.id) : []),
    'outbox',
    { refresh: sync.version },
  );

  const retryOne = async (item: OutboxItem) => {
    if (!db) return;
    await retryItem(db, item.id, new Date().toISOString());
    await refreshQueue();
    void syncNow(false);
  };

  const sendAsNew = (item: OutboxItem) => {
    Alert.alert(
      'Enviar como clienta nueva',
      'La PC encontró una clienta con el mismo nombre o celular. Si es otra persona, se envía como clienta nueva. Si es la misma, descarta este pedido y captúralo eligiéndola de la lista.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Es otra clienta',
          onPress: async () => {
            if (!db) return;
            await resendAsNewClient(db, item.id, makeRequestKey(), new Date().toISOString());
            await refreshQueue();
            void syncNow(false);
          },
        },
      ],
    );
  };

  const discardOne = (item: OutboxItem) => {
    Alert.alert('Descartar pedido', `Se borra del celular "${item.label}". No se envía a la PC.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Descartar',
        style: 'destructive',
        onPress: async () => {
          if (!db) return;
          await discardItem(db, item.id);
          await refreshQueue();
        },
      },
    ]);
  };

  return (
    <Screen bottom>
      <ScreenHeader title="Pendientes por enviar" back />
      <View className="px-5 pb-3">
        <SyncStatus link={false} />
      </View>
      {error && !data ? (
        <ErrorBox message={error} onRefresh={retry} />
      ) : loading || !data ? (
        <Loading />
      ) : (
        <FlatList
          data={data}
          keyExtractor={(item) => String(item.id)}
          contentContainerClassName="px-5 pb-10"
          ItemSeparatorComponent={() => <View className="h-3" />}
          ListEmptyComponent={<Empty text="No hay pedidos capturados en el celular." />}
          refreshControl={<RefreshControl refreshing={sync.running} onRefresh={() => void syncNow(false)} />}
          renderItem={({ item }) => {
            const review = item.status === 'conflict' || item.status === 'rejected';
            return (
              <Card>
                <Text className="text-base font-semibold text-cafe">{item.label}</Text>
                <Text className={`mt-0.5 text-sm ${review ? 'text-red-800' : 'text-cafe/80'}`}>
                  {STATUS[item.status]}
                  {item.folio ? ` · ${item.folio}` : ''}
                </Text>
                {item.error ? <Text className="mt-0.5 text-xs text-cafe/70">{item.error}</Text> : null}
                {isDuplicateClient(item) ? (
                  <Pressable onPress={() => sendAsNew(item)} className="mt-2 self-start rounded-lg border border-cafe px-3 py-1.5">
                    <Text className="text-sm font-semibold text-cafe">Es otra clienta: enviar como nueva</Text>
                  </Pressable>
                ) : null}
                {item.status === 'sent' && item.order_id && can('tickets.issue') ? (
                  <Pressable onPress={() => router.push(`/ticket/${item.order_id}`)} className="mt-2 self-start rounded-lg border border-cafe px-3 py-1.5">
                    <Text className="text-sm font-semibold text-cafe">Mandar ticket</Text>
                  </Pressable>
                ) : null}
                {review ? (
                  <View className="mt-2 flex-row gap-3">
                    <Pressable onPress={() => void retryOne(item)} className="rounded-lg border border-cafe px-3 py-1.5">
                      <Text className="text-sm font-semibold text-cafe">Reintentar</Text>
                    </Pressable>
                    <Pressable onPress={() => discardOne(item)} className="rounded-lg border border-red-800 px-3 py-1.5">
                      <Text className="text-sm font-semibold text-red-800">Descartar</Text>
                    </Pressable>
                  </View>
                ) : null}
              </Card>
            );
          }}
        />
      )}
    </Screen>
  );
}
