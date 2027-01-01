import { useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput } from 'react-native';
import { Text } from '../src/components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';

import { confirmServerChange } from '../src/auth/confirmServerChange';
import { errorText, useAuth } from '../src/auth/AuthProvider';
import { colors } from '../src/theme/colors';

export default function LoginScreen() {
  const { status, db, serverUrl, startupError, lastUserName, login, loginOffline } = useAuth();
  const [address, setAddress] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState<string | null>(null);

  if (status === 'loading') {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-marfil">
        <ActivityIndicator color={colors.dorado} size="large" />
      </SafeAreaView>
    );
  }

  const shownAddress = address ?? serverUrl ?? '';

  async function submit() {
    if (submitting.current || !ready) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      if (!(await confirmServerChange(db, serverUrl, shownAddress))) return;
      await login(shownAddress, username, password);
    } catch (e) {
      setError(errorText(e));
    } finally {
      submitting.current = false;
      setPassword('');
      setBusy(false);
    }
  }

  const ready = shownAddress.trim() !== '' && username.trim() !== '' && password !== '' && !busy;

  return (
    <SafeAreaView className="flex-1 bg-marfil">
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerClassName="flex-grow justify-center p-6" keyboardShouldPersistTaps="handled">
          <Text className="text-center text-3xl font-semibold text-cafe">Nancy Couture</Text>
          <Text className="mb-8 mt-1 text-center text-base text-cafe/70">NC Operativo</Text>

          <Text className="mb-1 text-sm text-cafe">Dirección de la PC</Text>
          <TextInput
            className="mb-4 rounded-lg border border-dorado bg-crema px-3 py-3 text-cafe"
            value={shownAddress}
            onChangeText={setAddress}
            placeholder="https://192.168.1.50:8443"
            placeholderTextColor="#392B2480"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />

          <Text className="mb-1 text-sm text-cafe">Usuario</Text>
          <TextInput
            className="mb-4 rounded-lg border border-dorado bg-crema px-3 py-3 text-cafe"
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            autoCorrect={false}
          />

          <Text className="mb-1 text-sm text-cafe">Contraseña</Text>
          <TextInput
            className="mb-4 rounded-lg border border-dorado bg-crema px-3 py-3 text-cafe"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />

          {(error ?? startupError) && (
            <Text className="mb-4 text-sm text-red-800">{error ?? startupError}</Text>
          )}

          <Pressable
            onPress={submit}
            disabled={!ready}
            className={`items-center rounded-lg py-3 ${ready ? 'bg-cafe' : 'bg-cafe/40'}`}>
            {busy ? (
              <ActivityIndicator color={colors.marfil} />
            ) : (
              <Text className="text-base font-semibold text-marfil">Entrar</Text>
            )}
          </Pressable>

          {lastUserName ? (
            <Pressable
              onPress={() => { if (!submitting.current) loginOffline(); }}
              disabled={busy}
              accessibilityState={{ disabled: busy }}
              className={`mt-3 items-center rounded-lg border border-cafe py-3 ${busy ? 'opacity-50' : ''}`}>
              <Text className="text-base font-semibold text-cafe">Seguir sin conexión como {lastUserName}</Text>
              <Text className="text-xs text-cafe/60">Solo la copia del celular. Se envía al volver al Wi-Fi.</Text>
            </Pressable>
          ) : null}

          <Text className="mt-6 text-center text-xs text-cafe/60">
            La primera cuenta se crea en la PC. La contraseña no se guarda en el celular.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
