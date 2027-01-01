// Pantalla del ticket con QR: datos de la PC, imagen y menú de compartir del teléfono.
import React from 'react';
import { Alert, Linking, Text } from 'react-native';
import { act, create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';

import { ApiError } from '../src/api/errors';
import type { NewOrderPayload, Ticket } from '../src/api/types';
import type { Db } from '../src/db/types';
import { withFallback } from '../src/sync/fallback';
import { saveDetail } from '../src/sync/cache';
import { enqueueOrder, listOutbox, markFailed, markSent } from '../src/sync/outbox';
import { listTicketsDue } from '../src/sync/tickets';
import { createFakePc } from './helpers/fakePc';
import { createTestDb } from './helpers/testDb';

const mockUseAuth = jest.fn();
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() };
let mockSync = { version: 0 };
const mockParams = jest.fn((): Record<string, string> => ({ id: '55' }));
const mockQr = jest.fn();
const mockCapture = jest.fn();
const mockShare = jest.fn();
jest.mock('../src/auth/AuthProvider', () => ({
  useAuth: () => mockUseAuth(),
  useSync: () => mockSync,
  errorText: (e: Error) => e.message,
}));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => mockParams(),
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
import ProvisionalScreen from '../app/ticket/provisional';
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

let db: Db;

function setup(issueTicket: (id: number) => Promise<Ticket>) {
  const api = { issueTicket };
  mockUseAuth.mockReturnValue({
    timezone: 'America/Monterrey',
    user: { id: 1 },
    db,
    offline: false,
    syncNow: jest.fn(),
    refreshQueue: jest.fn(async () => {}),
    can: () => true,
    read: async (online: (c: unknown) => Promise<unknown>, cached: (d: Db, ctx: unknown) => Promise<unknown>) =>
      (await withFallback(() => online(api), () => cached(db, { now: new Date(), today: '2026-12-10' }))).data,
  });
}

const textOf = (n: ReactTestInstance) =>
  [n.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join('');
const texts = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map(textOf).join(' | ');

async function render(screen = <TicketScreen />) {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(screen);
  });
  for (let i = 0; i < 5; i += 1) await act(async () => {});
  return tree;
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockSync = { version: 0 };
  mockParams.mockReturnValue({ id: '55' });
  db = await createTestDb();
  mockQr.mockReturnValue(null);
});

describe('Ticket con QR', () => {
  it('muestra la nota de la PC y pone su código en el QR', async () => {
    const issue = jest.fn(async () => TICKET);
    setup(issue);
    const text = texts(await render());
    expect(issue).toHaveBeenCalledWith(55);
    expect(text).toContain('Folio NC-000055 · V2');
    expect(text).toContain('Nuestra garantía es la satisfacción del cliente');
    expect(text).toContain('Cliente: Clienta Ficticia');
    expect(text).toContain('2 × $300.00');
    expect(text).toContain('$600.00');
    expect(text).toContain('Transferencia $300.00');
    expect(text).toMatch(/Saldo pendiente \| \$300\.00/);
    expect(text).toContain('09/01/2030 · 12:00');
    expect(mockQr).toHaveBeenCalledWith(expect.objectContaining({ value: 'token-ficticio-de-prueba' }));
  });

  it('Mandar imagen del ticket toma la imagen del ticket y abre el menú de compartir', async () => {
    setup(async () => TICKET);
    mockCapture.mockResolvedValue('file:///ticket.png');
    mockShare.mockResolvedValue(undefined);
    const tree = await render();
    let button: ReactTestInstance | null = tree.root.findAllByType(Text).find((t) => textOf(t) === 'Mandar imagen del ticket') ?? null;
    while (button && typeof button.props.onPress !== 'function') button = button.parent;
    await act(async () => {
      await button?.props.onPress();
    });
    expect(mockCapture).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ format: 'png' }));
    expect(mockShare).toHaveBeenCalledWith('file:///ticket.png', expect.objectContaining({ mimeType: 'image/png' }));
  });

  it('abre el chat de la clienta con los datos escritos, y avisa si no se pudo', async () => {
    setup(async () => TICKET);
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const tree = await render();
    let button: ReactTestInstance | null = tree.root.findAllByType(Text).find((t) => textOf(t) === 'Abrir su chat de WhatsApp') ?? null;
    while (button && typeof button.props.onPress !== 'function') button = button.parent;
    await act(async () => button?.props.onPress());
    const link = new URL(open.mock.calls[0][0]);
    expect(link.origin + link.pathname).toBe('https://wa.me/528100000009');
    expect(link.searchParams.get('text')).toContain('Folio: NC-000055\nEntrega: 09/01/2030 · 12:00\nTotal: $600.00\nPagado: $300.00\nSaldo pendiente: $300.00');
    expect(mockShare).not.toHaveBeenCalled();
    open.mockRejectedValue(new Error('sin WhatsApp'));
    await act(async () => button?.props.onPress());
    expect(texts(tree)).toContain('No se pudo abrir WhatsApp.');
    open.mockRestore();
  });

  it('sin celular a la vista solo ofrece mandar la imagen', async () => {
    setup(async () => ({ ...TICKET, phone: '' }));
    const text = texts(await render());
    expect(text).not.toContain('Abrir su chat de WhatsApp');
    expect(text).toContain('Mandar imagen del ticket');
  });

  it('sin conexión y sin copia del pedido lo dice', async () => {
    setup(async () => {
      throw new ApiError('network', null, 'Sin conexión con la PC.');
    });
    const text = texts(await render());
    expect(text).toContain('Sin conexión con la PC.');
    expect(mockQr).not.toHaveBeenCalled();
  });

  it('sin conexión, con copia del pedido, da un comprobante provisional sin QR', async () => {
    mockParams.mockReturnValue({ id: '7' });
    await saveDetail(db, createFakePc().order(), new Date().toISOString());
    setup(async () => {
      throw new ApiError('network', null, 'Sin conexión con la PC.');
    });
    const text = texts(await render());
    expect(text).toContain('COMPROBANTE PROVISIONAL');
    expect(text).toContain('Folio NC-000007');
    expect(text).toMatch(/Saldo pendiente \| \$600\.00/);
    expect(text).not.toContain('Presenta tu código');
    expect(mockQr).not.toHaveBeenCalled();
  });

  it('el provisional se quita si la PC responde que ya no se puede', async () => {
    mockParams.mockReturnValue({ id: '7' });
    await saveDetail(db, createFakePc().order(), new Date().toISOString());
    const issue = jest.fn(async (): Promise<Ticket> => { throw new ApiError('network', null, 'Sin conexión con la PC.'); });
    setup(issue);
    const tree = await render();
    expect(texts(tree)).toContain('COMPROBANTE PROVISIONAL');
    issue.mockImplementation(async () => { throw new ApiError('conflict', 409, 'El pedido fue cancelado.'); });
    mockSync = { version: 1 };
    await act(async () => tree.update(<TicketScreen />));
    for (let i = 0; i < 5; i += 1) await act(async () => {});
    expect(texts(tree)).toContain('El pedido fue cancelado.');
    expect(texts(tree)).not.toContain('Mandar imagen del ticket');
  });
});

