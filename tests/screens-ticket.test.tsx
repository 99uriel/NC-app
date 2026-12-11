// Pantalla del ticket con QR: datos de la PC, imagen y menú de compartir del teléfono.
import React from 'react';
import { Text } from 'react-native';
import { act, create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';

import { ApiError } from '../src/api/errors';
import type { Ticket } from '../src/api/types';

const mockUseAuth = jest.fn();
const mockQr = jest.fn();
const mockCapture = jest.fn();
const mockShare = jest.fn();
jest.mock('../src/auth/AuthProvider', () => ({
  useAuth: () => mockUseAuth(),
  errorText: (e: Error) => e.message,
}));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
    useLocalSearchParams: () => ({ id: '55' }),
    useFocusEffect: (callback: () => void | (() => void)) => useEffect(callback, [callback]),
  };
});
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View, SafeAreaProvider: View };
});
jest.mock('react-native-qrcode-svg', () => (props: unknown) => mockQr(props));
jest.mock('react-native-view-shot', () => ({ captureRef: (...args: unknown[]) => mockCapture(...args) }));
jest.mock('expo-sharing', () => ({ shareAsync: (...args: unknown[]) => mockShare(...args) }));

/* eslint-disable import/first */
import TicketScreen from '../app/ticket/[id]';
/* eslint-enable import/first */

const TICKET: Ticket = {
  token: 'token-ficticio-de-prueba',
  order_id: 55,
  version: 2,
  kind: 'order',
  folio: 'NC-000055',
  name: 'Clienta Ficticia',
  phone: '8100000009',
  received_at: '2030-01-07T15:00:00Z',
  due_local: '2030-01-09T12:00',
  total_minor: 60000,
  paid_minor: 30000,
  balance_minor: 30000,
  garments: 2,
  items: [{ description: 'Bastilla pantalón', quantity: 2, unit_minor: 30000 }],
  payments: [{ amount_minor: 30000, method: 'transfer', received_at: '2030-01-07T15:00:00Z' }],
};

function setup(issueTicket: (id: number) => Promise<Ticket>) {
  const api = { issueTicket };
  mockUseAuth.mockReturnValue({
    timezone: 'America/Monterrey',
    request: (call: (c: unknown) => Promise<unknown>) => call(api),
  });
}

const textOf = (n: ReactTestInstance) =>
  [n.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join('');
const texts = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map(textOf).join(' | ');

async function render() {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<TicketScreen />);
  });
  await act(async () => {});
  return tree;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockQr.mockReturnValue(null);
});

describe('Ticket con QR', () => {
  it('muestra la nota de la PC y pone su código en el QR', async () => {
    const issue = jest.fn(async () => TICKET);
    setup(issue);
    const text = texts(await render());
    expect(issue).toHaveBeenCalledWith(55);
    expect(text).toContain('Folio NC-000055 · V2');
    expect(text).toContain('Cliente: Clienta Ficticia');
    expect(text).toContain('2 × $300.00');
    expect(text).toContain('$600.00');
    expect(text).toContain('Transferencia $300.00');
    expect(text).toMatch(/Saldo pendiente \| \$300\.00/);
    expect(text).toContain('09/01/2030 · 12:00');
    expect(mockQr).toHaveBeenCalledWith(expect.objectContaining({ value: 'token-ficticio-de-prueba' }));
  });

  it('Mandar por WhatsApp toma la imagen del ticket y abre el menú de compartir', async () => {
    setup(async () => TICKET);
    mockCapture.mockResolvedValue('file:///ticket.png');
    mockShare.mockResolvedValue(undefined);
    const tree = await render();
    let button: ReactTestInstance | null = tree.root.findAllByType(Text).find((t) => textOf(t) === 'Mandar por WhatsApp') ?? null;
    while (button && typeof button.props.onPress !== 'function') button = button.parent;
    await act(async () => {
      await button?.props.onPress();
    });
    expect(mockCapture).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ format: 'png' }));
    expect(mockShare).toHaveBeenCalledWith('file:///ticket.png', expect.objectContaining({ mimeType: 'image/png' }));
  });

  it('sin conexión lo dice y no muestra un ticket viejo', async () => {
    setup(async () => {
      throw new ApiError('network', null, 'Sin conexión con la PC.');
    });
    const text = texts(await render());
    expect(text).toContain('Sin conexión con la PC.');
    expect(mockQr).not.toHaveBeenCalled();
  });
});
