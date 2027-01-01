import * as Sharing from 'expo-sharing';
import { useRef, useState } from 'react';
import { Image, Linking, Pressable, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { captureRef } from 'react-native-view-shot';

import { localDue, money, receivedDay } from '../format';
import { chatLink } from '../orders/ticket';
import type { TicketNote } from '../orders/ticket';
import { colors } from '../theme/colors';
import { Text } from './Text';

// Ícono de la app sobre el color del papel (#FFFDFA).
const LOGO = require('../../assets/ticket-logo.png');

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

// Misma nota que imprime la PC, con el botón para mandarla. Con código (token) lleva el QR que la
// PC lee al entregar; sin él es un comprobante provisional.
// stillValid: se pregunta justo antes de mandarlo, por si la PC ya contestó mientras se veía.
// onShared: al cerrar el menú de compartir. Android no dice si de verdad se mandó.
interface SheetProps {
  ticket: TicketNote;
  timezone: string | null;
  stillValid?: () => Promise<boolean>;
  onShared?: () => void;
}

export function TicketSheet({ ticket, timezone, stillValid, onShared }: SheetProps) {
  const paper = useRef<View>(null);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);

  const chat = chatLink(ticket);

  async function openChat(link: string) {
    if (sharing) return;
    setSharing(true);
    setShareError(null);
    try {
      if (stillValid && !(await stillValid())) return;
      await Linking.openURL(link);
    } catch {
      setShareError('No se pudo abrir WhatsApp. Revisa que esté instalado.');
    } finally {
      setSharing(false);
    }
  }

  async function share() {
    if (sharing) return;
    setSharing(true);
    setShareError(null);
    try {
      if (stillValid && !(await stillValid())) return;
      const name = [ticket.folio, ticket.token ? `v${ticket.version}` : 'provisional'].filter(Boolean).join('-');
      const uri = await captureRef(paper, { format: 'png', fileName: `Nancy-Couture-${name}` });
      await Sharing.shareAsync(uri, {
        mimeType: 'image/png',
        dialogTitle: ticket.token ? `Ticket ${ticket.folio}` : 'Comprobante provisional',
      });
      onShared?.();
    } catch {
      setShareError('No se pudo preparar la imagen del ticket. Intenta de nuevo.');
    } finally {
      setSharing(false);
    }
  }

  return (
    <>
      {chat ? (
        <Pressable
          onPress={() => void openChat(chat)}
          disabled={sharing}
          accessibilityRole="button"
          className={`mb-2.5 items-center rounded-full py-3.5 ${sharing ? 'bg-cafe/40' : 'bg-cafe'}`}>
          <Text className="text-base font-semibold text-marfil">Abrir su chat de WhatsApp</Text>
        </Pressable>
      ) : null}
      <Pressable
        onPress={() => void share()}
        disabled={sharing}
        accessibilityRole="button"
        className={`items-center rounded-full border-[1.5px] border-cafe py-3 active:opacity-70 ${sharing ? 'opacity-40' : ''}`}>
        <Text className="text-base font-semibold text-cafe">Mandar imagen del ticket</Text>
      </Pressable>
      <Text className="mt-1 text-center text-xs text-cafe/70">
        {chat
          ? `El chat (${ticket.phone}) se abre con los datos ya escritos: toca enviar. Después regresa y manda la imagen; su chat saldrá entre los recientes.`
          : 'Este pedido no tiene un celular de 10 dígitos a la vista: elige WhatsApp y busca el chat.'}
      </Text>
      {shareError ? <Text className="mt-2 text-sm text-red-800">{shareError}</Text> : null}

      {/* collapsable={false}: Android necesita la vista real para tomarle la foto. */}
      <View ref={paper} collapsable={false} className="mt-4 rounded-xl border border-dorado px-4 py-5" style={{ backgroundColor: '#FFFDFA' }}>
        <Image source={LOGO} accessibilityIgnoresInvertColors style={{ width: 118, height: 96, alignSelf: 'center' }} />
        <Text className="mt-1 text-center font-serif text-3xl italic text-cafe">Nancy Couture</Text>
        <Text className="text-center text-xs tracking-widest text-dorado">DESDE 1996</Text>
        <Text className="mt-3 text-center text-sm font-bold text-cafe">{ticket.token ? 'NOTA DE SERVICIO' : 'COMPROBANTE PROVISIONAL'}</Text>
        <Text className="text-center text-xs text-cafe/70">
          {ticket.folio ? `Folio ${ticket.folio}${ticket.version === null ? '' : ` · V${ticket.version}`}` : 'Folio por asignar'}
        </Text>
        <Divider />
        <Text className="text-sm text-cafe">Cliente: {ticket.name}</Text>
        {ticket.phone ? <Text className="text-sm text-cafe">Celular: {ticket.phone}</Text> : null}
        <Text className="text-sm text-cafe">
          Recepción: {receivedDay(ticket.received_at, timezone)} · {ticket.garments} {ticket.garments === 1 ? 'prenda' : 'prendas'}
        </Text>
        <Divider />
        {ticket.items.map((item, index) => (
          <View key={index} className="py-1">
            <Text className="text-sm text-cafe">{item.description}</Text>
            {item.unit_minor === null ? (
              <Text className="text-xs text-cafe/70">Cantidad: {item.quantity}</Text>
            ) : (
              <View className="flex-row justify-between">
                <Text className="text-xs text-cafe/70">
                  {item.quantity} × {money(item.unit_minor)}
                </Text>
                <Text className="text-sm text-cafe">{money(item.unit_minor * item.quantity)}</Text>
              </View>
            )}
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
        {ticket.token ? (
          <>
            <View className="mt-4 items-center">
              <QRCode value={ticket.token} size={180} ecl="M" color={colors.cafe} backgroundColor="#FFFFFF" quietZone={12} />
            </View>
            <Text className="mt-3 text-center text-xs text-cafe/70">Presenta tu código al recoger tus prendas.</Text>
          </>
        ) : (
          <Text className="mt-4 text-center text-xs text-cafe/70">Te mandaremos tu ticket con código en cuanto quede registrado en el taller.</Text>
        )}
        <Text className="mt-1 text-center text-sm italic text-cafe">Nuestra garantía es la satisfacción del cliente</Text>
        <Text className="mt-1 text-center text-xs text-cafe/70">Comprobante no fiscal</Text>
      </View>
    </>
  );
}
