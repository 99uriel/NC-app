import { TopTabs } from 'expo-router/js-top-tabs';

import { useAuth } from '../../src/auth/AuthProvider';
import { TabIsland } from '../../src/components/TabIsland';
import type { IslandProps } from '../../src/components/TabIsland';
import { colors } from '../../src/theme/colors';

// Se pasa de una sección a otra deslizando o con la isla. Una sección sin permiso no existe aquí
// (ni en la isla ni al deslizar); el servidor igual lo valida.
export default function TabsLayout() {
  const { can } = useAuth();
  return (
    <TopTabs
      tabBarPosition="bottom"
      tabBar={(props: IslandProps) => <TabIsland {...props} />}
      screenOptions={{ swipeEnabled: true, sceneStyle: { backgroundColor: colors.marfil } }}>
      <TopTabs.Screen name="index" />
      <TopTabs.Protected guard={can('orders.read')}>
        <TopTabs.Screen name="pedidos" />
      </TopTabs.Protected>
      <TopTabs.Protected guard={can('agenda.read')}>
        <TopTabs.Screen name="agenda" />
      </TopTabs.Protected>
      <TopTabs.Protected guard={can('sales.read')}>
        <TopTabs.Screen name="ventas" />
      </TopTabs.Protected>
    </TopTabs>
  );
}
