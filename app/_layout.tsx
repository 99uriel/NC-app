import '../global.css';

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { AppLock } from '../src/auth/AppLock';
import { AuthProvider, useAuth } from '../src/auth/AuthProvider';
import { confirmLogout } from '../src/auth/confirmLogout';

function Routes() {
  const { status, user, db, logout } = useAuth();
  return (
    <>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={status === 'signedIn'}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="pedido/[id]" />
          <Stack.Screen name="listos" />
          <Stack.Screen name="nuevo-pedido" />
          <Stack.Screen name="pendientes" />
          <Stack.Screen name="cobro/[id]" />
          <Stack.Screen name="ticket/[id]" />
          <Stack.Screen name="ticket/provisional" />
          <Stack.Screen name="gasto" />
          <Stack.Screen name="corte" />
        </Stack.Protected>
        <Stack.Protected guard={status !== 'signedIn'}>
          <Stack.Screen name="login" />
        </Stack.Protected>
      </Stack>
      {status === 'signedIn' ? <AppLock onLogout={() => void confirmLogout(db, user?.id, logout)} /> : null}
    </>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <Routes />
    </AuthProvider>
  );
}
