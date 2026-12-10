import { Tabs } from 'expo-router';

import { useAuth } from '../../src/auth/AuthProvider';
import { colors } from '../../src/theme/colors';

export default function TabsLayout() {
  const { can } = useAuth();
  // Una pestaña sin permiso se oculta; el servidor igual lo valida.
  const hidden = (permission: string) => (can(permission) ? undefined : null);
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.cafe,
        tabBarInactiveTintColor: `${colors.cafe}99`,
        tabBarStyle: { backgroundColor: colors.marfil, borderTopColor: colors.dorado },
        tabBarActiveBackgroundColor: colors.crema,
        tabBarIcon: () => null,
        tabBarLabelPosition: 'beside-icon',
        tabBarIconStyle: { display: 'none' },
        tabBarLabelStyle: { fontSize: 13, fontWeight: '600' },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Inicio' }} />
      <Tabs.Screen name="pedidos" options={{ title: 'Pedidos', href: hidden('orders.read') }} />
      <Tabs.Screen name="agenda" options={{ title: 'Agenda', href: hidden('agenda.read') }} />
      <Tabs.Screen name="ventas" options={{ title: 'Ventas', href: hidden('sales.read') }} />
      <Tabs.Screen name="perfil" options={{ title: 'Perfil' }} />
    </Tabs>
  );
}
