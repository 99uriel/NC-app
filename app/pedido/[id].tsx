import { useLocalSearchParams, useRouter } from 'expo-router';
import Check from 'lucide-react-native/icons/check';
import MapPin from 'lucide-react-native/icons/map-pin';
import QrCode from 'lucide-react-native/icons/qr-code';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Animated, Easing, Pressable, RefreshControl, ScrollView, TextInput, View } from 'react-native';

import type { NcClient } from '../../src/api/client';
import { ApiError } from '../../src/api/errors';
import type { LocationKind, OrderDetail } from '../../src/api/types';
import { useAuth, useSync } from '../../src/auth/AuthProvider';
import { AddSpot } from '../../src/components/AddSpot';
import { Text } from '../../src/components/Text';
import { Card, ErrorBox, Loading, Rise, Screen, ScreenHeader, Seam, StatusBadge } from '../../src/components/ui';
import { localDue, money, receivedDay, STATE_LABELS } from '../../src/format';
import { useLoad } from '../../src/hooks/useLoad';
import { afterPayment, canMarkReady, canReview, deliveryBlockers, deliveryMode, isUnplaced, spotRows, unitAction, workErrorText } from '../../src/orders/work';
import { orderFromCache, readConfig, saveDetail } from '../../src/sync/cache';
import { clearPendingDelivery, pendingDeliveryFor, savePendingDelivery } from '../../src/sync/deliveries';
import { isOffline } from '../../src/sync/fallback';
import { pendingFor } from '../../src/sync/payments';
import { colors } from '../../src/theme/colors';

const SPOT_GROUPS: readonly (readonly [LocationKind, string])[] = [
  ['pending', 'Rack Recibido'],
  ['ready', 'Rack de pedidos listos'],
  ['other', 'Otros lugares'],
];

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
interface StepProps {
  title: string;
  meta?: string;
  note?: string;
  done: boolean;
  current: boolean;
  last: boolean;
  action?: { label: string; quiet?: boolean; onPress: () => void };
  disabled?: boolean;
}

