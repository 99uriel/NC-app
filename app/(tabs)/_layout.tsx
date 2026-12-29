import { Tabs } from 'expo-router';

import { useAuth } from '../../src/auth/AuthProvider';
import { TabIsland, TABS } from '../../src/components/TabIsland';

export default function TabsLayout() {
  const { can } = useAuth();
  const hidden = (name: string) => {
    const permission = TABS[name][2];
    return permission && !can(permission) ? null : undefined;
  };
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabIsland {...props} />}>
      <Tabs.Screen name="index" options={{ title: 'Inicio' }} />
      <Tabs.Screen name="pedidos" options={{ title: 'Pedidos', href: hidden('pedidos') }} />
      <Tabs.Screen name="agenda" options={{ title: 'Agenda', href: hidden('agenda') }} />
      <Tabs.Screen name="ventas" options={{ title: 'Ventas', href: hidden('ventas') }} />
      <Tabs.Screen name="perfil" options={{ title: 'Perfil' }} />
    </Tabs>
  );
}
