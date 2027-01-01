import type { LucideIcon } from 'lucide-react-native';
import Check from 'lucide-react-native/icons/check';
import QrCode from 'lucide-react-native/icons/qr-code';
import Scissors from 'lucide-react-native/icons/scissors';
import UserRound from 'lucide-react-native/icons/user-round';
import Wallet from 'lucide-react-native/icons/wallet';
import { Fragment, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, useWindowDimensions, View } from 'react-native';

import { colors } from '../theme/colors';
import { Text } from './Text';
import { Seam } from './ui';

const STEPS: [string, LucideIcon][] = [
  ['Clienta', UserRound],
  ['Servicio', Scissors],
  ['Cobro', Wallet],
  ['Ticket', QrCode],
];

export const TICKET_STEP = 3;

// Avance de un pedido nuevo. Se puede tocar un paso ya hecho para regresar a él.
export function OrderSteps({ current, onStep }: { current: number; onStep?: (step: number) => void }) {
  return (
    <View className="flex-row px-5 pb-3">
      {STEPS.map(([name, Icon], index) => {
        const done = index < current;
        const active = index === current;
        return (
          <Fragment key={name}>
            {index > 0 ? <View className="mt-5 flex-1"><Seam /></View> : null}
            <Pressable
              onPress={() => onStep?.(index)}
              disabled={!onStep || !done}
              accessibilityRole="button"
              accessibilityLabel={`Paso ${index + 1} de ${STEPS.length}: ${name}${done ? ', hecho' : ''}`}
              accessibilityState={{ selected: active, disabled: !onStep || !done }}
              className="w-16 items-center active:opacity-70">
              <View className={`h-10 w-10 items-center justify-center rounded-full ${active ? 'bg-cafe' : done ? 'bg-dorado' : 'bg-crema'}`}>
                {done ? <Check color={colors.cafe} size={20} strokeWidth={2.5} /> : <Icon color={active ? colors.marfil : colors.cafe} size={18} strokeWidth={1.75} />}
              </View>
              <Text className={`mt-1 text-xs ${active ? 'font-semibold text-cafe' : 'text-cafe/60'}`}>{name}</Text>
            </Pressable>
          </Fragment>
        );
      })}
    </View>
  );
}

// Ventanas una junto a otra; al cambiar de paso se deslizan. Si el celular pide menos movimiento, cambian sin deslizar.
export function SlidingPages({ step, pages }: { step: number; pages: ReactNode[] }) {
  const { width } = useWindowDimensions();
  const [position] = useState(() => new Animated.Value(step));
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!active) return;
      if (reduce) position.setValue(step);
      else Animated.timing(position, { toValue: step, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    });
    return () => {
      active = false;
    };
  }, [position, step]);
  return (
    <View className="flex-1 overflow-hidden">
      <Animated.View style={{ flex: 1, flexDirection: 'row', width: width * pages.length, transform: [{ translateX: Animated.multiply(position, -width) }] }}>
        {pages.map((page, index) => (
          <View
            key={index}
            style={{ width }}
            pointerEvents={index === step ? 'auto' : 'none'}
            accessibilityElementsHidden={index !== step}
            importantForAccessibility={index === step ? 'auto' : 'no-hide-descendants'}>
            {page}
          </View>
        ))}
      </Animated.View>
    </View>
  );
}
