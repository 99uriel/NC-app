import { TopTabs } from 'expo-router/js-top-tabs';
import type { MaterialTopTabNavigationEventMap } from 'expo-router/js-top-tabs';
import type { NavigationHelpers, ParamListBase, TabNavigationState } from 'expo-router/react-navigation';
import type { LucideIcon } from 'lucide-react-native';
import CalendarDays from 'lucide-react-native/icons/calendar-days';
import ClipboardList from 'lucide-react-native/icons/clipboard-list';
import House from 'lucide-react-native/icons/house';
import Wallet from 'lucide-react-native/icons/wallet';
import { LayoutAnimation, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../../src/auth/AuthProvider';
import { Text } from '../../src/components/Text';
import { colors } from '../../src/theme/colors';

// Sección → nombre e ícono en la barra.
const TABS: Record<string, [string, LucideIcon]> = {
  index: ['Hoy', House],
  pedidos: ['Pedidos', ClipboardList],
  agenda: ['Agenda', CalendarDays],
  ventas: ['Caja', Wallet],
};

interface BarProps {
  state: TabNavigationState<ParamListBase>;
  navigation: NavigationHelpers<ParamListBase, MaterialTopTabNavigationEventMap>;
}

// Barra flotante: la sección activa se vuelve una píldora dorada con su nombre. Al deslizar
// cambia sola, porque sigue a la sección abierta.
function PillBar({ state, navigation }: BarProps) {
  const insets = useSafeAreaInsets();
  return (
    <View className="bg-marfil px-4 pt-2" style={{ paddingBottom: insets.bottom + 10 }}>
      <View
        className="h-16 flex-row items-center justify-between rounded-full bg-cafe px-2.5"
        style={{ boxShadow: '0px 16px 30px -14px rgba(57, 43, 36, 0.7)' }}>
        {state.routes.map((route, index) => {
          const [title, Icon] = TABS[route.name];
          const focused = state.index === index;
          const onPress = () => {
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (focused || event.defaultPrevented) return;
            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
            navigation.navigate(route.name, route.params);
          };
          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="tab"
              accessibilityLabel={title}
              accessibilityState={{ selected: focused }}
              className={`h-11 flex-row items-center justify-center rounded-full active:opacity-70 ${focused ? 'bg-dorado px-4' : 'w-11'}`}>
              <Icon color={focused ? colors.cafe : colors.crema} size={focused ? 20 : 22} strokeWidth={1.75} />
              {focused ? <Text className="ml-2 text-sm font-semibold text-cafe">{title}</Text> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// Se pasa de una sección a otra deslizando o con la barra. Una sección sin permiso no existe aquí
// (ni en la barra ni al deslizar); el servidor igual lo valida.
export default function TabsLayout() {
  const { can } = useAuth();
  return (
    <TopTabs
      tabBarPosition="bottom"
      tabBar={(props: BarProps) => <PillBar {...props} />}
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
