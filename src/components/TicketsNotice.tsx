import { useRouter } from 'expo-router';
import QrCode from 'lucide-react-native/icons/qr-code';
import { Pressable, View } from 'react-native';

import { useAuth, useSync } from '../auth/AuthProvider';
import { colors } from '../theme/colors';
import { Text } from './Text';

// Aviso de Inicio: clientas que esperan su ticket con QR. Sin pendientes no ocupa lugar.
export function TicketsNotice() {
  const router = useRouter();
  const { can } = useAuth();
  const { tickets } = useSync();
  if (!tickets || !can('tickets.issue')) return null;
  return (
    <Pressable
      onPress={() => router.push('/pendientes')}
      accessibilityRole="button"
      className="mx-5 mt-3 flex-row items-center rounded-[26px] border border-vino/40 bg-papel p-4 active:opacity-80">
      <View className="h-9 w-9 items-center justify-center rounded-full bg-vino">
        <QrCode color={colors.marfil} size={18} strokeWidth={1.75} />
      </View>
      <View className="ml-3 flex-1">
        <Text className="text-[15px] font-semibold text-vino">{tickets === 1 ? 'Falta mandar 1 ticket con QR' : `Falta mandar ${tickets} tickets con QR`}</Text>
        <Text className="text-[13px] text-cafe/70">Toca para ver a quién</Text>
      </View>
      <Text className="text-xl text-vino">›</Text>
    </Pressable>
  );
}
