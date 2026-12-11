import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, TextInput, View } from 'react-native';
import { Text } from '../../src/components/Text';

import type { OrderDetail, PaymentMethod } from '../../src/api/types';
import { errorText, useAuth } from '../../src/auth/AuthProvider';
import { Card, Chip, ErrorBox, Loading, Screen, ScreenHeader } from '../../src/components/ui';
import { money, pesos, receivedDay } from '../../src/format';
import { useLoad } from '../../src/hooks/useLoad';
import { DraftError, makeRequestKey } from '../../src/orders/draft';
import { buildPayment } from '../../src/orders/payment';
import { orderFromCache } from '../../src/sync/cache';
import { clearPending, pendingFor, savePending, sendPayment } from '../../src/sync/payments';
import type { PendingPayment } from '../../src/sync/payments';

const METHODS: readonly (readonly [PaymentMethod, string])[] = [
  ['cash', 'Efectivo'],
  ['transfer', 'Transferencia'],
];
const METHOD_LABEL: Record<PaymentMethod, string> = { cash: 'Efectivo', transfer: 'Transferencia' };
const KIND_LABEL: Record<string, string> = { complete: 'Pago completo', advance: 'Anticipo', partial: 'Abono', settlement: 'Liquidación' };

function Row({ label, value, tone }: { label: string; value: string; tone?: 'vino' | 'olivo' }) {
  return (
    <View className="flex-row items-baseline justify-between py-1">
      <Text className="text-sm text-cafe/70">{label}</Text>
      <Text className={tone === 'vino' ? 'text-2xl font-semibold text-vino' : tone === 'olivo' ? 'text-2xl font-semibold text-olivo' : 'text-sm text-cafe'}>{value}</Text>
    </View>
  );
}

