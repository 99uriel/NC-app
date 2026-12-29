import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, ScrollView } from 'react-native';

import { useAuth, useSync } from '../../src/auth/AuthProvider';
import { Text } from '../../src/components/Text';
import { OrderSteps, TICKET_STEP } from '../../src/components/OrderSteps';
import { TicketSheet } from '../../src/components/TicketSheet';
import { ErrorBox, Loading, Screen, ScreenHeader } from '../../src/components/ui';
import { useLoad } from '../../src/hooks/useLoad';
import { noteFromOutbox } from '../../src/orders/ticket';
import { outboxItem } from '../../src/sync/outbox';

function Action({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} className="mt-3 items-center rounded-full border-[1.5px] border-cafe py-3 active:opacity-70">
      <Text className="text-sm font-semibold text-cafe">{label}</Text>
    </Pressable>
  );
}

// Comprobante de un pedido que sigue en el celular: todavía no tiene folio ni código de la PC.
export default function ProvisionalScreen() {
  const { key, nuevo } = useLocalSearchParams<{ key: string; nuevo?: string }>();
  const { db, user, timezone, can } = useAuth();
  const sync = useSync();
  const router = useRouter();
  const allowed = can('tickets.issue');
  const { data: item, error, loading, retry } = useLoad(
    async () => (allowed && db && user && key ? outboxItem(db, user.id, key) : null),
    allowed ? `provisional:${key}` : 'sin-permiso',
    { refresh: sync.version },
  );

  if (loading || error || !item) {
    return (
      <Screen>
        <ScreenHeader title="Comprobante" back />
        {loading ? <Loading /> : (
          <ErrorBox message={error ?? (allowed ? 'Este pedido ya no está en el celular.' : 'Tu usuario no tiene permiso para dar tickets.')} onRefresh={retry} />
        )}
      </Screen>
    );
  }

  // La PC puede aceptarlo o rechazarlo mientras se ve: entonces se muestra eso en vez de mandarlo.
  const stillWaiting = async () => {
    const now = db && user ? await outboxItem(db, user.id, key) : null;
    if (now?.status === 'pending') return true;
    retry();
    return false;
  };
  const refused = item.status === 'conflict' || item.status === 'rejected';
  return (
    <Screen bottom>
      <ScreenHeader title="Comprobante" subtitle={item.label} back />
      {nuevo ? <OrderSteps current={TICKET_STEP} /> : null}
      <ScrollView contentContainerClassName="px-5 pb-10">
        {item.status === 'sent' && item.order_id ? (
          <>
            <Text className="text-sm text-cafe">La PC ya registró el pedido con el folio {item.folio}. Manda el ticket con QR.</Text>
            <Action label="Ver ticket con QR" onPress={() => router.replace(`/ticket/${item.order_id}`)} />
          </>
        ) : refused ? (
          <>
            <Text className="text-sm text-red-800">La PC no aceptó este pedido: {item.error}</Text>
            <Action label="Revisar en Pendientes" onPress={() => router.dismissTo('/pendientes')} />
          </>
        ) : (
          <>
            <Text className="mb-3 text-sm text-cafe/80">
              El pedido está guardado en el celular y falta que la PC lo reciba. Este comprobante es provisional; el ticket con QR sale al volver la conexión.
            </Text>
            <TicketSheet ticket={noteFromOutbox(item)} timezone={timezone} stillValid={stillWaiting} />
            <Action label="Ver pendientes por enviar" onPress={() => router.dismissTo('/pendientes')} />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
