import * as Sharing from 'expo-sharing';
import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Text } from '../../src/components/Text';
import QRCode from 'react-native-qrcode-svg';
import { captureRef } from 'react-native-view-shot';

import { useAuth } from '../../src/auth/AuthProvider';
import { ErrorBox, Loading, Screen, ScreenHeader } from '../../src/components/ui';
import { localDue, money, receivedDay } from '../../src/format';
import { useLoad } from '../../src/hooks/useLoad';
import { colors } from '../../src/theme/colors';

const METHOD = { cash: 'Efectivo', transfer: 'Transferencia' } as const;

function Pair({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <View className="flex-row items-baseline justify-between py-0.5">
      <Text className="text-sm text-cafe">{label}</Text>
      <Text className={`text-sm text-cafe ${strong ? 'text-base font-bold' : 'font-semibold'}`}>{value}</Text>
    </View>
  );
}

const Divider = () => <View className="my-2 border-t border-crema" />;

// Misma nota que imprime la PC; el QR lleva el código que la PC lee al entregar.
export default function TicketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const orderId = Number(id);
  const { request, timezone } = useAuth();
  const { data: ticket, error, loading, retry } = useLoad(() => request((c) => c.issueTicket(orderId)), orderId);
  const paper = useRef<View>(null);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);

  async function share() {
    if (!ticket || sharing) return;
    setSharing(true);
    setShareError(null);
    try {
      const uri = await captureRef(paper, { format: 'png', fileName: `Nancy-Couture-${ticket.folio}-v${ticket.version}` });
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: `Ticket ${ticket.folio}` });
    } catch {
      setShareError('No se pudo preparar la imagen del ticket. Intenta de nuevo.');
    } finally {
      setSharing(false);
    }
  }

  if (error && !ticket) {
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
      <ScreenHeader title="Ticket" subtitle={`${ticket.folio} · ${ticket.name}`} back />
      <ScrollView contentContainerClassName="px-5 pb-10">
        <Pressable
          onPress={() => void share()}
          disabled={sharing}
          className={`items-center rounded-full py-3.5 ${sharing ? 'bg-cafe/40' : 'bg-cafe'}`}>
          <Text className="text-base font-semibold text-marfil">Mandar por WhatsApp</Text>
        </Pressable>
        <Text className="mt-1 text-center text-xs text-cafe/70">
          Elige WhatsApp y el chat de la clienta{ticket.phone ? ` (${ticket.phone})` : ''}.
        </Text>
        {shareError ? <Text className="mt-2 text-sm text-red-800">{shareError}</Text> : null}

        {/* collapsable={false}: Android necesita la vista real para tomarle la foto. */}
        <View ref={paper} collapsable={false} className="mt-4 rounded-xl border border-dorado px-4 py-5" style={{ backgroundColor: '#FFFDFA' }}>
          <Text className="text-center font-serif text-3xl italic text-cafe">Nancy Couture</Text>
          <Text className="text-center text-xs tracking-widest text-dorado">DESDE 1996</Text>
          <Text className="mt-3 text-center text-sm font-bold text-cafe">NOTA DE SERVICIO</Text>
          <Text className="text-center text-xs text-cafe/70">
            Folio {ticket.folio} · V{ticket.version}
          </Text>
          <Divider />
          <Text className="text-sm text-cafe">Cliente: {ticket.name}</Text>
          {ticket.phone ? <Text className="text-sm text-cafe">Celular: {ticket.phone}</Text> : null}
          <Text className="text-sm text-cafe">
            Recepción: {receivedDay(ticket.received_at, timezone)} · {ticket.garments} prendas
          </Text>
          <Divider />
          {ticket.items.map((item, index) => (
            <View key={index} className="py-1">
              <Text className="text-sm text-cafe">{item.description}</Text>
              <View className="flex-row justify-between">
                <Text className="text-xs text-cafe/70">
                  {item.quantity} × {money(item.unit_minor)}
                </Text>
                <Text className="text-sm text-cafe">{money(item.unit_minor * item.quantity)}</Text>
              </View>
            </View>
          ))}
          <Divider />
          <Pair label="Total" value={money(ticket.total_minor)} />
          <Pair label="Pagado" value={money(ticket.paid_minor)} />
          {ticket.payments.length ? (
            <Text className="text-xs text-cafe/70">
              {ticket.payments.map((p) => `${METHOD[p.method]} ${money(p.amount_minor)}`).join(' · ')}
            </Text>
          ) : null}
          <Pair label="Saldo pendiente" value={money(ticket.balance_minor)} strong />
          <View className="mt-3 items-center rounded-lg bg-crema py-2">
            <Text className="text-xs text-cafe/70">FECHA DE ENTREGA</Text>
            <Text className="text-base font-bold text-cafe">{localDue(ticket.due_local)}</Text>
          </View>
          <View className="mt-4 items-center">
            <QRCode value={ticket.token} size={180} ecl="M" color={colors.cafe} backgroundColor="#FFFFFF" quietZone={12} />
          </View>
          <Text className="mt-3 text-center text-xs text-cafe/70">Presenta tu código al recoger tus prendas.</Text>
          <Text className="mt-1 text-center text-sm italic text-cafe">La garantía es que el cliente salga satisfecho.</Text>
          <Text className="mt-1 text-center text-xs text-cafe/70">Comprobante no fiscal</Text>
        </View>
      </ScrollView>
    </Screen>
  );
}
