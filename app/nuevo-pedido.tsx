import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useFocusEffect, useRouter } from 'expo-router';
import type { Href } from 'expo-router';
import CalendarDays from 'lucide-react-native/icons/calendar-days';
import Clock from 'lucide-react-native/icons/clock';
import { useCallback, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { Text } from '../src/components/Text';

import { errorText, useAuth } from '../src/auth/AuthProvider';
import { Card, Chip, Screen, ScreenHeader } from '../src/components/ui';
import { addDays, dayInZone, longDay, money, pesos } from '../src/format';
import { useDebounced, useLoad } from '../src/hooks/useLoad';
import {
  buildPayload,
  canRegisterSale,
  changedPrice,
  DraftError,
  draftTotal,
  emptyDraft,
  emptyLine,
  halfAdvance,
  looksDuplicate,
  makeRequestKey,
  orderLabel,
  quickHours,
} from '../src/orders/draft';
import type { DraftField, OrderDraft } from '../src/orders/draft';
import { knownClients, normalizeName, readConfig, saveClients, searchClientsCache } from '../src/sync/cache';
import { enqueueOrder, outboxItem } from '../src/sync/outbox';
import { colors } from '../src/theme/colors';

const PAYMENT_KINDS = [
  ['complete', 'Pago completo'],
  ['advance', 'Anticipo'],
  ['pending', 'Paga al entregar'],
] as const;

const SEND_WAIT_MS = 3000;

const METHODS = [
  ['cash', 'Efectivo'],
  ['transfer', 'Transferencia'],
] as const;

// Un apartado del formulario. Si tiene el error, lleva (!) en rojo y el texto del problema.
function Section({
  title,
  field,
  problem,
  onY,
  children,
}: {
  title: string;
  field: DraftField;
  problem: { field: DraftField; message: string } | null;
  onY: (field: DraftField, y: number) => void;
  children: ReactNode;
}) {
  const error = problem?.field === field ? problem.message : undefined;
  return (
    <View onLayout={(e) => onY(field, e.nativeEvent.layout.y)}>
      <Text className="mb-1 mt-4 text-sm font-semibold text-cafe">
        {title}
        {error ? <Text className="text-red-700"> (!)</Text> : null}
      </Text>
      {children}
      {error ? <Text className="mt-1 text-sm text-red-800">{error}</Text> : null}
    </View>
  );
}

function Input({ invalid = false, ...props }: React.ComponentProps<typeof TextInput> & { invalid?: boolean }) {
  return (
    <TextInput
      className={`rounded-lg border bg-crema px-3 py-2.5 text-cafe ${invalid ? 'border-red-700' : 'border-dorado'}`}
      placeholderTextColor="#392B2480"
      autoCorrect={false}
      {...props}
    />
  );
}

function SmallButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} className="self-start rounded-lg border border-cafe px-3 py-1.5">
      <Text className="text-sm font-semibold text-cafe">{label}</Text>
    </Pressable>
  );
}

