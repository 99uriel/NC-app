import { useRouter } from 'expo-router';
import { Alert, FlatList, Pressable, RefreshControl, View } from 'react-native';
import { Text } from '../src/components/Text';

import { useAuth, useSync } from '../src/auth/AuthProvider';
import { SyncStatus } from '../src/components/SyncStatus';
import { Card, Empty, ErrorBox, Loading, Screen, ScreenHeader } from '../src/components/ui';
import { money } from '../src/format';
import { expenseName } from '../src/orders/expense';
import { useLoad } from '../src/hooks/useLoad';
import { makeRequestKey } from '../src/orders/draft';
import { discardItem, isDuplicateClient, listOutbox, resendAsNewClient, retryItem } from '../src/sync/outbox';
import type { OutboxItem } from '../src/sync/outbox';
import { listPendingDeliveries } from '../src/sync/deliveries';
import { listPendingExpenses } from '../src/sync/expenses';
import { listPending } from '../src/sync/payments';
import { clearTicketDue, listTicketsDue } from '../src/sync/tickets';

const STATUS: Record<OutboxItem['status'], string> = {
  pending: 'Por enviar',
  sent: 'Enviado',
  conflict: 'Conflicto: la PC no lo aceptó así',
  rejected: 'Rechazado por la PC',
};

export default function PendientesScreen() {
  const { db, user, syncNow, refreshQueue, can } = useAuth();
  const sync = useSync();
  const router = useRouter();
  // Cobros y gastos que la PC rechazó: cuentan en «por revisar», así que también se listan aquí.
  const { data, error, loading, retry } = useLoad(
    async () => ({
      items: db && user ? await listOutbox(db, user.id) : [],
      tickets: db && user && can('tickets.issue') ? await listTicketsDue(db, user.id) : [],
      payments: db && user ? (await listPending(db, user.id)).filter((p) => p.error) : [],
      expenses: db && user ? (await listPendingExpenses(db, user.id)).filter((e) => e.error) : [],
      // También las que van en camino: en las listas el pedido sigue como listo hasta que la PC confirme.
      deliveries: db && user ? await listPendingDeliveries(db, user.id) : [],
    }),
    'outbox',
    { refresh: sync.version },
  );

  const ticketSent = async (orderId: number) => {
    if (!db || !user) return;
    await clearTicketDue(db, user.id, orderId);
    await refreshQueue();
  };

  // Los que están en el aviso de tickets no se repiten en la lista de enviados.
  const due = new Set(data?.tickets.map((ticket) => ticket.orderId));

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
        <SyncStatus />
      </View>
      {error && !data ? (
        <ErrorBox message={error} onRefresh={retry} />
      ) : loading || !data ? (
        <Loading />
      ) : (
        <FlatList
          data={data.items.filter((item) => item.order_id === null || !due.has(item.order_id))}
          ListHeaderComponent={
            data.tickets.length + data.payments.length + data.expenses.length + data.deliveries.length > 0 ? (
              <View className="mb-3 gap-3">
                {data.tickets.map((ticket) => (
                  <Card key={`ticket-${ticket.orderId}`}>
                    <Text className="text-base font-semibold text-cafe">{ticket.label}</Text>
                    <Text className="mt-0.5 text-sm text-vino">Falta mandar su ticket con QR · {ticket.folio}</Text>
                    <View className="mt-2 flex-row gap-3">
                      <Pressable onPress={() => router.push(`/ticket/${ticket.orderId}`)} className="rounded-lg border border-cafe bg-cafe px-3 py-1.5">
                        <Text className="text-sm font-semibold text-marfil">Mandar ticket</Text>
                      </Pressable>
                      <Pressable onPress={() => void ticketSent(ticket.orderId)} className="rounded-lg border border-cafe px-3 py-1.5">
                        <Text className="text-sm font-semibold text-cafe">Ya lo mandé</Text>
                      </Pressable>
                    </View>
                  </Card>
                ))}
                {data.deliveries.map((d) => (
                  <Card key={`entrega-${d.orderId}`}>
                    <Text className="text-base font-semibold text-cafe">Entrega de {d.folio} · {d.name}</Text>
                    <Text className={`mt-0.5 text-sm ${d.error ? 'text-red-800' : 'text-cafe/80'}`}>{d.error ? STATUS.rejected : STATUS.pending}</Text>
                    {d.error ? <Text className="mt-0.5 text-xs text-cafe/70">{d.error}</Text> : null}
                    <Pressable onPress={() => router.push(`/pedido/${d.orderId}`)} className="mt-2 self-start rounded-lg border border-cafe px-3 py-1.5">
                      <Text className="text-sm font-semibold text-cafe">{d.error ? 'Revisar entrega' : 'Ver pedido'}</Text>
                    </Pressable>
                  </Card>
                ))}
                {data.payments.map((p) => (
                  <Card key={`cobro-${p.orderId}`}>
                    <Text className="text-base font-semibold text-cafe">Cobro de {p.folio} · {money(p.payload.amount_minor)}</Text>
                    <Text className="mt-0.5 text-sm text-red-800">Rechazado por la PC</Text>
                    <Text className="mt-0.5 text-xs text-cafe/70">{p.error}</Text>
                    <Pressable onPress={() => router.push(`/cobro/${p.orderId}`)} className="mt-2 self-start rounded-lg border border-cafe px-3 py-1.5">
                      <Text className="text-sm font-semibold text-cafe">Revisar cobro</Text>
                    </Pressable>
                  </Card>
                ))}
                {data.expenses.map((e) => (
                  <Card key={`gasto-${e.payload.request_key}`}>
                    <Text className="text-base font-semibold text-cafe">Gasto: {expenseName(e.payload)} · {money(e.payload.amount_minor)}</Text>
                    <Text className="mt-0.5 text-sm text-red-800">Rechazado por la PC</Text>
                    <Text className="mt-0.5 text-xs text-cafe/70">{e.error}</Text>
                    <Pressable onPress={() => router.push('/gasto')} className="mt-2 self-start rounded-lg border border-cafe px-3 py-1.5">
                      <Text className="text-sm font-semibold text-cafe">Revisar gasto</Text>
                    </Pressable>
                  </Card>
                ))}
              </View>
            ) : null
          }
          keyExtractor={(item) => String(item.id)}
          contentContainerClassName="px-5 pb-10"
          ItemSeparatorComponent={() => <View className="h-3" />}
          ListEmptyComponent={due.size > 0 ? null : <Empty text="No hay pedidos capturados en el celular." />}
          // Es la forma de sincronizar a mano: sube lo capturado y baja lo nuevo de la PC.
          refreshControl={<RefreshControl refreshing={sync.running} onRefresh={() => void syncNow()} />}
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
                {item.status === 'pending' && can('tickets.issue') ? (
                  <Pressable onPress={() => router.push(`/ticket/provisional?key=${item.request_key}`)} className="mt-2 self-start rounded-lg border border-cafe px-3 py-1.5">
                    <Text className="text-sm font-semibold text-cafe">Comprobante provisional</Text>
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
