import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";

import type { CashState, CashStatus } from "../src/api/types";
import { errorText, useAuth } from "../src/auth/AuthProvider";
import { Card, Screen, ScreenHeader } from "../src/components/ui";
import { dayInZone, longDay, money } from "../src/format";
import { useLoad } from "../src/hooks/useLoad";
import {
  buildApproval,
  buildCashClose,
  CASH_MAX_ATTEMPTS,
  needsReason,
} from "../src/orders/cash";
import type { CashLine } from "../src/orders/cash";
import { DraftError } from "../src/orders/draft";

const two = (n: number) => String(n).padStart(2, "0");
const input = "rounded-lg border border-dorado bg-crema px-3 py-2.5 text-cafe";

const STATUS_TEXT: Record<CashStatus, string> = {
  new: "Sin corte todavía.",
  mismatch:
    "El conteo no cuadró. Vuelve a contar el efectivo y revisa los gastos.",
  review: "Corte enviado. Falta que administración lo valide.",
  locked: `Se usaron los ${CASH_MAX_ATTEMPTS} intentos. Administración revisa el corte.`,
  approved: "Corte autorizado.",
};

export default function CorteScreen() {
  const { user, day, timezone, can, request } = useAuth();
  const today = day ?? dayInZone(new Date(), timezone);
  const admin = user?.role === "admin";
  const [date, setDate] = useState(today);
  const [round, setRound] = useState(0);
  const [counted, setCounted] = useState("");
  const [lines, setLines] = useState<CashLine[]>([]);
  const [notes, setNotes] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { data, error, loading } = useLoad(
    () => request((c) => c.cash(date)),
    `${date}:${round}`,
  );

  if (!can("cash.close") && !admin) {
    return (
      <Screen>
        <ScreenHeader title="Corte de caja" back />
        <View className="px-5">
          <Card>
            <Text className="text-base text-cafe/70">
              Tu usuario no tiene permiso para hacer el corte de caja.
            </Text>
          </Card>
        </View>
      </Screen>
    );
  }

  const pickDate = () =>
    DateTimePickerAndroid.open({
      value: new Date(`${date}T12:00:00`),
      mode: "date",
      maximumDate: new Date(),
      onChange: (event, picked) => {
        if (event.type !== "set" || !picked) return;
        setDate(
          `${picked.getFullYear()}-${two(picked.getMonth() + 1)}-${two(picked.getDate())}`,
        );
        setMessage(null);
      },
    });

  async function post(
    call: () => Promise<CashState>,
    done: (s: CashState) => string,
  ) {
    setBusy(true);
    setMessage(null);
    try {
      const state = await call();
      setMessage(done(state));
      setRound((r) => r + 1);
    } catch (e) {
      setMessage(e instanceof DraftError ? e.message : errorText(e));
      setRound((r) => r + 1); // sin request_key: releer el día por si la PC sí lo guardó
    } finally {
      setBusy(false);
    }
  }

  function send() {
    let payload;
    try {
      payload = buildCashClose({ counted, lines, notes }, date);
    } catch (e) {
      setMessage(e instanceof DraftError ? e.message : errorText(e));
      return;
    }
    const spent = payload.expenses.reduce((sum, x) => sum + x.amount_minor, 0);
    Alert.alert(
      "Enviar corte",
      `Efectivo contado ${money(payload.counted_minor)} y ${payload.expenses.length} gasto(s) por ${money(spent)}. Solo hay ${CASH_MAX_ATTEMPTS} intentos.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Enviar",
          onPress: () =>
            void post(
              () => request((c) => c.closeCash(payload)),
              (s) => {
                setCounted("");
                setLines([]);
                setNotes("");
                return s.status === "mismatch"
                  ? STATUS_TEXT.mismatch
                  : STATUS_TEXT[s.status];
              },
            ),
        },
      ],
    );
  }

  function approve(state: CashState) {
    let payload;
    try {
      payload = buildApproval(state, reason);
    } catch (e) {
      setMessage(e instanceof DraftError ? e.message : errorText(e));
      return;
    }
    void post(
      () => request((c) => c.approveCash(payload)),
      () => {
        setReason("");
        return "Corte autorizado.";
      },
    );
  }

  const setLine = (i: number, patch: Partial<CashLine>) =>
    setLines((all) => all.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const canSend =
    can("cash.close") &&
    data &&
    (data.status === "new" || data.status === "mismatch");
  const last = data?.history?.at(-1);

  return (
    <Screen bottom>
      <ScreenHeader
        title="Corte de caja"
        subtitle="Conteo ciego del efectivo del día. Necesita conexión con la PC."
        back
      />
      <ScrollView
        contentContainerClassName="px-5 pb-16"
        keyboardShouldPersistTaps="handled"
      >
        <Text className="mb-1 text-sm font-semibold text-cafe">Día</Text>
        <Pressable
          onPress={pickDate}
          accessibilityLabel="Día del corte"
          className="rounded-lg border border-dorado bg-crema px-3 py-2.5"
        >
          <Text className="text-cafe">{longDay(date)}</Text>
        </Pressable>

        {loading ? (
          <Text className="mt-4 text-sm text-cafe/70">Cargando…</Text>
        ) : null}
        {error ? (
          <View className="mt-4">
            <Card>
              <Text className="text-sm text-red-800">
                El corte necesita conexión con la PC. {error}
              </Text>
            </Card>
          </View>
        ) : null}

        {data ? (
          <View className="mt-4">
            <Card>
              <Text className="text-base font-semibold text-cafe">
                {STATUS_TEXT[data.status]}
              </Text>
              {data.counted_minor !== undefined &&
              data.status !== "mismatch" ? (
                <Text className="mt-1 text-sm text-cafe/70">
                  Efectivo contado: {money(data.counted_minor)}
                </Text>
              ) : null}
            </Card>
          </View>
        ) : null}

        {admin && data && data.expected_minor !== undefined ? (
          <View className="mt-3">
            <Card>
              <Text className="text-base font-semibold text-cafe">
                Validación (solo administración)
              </Text>
              <Text className="mt-1 text-sm text-cafe">
                Fondo inicial: {money(data.opening_minor ?? 0)}
              </Text>
              <Text className="text-sm text-cafe">
                Cobros en efectivo: {money(data.cash_minor ?? 0)}
              </Text>
              <Text className="text-sm text-cafe">
                Retiros: {money(data.withdrawals_minor ?? 0)}
              </Text>
              <Text className="text-sm text-cafe">
                Transferencias (no van en caja):{" "}
                {money(data.transfer_minor ?? 0)}
              </Text>
              <Text className="mt-1 text-sm font-semibold text-cafe">
                Esperado en caja: {money(data.expected_minor)}
              </Text>
              <Text className="mt-1 text-xs text-cafe/60">
                El fondo inicial y los retiros se ajustan en la PC.
              </Text>
              {(data.history ?? []).map((a, i) => (
                <View
                  key={a.id}
                  className="mt-3 border-t border-dorado/40 pt-2"
                >
                  <Text className="text-sm font-semibold text-cafe">
                    Intento {i + 1} · {a.actor}
                  </Text>
                  <Text className="text-sm text-cafe">
                    Contado {money(a.counted_minor)} · esperado{" "}
                    {money(a.expected_minor)} · diferencia{" "}
                    {money(a.difference_minor)}
                  </Text>
                  {a.expenses.map((x, k) => (
                    <Text key={k} className="text-xs text-cafe/70">
                      Gasto: {x.concept} · {money(x.amount_minor)}
                    </Text>
                  ))}
                  {a.notes ? (
                    <Text className="text-xs text-cafe/70">
                      Observaciones: {a.notes}
                    </Text>
                  ) : null}
                </View>
              ))}
              {last && data.status !== "approved" ? (
                <View className="mt-3">
                  <Text className="text-sm text-cafe">
                    Diferencia actual:{" "}
                    {money(last.counted_minor - data.expected_minor)}
                    {needsReason(data)
                      ? " (pasa de $10.00: escribe el motivo)"
                      : ""}
                  </Text>
                  <TextInput
                    accessibilityLabel="Motivo de la autorización"
                    className={`mt-2 ${input}`}
                    value={reason}
                    onChangeText={setReason}
                    placeholder="Motivo"
                    placeholderTextColor="#392B2480"
                    maxLength={500}
                  />
                  <Pressable
                    onPress={() => approve(data)}
                    disabled={busy}
                    className={`mt-3 items-center rounded-lg py-3 ${busy ? "bg-cafe/40" : "bg-cafe"}`}
                  >
                    <Text className="text-base font-semibold text-marfil">
                      Autorizar corte
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </Card>
          </View>
        ) : null}

        {canSend ? (
          <View className="mt-4">
            <Text className="mb-1 text-sm font-semibold text-cafe">
              Efectivo contado en caja
            </Text>
            <TextInput
              accessibilityLabel="Efectivo contado"
              className={input}
              value={counted}
              onChangeText={setCounted}
              placeholder="Pesos"
              placeholderTextColor="#392B2480"
              keyboardType="decimal-pad"
              maxLength={12}
            />
            <Text className="mb-1 mt-4 text-sm font-semibold text-cafe">
              Gastos pagados con efectivo de la caja
            </Text>
            {lines.map((l, i) => (
              <View key={i} className="mb-2 flex-row gap-2">
                <TextInput
                  accessibilityLabel={`Concepto ${i + 1}`}
                  className={`flex-1 ${input}`}
                  value={l.concept}
                  onChangeText={(v) => setLine(i, { concept: v })}
                  placeholder="Concepto"
                  placeholderTextColor="#392B2480"
                  maxLength={150}
                />
                <TextInput
                  accessibilityLabel={`Monto ${i + 1}`}
                  className={`w-24 ${input}`}
                  value={l.amount}
                  onChangeText={(v) => setLine(i, { amount: v })}
                  placeholder="Pesos"
                  placeholderTextColor="#392B2480"
                  keyboardType="decimal-pad"
                  maxLength={12}
                />
                <Pressable
                  onPress={() =>
                    setLines((all) => all.filter((_, j) => j !== i))
                  }
                  accessibilityLabel={`Quitar gasto ${i + 1}`}
                  className="justify-center px-2"
                >
                  <Text className="text-lg text-red-800">×</Text>
                </Pressable>
              </View>
            ))}
            <Pressable
              onPress={() =>
                setLines((all) => [...all, { concept: "", amount: "" }])
              }
              className="self-start rounded-lg border border-cafe px-3 py-1.5"
            >
              <Text className="text-sm font-semibold text-cafe">
                Agregar gasto
              </Text>
            </Pressable>
            <Text className="mb-1 mt-4 text-sm font-semibold text-cafe">
              Observaciones
            </Text>
            <TextInput
              accessibilityLabel="Observaciones del corte"
              className={input}
              value={notes}
              onChangeText={setNotes}
              placeholder="Opcional"
              placeholderTextColor="#392B2480"
              maxLength={500}
              multiline
            />
            <Pressable
              onPress={send}
              disabled={busy}
              className={`mt-5 items-center rounded-lg py-3 ${busy ? "bg-cafe/40" : "bg-cafe"}`}
            >
              <Text className="text-base font-semibold text-marfil">
                Enviar corte
              </Text>
            </Pressable>
          </View>
        ) : null}
        {message ? (
          <Text className="mt-3 text-sm text-cafe">{message}</Text>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
