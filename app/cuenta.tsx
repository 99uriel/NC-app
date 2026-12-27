import { useRouter } from 'expo-router';
import ArrowDown from 'lucide-react-native/icons/arrow-down';
import { Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth, useSync } from '../src/auth/AuthProvider';
import { confirmLogout } from '../src/auth/confirmLogout';
import { Text } from '../src/components/Text';
import { Card } from '../src/components/ui';
import { syncCaption } from '../src/format';
import { colors } from '../src/theme/colors';

// Hoja «Tu cuenta»: sube desde abajo sobre la sección abierta. Tocar lo oscuro la cierra.
export default function CuentaScreen() {
  const router = useRouter();
  const { user, db, serverUrl, offline, timezone, logout } = useAuth();
  const sync = useSync();
  const counts: string[] = [];
  if (sync.pending > 0) counts.push(`${sync.pending} por enviar`);
  if (sync.needsReview > 0) counts.push(`${sync.needsReview} por revisar`);
  const queue = counts.length ? counts.join(' · ') : 'nada por enviar';
  const clear = !offline && !counts.length;
  const title = offline ? 'Sin conexión' : clear ? 'Todo al día' : queue;
  const when = sync.running ? 'Sincronizando…' : `Última sincronización: ${syncCaption(sync.lastSync, new Date(), timezone)}`;

  return (
    <View className="flex-1 justify-end">
      <Pressable
        onPress={() => router.back()}
        accessibilityRole="button"
        accessibilityLabel="Cerrar"
        className="absolute inset-0"
        style={{ backgroundColor: 'rgba(38, 28, 23, 0.55)' }}
      />
      <SafeAreaView
        edges={['bottom']}
        role="dialog"
        aria-label="Tu cuenta"
        aria-modal
        className="rounded-t-[32px] bg-marfil px-[22px] pb-4 pt-2.5"
        style={{ boxShadow: '0px -20px 40px -20px rgba(0, 0, 0, 0.5)' }}>
        <View className="h-[5px] w-11 self-center rounded-full bg-dorado/50" />

        <View className="mt-[18px] flex-row items-center">
          <View className="h-14 w-14 items-center justify-center rounded-full bg-dorado" importantForAccessibility="no-hide-descendants">
            <Text className="text-[22px] font-semibold text-cafe">{user?.name.trim().charAt(0).toUpperCase()}</Text>
          </View>
          <View className="ml-3.5 flex-1">
            <Text className="font-serif text-[28px] leading-[31px] text-cafe">{user?.name ?? '—'}</Text>
            <Text className="text-[13px] text-cafe/70">{user?.roleLabel ?? '—'}</Text>
          </View>
        </View>

        <View className="mt-[18px]">
          <Card>
            <View className="flex-row items-center">
              <View className={`h-2.5 w-2.5 rounded-full ${clear ? 'bg-olivo' : 'bg-vino'}`} />
              <Text className="ml-2 text-base font-semibold text-cafe">{title}</Text>
            </View>
            <Text className="mt-1 text-[13px] text-cafe/70">{clear || offline ? `${when} · ${queue}` : when}</Text>
            <View className="mt-2.5 flex-row items-center">
              <ArrowDown color={colors.cafe} opacity={0.7} size={16} strokeWidth={2} />
              <Text className="ml-2 flex-1 text-xs text-cafe/70">Se sincroniza sola. Para hacerlo ya, jala hacia abajo en Pendientes.</Text>
            </View>
            <Pressable
              onPress={() => router.push('/pendientes')}
              accessibilityRole="button"
              className="mt-3 h-[46px] items-center justify-center rounded-full border-[1.5px] border-cafe active:opacity-70">
              <Text className="text-sm font-semibold text-cafe">Ver pendientes por enviar</Text>
            </Pressable>
          </Card>
        </View>

        <View className="mt-3">
          <Card>
            <View className="flex-row items-center">
              <View className="flex-1 pr-3">
                <Text className="text-xs text-cafe/70">Conectada a</Text>
                <Text className="text-[15px] font-semibold text-cafe">PC de la oficina</Text>
                <Text className="mt-0.5 text-xs text-cafe/60" numberOfLines={1}>{serverUrl ?? '—'}</Text>
              </View>
              <View className={`rounded-full px-2.5 py-1 ${offline ? 'bg-vino/10' : 'bg-olivo/15'}`}>
                <Text className={`text-xs font-semibold ${offline ? 'text-vino' : 'text-olivo'}`}>{offline ? 'Sin conexión' : 'En línea'}</Text>
              </View>
            </View>
          </Card>
        </View>

        <Pressable
          onPress={() => void confirmLogout(db, user?.id, logout)}
          accessibilityRole="button"
          className="mt-[18px] h-[50px] items-center justify-center rounded-full bg-vino/10 active:opacity-70">
          <Text className="text-[15px] font-semibold text-vino">Cerrar sesión</Text>
        </Pressable>
      </SafeAreaView>
    </View>
  );
}
