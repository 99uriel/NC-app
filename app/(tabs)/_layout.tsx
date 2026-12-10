import { Tabs } from 'expo-router';
import { CalendarDays, ClipboardList, House, UserRound, Wallet } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import type { ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../../src/auth/AuthProvider';
import { colors } from '../../src/theme/colors';

const icon = (Icon: LucideIcon) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Icon color={color as string} size={22} strokeWidth={1.75} />;
  };

export default function TabsLayout() {
  const { can } = useAuth();
  const insets = useSafeAreaInsets();
  // Una pestaña sin permiso se oculta; el servidor igual lo valida.
  const hidden = (permission: string) => (can(permission) ? undefined : null);
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.cafe,
        tabBarInactiveTintColor: `${colors.cafe}99`,
        // Ícono más nombre necesitan más alto que la barra estándar; se suma la franja de gestos del celular.
        tabBarStyle: { backgroundColor: colors.marfil, borderTopColor: colors.dorado, height: 64 + insets.bottom, paddingTop: 6 },
        tabBarActiveBackgroundColor: colors.crema,
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Inicio', tabBarIcon: icon(House) }} />
      <Tabs.Screen name="pedidos" options={{ title: 'Pedidos', href: hidden('orders.read'), tabBarIcon: icon(ClipboardList) }} />
      <Tabs.Screen name="agenda" options={{ title: 'Agenda', href: hidden('agenda.read'), tabBarIcon: icon(CalendarDays) }} />
      <Tabs.Screen name="ventas" options={{ title: 'Ventas', href: hidden('sales.read'), tabBarIcon: icon(Wallet) }} />
      <Tabs.Screen name="perfil" options={{ title: 'Perfil', tabBarIcon: icon(UserRound) }} />
    </Tabs>
  );
}
