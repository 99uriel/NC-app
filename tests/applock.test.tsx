// Bloqueo con huella, patrón o PIN del celular.
import React from 'react';
import { AppState, Text } from 'react-native';
import { act, create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';

const mockLevel = jest.fn();
const mockAuthenticate = jest.fn();
jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  getEnrolledLevelAsync: () => mockLevel(),
  authenticateAsync: (options: unknown) => mockAuthenticate(options),
}));

/* eslint-disable import/first */
import { AppLock } from '../src/auth/AppLock';
/* eslint-enable import/first */

type Listener = (state: string) => void;
let appStateListener: Listener = () => {};
jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
  appStateListener = listener as Listener;
  return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>;
});

const texts = (tree: ReactTestRenderer) =>
  tree.root
    .findAllByType(Text)
    .map((n) => [n.props.children].flat().join(''))
    .join(' | ');

async function mount(onLogout = jest.fn()) {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<AppLock onLogout={onLogout} />);
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return tree;
}

beforeEach(() => jest.clearAllMocks());

describe('bloqueo de la app', () => {
  it('al abrir pide huella (con patrón o PIN de respaldo) y desbloquea', async () => {
    mockLevel.mockResolvedValue(3);
    mockAuthenticate.mockResolvedValue({ success: true });
    const tree = await mount();
    expect(mockAuthenticate).toHaveBeenCalledWith(expect.objectContaining({ disableDeviceFallback: false }));
    expect(tree.toJSON()).toBeNull();
  });

  it('si cancelan sigue bloqueada', async () => {
    mockLevel.mockResolvedValue(1);
    mockAuthenticate.mockResolvedValue({ success: false, error: 'user_cancel' });
    const tree = await mount();
    expect(texts(tree)).toContain('App bloqueada');
    expect(texts(tree)).toContain('No se desbloqueó');
  });

  it('sin huella, patrón ni PIN en el celular no deja pasar y explica qué hacer', async () => {
    mockLevel.mockResolvedValue(0);
    const tree = await mount();
    expect(mockAuthenticate).not.toHaveBeenCalled();
    expect(texts(tree)).toContain('Activa huella, patrón o PIN');
  });

  it('tras más de un minuto fuera se vuelve a bloquear y pide la huella al volver', async () => {
    mockLevel.mockResolvedValue(3);
    mockAuthenticate.mockResolvedValue({ success: true });
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const tree = await mount();
    expect(tree.toJSON()).toBeNull();
    mockAuthenticate.mockResolvedValue({ success: false });
    await act(async () => appStateListener('background'));
    clock.mockReturnValue(1_000_000 + 61_000);
    await act(async () => appStateListener('active'));
    expect(mockAuthenticate).toHaveBeenCalledTimes(2);
    expect(texts(tree)).toContain('App bloqueada');
    clock.mockRestore();
  });

  it('una salida corta (mandar el ticket por WhatsApp) no vuelve a pedir la huella', async () => {
    mockLevel.mockResolvedValue(3);
    mockAuthenticate.mockResolvedValue({ success: true });
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const tree = await mount();
    await act(async () => appStateListener('background'));
    clock.mockReturnValue(1_000_000 + 20_000);
    await act(async () => appStateListener('active'));
    expect(mockAuthenticate).toHaveBeenCalledTimes(1);
    expect(tree.toJSON()).toBeNull();
    clock.mockRestore();
  });

  it('mientras se pide la huella, ir a segundo plano no vuelve a bloquear', async () => {
    mockLevel.mockResolvedValue(3);
    let finish!: (value: { success: boolean }) => void;
    mockAuthenticate.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const tree = await mount();
    await act(async () => appStateListener('background')); // lo provoca el aviso de huella
    await act(async () => finish({ success: true }));
    expect(tree.toJSON()).toBeNull();
  });
});
