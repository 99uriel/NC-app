import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, TextInput, View } from 'react-native';
import { Text } from '../src/components/Text';

import { errorText, useAuth, useSync } from '../src/auth/AuthProvider';
import { Card, Chip, Screen, ScreenHeader } from '../src/components/ui';
import { dayInZone, longDay, money } from '../src/format';
import { useLoad } from '../src/hooks/useLoad';
import { DraftError, makeRequestKey } from '../src/orders/draft';
import { buildExpense, expenseName, EXPENSE_CATEGORIES, EXPENSE_METHODS } from '../src/orders/expense';
import { clearPendingExpense, listPendingExpenses, savePendingExpense, sendExpense } from '../src/sync/expenses';
import type { PendingExpense } from '../src/sync/expenses';

const two = (n: number) => String(n).padStart(2, '0');

export default function GastoScreen() {
  const { user, db, day, timezone, can, request, refreshQueue } = useAuth();
  const sync = useSync();
  const today = day ?? dayInZone(new Date(), timezone);
  const [category, setCategory] = useState('');
  const [method, setMethod] = useState('');
  const [concept, setConcept] = useState('');
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const allowed = can('expenses.manage');
  const { data: pending, reload: reloadPending } = useLoad(async () => (allowed && db && user ? listPendingExpenses(db, user.id) : []), allowed ? 'expenses' : 'sin-permiso', {
    refresh: sync.version,
  });

  if (!allowed) {
    return (
      <Screen>
        <ScreenHeader title="Registrar gasto" back />
        <View className="px-5">
          <Card>
            <Text className="text-base text-cafe/70">Tu usuario no tiene permiso para registrar gastos.</Text>
          </Card>
        </View>
      </Screen>
    );
  }

  const pickDate = () =>
    DateTimePickerAndroid.open({
      value: new Date(`${date}T12:00:00`),
      mode: 'date',
      maximumDate: new Date(),
      onChange: (event, picked) => {
        if (event.type === 'set' && picked) setDate(`${picked.getFullYear()}-${two(picked.getMonth() + 1)}-${two(picked.getDate())}`);
      },
    });

  async function save() {
    if (!db || !user || saving.current) return;
    saving.current = true;
    setBusy(true);
    setMessage(null);
    let queued = false;
    try {
      const payload = buildExpense({ category, method, concept, date, amount }, today, makeRequestKey());
      const item: PendingExpense = { userId: user.id, payload };
      await savePendingExpense(db, item);
      queued = true;
      setCategory('');
      setMethod('');
      setConcept('');
      setAmount('');
      const result = await request((c) => sendExpense(db, c, item));
      if (result.status === 'sent') {
        setMessage(`Gasto registrado en la PC: ${expenseName(payload)} · ${money(payload.amount_minor)}.`);
      } else if (result.status === 'pending') {
        setMessage('Sin conexión con la PC. El gasto quedó guardado en el celular y se envía solo al volver la conexión, sin duplicarse.');
      } else {
        setMessage(`La PC no aceptó el gasto: ${result.error.message}`);
      }
    } catch (e) {
      setMessage(queued
        ? 'El gasto quedó guardado en el celular y falta confirmarlo con la PC.'
        : e instanceof DraftError ? e.message : errorText(e));
    } finally {
      if (queued) {
        reloadPending();
        void refreshQueue().catch(() => undefined);
      }
      saving.current = false;
      setBusy(false);
    }
  }

  const discard = (item: PendingExpense) =>
    Alert.alert('Descartar gasto', `Se borra del celular "${expenseName(item.payload)}". La PC no lo tiene.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Descartar',
        style: 'destructive',
        onPress: async () => {
          if (!db) return;
          try {
            await clearPendingExpense(db, item.payload.request_key);
            reloadPending();
            void refreshQueue().catch(() => undefined);
          } catch (e) {
            setMessage(errorText(e));
          }
        },
      },
    ]);

  return (
    <Screen bottom>
      <ScreenHeader title="Registrar gasto" subtitle="Gastos del taller para el reporte por periodo." back />
      <ScrollView contentContainerClassName="px-5 pb-16" keyboardShouldPersistTaps="handled">
        <Text className="mb-1 text-sm font-semibold text-cafe">Categoría</Text>
        <View className="flex-row flex-wrap gap-y-2">
          {EXPENSE_CATEGORIES.map(([id, label]) => (
            <Chip key={id} label={label} active={category === id} onPress={() => {
              if (!saving.current) setCategory(id);
            }} />
          ))}
        </View>
        <Text className="mb-1 mt-4 text-sm font-semibold text-cafe">Forma de pago</Text>
        <View className="flex-row flex-wrap gap-y-2">
          {EXPENSE_METHODS.map(([id, label]) => (
            <Chip key={id} label={label} active={method === id} onPress={() => {
              if (!saving.current) setMethod(id);
            }} />
          ))}
        </View>
        <Text className="mt-2 text-xs text-cafe/70">Los gastos pagados con efectivo de la caja se anotan en el corte.</Text>
        <Text className="mb-1 mt-4 text-sm font-semibold text-cafe">Concepto (opcional)</Text>
        <TextInput
          accessibilityLabel="Concepto del gasto"
          className="rounded-lg border border-dorado bg-crema px-3 py-2.5 text-cafe"
          value={concept}
          onChangeText={setConcept}
          editable={!busy}
          placeholder="Hilos, renta, luz…"
          placeholderTextColor="#392B2480"
          maxLength={150}
        />
        <Text className="mb-1 mt-4 text-sm font-semibold text-cafe">Fecha</Text>
        <Pressable onPress={pickDate} disabled={busy} accessibilityLabel="Fecha del gasto" className="rounded-lg border border-dorado bg-crema px-3 py-2.5">
          <Text className="text-cafe">{longDay(date)}</Text>
        </Pressable>
        <Text className="mb-1 mt-4 text-sm font-semibold text-cafe">Monto</Text>
        <TextInput
          accessibilityLabel="Monto del gasto"
          className="rounded-lg border border-dorado bg-crema px-3 py-2.5 text-cafe"
          value={amount}
          onChangeText={setAmount}
          editable={!busy}
          placeholder="Pesos"
          placeholderTextColor="#392B2480"
          keyboardType="decimal-pad"
          maxLength={12}
        />
        <Pressable
          onPress={() => void save()}
          disabled={busy}
          className={`mt-5 items-center rounded-lg py-3 ${busy ? 'bg-cafe/40' : 'bg-cafe'}`}>
          <Text className="text-base font-semibold text-marfil">Guardar gasto</Text>
        </Pressable>
        {message ? <Text className="mt-3 text-sm text-cafe">{message}</Text> : null}

        {(pending ?? []).length > 0 ? (
          <View className="mt-6">
            <Text className="mb-1 text-base font-semibold text-cafe">Gastos por confirmar</Text>
            {(pending ?? []).map((item) => (
              <View key={item.payload.request_key} className="mb-2 rounded-lg border border-amber-700/50 bg-amber-50 p-3">
                <Text className="text-sm text-amber-900">
                  {expenseName(item.payload)} · {money(item.payload.amount_minor)} · {item.payload.date}
                </Text>
                {item.error ? (
                  <>
                    <Text className="mt-1 text-xs text-amber-900">La PC no lo aceptó: {item.error}</Text>
                    <Pressable onPress={() => discard(item)} className="mt-2 self-start rounded-lg border border-red-800 px-3 py-1.5">
                      <Text className="text-sm font-semibold text-red-800">Descartar</Text>
                    </Pressable>
                  </>
                ) : (
                  <Text className="mt-1 text-xs text-amber-900">Se envía al sincronizar.</Text>
                )}
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