describe('Comprobante de un pedido que sigue en el celular', () => {
  const KEY = 'nc-prueba-provisional-01';
  const payload: NewOrderPayload = {
    client: { id: null, name: 'Clienta Ficticia', phone: '8100000009', confirm_new: false },
    items: [{ description: 'Bastilla', quantity: 1, unit_minor: 60000, catalog_id: null }],
    garments: ['Prenda 1'], due_local: '2030-01-07T12:00', notes: '', schedule_reason: '', location_id: null,
    payment: { kind: 'advance', method: 'transfer', amount_minor: 30000 }, request_key: KEY,
  };
  beforeEach(async () => {
    mockParams.mockReturnValue({ key: KEY });
    await enqueueOrder(db, 1, payload, 'Clienta Ficticia · $600.00', new Date().toISOString());
    setup(async () => TICKET);
  });

  it('muestra los importes, sin folio ni QR', async () => {
    const text = texts(await render(<ProvisionalScreen />));
    expect(text).toContain('Folio por asignar');
    expect(text).toContain('Transferencia $300.00');
    expect(text).toMatch(/Saldo pendiente \| \$300\.00/);
    expect(mockQr).not.toHaveBeenCalled();
  });

  it('si la PC lo rechaza mientras se ve, no lo manda y lo dice', async () => {
    const tree = await render(<ProvisionalScreen />);
    await markFailed(db, (await listOutbox(db, 1))[0].id, 'rejected', 'El total no es válido.', new Date().toISOString());
    let button: ReactTestInstance | null = tree.root.findAllByType(Text).find((t) => textOf(t) === 'Mandar imagen del ticket') ?? null;
    while (button && typeof button.props.onPress !== 'function') button = button.parent;
    await act(async () => button?.props.onPress());
    for (let i = 0; i < 5; i += 1) await act(async () => {});
    expect(mockShare).not.toHaveBeenCalled();
    expect(texts(tree)).toContain('El total no es válido.');
  });

  it('cuando la PC ya lo tiene, manda al ticket con QR', async () => {
    await markSent(db, (await listOutbox(db, 1))[0].id, 55, 'NC-000055', new Date().toISOString());
    const text = texts(await render(<ProvisionalScreen />));
    expect(text).toContain('NC-000055');
    expect(text).toContain('Ver ticket con QR');
    expect(text).not.toContain('Mandar imagen del ticket');
  });

  it('al mandar el ticket con QR pregunta si salió, y solo entonces quita el aviso', async () => {
    await markSent(db, (await listOutbox(db, 1))[0].id, 55, 'NC-000055', new Date().toISOString());
    mockParams.mockReturnValue({ id: '55' });
    mockCapture.mockResolvedValue('file:///ticket.png');
    mockShare.mockResolvedValue(undefined);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render();
    let button: ReactTestInstance | null = tree.root.findAllByType(Text).find((t) => textOf(t) === 'Mandar imagen del ticket') ?? null;
    while (button && typeof button.props.onPress !== 'function') button = button.parent;
    await act(async () => button?.props.onPress());
    for (let i = 0; i < 5; i += 1) await act(async () => {});
    expect(alert).toHaveBeenCalledTimes(1);
    expect(await listTicketsDue(db, 1)).toHaveLength(1);
    await act(async () => alert.mock.calls[0][2]?.[1]?.onPress?.());
    expect(await listTicketsDue(db, 1)).toEqual([]);
  });

  it('si la PC lo rechazó, ya no se puede mandar', async () => {
    await markFailed(db, (await listOutbox(db, 1))[0].id, 'rejected', 'El total no es válido.', new Date().toISOString());
    const text = texts(await render(<ProvisionalScreen />));
    expect(text).toContain('El total no es válido.');
    expect(text).not.toContain('Mandar imagen del ticket');
  });
});
