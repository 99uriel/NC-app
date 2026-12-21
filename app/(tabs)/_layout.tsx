import { Tabs } from 'expo-router';
import type { LucideIcon } from 'lucide-react-native';
import CalendarDays from 'lucide-react-native/icons/calendar-days';
import ClipboardList from 'lucide-react-native/icons/clipboard-list';
import House from 'lucide-react-native/icons/house';
import UserRound from 'lucide-react-native/icons/user-round';
import Wallet from 'lucide-react-native/icons/wallet';
import type { ComponentProps } from 'react';
import { LayoutAnimation, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../../src/auth/AuthProvider';
import { Text } from '../../src/components/Text';
import { colors } from '../../src/theme/colors';

// Pestaña → ícono y permiso. Una pestaña sin permiso se oculta; el servidor igual lo valida.
const TABS: Record<string, [string, LucideIcon, string | null]> = {
  index: ['Inicio', House, null],
  pedidos: ['Pedidos', ClipboardList, 'orders.read'],
  agenda: ['Agenda', CalendarDays, 'agenda.read'],
  ventas: ['Ventas', Wallet, 'sales.read'],
  perfil: ['Perfil', UserRound, null],
};

type BarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

// Barra flotante: la pestaña activa se vuelve una píldora dorada con su nombre.
function PillBar({ state, navigation }: BarProps) {
  const { can } = useAuth();
  const insets = useSafeAreaInsets();
  return (
    <View className="bg-marfil px-4 pt-2" style={{ paddingBottom: insets.bottom + 10 }}>
      <View
        className="h-16 flex-row items-center justify-between rounded-full bg-cafe px-2.5"
        style={{ boxShadow: '0px 16px 30px -14px rgba(57, 43, 36, 0.7)' }}>
        {state.routes.map((route, index) => {
          const [title, Icon, permission] = TABS[route.name];
          if (permission && !can(permission)) return null;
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

export default function TabsLayout() {
  const { can } = useAuth();
  const hidden = (name: string) => {
    const permission = TABS[name][2];
    return permission && !can(permission) ? null : undefined;
  };
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <PillBar {...props} />}>
      <Tabs.Screen name="index" options={{ title: 'Inicio' }} />
      <Tabs.Screen name="pedidos" options={{ title: 'Pedidos', href: hidden('pedidos') }} />
      <Tabs.Screen name="agenda" options={{ title: 'Agenda', href: hidden('agenda') }} />
      <Tabs.Screen name="ventas" options={{ title: 'Ventas', href: hidden('ventas') }} />
      <Tabs.Screen name="perfil" options={{ title: 'Perfil' }} />
    </Tabs>
  );
}
