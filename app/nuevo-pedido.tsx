import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { errorText, useAuth } from '../src/auth/AuthProvider';
import { Card, Chip, Screen, ScreenHeader } from '../src/components/ui';
import { addDays, dayInZone, longDay, money } from '../src/format';
import { useDebounced, useLoad } from '../src/hooks/useLoad';
import {
  buildPayload,
  canRegisterSale,
  DraftError,
  draftTotal,
  emptyDraft,
  halfAdvance,
  looksDuplicate,
  makeRequestKey,
  orderLabel,
} from '../src/orders/draft';
import type { OrderDraft } from '../src/orders/draft';
import { knownClients, normalizeName, readConfig, saveClients, searchClientsCache } from '../src/sync/cache';
import { enqueueOrder } from '../src/sync/outbox';

const PAYMENT_KINDS = [
  ['complete', 'Pago completo'],
  ['advance', 'Anticipo'],
  ['pending', 'Paga al entregar'],
] as const;

const METHODS = [
  ['cash', 'Efectivo'],
  ['transfer', 'Transferencia'],
] as const;

function Label({ children }: { children: ReactNode }) {
  return <Text className="mb-1 mt-4 text-sm font-semibold text-cafe">{children}</Text>;
}

function Input(props: React.ComponentProps<typeof TextInput>) {
  return (
    <TextInput
      className="rounded-lg border border-dorado bg-crema px-3 py-2.5 text-cafe"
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
  const { user, day, timezone, db, can, read, refreshQueue, syncNow } = useAuth();
  const today = day ?? dayInZone(new Date(), timezone);
  const [draft, setDraft] = useState<OrderDraft>(() => emptyDraft(today));
  const [requestKey] = useState(() => makeRequestKey());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<OrderDraft>) => setDraft((d) => ({ ...d, ...patch }));

  // Ubicaciones y servicios: de la PC o, sin conexión, de la última copia.
  const { data: config } = useLoad(() => read((c) => c.config(), (d) => readConfig(d)), 'config');
  const { data: known } = useLoad(async () => (db ? knownClients(db) : []), 'known');

  const term = useDebounced(draft.clientId === null ? draft.clientName.trim() : '', 350);
  const { data: hits } = useLoad(async () => {
    if (term.length < 2) return [];
    return read(
      async (c) => {
        const found = await c.searchClients(term);
        if (db) await saveClients(db, found, new Date().toISOString());
        return found;
      },
      (d) => searchClientsCache(d, term),
    );
  }, term);

  if (!canRegisterSale(can)) {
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

  const duplicate = looksDuplicate(
    draft,
    [...(known ?? []), ...(hits ?? []).map((h) => ({ name_normalized: normalizeName(h.name), phone: h.phone }))],
    normalizeName,
  );
  const total = draftTotal(draft);
  const catalog = (config?.catalog ?? []).filter((entry) => entry.active);
  const locations = (config?.locations ?? []).filter((entry) => entry.active);

  const setLine = (index: number, patch: Partial<OrderDraft['lines'][number]>) =>
    setDraft((d) => ({ ...d, lines: d.lines.map((line, i) => (i === index ? { ...line, ...patch } : line)) }));

  const addService = (description: string) =>
    setDraft((d) => {
      const line = { description, quantity: '1', price: '' };
      // El primer renglón vacío se reutiliza.
      if (d.lines.length === 1 && !d.lines[0].description.trim() && !d.lines[0].price.trim()) return { ...d, lines: [line] };
      return { ...d, lines: [...d.lines, line] };
    });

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

  async function save() {
    if (!db || !user) return;
    setBusy(true);
    setError(null);
    try {
      if (duplicate && !draft.confirmNew) {
        throw new DraftError('Esta clienta parece registrada. Elígela de la lista o marca "Es otra clienta".');
      }
      const payload = buildPayload(draft, { catalog: config?.catalog ?? [], now: new Date(), timezone, requestKey });
      await enqueueOrder(db, user.id, payload, orderLabel(payload), new Date().toISOString());
      await refreshQueue();
      void syncNow(false);
      router.replace('/pendientes');
    } catch (e) {
      setError(e instanceof DraftError ? e.message : errorText(e));
      setBusy(false);
    }
  }

  return (
    <Screen bottom>
      <ScreenHeader title="Nuevo pedido" subtitle="Se guarda en el celular y se envía a la PC al sincronizar." back />
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerClassName="px-5 pb-16" keyboardShouldPersistTaps="handled">
          <Label>Clienta</Label>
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
              <View className="mt-2">
                <Input
                  accessibilityLabel="Celular de la clienta"
                  value={draft.clientPhone}
                  onChangeText={(clientPhone) => set({ clientPhone, confirmNew: false })}
                  placeholder="Celular (10 dígitos)"
                  keyboardType="phone-pad"
                  maxLength={20}
                />
              </View>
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
              <Label>Medidas</Label>
              <Input
                accessibilityLabel="Medidas"
                value={draft.measurements}
                onChangeText={(measurements) => set({ measurements })}
                placeholder="Cintura, cadera, largo…"
                multiline
                maxLength={1200}
              />
            </>
          )}

          <Label>Servicios</Label>
          {catalog.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-2" keyboardShouldPersistTaps="handled">
              {catalog.map((entry) => (
                <Chip key={entry.id} label={`+ ${entry.name}`} active={false} onPress={() => addService(entry.name)} />
              ))}
            </ScrollView>
          ) : null}
          {draft.lines.map((line, index) => (
            <View key={index} className="mb-2 rounded-lg border border-dorado/60 p-2">
              <Input
                accessibilityLabel={`Servicio ${index + 1}`}
                value={line.description}
                onChangeText={(description) => setLine(index, { description })}
                placeholder="Descripción del servicio"
                maxLength={160}
              />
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
              {draft.lines.length > 1 ? (
                <Pressable onPress={() => setDraft((d) => ({ ...d, lines: d.lines.filter((_, i) => i !== index) }))} className="mt-1 self-end">
                  <Text className="text-sm text-red-800">Quitar</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
          <SmallButton label="Agregar servicio" onPress={() => addService('')} />
          <Text className="mt-2 text-right text-lg font-semibold text-cafe">Total: {money(total)}</Text>

          <Label>Pago</Label>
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

          <Label>Entrega</Label>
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
          <View className="flex-row gap-2">
            <Pressable
              onPress={() => pick('date')}
              accessibilityLabel="Día de entrega"
              className="flex-1 rounded-lg border border-dorado bg-crema px-3 py-2.5">
              <Text className="text-cafe">{longDay(draft.dueDay)}</Text>
            </Pressable>
            <Pressable
              onPress={() => pick('time')}
              accessibilityLabel="Hora de entrega"
              className="w-28 rounded-lg border border-dorado bg-crema px-3 py-2.5">
              <Text className={draft.dueTime ? 'text-cafe' : 'text-cafe/50'}>{draft.dueTime || 'Elegir hora'}</Text>
            </Pressable>
          </View>
          <Text className="mt-1 text-xs text-cafe/60">Horario: lun–vie 9:00–19:00, sáb 9:00–15:00, domingo cerrado.</Text>
          <Label>Motivo de horario especial (solo fuera de horario)</Label>
          <Input
            accessibilityLabel="Motivo de horario especial"
            value={draft.scheduleReason}
            onChangeText={(scheduleReason) => set({ scheduleReason })}
            maxLength={300}
          />

          <Label>Ubicación de las prendas</Label>
          <View className="flex-row flex-wrap gap-y-2">
            <Chip label="Sin asignar" active={draft.locationId === null} onPress={() => set({ locationId: null })} />
            {locations.map((place) => (
              <Chip key={place.id} label={place.label} active={draft.locationId === place.id} onPress={() => set({ locationId: place.id })} />
            ))}
          </View>

          <Label>Número de prendas</Label>
          <View className="w-24">
            <Input
              accessibilityLabel="Número de prendas"
              value={draft.garmentCount}
              onChangeText={(garmentCount) => set({ garmentCount })}
              keyboardType="number-pad"
              maxLength={3}
            />
          </View>
          <Label>Prendas (una por renglón, opcional)</Label>
          <Input
            accessibilityLabel="Prendas"
            value={draft.garments}
            onChangeText={(garments) => set({ garments })}
            placeholder="Vestido azul"
            multiline
          />

          <Label>Notas</Label>
          <Input accessibilityLabel="Notas" value={draft.notes} onChangeText={(notes) => set({ notes })} multiline maxLength={1000} />

          {error ? <Text className="mt-4 text-sm text-red-800">{error}</Text> : null}
          <Pressable
            onPress={() => void save()}
            disabled={busy}
            className={`mt-5 items-center rounded-lg py-3 ${busy ? 'bg-cafe/40' : 'bg-cafe'}`}>
            <Text className="text-base font-semibold text-marfil">Guardar pedido</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
