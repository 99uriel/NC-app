import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from './Text';
import { SafeAreaView } from 'react-native-safe-area-context';

// Pantalla vacía de la fase 0: título, qué fase la llena y un "—" donde irán los datos.
export function Placeholder({ title, phase, children }: { title: string; phase: string; children?: ReactNode }) {
  return (
    <SafeAreaView className="flex-1 bg-marfil" edges={['top']}>
      <View className="flex-1 p-6">
        <Text className="text-2xl font-semibold text-cafe">{title}</Text>
        <Text className="mt-1 text-sm text-cafe/60">Se llena en la {phase}.</Text>
        <View className="mt-6 rounded-xl border border-dorado bg-crema p-4">
          <Text className="text-3xl text-cafe/50">—</Text>
          <Text className="mt-1 text-sm text-cafe/60">Sin datos todavía</Text>
        </View>
        {children}
      </View>
    </SafeAreaView>
  );
}
