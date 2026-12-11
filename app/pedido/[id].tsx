import { useLocalSearchParams, useRouter } from 'expo-router';
import { MapPin, QrCode } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { errorText, useAuth } from '../../src/auth/AuthProvider';
import { Card, Chip, ErrorBox, Loading, Screen, ScreenHeader, Seam, StatusBadge } from '../../src/components/ui';
import { localDue, money, receivedDay, STATE_LABELS } from '../../src/format';
import { useLoad } from '../../src/hooks/useLoad';
import { orderFromCache, readConfig, saveDetail } from '../../src/sync/cache';
import { colors } from '../../src/theme/colors';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View className="flex-row items-baseline justify-between py-1">
      <Text className="text-xs text-cafe/60">{label}</Text>
      <Text className="ml-4 flex-1 text-right text-sm text-cafe">{children}</Text>
    </View>
  );
}

export default function PedidoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const orderId = Number(id);
  const router = useRouter();
  const { read, request, db, timezone, can } = useAuth();
  const { data: order, error, loading, refreshing, reload, retry } = useLoad(
    () => read((c) => c.order(orderId), (d, ctx) => orderFromCache(d, orderId, ctx)),
    orderId,
  );
  const { data: config } = useLoad(() => read((c) => c.config(), (d) => readConfig(d)), 'config');
  const [placing, setPlacing] = useState(false);
  const [moving, setMoving] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);

  if (error && !order) {
    return (
      <Screen>
        <ScreenHeader title="Detalle del pedido" back />
        <ErrorBox message={error} onRefresh={retry} />
      </Screen>
    );
  }
  if (loading || !order) {
    return (
      <Screen>
        <ScreenHeader title="Detalle del pedido" back />
        <Loading />
      </Screen>
    );
  }

  const closed = order.state === 'cancelled' || order.state === 'delivered';
  const review = ['review', 'ready', 'delivered'].includes(order.state);
  const done = order.units.filter((unit) => unit.completed_at).length;
  const steps = order.units.length + 1;
  const progress = Math.round(((done + (review ? 1 : 0)) / steps) * 100);
  const places = [...new Set(order.garments.map((g) => g.location || g.code || 'Sin asignar'))];
  const money_ = order.total_minor !== undefined;
  const canPlace = can('locations.move') && !closed;
  const spots = (config?.locations ?? []).filter((spot) => spot.active);
  const unplaced = order.garments.some((g) => !g.delivered_at && g.location_id === null);

  // La PC mueve todas las prendas sin entregar. Solo en línea: pide la versión actual del pedido.
  async function place(locationId: number) {
    if (!order || moving) return;
    setMoving(true);
    setMoveError(null);
    try {
      const updated = await request((c) => c.moveGarments(order.id, locationId, order.version));
      if (db) await saveDetail(db, updated, new Date().toISOString());
      setPlacing(false);
      reload();
    } catch (e) {
      setMoveError(errorText(e));
    } finally {
      setMoving(false);
    }
  }

  return (
    <Screen bottom>
      <ScreenHeader title="Detalle del pedido" back />
      <ScrollView
        contentContainerClassName="px-5 pb-10"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}>
        {error ? <ErrorBox message={error} /> : null}

        <Card>
          <Text className="text-xs text-cafe/60">{order.folio}</Text>
          <Text className="mt-0.5 text-xl font-semibold text-cafe">{order.name}</Text>
          {order.phone ? <Text className="mt-0.5 text-sm text-cafe/80">{order.phone}</Text> : null}
          <View className="my-2 border-t border-dorado/50" />
          <Row label="Recepción">{receivedDay(order.created_at, timezone)}</Row>
          <Row label="Entrega">{localDue(order.due_local)}</Row>
          <Row label="Prendas">
            {order.garments.length} · {order.garments.map((g) => g.label).join(', ')}
          </Row>
          <View className="flex-row items-baseline justify-between py-1">
            <Text className="text-xs text-cafe/60">Producción</Text>
            <StatusBadge order={order} />
          </View>
          {order.state === 'ironing' ? <Row label="Etapa">{STATE_LABELS.ironing}</Row> : null}
        </Card>

        {order.measurements ? (
          <View className="mt-3">
            <Card>
              <Text className="text-xs text-cafe/60">Medidas del pedido</Text>
              <Text className="mt-1 text-sm text-cafe">{order.measurements}</Text>
            </Card>
          </View>
        ) : null}

        {order.notes ? <Text className="mt-3 text-sm text-cafe/80">{order.notes}</Text> : null}

        <View className="mt-4 flex-row items-baseline justify-between">
          <Text className="text-base font-semibold text-cafe">Avance del trabajo</Text>
          <Text className="text-xs text-cafe/60">
            {done + (review ? 1 : 0)}/{steps}
          </Text>
        </View>
        <View className="mt-1 h-2 overflow-hidden rounded-full bg-crema">
          <View className="h-2 rounded-full bg-dorado" style={{ width: `${progress}%` }} />
        </View>

        {/* Lista de pasos como en la hoja del taller: cada uno separado por una costura. */}
        <View className="mt-2">
          {order.units.map((unit) => (
            <View key={unit.id}>
              <View className="py-2.5">
                <Text className={`text-base ${unit.completed_at ? 'text-olivo' : 'text-cafe'}`}>
                  {unit.completed_at ? '✓ ' : '○ '}
                  {unit.description}
                  {unit.garment ? ` — ${unit.garment}` : ''}
                </Text>
                {unit.notes ? <Text className="ml-5 mt-0.5 text-xs text-cafe/70">{unit.notes}</Text> : null}
                {unit.worker ? <Text className="ml-5 mt-0.5 text-xs text-cafe/70">Asignado a {unit.worker}</Text> : null}
              </View>
              <Seam />
            </View>
          ))}
          <View className="py-2.5">
            <Text className={`text-base ${review ? 'text-olivo' : 'text-cafe'}`}>{review ? '✓ ' : '○ '}Revisión de calidad</Text>
          </View>
        </View>

        <Pressable
          disabled={!canPlace}
          onPress={() => setPlacing(!placing)}
          className="mt-3 flex-row items-center rounded-xl border border-dorado px-4 py-3 active:opacity-70">
          <MapPin color={colors.cafe} size={20} strokeWidth={1.75} />
          <View className="ml-3 flex-1">
            <Text className="text-xs text-cafe/60">Ubicación actual</Text>
            <Text className="mt-0.5 text-lg font-semibold text-cafe">
              {order.state === 'delivered' ? 'Salida registrada' : places.join(' · ')}
            </Text>
          </View>
          {canPlace ? (
            <Text className="text-sm font-semibold text-dorado">{placing ? 'Cerrar' : unplaced ? 'Asignar' : 'Cambiar'}</Text>
          ) : null}
        </Pressable>
        {placing ? (
          <View className="mt-2 flex-row flex-wrap gap-y-2">
            {spots.map((spot) => (
              <Chip
                key={spot.id}
                label={spot.label}
                active={order.garments.every((g) => g.delivered_at || g.location_id === spot.id)}
                onPress={() => void place(spot.id)}
              />
            ))}
            {spots.length === 0 ? <Text className="text-sm text-cafe/70">No hay ubicaciones activas. Se dan de alta en la PC.</Text> : null}
          </View>
        ) : null}
        {moving ? <Text className="mt-2 text-sm text-cafe/70">Guardando en la PC…</Text> : null}
        {moveError ? <Text className="mt-2 text-sm text-red-800">{moveError}</Text> : null}

        {money_ ? (
          <View className="mt-3">
            <Card>
              <Row label="Total">{money(order.total_minor ?? 0)}</Row>
              <Row label="Pagado">{money(order.paid_minor ?? 0)}</Row>
              <View className="my-2">
                <Seam />
              </View>
              <View className="flex-row items-baseline justify-between py-1">
                <Text className="text-sm text-cafe/70">Saldo pendiente</Text>
                <Text className={`text-2xl font-semibold ${(order.balance_minor ?? 0) > 0 ? 'text-vino' : 'text-olivo'}`}>
                  {money(order.balance_minor ?? 0)}
                </Text>
              </View>
              {can('payments.create') && order.state !== 'cancelled' && (order.balance_minor ?? 0) > 0 ? (
                <Pressable onPress={() => router.push(`/cobro/${order.id}`)} className="mt-2 items-center rounded-lg bg-cafe py-2.5">
                  <Text className="text-sm font-semibold text-marfil">Registrar cobro</Text>
                </Pressable>
              ) : null}
            </Card>
          </View>
        ) : null}

        {can('tickets.issue') && order.state !== 'cancelled' ? (
          <Pressable onPress={() => router.push(`/ticket/${order.id}`)} className="mt-3 flex-row items-center justify-center rounded-lg border border-cafe py-2.5">
            <QrCode color={colors.cafe} size={18} strokeWidth={1.75} />
            <Text className="ml-2 text-sm font-semibold text-cafe">Ticket con QR</Text>
          </Pressable>
        ) : null}

        {order.movements && order.movements.length > 0 ? (
          <View className="mt-4">
            <Text className="mb-1 text-base font-semibold text-cafe">Movimientos</Text>
            {order.movements.map((m, index) => (
              <Text key={index} className="mb-1 text-xs text-cafe/70">
                {m.garment} · {m.previous ?? 'Recepción'} → {m.destination ?? (m.event === 'deliver' ? 'Entrega' : 'Sin asignar')} · {m.actor}
              </Text>
            ))}
          </View>
        ) : null}

        {closed ? null : (
          <Text className="mt-6 text-center text-xs text-cafe/50">
            Cambiar estados y entregar llega en las siguientes fases.
          </Text>
        )}
      </ScrollView>
    </Screen>
  );
}
