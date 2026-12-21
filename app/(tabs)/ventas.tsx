import { useRouter } from 'expo-router';
import Banknote from 'lucide-react-native/icons/banknote';
import Receipt from 'lucide-react-native/icons/receipt';
import { ScrollView, View } from 'react-native';
import { Text } from '../../src/components/Text';

import { useAuth } from '../../src/auth/AuthProvider';
import { Card, MenuRow, Screen, ScreenHeader, Seam } from '../../src/components/ui';

export default function VentasScreen() {
  const router = useRouter();
  const { user, can } = useAuth();
  const options = [
    {
      show: can('cash.close') || user?.role === 'admin',
      title: 'Corte de caja',
      icon: Banknote,
      detail: 'Efectivo contado y gastos de caja del día',
      path: '/corte' as const,
    },
    {
      show: can('expenses.manage'),
      title: 'Registrar gasto',
      icon: Receipt,
      detail: 'Gastos del taller para el reporte por periodo',
      path: '/gasto' as const,
    },
  ].filter((o) => o.show);

  return (
    <Screen>
      <ScreenHeader title="Ventas" />
      <ScrollView contentContainerClassName="px-5 pb-10">
        {options.map((o, i) => (
          <View key={o.path}>
            {i > 0 ? <Seam /> : null}
            <MenuRow icon={o.icon} title={o.title} detail={o.detail} onPress={() => router.push(o.path)} />
          </View>
        ))}
        {options.length === 0 ? (
          <Card>
            <Text className="text-base text-cafe/70">Tu usuario no tiene opciones de ventas.</Text>
          </Card>
        ) : null}
        <View className="mt-2">
          <Text className="text-xs text-cafe/50">Ventas del día, saldos y reportes llegan en la Fase 5.</Text>
        </View>
      </ScrollView>
    </Screen>
  );
}
