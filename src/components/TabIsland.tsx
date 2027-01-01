import { useRouter } from 'expo-router';
import type { MaterialTopTabNavigationEventMap } from 'expo-router/js-top-tabs';
import type { NavigationHelpers, ParamListBase, TabNavigationState } from 'expo-router/react-navigation';
import type { LucideIcon } from 'lucide-react-native';
import CalendarDays from 'lucide-react-native/icons/calendar-days';
import ClipboardList from 'lucide-react-native/icons/clipboard-list';
import House from 'lucide-react-native/icons/house';
import Plus from 'lucide-react-native/icons/plus';
import Wallet from 'lucide-react-native/icons/wallet';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../auth/AuthProvider';
import { canRegisterSale } from '../orders/draft';
import { colors } from '../theme/colors';
import { Text } from './Text';

// Tu cuenta no va aquí: se abre desde la esquina de Inicio.
// Pestaña → ícono y permiso. Una pestaña sin permiso se oculta; el servidor igual lo valida.
const TABS: Record<string, [string, LucideIcon, string | null]> = {
  index: ['Inicio', House, null],
  pedidos: ['Pedidos', ClipboardList, 'orders.read'],
  agenda: ['Agenda', CalendarDays, 'agenda.read'],
  ventas: ['Ventas', Wallet, 'sales.read'],
};

export interface IslandProps {
  state: TabNavigationState<ParamListBase>;
  navigation: NavigationHelpers<ParamListBase, MaterialTopTabNavigationEventMap>;
}

// Isla flotante: cada pestaña con su nombre y, al centro, el círculo dorado para un pedido nuevo.
// Las dos mitades miden lo mismo para que el círculo quede en medio aunque se oculte una pestaña.
export function TabIsland({ state, navigation }: IslandProps) {
  const router = useRouter();
  const { can } = useAuth();
  const insets = useSafeAreaInsets();
  const canSell = canRegisterSale(can);

  const tabs = state.routes.flatMap((route, index) => {
    if (!TABS[route.name]) return [];
    const [title, Icon, permission] = TABS[route.name];
    if (permission && !can(permission)) return [];
    const focused = state.index === index;
    const onPress = () => {
      const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      if (focused || event.defaultPrevented) return;
      navigation.navigate(route.name, route.params);
    };
    return [
      <Pressable
        key={route.key}
        onPress={onPress}
        accessibilityRole="tab"
        accessibilityLabel={title}
        accessibilityState={{ selected: focused }}
        className="h-full flex-1 items-center justify-center active:opacity-70">
        <Icon color={focused ? colors.dorado : colors.crema} size={22} strokeWidth={focused ? 2.25 : 1.75} />
        <Text numberOfLines={1} maxFontSizeMultiplier={1} className={`mt-1 text-[10px] ${focused ? 'font-semibold text-dorado' : 'text-crema/80'}`}>{title}</Text>
      </Pressable>,
    ];
  });
  const half = Math.floor(tabs.length / 2);

  return (
    <View className={`bg-marfil px-4 ${canSell ? 'pt-6' : 'pt-2'}`} style={{ paddingBottom: insets.bottom + 10 }}>
      <View
        className="h-16 flex-row items-center rounded-full bg-cafe px-3"
        style={{ boxShadow: '0px 16px 30px -14px rgba(57, 43, 36, 0.7)' }}>
        {canSell ? (
          <>
            <View className="h-full flex-1 flex-row">{tabs.slice(0, half)}</View>
            <View className="w-[68px]" />
            <View className="h-full flex-1 flex-row">{tabs.slice(half)}</View>
          </>
        ) : tabs}
      </View>
      {canSell ? (
        // Va fuera de la isla: Android no recibe toques en lo que se sale de su contenedor.
        <View pointerEvents="box-none" className="absolute inset-x-0 top-1 items-center">
          <Pressable
            onPress={() => router.push('/nuevo-pedido')}
            accessibilityRole="button"
            accessibilityLabel="Nuevo pedido"
            className="h-[68px] w-[68px] items-center justify-center rounded-full border-4 border-marfil bg-dorado active:opacity-80"
            style={{ boxShadow: '0px 10px 20px -8px rgba(125, 100, 64, 0.9)' }}>
            <Plus color={colors.cafe} size={32} strokeWidth={2.5} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}
