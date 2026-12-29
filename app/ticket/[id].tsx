import { useLocalSearchParams } from 'expo-router';
import { Alert, RefreshControl, ScrollView } from 'react-native';

import { useAuth, useSync } from '../../src/auth/AuthProvider';
import { Text } from '../../src/components/Text';
import { OrderSteps, TICKET_STEP } from '../../src/components/OrderSteps';
import { TicketSheet } from '../../src/components/TicketSheet';
import { ErrorBox, Loading, Screen, ScreenHeader } from '../../src/components/ui';
import { useLoad } from '../../src/hooks/useLoad';
import { noteFromCache } from '../../src/orders/ticket';
import type { TicketNote } from '../../src/orders/ticket';
import { clearTicketDue, listTicketsDue } from '../../src/sync/tickets';

// Ticket de la PC. Sin conexión, un comprobante provisional con la copia del celular; al volver la
// conexión se cambia solo por el ticket con QR.
export default function TicketScreen() {
  // nuevo: se llegó al terminar un pedido nuevo; es su último paso.
  const { id, nuevo } = useLocalSearchParams<{ id: string; nuevo?: string }>();
  const orderId = Number(id);
  const { read, user, db, timezone, offline, syncNow, refreshQueue } = useAuth();
  const sync = useSync();
  const { data: ticket, error, loading, refreshing, reload, retry } = useLoad(
    () => read<TicketNote>((c) => c.issueTicket(orderId), async (d, ctx) => (user ? noteFromCache(d, user.id, orderId, ctx) : null)),
    orderId,
    { refresh: sync.version, offline, reconnect: syncNow },
  );

  // Solo la persona sabe si WhatsApp lo mandó: hasta que lo confirme, sigue en el aviso de pendientes.
  async function confirmSent() {
    if (!db || !user || !(await listTicketsDue(db, user.id)).some((due) => due.orderId === orderId)) return;
    Alert.alert('¿Se mandó el ticket?', 'Si todavía no, se queda en el aviso de tickets por mandar.', [
      { text: 'Todavía no', style: 'cancel' },
      { text: 'Sí, ya se mandó', onPress: () => void clearTicketDue(db, user.id, orderId).then(refreshQueue) },
    ]);
  }

  // Si la PC ya contestó con un error, el provisional deja de valer (por ejemplo, se canceló el pedido).
  if (error && !ticket?.token) {
    return (
      <Screen>
        <ScreenHeader title="Ticket" back />
        <ErrorBox message={error} onRefresh={retry} />
      </Screen>
    );
  }
  if (loading || !ticket) {
    return (
      <Screen>
        <ScreenHeader title="Ticket" back />
        <Loading />
      </Screen>
    );
  }

  return (
    <Screen bottom>
      <ScreenHeader title={ticket.token ? 'Ticket' : 'Comprobante'} subtitle={`${ticket.folio} · ${ticket.name}`} back />
      {nuevo ? <OrderSteps current={TICKET_STEP} /> : null}
      <ScrollView contentContainerClassName="px-5 pb-10" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}>
        {ticket.token ? null : (
          <Text className="mb-3 text-sm text-cafe/80">
            Sin conexión con la PC. Es provisional y lleva los datos guardados en el celular; el ticket con QR sale al volver la conexión. Desliza hacia abajo para intentar de nuevo.
          </Text>
        )}
        <TicketSheet ticket={ticket} timezone={timezone} onShared={ticket.token ? () => void confirmSent() : undefined} />
      </ScrollView>
    </Screen>
  );
}