export default function NuevoPedidoScreen() {
  const router = useRouter();
  const { user, day, timezone, db, can, read, refreshQueue, syncNow, offline } = useAuth();
  const today = day ?? dayInZone(new Date(), timezone);
  const [draft, setDraft] = useState<OrderDraft>(() => emptyDraft(today));
  const [requestKey] = useState(() => makeRequestKey());
  const [problem, setProblem] = useState<{ field: DraftField; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const focused = useRef(false);
  const savedRoute = useRef<Href | null>(null);
  const scroll = useRef<ScrollView>(null);
  const spots = useRef<Partial<Record<DraftField, number>>>({});

  useFocusEffect(useCallback(() => {
    focused.current = true;
    const route = savedRoute.current;
    if (route) {
      savedRoute.current = null;
      router.replace(route);
    }
    return () => {
      focused.current = false;
    };
  }, [router]));

  // Al corregir algo se quita el aviso.
  const set = (patch: Partial<OrderDraft>) => {
    if (saving.current) return;
    setProblem(null);
    setDraft((d) => ({ ...d, ...patch }));
  };

  const allowed = canRegisterSale(can);
  // Servicios: de la PC o, sin conexión, de la última copia.
  const { data: config } = useLoad(
    async () => (allowed ? read((c) => c.config(), (d) => readConfig(d)) : null),
    allowed ? 'config' : 'sin-permiso',
    { offline, reconnect: syncNow },
  );
  const { data: known } = useLoad(async () => (allowed && db ? knownClients(db) : []), allowed ? 'known' : 'sin-permiso');
  const catalog = useMemo(
    () => (config?.catalog ?? []).filter((entry) => entry.active).map((entry) => ({ entry, name: normalizeName(entry.name) })),
    [config?.catalog],
  );

  const { clientId, clientName, clientPhone } = draft;
  const query = clientId === null ? clientName.trim() : '';
  const term = useDebounced(query, 350);
  const { data: results } = useLoad(async () => {
    if (!allowed || term.length < 2) return null;
    const result = await read(
      async (c) => ({ hits: await c.searchClients(term), fromCache: false }),
      async (d) => ({ hits: await searchClientsCache(d, term), fromCache: true }),
    );
    if (!result.fromCache && db && result.hits.length) {
      void saveClients(db, result.hits, new Date().toISOString()).catch(() => undefined);
    }
    return { term, hits: result.hits };
  }, allowed ? term : 'sin-permiso', { offline });
  const hits = results?.term === query ? results.hits : null;
  const duplicate = useMemo(() => {
    if (!query && !clientPhone) return false;
    const searched = hits?.map(({ name, phone }) => ({ name_normalized: normalizeName(name), phone })) ?? [];
    return looksDuplicate({ clientId, clientName, clientPhone }, [...(known ?? []), ...searched], normalizeName);
  }, [clientId, clientName, clientPhone, hits, known, query]);

  if (!allowed) {
    return (
      <Screen>
        <ScreenHeader title="Nuevo pedido" back />
        <View className="px-5">
          <Card>
            <Text className="text-base text-cafe/70">Tu usuario no tiene permiso para registrar pedidos.</Text>
          </Card>
        </View>
      </Screen>
    );
  }

  const total = draftTotal(draft);
  const hours = quickHours(draft.dueDay);
  const otherHour = draft.dueTime !== '' && !hours.includes(draft.dueTime);

  // Cada apartado avisa dónde quedó, para poder llevar la pantalla hasta él; y recibe el error.
  const remember = (field: DraftField, y: number) => {
    spots.current[field] = y;
  };

  const setLine = (index: number, patch: Partial<OrderDraft['lines'][number]>) =>
    set({ lines: draft.lines.map((line, i) => (i === index ? { ...line, ...patch } : line)) });

  // Servicio predictivo: con 2 letras o más sugiere los del catálogo que las contienen.
  const suggestions = (text: string) => {
    const needle = normalizeName(text);
    if (needle.length < 2 || catalog.some(({ entry }) => entry.name === text)) return [];
    return catalog.filter(({ name }) => name.includes(needle)).slice(0, 6).map(({ entry }) => entry);
  };

  // Calendario y reloj del teléfono. Se leen con la hora local del celular.
  const pick = (mode: 'date' | 'time') =>
    DateTimePickerAndroid.open({
      value: new Date(`${draft.dueDay}T${draft.dueTime || '12:00'}:00`),
      mode,
      is24Hour: true,
      minimumDate: mode === 'date' ? new Date() : undefined,
      onChange: (event, date) => {
        if (event.type !== 'set' || !date) return;
        const two = (n: number) => String(n).padStart(2, '0');
        if (mode === 'date') set({ dueDay: `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}` });
        else set({ dueTime: `${two(date.getHours())}:${two(date.getMinutes())}` });
      },
    });

  // Lleva la pantalla al apartado con el problema.
  const fail = (field: DraftField, message: string) => {
    setProblem({ field, message });
    scroll.current?.scrollTo({ y: Math.max(0, (spots.current[field] ?? 0) - 12), animated: true });
  };

  async function save() {
    if (!db || !user || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    try {
      if (duplicate && !draft.confirmNew) {
        throw new DraftError('Esta clienta parece registrada. Elígela de la lista o marca "Es otra clienta".', 'client');
      }
      const payload = buildPayload(draft, { catalog: config?.catalog ?? [], now: new Date(), timezone, requestKey });
      await enqueueOrder(db, user.id, payload, orderLabel(payload), new Date().toISOString());
    } catch (e) {
      if (e instanceof DraftError && e.field) fail(e.field, e.message);
      else setError(e instanceof DraftError ? e.message : errorText(e));
      saving.current = false;
      setBusy(false);
      return;
    }

    // El pedido ya está guardado. Si la PC lo rechaza, se muestra en Pendientes.
    void refreshQueue().catch(() => undefined);
    const openSaved = (route: Href) => {
      if (focused.current) router.replace(route);
      else savedRoute.current = route;
    };
    // Sin la PC no hay ticket con QR, pero la clienta se lleva un comprobante provisional.
    const provisional: Href = `/ticket/provisional?key=${requestKey}`;
    if (offline || !can('tickets.issue')) {
      void syncNow(false).catch(() => undefined);
      openSaved(can('tickets.issue') ? provisional : '/pendientes');
      return;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      syncNow(false),
      new Promise<void>((resolve) => (timer = setTimeout(resolve, SEND_WAIT_MS))),
    ]).catch(() => undefined);
    clearTimeout(timer);
    const saved = await outboxItem(db, user.id, requestKey).catch(() => null);
    if (saved?.status === 'sent' && saved.order_id) openSaved(`/ticket/${saved.order_id}`);
    else openSaved(saved?.status === 'pending' ? provisional : '/pendientes');
  }

  return (
    <Screen bottom>
      <ScreenHeader title="Nuevo pedido" subtitle="Se guarda en el celular y se envía a la PC al sincronizar." back />
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scroll} contentContainerClassName="px-5 pb-16" keyboardShouldPersistTaps="handled">
          <Section title="Clienta" field="client" problem={problem} onY={remember}>
            {draft.clientId !== null ? (
              <Card>
                <Text className="text-base font-semibold text-cafe">{draft.clientName}</Text>
                <Text className="text-sm text-cafe/70">{draft.clientPhone}</Text>
                <View className="mt-2">
                  <SmallButton label="Cambiar clienta" onPress={() => set({ clientId: null, clientName: '', clientPhone: '' })} />
                </View>
              </Card>
            ) : (
              <>
                <Input
                  accessibilityLabel="Nombre de la clienta"
                  invalid={problem?.field === 'client'}
                  value={draft.clientName}
                  onChangeText={(clientName) => set({ clientName, confirmNew: false })}
                  placeholder="Buscar o escribir nombre"
                  maxLength={120}
                />
                {(hits ?? []).map((hit) => (
                  <Pressable
                    key={hit.id}
                    onPress={() => set({ clientId: hit.id, clientName: hit.name, clientPhone: hit.phone, confirmNew: false })}
                    className="mt-2 rounded-lg border border-dorado/60 bg-crema px-3 py-2">
                    <Text className="text-sm text-cafe">
                      {hit.name} · {hit.phone}
                    </Text>
                  </Pressable>
                ))}
                {duplicate ? (
                  <View className="mt-2 rounded-lg border border-amber-700/50 bg-amber-50 p-3">
                    <Text className="text-sm text-amber-900">
                      Parece que esta clienta ya está registrada (mismo nombre o celular). Elígela de la lista o, si es otra
                      persona, márcalo.
                    </Text>
                    <View className="mt-2 flex-row">
                      <Chip label="Es otra clienta" active={draft.confirmNew} onPress={() => set({ confirmNew: !draft.confirmNew })} />
                    </View>
                  </View>
                ) : null}
              </>
            )}
          </Section>

          {draft.clientId === null ? (
            <Section title="Celular" field="phone" problem={problem} onY={remember}>
              {/* Solo México: la PC guarda 10 dígitos. */}
              <View className="flex-row gap-2">
                <View className="justify-center rounded-lg border border-dorado bg-crema px-3">
                  <Text className="text-cafe">+52 México</Text>
                </View>
                <View className="flex-1">
                  <Input
                    accessibilityLabel="Celular de la clienta"
                    invalid={problem?.field === 'phone'}
                    value={draft.clientPhone}
                    onChangeText={(value) => set({ clientPhone: value.replace(/\D/g, '').slice(0, 10), confirmNew: false })}
                    placeholder="10 dígitos"
                    keyboardType="number-pad"
                    maxLength={10}
                  />
                </View>
              </View>
              <Text className="mt-1 text-right text-xs text-cafe/60">{draft.clientPhone.length}/10</Text>
            </Section>
          ) : null}

          <Section title="Servicios" field="services" problem={problem} onY={remember}>
            <Text className="mb-2 text-xs text-cafe/70">Los detalles del servicio pueden aparecer en tickets emitidos desde la PC. Usa Notas del taller para las medidas.</Text>
            {draft.lines.map((line, index) => (
              <View key={index} className="mb-2 rounded-lg border border-dorado/60 p-2">
                <Input
                  accessibilityLabel={`Servicio ${index + 1}`}
                  value={line.description}
                  onChangeText={(description) => setLine(index, { description })}
                  placeholder="Escribe el servicio: basti…"
                  maxLength={160}
                />
                {suggestions(line.description).map((entry) => (
                  <Pressable
                    key={entry.id}
                    onPress={() => setLine(index, {
                      description: entry.name,
                      price: line.price || (entry.unit_minor == null ? '' : pesos(entry.unit_minor)),
                    })}
                    className="mt-1 rounded-lg bg-crema px-3 py-2 active:opacity-70">
                    <Text className="text-sm text-cafe">{entry.name}</Text>
                  </Pressable>
                ))}
                <View className="mt-2 flex-row gap-2">
                  <View className="w-20">
                    <Input
                      accessibilityLabel={`Cantidad ${index + 1}`}
                      value={line.quantity}
                      onChangeText={(quantity) => setLine(index, { quantity })}
                      keyboardType="number-pad"
                      maxLength={3}
                    />
                  </View>
                  <View className="flex-1">
                    <Input
                      accessibilityLabel={`Precio ${index + 1}`}
                      value={line.price}
                      onChangeText={(price) => setLine(index, { price })}
                      placeholder="Precio en pesos"
                      keyboardType="decimal-pad"
                      maxLength={12}
                    />
                  </View>
                </View>
                {changedPrice(line, config?.catalog ?? []) !== null ? (
                  <View className="mt-2">
                    <Input
                      accessibilityLabel={`Motivo del precio ${index + 1}`}
                      value={line.reason ?? ''}
                      onChangeText={(reason) => setLine(index, { reason })}
                      placeholder="Motivo del cambio de precio"
                      maxLength={300}
                    />
                  </View>
                ) : null}
                <View className="mt-2">
                  <Input
                    accessibilityLabel={`Detalle del servicio ${index + 1}`}
                    value={line.notes}
                    onChangeText={(notes) => setLine(index, { notes })}
                    placeholder="Detalle del servicio (opcional)"
                    multiline
                    maxLength={500}
                  />
                </View>
                {draft.lines.length > 1 ? (
                  <Pressable onPress={() => set({ lines: draft.lines.filter((_, i) => i !== index) })} className="mt-1 self-end">
                    <Text className="text-sm text-red-800">Quitar</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
            <SmallButton label="Agregar servicio" onPress={() => set({ lines: [...draft.lines, emptyLine()] })} />
            <Text className="mt-2 text-right text-lg font-semibold text-cafe">Total: {money(total)}</Text>
          </Section>

          <Section title="Pago" field="payment" problem={problem} onY={remember}>
            <View className="flex-row flex-wrap gap-y-2">
              {PAYMENT_KINDS.map(([key, label]) => (
                <Chip key={key} label={label} active={draft.kind === key} onPress={() => set({ kind: key })} />
              ))}
            </View>
            {draft.kind !== 'pending' ? (
              <View className="mt-2 flex-row">
                {METHODS.map(([key, label]) => (
                  <Chip key={key} label={label} active={draft.method === key} onPress={() => set({ method: key })} />
                ))}
              </View>
            ) : null}
            {draft.kind === 'advance' ? (
              <View className="mt-2 flex-row items-center gap-2">
                <View className="flex-1">
                  <Input
                    accessibilityLabel="Anticipo"
                    invalid={problem?.field === 'payment'}
                    value={draft.advance}
                    onChangeText={(advance) => set({ advance })}
                    placeholder="Anticipo en pesos"
                    keyboardType="decimal-pad"
                    maxLength={12}
                  />
                </View>
                <SmallButton label="50 %" onPress={() => set({ advance: halfAdvance(draft) })} />
              </View>
            ) : null}
          </Section>

          <Section title="Entrega" field="due" problem={problem} onY={remember}>
            <Text className="mb-1 text-xs text-cafe/70">Día</Text>
            <View className="mb-2 flex-row">
              {(
                [
                  [0, 'Hoy'],
                  [1, 'Mañana'],
                  [2, 'Pasado mañana'],
                ] as const
              ).map(([offset, label]) => (
                <Chip key={offset} label={label} active={draft.dueDay === addDays(today, offset)} onPress={() => set({ dueDay: addDays(today, offset) })} />
              ))}
            </View>
            <Pressable
              onPress={() => pick('date')}
              accessibilityLabel="Día de entrega"
              className="flex-row items-center gap-2 rounded-lg border border-dorado bg-crema px-3 py-2.5">
              <CalendarDays color={colors.cafe} size={18} strokeWidth={1.75} />
              <Text className="flex-1 text-cafe">{longDay(draft.dueDay)}</Text>
              <Text className="text-xs text-cafe/60">Calendario</Text>
            </Pressable>

            <Text className="mb-1 mt-3 text-xs text-cafe/70">Hora</Text>
            <View className="flex-row flex-wrap gap-y-2">
              {hours.map((hour) => (
                <Chip key={hour} label={hour} active={draft.dueTime === hour} onPress={() => set({ dueTime: hour })} />
              ))}
              <Pressable
                onPress={() => pick('time')}
                accessibilityLabel="Hora de entrega"
                accessibilityState={{ selected: otherHour }}
                className={`flex-row items-center gap-1 rounded-full border px-3 py-1.5 ${otherHour ? 'border-cafe bg-cafe' : 'border-dorado bg-crema'}`}>
                <Clock color={otherHour ? colors.marfil : colors.cafe} size={14} strokeWidth={2} />
                <Text className={`text-sm ${otherHour ? 'font-semibold text-marfil' : 'text-cafe'}`}>{otherHour ? draft.dueTime : 'Otra hora'}</Text>
              </Pressable>
            </View>
            <Text className="mt-2 text-xs text-cafe/60">Horario: lun–vie 9:00–19:00, sáb 9:00–15:00, domingo cerrado.</Text>
          </Section>

          <Section title="Número de prendas" field="garments" problem={problem} onY={remember}>
            <View className="w-24">
              <Input
                accessibilityLabel="Número de prendas"
                invalid={problem?.field === 'garments'}
                value={draft.garmentCount}
                onChangeText={(garmentCount) => set({ garmentCount })}
                keyboardType="number-pad"
                maxLength={3}
              />
            </View>
          </Section>

          <Section title="Notas del taller" field="notes" problem={problem} onY={remember}>
            <Input accessibilityLabel="Notas" value={draft.notes} onChangeText={(notes) => set({ notes })} multiline maxLength={1000} />
          </Section>

          {error ? <Text className="mt-4 text-sm text-red-800">{error}</Text> : null}
          <Pressable
            onPress={() => void save()}
            disabled={busy}
            className={`mt-5 items-center rounded-lg py-3 ${busy ? 'bg-cafe/40' : 'bg-cafe'}`}>
            <Text className="text-base font-semibold text-marfil">{busy ? 'Enviando a la PC…' : 'Guardar pedido'}</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
