import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '../../src/auth/AuthProvider';

const ROLES: Record<string, string> = {
  admin: 'Administración',
  nancy: 'Dirección operativa',
  planchado: 'Planchado',
  sin_acceso: 'Sin funciones asignadas',
};

export default function PerfilScreen() {
  const { user, serverUrl, tableCount, logout } = useAuth();
  return (
    <SafeAreaView className="flex-1 bg-marfil" edges={['top']}>
      <View className="flex-1 p-6">
        <Text className="text-2xl font-semibold text-cafe">Perfil</Text>

        <View className="mt-6 rounded-xl border border-dorado bg-crema p-4">
          <Text className="text-lg font-semibold text-cafe">{user?.name ?? '—'}</Text>
          <Text className="text-sm text-cafe/70">{user ? (ROLES[user.role] ?? user.role) : '—'}</Text>
        </View>

        <View className="mt-4 rounded-xl border border-dorado bg-crema p-4">
          <Text className="text-sm text-cafe/70">PC</Text>
          <Text className="text-base text-cafe">{serverUrl ?? '—'}</Text>
          <Text className="mt-3 text-sm text-cafe/70">Base del celular</Text>
          <Text className="text-base text-cafe">
            {tableCount === null ? '—' : `${tableCount} tablas de NC, sin datos`}
          </Text>
        </View>

        <Pressable onPress={logout} className="mt-8 items-center rounded-lg border border-cafe py-3">
          <Text className="text-base font-semibold text-cafe">Cerrar sesión</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