export default function CobroScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const orderId = Number(id);
  const { user, db, timezone, can, read, request, refreshQueue, sync } = useAuth();
  const { data, error, loading, refreshing, reload, retry } = useLoad(
    () => read((c) => c.order(orderId), (d, ctx) => orderFromCache(d, orderId, ctx)),
    orderId,
    { refresh: sync.version },
  );
  const { data: pending } = useLoad(async () => (db && user ? pendingFor(db, user.id, orderId) : null), orderId, {
    refresh: sync.version,
  });
  const [updated, setUpdated] = useState<OrderDetail | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const order = updated && data && updated.version >= data.version ? updated : (data ?? updated);

  if (!can('payments.create')) {
    return (
      <Screen>
        <ScreenHeader title="Registrar cobro" back />
        <View className="px-5">
          <Card>
            <Text className="text-base text-cafe/70">Tu usuario no tiene permiso para registrar cobros.</Text>
          </Card>
        </View>
      </Screen>
    );
  }
  if (error && !order) {
    return (
      <Screen>
        <ScreenHeader title="Registrar cobro" back />
        <ErrorBox message={error} onRefresh={retry} />
      </Screen>
    );
  }
  if (loading || !order) {
    return (
      <Screen>
        <ScreenHeader title="Registrar cobro" back />
        <Loading />
      </Screen>
    );
  }

  // Envía el cobro guardado en el celular, siempre con su cuerpo original.
  async function send(item: PendingPayment) {
    if (!db) return;
    const result = await request((c) => sendPayment(db, c, item, new Date().toISOString()));
    if (result.status === 'sent') {
      setUpdated(result.order);
      setAmount('');
      setReference('');
      setMessage(`Cobro registrado en la PC: ${money(item.payload.amount_minor)}.`);
    } else if (result.status === 'pending') {
      setMessage('Sin conexión con la PC. El cobro quedó guardado en el celular y se confirma solo al volver la conexión, sin duplicarse.');
    } else {
      setMessage(`La PC no aceptó el cobro: ${result.error.message}`);
    }
    await refreshQueue();
  }

  async function save() {
    if (!db || !user || !order) return;
    setBusy(true);
    setMessage(null);
    try {
      const payload = buildPayment(order, { amount, method, reference }, makeRequestKey());
      const item: PendingPayment = { userId: user.id, orderId, folio: order.folio, payload };
      // Primero se guarda en el celular: así un reintento nunca crea un segundo cobro.
      await savePending(db, item);
      await send(item);
    } catch (e) {
      setMessage(e instanceof DraftError ? e.message : errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function retryPending(item: PendingPayment) {
    setBusy(true);
    try {
      await send(item);
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const discard = (item: PendingPayment) =>
    Alert.alert('Descartar cobro', `Se borra del celular el cobro de ${money(item.payload.amount_minor)}. La PC no lo tiene.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Descartar',
        style: 'destructive',
        onPress: async () => {
          if (!db) return;
          await clearPending(db, orderId);
          await refreshQueue();
        },
      },
    ]);

  const balance = order.balance_minor ?? 0;
  const open = order.state !== 'cancelled' && balance > 0;

  return (
    <Screen bottom>
      <ScreenHeader title="Registrar cobro" subtitle={`${order.folio} · ${order.name}`} back />
      <ScrollView
        contentContainerClassName="px-5 pb-16"
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}>
        <Card>
          <Row label="Total" value={money(order.total_minor ?? 0)} />
          <Row label="Pagado" value={money(order.paid_minor ?? 0)} />
          <View className="my-1 border-t border-dorado/50" />
          <Row label="Saldo pendiente" value={money(balance)} tone={balance > 0 ? 'vino' : 'olivo'} />
        </Card>

        {pending ? (
          <View className="mt-3 rounded-xl border border-amber-700/50 bg-amber-50 p-4">
            <Text className="text-sm font-semibold text-amber-900">
              {pending.error ? 'La PC no aceptó este cobro' : 'Cobro por confirmar con la PC'}:{' '}
              {money(pending.payload.amount_minor)} · {METHOD_LABEL[pending.payload.method]}
            </Text>
            {pending.error ? <Text className="mt-1 text-xs text-amber-900">{pending.error}</Text> : null}
            <View className="mt-2 flex-row gap-3">
              {pending.error ? (
                <Pressable onPress={() => discard(pending)} className="rounded-lg border border-red-800 px-3 py-1.5">
                  <Text className="text-sm font-semibold text-red-800">Descartar</Text>
                </Pressable>
              ) : (
                <Pressable onPress={() => void retryPending(pending)} disabled={busy} className="rounded-lg border border-cafe px-3 py-1.5">
                  <Text className="text-sm font-semibold text-cafe">Reintentar ahora</Text>
                </Pressable>
              )}
            </View>
          </View>
        ) : open ? (
          <View className="mt-3">
            <Text className="mb-1 text-sm font-semibold text-cafe">Importe</Text>
            <TextInput
              accessibilityLabel="Importe del cobro"
              className="rounded-lg border border-dorado bg-crema px-3 py-2.5 text-cafe"
              value={amount}
              onChangeText={setAmount}
              placeholder="Pesos"
              placeholderTextColor="#392B2480"
              keyboardType="decimal-pad"
              maxLength={12}
            />
            <Pressable onPress={() => setAmount(pesos(balance))} className="mt-2 self-start rounded-lg border border-cafe px-3 py-1.5">
              <Text className="text-sm font-semibold text-cafe">Liquidar saldo ({money(balance)})</Text>
            </Pressable>
            <View className="mt-3 flex-row">
              {METHODS.map(([value, label]) => (
                <Chip key={value} label={label} active={method === value} onPress={() => setMethod(value)} />
              ))}
            </View>
            <Text className="mb-1 mt-3 text-sm font-semibold text-cafe">Referencia (opcional)</Text>
            <TextInput
              accessibilityLabel="Referencia del cobro"
              className="rounded-lg border border-dorado bg-crema px-3 py-2.5 text-cafe"
              value={reference}
              onChangeText={setReference}
              placeholder="Folio de la transferencia"
              placeholderTextColor="#392B2480"
              maxLength={120}
            />
            <Pressable
              onPress={() => void save()}
              disabled={busy}
              className={`mt-4 items-center rounded-lg py-3 ${busy ? 'bg-cafe/40' : 'bg-cafe'}`}>
              <Text className="text-base font-semibold text-marfil">Registrar cobro</Text>
            </Pressable>
          </View>
        ) : (
          <Text className="mt-3 text-sm text-cafe/70">
            {order.state === 'cancelled' ? 'El pedido está cancelado.' : 'Este pedido no tiene saldo pendiente.'}
          </Text>
        )}

        {message ? <Text className="mt-3 text-sm text-cafe">{message}</Text> : null}

        <Text className="mb-1 mt-6 text-base font-semibold text-cafe">Cobros registrados en la PC</Text>
        {(order.payments ?? []).length === 0 ? (
          <Text className="text-sm text-cafe/60">Ninguno todavía.</Text>
        ) : (
          (order.payments ?? []).map((p) => (
            <View key={p.id} className="flex-row justify-between border-b border-dorado/40 py-2">
              <Text className={`text-sm ${p.reversed_at ? 'text-cafe/40 line-through' : 'text-cafe'}`}>
                {receivedDay(p.received_at, timezone)} · {KIND_LABEL[p.kind] ?? p.kind} · {METHOD_LABEL[p.method]}
              </Text>
              <Text className={`text-sm ${p.reversed_at ? 'text-cafe/40 line-through' : 'font-semibold text-cafe'}`}>
                {money(p.amount_minor)}
              </Text>
            </View>
          ))
        )}
      </ScrollView>
    </Screen>
  );
}
