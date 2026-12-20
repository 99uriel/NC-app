import { useLocalSearchParams, useRouter } from 'expo-router';
import Check from 'lucide-react-native/icons/check';
import MapPin from 'lucide-react-native/icons/map-pin';
import QrCode from 'lucide-react-native/icons/qr-code';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { errorText, useAuth } from '../../src/auth/AuthProvider';
import { Text } from '../../src/components/Text';
import { Card, Chip, ErrorBox, Loading, Rise, Screen, ScreenHeader, Seam, StatusBadge } from '../../src/components/ui';
import { localDue, money, receivedDay, STATE_LABELS } from '../../src/format';
import { useLoad } from '../../src/hooks/useLoad';
import { orderFromCache, readConfig, saveDetail } from '../../src/sync/cache';
import { colors } from '../../src/theme/colors';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View className="flex-row items-baseline justify-between py-1">
      <Text className="text-xs text-cafe/70">{label}</Text>
      <Text className="ml-4 flex-1 text-right text-sm text-cafe">{children}</Text>
    </View>
  );
}

// Late suave alrededor del paso que se está haciendo (quieto si el celular pide menos movimiento).
function Pulse() {
  const [ring] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let active = true;
    let loop: Animated.CompositeAnimation | null = null;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!active || reduce) return;
      loop = Animated.loop(Animated.timing(ring, { toValue: 1, duration: 1800, easing: Easing.out(Easing.quad), useNativeDriver: true }));
      loop.start();
    });
    return () => {
      active = false;
      loop?.stop();
    };
  }, [ring]);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        width: 24,
        height: 24,
        borderRadius: 12,
        backgroundColor: colors.dorado,
        opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }),
        transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.9] }) }],
      }}
    />
  );
}