function Step({ title, meta, note, done, current, last, action, disabled = false }: StepProps) {
  const dot = done ? 'bg-dorado' : current ? 'bg-cafe' : 'border-[1.5px] border-dashed border-dorado bg-marfil';
  return (
    <View className="flex-row">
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
        <View accessible accessibilityLabel={[title, done ? 'Terminado' : current ? 'En proceso' : 'Pendiente', meta, note].filter(Boolean).join('. ')}>
          <Text className={`text-[15px] ${current ? 'font-semibold' : 'font-medium'} ${done || current ? 'text-cafe' : 'text-cafe/70'}`}>{title}</Text>
          {meta ? <Text className="text-xs text-cafe/70">{meta}</Text> : null}
          {note ? (
            <View className="mt-1 self-start rounded-xl bg-papel px-2.5 py-1">
              <Text className="font-serif text-[15px] italic text-cafe">{note}</Text>
            </View>
          ) : null}
        </View>
        {action ? (
          <Pressable
            onPress={action.onPress}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={`${action.label}: ${title}`}
            className={`mt-1.5 min-h-[44px] justify-center self-start active:opacity-70 ${action.quiet ? '' : 'rounded-full border-[1.5px] border-cafe px-4'} ${disabled ? 'opacity-40' : ''}`}>
            <Text className={action.quiet ? 'text-xs text-cafe/70 underline' : 'text-sm font-semibold text-cafe'}>{action.label}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

type Part = 'place' | 'work' | 'delivery';

export default function PedidoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const orderId = Number(id);
  const router = useRouter();
  const { read, request, db, user, timezone, can, offline, syncNow, refreshQueue } = useAuth();
  const sync = useSync();
  const loadLocations = can('locations.move');
  const { data, error, loading, refreshing, reload, retry } = useLoad(
    () => read((c) => c.order(orderId), (d, ctx) => orderFromCache(d, orderId, ctx)),
    orderId,
    { refresh: sync.version, offline, reconnect: syncNow },
  );
  // Lo de este pedido que la PC todavía no confirma.
  const { data: queued, reload: reloadQueued } = useLoad(
    async () => ({
      payment: db && user ? await pendingFor(db, user.id, orderId) : null,
      delivery: db && user ? await pendingDeliveryFor(db, user.id, orderId) : null,
    }),
    orderId,
    { refresh: sync.version },
  );
  const { data: config, loading: loadingLocations, error: locationsError, retry: retryLocations } = useLoad(
    async () => (loadLocations ? read((c) => c.config(), (d) => readConfig(d)) : null),
    loadLocations ? 'config' : 'sin-permiso',
    { offline: loadLocations && offline, reconnect: syncNow },
  );
  // Lo último que contestó la PC a un cambio hecho aquí, mientras se vuelve a leer el pedido.
  const [updated, setUpdated] = useState<OrderDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  // `at`: la parte de la pantalla donde se tocó, para mostrar ahí el resultado.
  const [problem, setProblem] = useState<{ at: Part; text: string } | null>(null);
  const [excepting, setExcepting] = useState(false);
  const [reason, setReason] = useState('');
  const latest = updated?.id === orderId ? updated : null;
  const order = latest && (!data || latest.version > data.version) ? latest : data;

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
  const unplaced = isUnplaced(order);
  const canReady = canMarkReady(order, can);
  const settled = afterPayment(order, queued?.payment ?? null);
  const delivery = deliveryMode(settled, can);
  const missing = deliveryBlockers(settled).join(', ');
  const handed = queued?.delivery ?? null;
  const leaving = handed !== null && !handed.error;
  // Sin conexión no hay quien revise el saldo: solo entrega quien lo ve en el celular.
  const blind = offline && order.balance_minor === undefined;
  const holdable = delivery !== null && delivery !== 'blocked' && !blind;
  // Estos cambios van solo en línea: la PC pide la versión actual del pedido.
  const locked = busy || offline || leaving;

  // `hold`: cómo guardar el cambio en el celular si la PC no contesta. Solo la entrega lo tiene.
  async function change(at: Part, call: (c: NcClient, current: OrderDetail) => Promise<OrderDetail>, hold?: () => Promise<void>) {
    if (!order || saving.current) return;
    saving.current = true;
    setBusy(true);
    setProblem(null);
    try {
      const sentAway = db && user ? await pendingDeliveryFor(db, user.id, order.id) : null;
      if (sentAway && !sentAway.error) {
        setProblem({ at, text: 'La entrega de este pedido está por confirmar con la PC.' });
        return;
      }
      // Un cobro sin confirmar lleva la versión actual: si el pedido cambia antes, la PC lo rechazaría.
      const waiting = db && user ? await pendingFor(db, user.id, order.id) : null;
      const paying = waiting !== null && !waiting.error;
      if (paying && !hold) {
        setProblem({ at, text: 'Hay un cobro de este pedido por confirmar con la PC. Sincroniza antes de cambiarlo.' });
        return;
      }
      // Con un cobro en camino, la entrega espera su turno en la cola.
      const saved = hold && (offline || paying)
        ? null
        : await request((c) => call(c, order)).catch((e: unknown) => {
          if (hold && isOffline(e)) return null;
          throw e;
        });
      if (!saved) {
        await hold?.();
        return;
      }
      setUpdated(saved);
      // La PC ya lo guardó: si falla la copia del celular, se corrige en la siguiente sincronización.
      if (db) await saveDetail(db, saved, new Date().toISOString()).catch(() => undefined);
      if (sentAway && saved.state === 'delivered') await forgetDelivery().catch(() => undefined);
    } catch (e) {
      setProblem({ at, text: workErrorText(e) });
    } finally {
      saving.current = false;
      setBusy(false);
      // También tras un error: así se ve cómo quedó de verdad en la PC.
      reload();
      reloadQueued();
    }
  }

  async function holdDelivery(why: string) {
    if (!db || !user || !order) throw new ApiError('network', null, 'Sin conexión.');
    await savePendingDelivery(db, { userId: user.id, orderId: order.id, folio: order.folio, name: order.name, version: order.version, reason: why });
    await refreshQueue();
    void syncNow(false);
  }

  async function forgetDelivery() {
    if (!db || !user) return;
    await clearPendingDelivery(db, user.id, orderId);
    await refreshQueue();
    reloadQueued();
  }

  const discardDelivery = () =>
    Alert.alert('Descartar aviso de entrega', 'Se borra del celular. En la PC el pedido se queda como está.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Descartar', style: 'destructive', onPress: () => void forgetDelivery() },
    ]);

  // La PC mueve todas las prendas sin entregar. Con la revisión hecha, el rack lo deja listo.
  function place(spot: { id: number; kind: LocationKind }) {
    if (canReady && spot.kind === 'ready') void change('place', (c, o) => c.markReady(o.id, spot.id, o.version));
    else if (!isAt(spot.id)) void change('place', (c, o) => c.moveGarments(o.id, spot.id, o.version));
  }
  const isAt = (locationId: number) => order.garments.every((g) => g.delivered_at || g.location_id === locationId);

  const reopen = (unitId: number, title: string) =>
    Alert.alert('Reabrir servicio', `"${title}" vuelve a quedar por hacer y el pedido regresa a costura.`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Reabrir', onPress: () => void change('work', (c, o) => c.changeUnit(o.id, unitId, 'reopen', o.version)) },
    ]);

  const confirmDelivery = (why: string) => {
    const count = order.garments.length;
    const what = `${order.folio} de ${order.name}: ${count === 1 ? '1 prenda' : `${count} prendas`}.`;
    const later = offline ? ' Se guarda en el celular y se confirma con la PC al volver la conexión.' : '';
    Alert.alert('Entregar pedido', `${what}${why ? ` Falta ${missing}. Motivo: ${why}.` : ''}${later} No se puede deshacer.`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Entregar', onPress: () => void change('delivery', (c, o) => c.deliver(o.id, o.version, why), () => holdDelivery(why)) },
    ]);
  };

  const notice = (at: Part) =>
    problem?.at === at ? <Text accessibilityLiveRegion="polite" className="mt-2 text-sm text-red-800">{problem.text}</Text> : null;

  return (
    <Screen bottom>
      <ScreenHeader title={order.name} subtitle={order.phone ? `${order.folio} · ${order.phone}` : order.folio} back />
      <ScrollView
        contentContainerClassName="px-5 pb-10"
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}>
        {error ? <ErrorBox message={error} /> : null}

        {/* Lo que más se pregunta: cuándo se entrega y dónde están las prendas. */}
        <Rise>
          <View className="flex-row items-center rounded-[28px] bg-cafe p-4" style={{ boxShadow: '0px 18px 30px -18px rgba(57, 43, 36, 0.9)' }}>
            <View className="flex-1 pr-3">
              <Text className="text-[11px] font-semibold uppercase tracking-[2px] text-dorado">Entrega</Text>
              <Text className="font-serif text-[28px] leading-[32px] text-marfil">{localDue(order.due_local)}</Text>
            </View>
            <View className="max-w-[48%] rounded-[20px] bg-marfil/10 px-3 py-2.5">
              <View className="flex-row items-center">
                <MapPin color={colors.dorado} size={14} strokeWidth={2} />
                <Text className="ml-1.5 text-[11px] font-semibold uppercase text-dorado">Ubicación actual</Text>
              </View>
              <Text className="mt-0.5 text-[15px] font-semibold text-marfil">{order.state === 'delivered' ? 'Salida registrada' : places.join(' · ')}</Text>
            </View>
          </View>
        </Rise>
        {handed ? (
          <View accessibilityLiveRegion="polite" className="mt-3 rounded-xl border border-amber-700/50 bg-amber-50 p-4">
            <Text className="text-sm font-semibold text-amber-900">{leaving ? 'Entrega por confirmar con la PC' : 'La PC no aceptó la entrega'}</Text>
            <Text className="mt-1 text-xs text-amber-900">
              {leaving ? 'Quedó guardada en el celular y se confirma sola al volver la conexión.' : handed.error}
            </Text>
            {leaving ? null : (
              <Pressable onPress={discardDelivery} disabled={busy} accessibilityRole="button" className="mt-2 min-h-[44px] justify-center self-start rounded-lg border border-red-800 px-3">
                <Text className="text-sm font-semibold text-red-800">Descartar aviso</Text>
              </Pressable>
            )}
          </View>
        ) : null}
        {offline && !closed && !leaving ? (
          <Text className="mt-3 text-sm text-vino">
            {holdable
              ? 'Sin conexión con la PC: la entrega se guarda en el celular; los demás cambios esperan a que vuelva.'
              : 'Sin conexión con la PC: para cambiar el pedido hay que esperar a que vuelva.'}
          </Text>
        ) : null}

        {canPlace ? (
          <View className="mt-3">
            <Card>
              <Text className="font-serif text-xl text-cafe">{canReady ? 'Marcar listo' : unplaced ? 'Asigna la ubicación' : 'Mover de lugar'}</Text>
              {canReady ? <Text className="text-xs text-cafe/70">Al elegir un lugar del rack, el pedido queda listo para recoger.</Text> : null}
              {SPOT_GROUPS.map(([kind, title]) => {
                const group = spots.filter((spot) => spot.kind === kind);
                if (group.length === 0) return null;
                return (
                  <View key={kind} className="mt-3">
                    <Text className="mb-1.5 text-xs font-semibold text-cafe/70">{title}</Text>
                    <View className="gap-2">
                      {spotRows(group).map((row) => (
                        <View key={row[0].id} className="flex-row flex-wrap gap-2">
                          {row.map((spot) => {
                            const active = isAt(spot.id);
                            return (
                              <Pressable
                                key={spot.id}
                                onPress={() => place(spot)}
                                disabled={locked}
                                accessibilityRole="button"
                                accessibilityLabel={`${title}: ${spot.label}`}
                                accessibilityState={{ selected: active, disabled: locked }}
                                className={`min-h-[44px] min-w-[56px] items-center justify-center rounded-full border px-4 active:opacity-70 ${active ? 'border-cafe bg-cafe' : 'border-dorado/60 bg-marfil'} ${locked ? 'opacity-40' : ''}`}>
                                <Text className={`text-sm ${active ? 'font-semibold text-marfil' : 'text-cafe'}`}>{spot.short}</Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      ))}
                    </View>
                  </View>
                );
              })}
              {canReady && !unplaced ? (
                <Pressable
                  onPress={() => void change('place', (c, o) => c.markReady(o.id, null, o.version))}
                  disabled={locked}
                  accessibilityRole="button"
                  className={`mt-3 h-12 items-center justify-center rounded-full border-[1.5px] border-cafe active:opacity-70 ${locked ? 'opacity-40' : ''}`}>
                  <Text className="text-sm font-semibold text-cafe">Marcar listo donde está</Text>
                </Pressable>
              ) : null}
              {locationsError ? (
                <Pressable onPress={retryLocations} accessibilityRole="button">
                  <Text className="mt-2 text-sm text-red-800">{locationsError} Toca para reintentar.</Text>
                </Pressable>
              ) : loadingLocations ? (
                <Text className="mt-2 text-sm text-cafe/70">Cargando ubicaciones…</Text>
              ) : spots.length === 0 ? (
                <Text className="mt-2 text-sm text-cafe/70">{can('settings.manage') ? 'Todavía no hay estantes. Agrega el primero aquí abajo.' : 'Todavía no hay estantes. Pide a Administración que los agregue.'}</Text>
              ) : null}
              {can('settings.manage') ? <AddSpot disabled={locked} onDone={retryLocations} /> : null}
              {notice('place')}
            </Card>
          </View>
        ) : null}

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
          {order.units.map((unit, index) => {
            const title = `${unit.description}${unit.garment ? ` — ${unit.garment}` : ''}`;
            const action = unitAction(order, unit, can);
            return (
              <Step
                key={unit.id}
                title={title}
                meta={unit.worker ? `Asignado a ${unit.worker}` : undefined}
                note={unit.notes || undefined}
                done={Boolean(unit.completed_at)}
                current={index === current}
                last={false}
                disabled={locked}
                action={
                  action === 'complete'
                    ? { label: 'Marcar terminado', onPress: () => void change('work', (c, o) => c.changeUnit(o.id, unit.id, 'complete', o.version)) }
                    : action === 'reopen'
                      ? { label: 'Reabrir', quiet: true, onPress: () => reopen(unit.id, title) }
                      : undefined
                }
              />
            );
          })}
          <Step
            title="Revisión de calidad"
            done={review}
            current={current === order.units.length}
            last
            disabled={locked}
            action={canReview(order, can) ? { label: 'Aprobar revisión', onPress: () => void change('work', (c, o) => c.approveReview(o.id, o.version)) } : undefined}
          />
          {notice('work')}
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

        {delivery && !leaving ? (
          <View className="mt-3">
            {delivery === 'normal' ? (
              <Pressable
                onPress={() => confirmDelivery('')}
                disabled={busy || blind}
                accessibilityRole="button"
                className={`h-14 items-center justify-center rounded-full bg-dorado active:opacity-80 ${busy || blind ? 'opacity-40' : ''}`}>
                <Text className="text-base font-semibold text-cafe">Entregar pedido</Text>
              </Pressable>
            ) : order.state === 'ready' ? (
              <Text className="text-sm text-cafe">Para entregar falta {missing}.</Text>
            ) : null}
            {delivery === 'exception' ? (
              <>
                <Pressable onPress={() => setExcepting(!excepting)} accessibilityRole="button" className="min-h-[44px] justify-center self-start active:opacity-70">
                  <Text className="text-sm text-cafe/70 underline">{excepting ? 'Cancelar excepción' : 'Entregar con excepción'}</Text>
                </Pressable>
                {excepting ? (
                  <View>
                    <Text className="mb-1 text-sm text-cafe">Falta {missing}. Escribe por qué se entrega así.</Text>
                    <TextInput
                      accessibilityLabel="Motivo de la excepción"
                      className="rounded-lg border border-dorado bg-crema px-3 py-2.5 text-cafe"
                      value={reason}
                      onChangeText={setReason}
                      editable={!busy}
                      placeholder="Motivo"
                      placeholderTextColor="#392B2480"
                      maxLength={300}
                    />
                    <Pressable
                      onPress={() => confirmDelivery(reason.trim())}
                      disabled={busy || blind || !reason.trim()}
                      accessibilityRole="button"
                      className={`mt-2 h-12 items-center justify-center rounded-full border-[1.5px] border-cafe active:opacity-70 ${busy || blind || !reason.trim() ? 'opacity-40' : ''}`}>
                      <Text className="text-sm font-semibold text-cafe">Autorizar entrega</Text>
                    </Pressable>
                  </View>
                ) : null}
              </>
            ) : null}
          </View>
        ) : null}
        {notice('delivery')}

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
      </ScrollView>
    </Screen>
  );
}
