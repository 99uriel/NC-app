import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, TextInput, View } from 'react-native';
import { Text } from '../src/components/Text';

import { errorText, useAuth } from '../src/auth/AuthProvider';
import { Card, Screen, ScreenHeader } from '../src/components/ui';
import { dayInZone, longDay, money } from '../src/format';
import { useLoad } from '../src/hooks/useLoad';
import { DraftError, makeRequestKey } from '../src/orders/draft';
import { buildExpense } from '../src/orders/expense';
import { clearPendingExpense, listPendingExpenses, savePendingExpense, sendExpense } from '../src/sync/expenses';
import type { PendingExpense } from '../src/sync/expenses';

const two = (n: number) => String(n).padStart(2, '0');

export default function GastoScreen() {
  const { user, db, day, timezone, can, request, refreshQueue, sync } = useAuth();
  const today = day ?? dayInZone(new Date(), timezone);
  const [category, setCategory] = useState('');
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { data: pending } = useLoad(async () => (db && user ? listPendingExpenses(db, user.id) : []), 'expenses', {
    refresh: sync.version,
  });

  if (!can('expenses.manage')) {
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
    if (!db || !user) return;
    setBusy(true);
    setMessage(null);
    try {
      const item: PendingExpense = { userId: user.id, payload: buildExpense({ category, date, amount }, today, makeRequestKey()) };
      await savePendingExpense(db, item); // antes de enviar: un reintento no lo duplica
      const result = await request((c) => sendExpense(db, c, item));
      if (result.status === 'sent') {
        setCategory('');
        setAmount('');
        setMessage(`Gasto registrado en la PC: ${item.payload.category} · ${money(item.payload.amount_minor)}.`);
      } else if (result.status === 'pending') {
        setMessage('Sin conexión con la PC. El gasto quedó guardado en el celular y se envía solo al volver la conexión, sin duplicarse.');
      } else {
        setMessage(`La PC no aceptó el gasto: ${result.error.message}`);
      }
      await refreshQueue();
    } catch (e) {
      setMessage(e instanceof DraftError ? e.message : errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const discard = (item: PendingExpense) =>
    Alert.alert('Descartar gasto', `Se borra del celular "${item.payload.category}". La PC no lo tiene.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Descartar',
        style: 'destructive',
        onPress: async () => {
          if (!db) return;
          await clearPendingExpense(db, item.payload.request_key);
          await refreshQueue();
        },
      },
    ]);

  return (
    <Screen bottom>
      <ScreenHeader title="Registrar gasto" subtitle="Gastos del taller para el reporte por periodo." back />
      <ScrollView contentContainerClassName="px-5 pb-16" keyboardShouldPersistTaps="handled">
        <Text className="mb-1 text-sm font-semibold text-cafe">Concepto</Text>
        <TextInput
          accessibilityLabel="Concepto del gasto"
          className="rounded-lg border border-dorado bg-crema px-3 py-2.5 text-cafe"
          value={category}
          onChangeText={setCategory}
          placeholder="Hilos, renta, luz…"
          placeholderTextColor="#392B2480"
          maxLength={80}
        />
        <Text className="mb-1 mt-4 text-sm font-semibold text-cafe">Fecha</Text>
        <Pressable onPress={pickDate} accessibilityLabel="Fecha del gasto" className="rounded-lg border border-dorado bg-crema px-3 py-2.5">
          <Text className="text-cafe">{longDay(date)}</Text>
        </Pressable>
        <Text className="mb-1 mt-4 text-sm font-semibold text-cafe">Monto</Text>
        <TextInput
          accessibilityLabel="Monto del gasto"
          className="rounded-lg border border-dorado bg-crema px-3 py-2.5 text-cafe"
          value={amount}
          onChangeText={setAmount}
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
                  {item.payload.category} · {money(item.payload.amount_minor)} · {item.payload.date}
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
