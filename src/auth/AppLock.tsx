// Bloqueo de la app con la huella, el patrón o el PIN del celular. Es una capa encima de las
// pantallas: no las desmonta, así no se pierde lo que se estaba capturando.
import * as LocalAuthentication from 'expo-local-authentication';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, View } from 'react-native';
import { Text } from '../components/Text';

// Tiempo fuera de la app antes de volver a pedir la huella.
const AWAY_MS = 60_000;

export function AppLock({ onLogout }: { onLogout: () => void }) {
  const [locked, setLocked] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  // El aviso de huella del sistema manda la app a segundo plano: eso no debe volver a bloquear.
  const asking = useRef(false);
  const lockedRef = useRef(true);
  const awaySince = useRef<number | null>(null);

  const unlock = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      const level = await LocalAuthentication.getEnrolledLevelAsync();
      setMessage(null);
      if (level === LocalAuthentication.SecurityLevel.NONE) {
        setMessage('Activa huella, patrón o PIN en el celular (Ajustes > Seguridad) para usar la app.');
        return;
      }
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Desbloquear NC Operativo',
        cancelLabel: 'Cancelar',
        disableDeviceFallback: false, // permite patrón o PIN si no hay huella
      });
      if (result.success) {
        lockedRef.current = false;
        setLocked(false);
      } else setMessage('No se desbloqueó. Vuelve a intentarlo.');
    } catch {
      setMessage('No se pudo pedir la huella. Vuelve a intentarlo.');
    } finally {
      asking.current = false;
    }
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'background' && !asking.current) awaySince.current = Date.now();
      if (next !== 'active') return;
      // Una salida corta (mandar el ticket por WhatsApp) no vuelve a pedir la huella.
      if (awaySince.current !== null && Date.now() - awaySince.current > AWAY_MS) {
        lockedRef.current = true;
        setLocked(true);
      }
      awaySince.current = null;
      if (lockedRef.current) void unlock();
    });
    return () => subscription.remove();
  }, [unlock]);

  // Al abrir, pide la huella sin esperar a que toquen el botón.
  useEffect(() => {
    const timer = setTimeout(() => void unlock(), 0);
    return () => clearTimeout(timer);
  }, [unlock]);

  if (!locked) return null;
  return (
    <View className="absolute inset-0 items-center justify-center bg-marfil p-6">
      <Text className="text-center text-3xl font-semibold text-cafe">Nancy Couture</Text>
      <Text className="mb-8 mt-1 text-center text-base text-cafe/70">App bloqueada</Text>
      <Pressable onPress={() => void unlock()} className="w-full items-center rounded-lg bg-cafe py-3">
        <Text className="text-base font-semibold text-marfil">Desbloquear</Text>
      </Pressable>
      {message ? <Text className="mt-4 text-center text-sm text-red-800">{message}</Text> : null}
      <Pressable onPress={onLogout} className="mt-6">
        <Text className="text-sm text-cafe/70">Cerrar sesión</Text>
      </Pressable>
    </View>
  );
}
