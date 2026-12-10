import { useRouter } from "expo-router";
import { ScrollView, Text, View } from "react-native";

import { useAuth } from "../../src/auth/AuthProvider";
import { Card, Screen, ScreenHeader } from "../../src/components/ui";

export default function VentasScreen() {
  const router = useRouter();
  const { user, can } = useAuth();
  const options = [
    {
      show: can("cash.close") || user?.role === "admin",
      title: "Corte de caja",
      detail: "Efectivo contado y gastos de caja del día",
      path: "/corte" as const,
    },
    {
      show: can("expenses.manage"),
      title: "Registrar gasto",
      detail: "Gastos del taller para el reporte por periodo",
      path: "/gasto" as const,
    },
  ].filter((o) => o.show);

  return (
    <Screen>
      <ScreenHeader title="Ventas" />
      <ScrollView contentContainerClassName="gap-3 px-5 pb-10">
        {options.map((o) => (
          <Card key={o.path} onPress={() => router.push(o.path)}>
            <Text className="text-base font-semibold text-cafe">{o.title}</Text>
            <Text className="mt-0.5 text-sm text-cafe/70">{o.detail}</Text>
          </Card>
        ))}
        {options.length === 0 ? (
          <Card>
            <Text className="text-base text-cafe/70">
              Tu usuario no tiene opciones de ventas.
            </Text>
          </Card>
        ) : null}
        <View className="mt-2">
          <Text className="text-xs text-cafe/50">
            Ventas del día, saldos y reportes llegan en la Fase 5.
          </Text>
        </View>
      </ScrollView>
    </Screen>
  );
}