// Un paso del trabajo como puntada: hilo continuo en lo terminado, hilván en lo que falta.
function Step({ title, meta, note, done, current, last }: { title: string; meta?: string; note?: string; done: boolean; current: boolean; last: boolean }) {
  const dot = done ? 'bg-dorado' : current ? 'bg-cafe' : 'border-[1.5px] border-dashed border-dorado bg-marfil';
  return (
    <View className="flex-row" accessible accessibilityLabel={`${title}. ${done ? 'Terminado' : current ? 'En proceso' : 'Pendiente'}`}>
      <View className="w-6 items-center">
        <View className="h-6 w-6 items-center justify-center">
          {current ? <Pulse /> : null}
          <View className={`h-6 w-6 items-center justify-center rounded-full ${dot}`}>
            {done ? <Check color={colors.cafe} size={14} strokeWidth={2.5} /> : null}
          </View>
        </View>
        {last ? null : done ? (
          <View className="my-1 w-0.5 flex-1 rounded-full bg-dorado" />
        ) : (
          // Android solo puntea bordes completos: línea de ancho 0 con borde en los cuatro lados.
          <View style={{ flex: 1, width: 0, marginVertical: 4, borderWidth: 1, borderStyle: 'dashed', borderColor: '#DCCDB4', borderRadius: 1 }} />
        )}
      </View>
      <View className="ml-3.5 flex-1 pb-4">
        <Text className={`text-[15px] ${current ? 'font-semibold' : 'font-medium'} ${done || current ? 'text-cafe' : 'text-cafe/70'}`}>{title}</Text>
        {meta ? <Text className="text-xs text-cafe/70">{meta}</Text> : null}
        {note ? (
          <View className="mt-1 self-start rounded-xl bg-papel px-2.5 py-1">
            <Text className="font-serif text-[15px] italic text-cafe">{note}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

export default function PedidoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const orderId = Number(id);
  const router = useRouter();
  const { read, request, db, timezone, can, offline, syncNow } = useAuth();
  const [placing, setPlacing] = useState(false);
  const loadLocations = placing && can('locations.move');
  const { data: order, error, loading, refreshing, reload, retry } = useLoad(
    () => read((c) => c.order(orderId), (d, ctx) => orderFromCache(d, orderId, ctx)),
    orderId,
    { offline, reconnect: syncNow },
  );
  const { data: config, loading: loadingLocations, error: locationsError, retry: retryLocations } = useLoad(
    async () => (loadLocations ? read((c) => c.config(), (d) => readConfig(d)) : null),
    loadLocations ? 'config' : 'cerrado',
    { offline: loadLocations && offline, reconnect: syncNow },
  );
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
  // El paso en proceso: el primero sin terminar; con todo cosido, la revisión.
  const pending = order.units.findIndex((unit) => !unit.completed_at);
  const current = closed || review ? -1 : pending === -1 ? order.units.length : pending;
  const places = [...new Set(order.garments.map((g) => g.location || g.code || 'Sin asignar'))];
  const money_ = order.total_minor !== undefined;
  const canPlace = can('locations.move') && !closed;
  const canPay = can('payments.create') && order.state !== 'cancelled' && (order.balance_minor ?? 0) > 0;
  const canTicket = can('tickets.issue') && order.state !== 'cancelled';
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
      <ScreenHeader title={order.name} subtitle={order.phone ? `${order.folio} · ${order.phone}` : order.folio} back />
      <ScrollView
        contentContainerClassName="px-5 pb-10"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}>
        {error ? <ErrorBox message={error} /> : null}

        {/* Lo que más se pregunta: cuándo se entrega y dónde están las prendas. */}
        <Rise>
          <View className="flex-row items-center rounded-[28px] bg-cafe p-4" style={{ boxShadow: '0px 18px 30px -18px rgba(57, 43, 36, 0.9)' }}>
            <View className="flex-1 pr-3">
              <Text className="text-[11px] font-semibold uppercase tracking-[2px] text-dorado">Entrega</Text>
              <Text className="font-serif text-[28px] leading-[32px] text-marfil">{localDue(order.due_local)}</Text>
            </View>
            <Pressable
              disabled={!canPlace}
              onPress={() => setPlacing(!placing)}
              className="max-w-[48%] rounded-[20px] bg-marfil/10 px-3 py-2.5 active:opacity-70">
              <View className="flex-row items-center">
                <MapPin color={colors.dorado} size={14} strokeWidth={2} />
                <Text className="ml-1.5 text-[11px] font-semibold uppercase text-dorado">Ubicación actual</Text>
              </View>
              <Text className="mt-0.5 text-[15px] font-semibold text-marfil">{order.state === 'delivered' ? 'Salida registrada' : places.join(' · ')}</Text>
              {canPlace ? <Text className="text-xs text-marfil/75">{placing ? 'Cerrar' : unplaced ? 'Asignar' : 'Cambiar'}</Text> : null}
            </Pressable>
          </View>
        </Rise>
        {placing && canPlace ? (
          <View className="mt-3 flex-row flex-wrap gap-y-2">
            {spots.map((spot) => (
              <Chip
                key={spot.id}
                label={spot.label}
                active={order.garments.every((g) => g.delivered_at || g.location_id === spot.id)}
                onPress={() => void place(spot.id)}
              />
            ))}
            {loadingLocations ? <Text className="text-sm text-cafe/70">Cargando ubicaciones…</Text> : null}
            {locationsError ? (
              <Pressable onPress={retryLocations} accessibilityRole="button">
                <Text className="text-sm text-red-800">{locationsError} Toca para reintentar.</Text>
              </Pressable>
            ) : !loadingLocations && spots.length === 0 ? (
              <Text className="text-sm text-cafe/70">No hay ubicaciones activas. Se dan de alta en la PC.</Text>
            ) : null}
          </View>
        ) : null}
        {moving ? <Text className="mt-2 text-sm text-cafe/70">Guardando en la PC…</Text> : null}
        {moveError ? <Text className="mt-2 text-sm text-red-800">{moveError}</Text> : null}

        <View className="mt-3">
          <Card>
            <Row label="Recepción">{receivedDay(order.created_at, timezone)}</Row>
            <Row label="Prendas">
              {order.garments.length} · {order.garments.map((g) => g.label).join(', ')}
            </Row>
            <View className="flex-row items-baseline justify-between py-1">
              <Text className="text-xs text-cafe/70">Producción</Text>
              <StatusBadge order={order} />
            </View>
            {order.state === 'ironing' ? <Row label="Etapa">{STATE_LABELS.ironing}</Row> : null}
          </Card>
        </View>

        {order.measurements ? (
          <View className="mt-3">
            <Card>
              <Text className="text-xs text-cafe/70">Medidas del pedido</Text>
              <Text className="mt-1 font-serif text-base italic text-cafe">{order.measurements}</Text>
            </Card>
          </View>
        ) : null}

        {order.notes ? <Text className="mt-3 text-sm text-cafe/80">{order.notes}</Text> : null}

        <Rise delay={120}>
          <View className="mb-3 mt-6 flex-row items-baseline justify-between">
            <Text className="font-serif text-2xl text-cafe">Avance del trabajo</Text>
            <Text className="text-xs text-cafe/70">
              {done + (review ? 1 : 0)}/{steps}
            </Text>
          </View>
          {order.units.map((unit, index) => (
            <Step
              key={unit.id}
              title={`${unit.description}${unit.garment ? ` — ${unit.garment}` : ''}`}
              meta={unit.worker ? `Asignado a ${unit.worker}` : undefined}
              note={unit.notes || undefined}
              done={Boolean(unit.completed_at)}
              current={index === current}
              last={false}
            />
          ))}
          <Step title="Revisión de calidad" done={review} current={current === order.units.length} last />
        </Rise>

        {money_ ? (
          <View className="mt-2">
            <Card>
              <Row label="Total">{money(order.total_minor ?? 0)}</Row>
              <Row label="Pagado">{money(order.paid_minor ?? 0)}</Row>
              <View className="my-2">
                <Seam />
              </View>
              <View className="flex-row items-baseline justify-between py-1">
                <Text className="text-sm text-cafe/70">Saldo pendiente</Text>
                <Text className={`font-serif text-[34px] leading-[38px] ${(order.balance_minor ?? 0) > 0 ? 'text-vino' : 'text-olivo'}`}>
                  {money(order.balance_minor ?? 0)}
                </Text>
              </View>
            </Card>
          </View>
        ) : null}

        {canPay || canTicket ? (
          <View className="mt-3 flex-row gap-2.5">
            {canPay ? (
              <Pressable onPress={() => router.push(`/cobro/${order.id}`)} className="h-12 flex-1 items-center justify-center rounded-full bg-cafe active:opacity-80">
                <Text className="text-sm font-semibold text-marfil">Registrar cobro</Text>
              </Pressable>
            ) : null}
            {canTicket ? (
              <Pressable
                onPress={() => router.push(`/ticket/${order.id}`)}
                className="h-12 flex-1 flex-row items-center justify-center rounded-full border-[1.5px] border-cafe active:opacity-70">
                <QrCode color={colors.cafe} size={18} strokeWidth={1.75} />
                <Text className="ml-2 text-sm font-semibold text-cafe">Ticket con QR</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {order.movements && order.movements.length > 0 ? (
          <View className="mt-5">
            <Text className="mb-1 font-serif text-xl text-cafe">Movimientos</Text>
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
