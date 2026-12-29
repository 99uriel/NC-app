import { useLocalSearchParams } from 'expo-router';
import { RefreshControl, ScrollView } from 'react-native';

import { useAuth, useSync } from '../../src/auth/AuthProvider';
import { Text } from '../../src/components/Text';
import { TicketSheet } from '../../src/components/TicketSheet';
import { ErrorBox, Loading, Screen, ScreenHeader } from '../../src/components/ui';
import { useLoad } from '../../src/hooks/useLoad';
import { noteFromCache } from '../../src/orders/ticket';
import type { TicketNote } from '../../src/orders/ticket';

// Ticket de la PC. Sin conexión, un comprobante provisional con la copia del celular; al volver la
// conexión se cambia solo por el ticket con QR.
export default function TicketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const orderId = Number(id);
  const { read, user, timezone, offline, syncNow } = useAuth();
  const sync = useSync();
  const { data: ticket, error, loading, refreshing, reload, retry } = useLoad(
    () => read<TicketNote>((c) => c.issueTicket(orderId), async (d, ctx) => (user ? noteFromCache(d, user.id, orderId, ctx) : null)),
    orderId,
    { refresh: sync.version, offline, reconnect: syncNow },
  );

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
      <ScrollView contentContainerClassName="px-5 pb-10" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}>
        {ticket.token ? null : (
          <Text className="mb-3 text-sm text-cafe/80">
            Sin conexión con la PC. Es provisional y lleva los datos guardados en el celular; el ticket con QR sale al volver la conexión. Desliza hacia abajo para intentar de nuevo.
          </Text>
        )}
        <TicketSheet ticket={ticket} timezone={timezone} />
      </ScrollView>
    </Screen>
  );
}
