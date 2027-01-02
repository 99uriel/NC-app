// Pantallas de la Fase 2 con SQLite de verdad (node:sqlite) y una PC falsa.
import React from 'react';
import { Alert, Text, TextInput } from 'react-native';
import { act, create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';

import type { NcClient } from '../src/api/client';
import { ApiError } from '../src/api/errors';
import type { ConfigData, NewOrderPayload, PaymentPayload } from '../src/api/types';
import type { Db } from '../src/db/types';
import { emptyDraft, buildPayload } from '../src/orders/draft';
import { saveClients } from '../src/sync/cache';
import { savePendingDelivery } from '../src/sync/deliveries';
import { savePendingExpense } from '../src/sync/expenses';
import { enqueueOrder, listOutbox, markFailed, markSent } from '../src/sync/outbox';
import { savePending } from '../src/sync/payments';
import { clearTicketDue, listTicketsDue } from '../src/sync/tickets';
import { createTestDb } from './helpers/testDb';

const mockUseAuth = jest.fn();
const mockRouter = { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), replace: jest.fn() };

jest.mock('../src/auth/AuthProvider', () => ({
  useAuth: () => mockUseAuth(),
  useSync: () => mockUseAuth().sync,
  errorText: () => 'No se pudo conectar con la PC.',
}));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => ({}),
    useFocusEffect: (callback: () => void | (() => void)) => useEffect(callback, [callback]),
  };
});
const mockOpen = jest.fn();
jest.mock('@react-native-community/datetimepicker', () => ({ DateTimePickerAndroid: { open: (o: unknown) => mockOpen(o) } }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View, SafeAreaProvider: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});

/* eslint-disable import/first */
import NuevoPedidoScreen from '../app/nuevo-pedido';
import PendientesScreen from '../app/pendientes';
import CuentaScreen from '../app/cuenta';
import { SyncStatus } from '../src/components/SyncStatus';
import { TabIsland } from '../src/components/TabIsland';
import { TicketsNotice } from '../src/components/TicketsNotice';
/* eslint-enable import/first */

const SALE = ['orders.create', 'orders.schedule', 'prices.authorize'];
// Lunes futuro: la fecha de entrega nunca queda en el pasado al correr la prueba.
const DAY = '2030-01-07';
const CONFIG: ConfigData = {
  locations: [{ id: 7, code: 'DEMO-01', label: 'Mesa de práctica', kind: 'pending', active: 1 }],
  catalog: [
    { id: 3, name: 'Bastilla', active: 1 },
    { id: 4, name: 'Servicio retirado', active: 0 },
  ],
  workers: [],
};

let db: Db;

function setup(over: Record<string, unknown> = {}, permissions: string[] = SALE, api: Partial<NcClient> = {}) {
  const full: Partial<NcClient> = { config: async () => CONFIG, searchClients: async () => [], ...api };
  const state = {
    user: { id: 1, name: 'Usuario Demo', permissions: {} },
    day: DAY,
    timezone: 'America/Monterrey',
    db,
    offline: false,
    read: (call: (c: NcClient) => Promise<unknown>) => call(full as NcClient),
    can: (permission: string) => permissions.includes(permission),
    sync: { running: false, pending: 0, needsReview: 0, lastSync: null, error: null, version: 0 },
    syncNow: jest.fn(async () => {}),
    refreshQueue: jest.fn(async () => {}),
    ...over,
  };
  mockUseAuth.mockReturnValue(state);
  return state;
}

const mounted: ReactTestRenderer[] = [];
async function render(element: React.ReactElement): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(element);
  });
  mounted.push(tree);
  await act(async () => {});
  return tree;
}

const textOf = (node: ReactTestInstance) =>
  [node.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join('');
const texts = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map(textOf).join(' | ');

function button(tree: ReactTestRenderer, label: string) {
  let node: ReactTestInstance | null = tree.root.findAllByType(Text).find((t) => textOf(t) === label) ?? null;
  if (!node) throw new Error(`No se encontró el botón "${label}"`);
  while (node && typeof node.props.onPress !== 'function') node = node.parent;
  if (!node) throw new Error(`"${label}" no se puede presionar`);
  return node.props.onPress as () => void;
}

async function press(tree: ReactTestRenderer, label: string) {
  const onPress = button(tree, label);
  await act(async () => {
    onPress();
  });
}

async function type(tree: ReactTestRenderer, label: string, value: string) {
  const input = tree.root.findAllByType(TextInput).find((n) => n.props.accessibilityLabel === label);
  if (!input) throw new Error(`No se encontró el campo "${label}"`);
  await act(async () => {
    input.props.onChangeText(value);
  });
}

// Simula elegir en el calendario o el reloj del teléfono.
async function pick(tree: ReactTestRenderer, label: 'Día de entrega' | 'Hora de entrega', date: Date) {
  mockOpen.mockImplementationOnce((o: { onChange: (e: { type: string }, d?: Date) => void }) => o.onChange({ type: 'set' }, date));
  const node = tree.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
  await act(async () => {
    node.props.onPress();
  });
}

const fieldValue = (tree: ReactTestRenderer, label: string) =>
  tree.root.findAllByType(TextInput).find((n) => n.props.accessibilityLabel === label)?.props.value;

jest.setTimeout(30000);

beforeEach(async () => {
  jest.clearAllMocks();
  db = await createTestDb();
});

afterEach(() => {
  for (const tree of mounted.splice(0)) act(() => tree.unmount());
});

async function fillValidOrder(tree: ReactTestRenderer) {
  await type(tree, 'Nombre de la clienta', 'Clienta Ficticia');
  await type(tree, 'Celular de la clienta', '81 0000 0009');
  await press(tree, 'Continuar');
  await type(tree, 'Servicio 1', 'basti');
  await press(tree, 'Bastilla');
  await type(tree, 'Precio 1', '300');
  await press(tree, '12:00');
}

// Paso en el que va el pedido, según el indicador de arriba.
const stepOf = (tree: ReactTestRenderer) =>
  tree.root.findAll((n) => /^Paso \d/.test(n.props.accessibilityLabel ?? '') && n.props.accessibilityState?.selected)[0].props.accessibilityLabel;

describe('Nuevo pedido', () => {
  it('sugiere servicios activos al escribir y muestra el horario, sin medidas, motivo ni ubicación', async () => {
    setup();
    const tree = await render(<NuevoPedidoScreen />);
    await type(tree, 'Servicio 1', 'basti');
    expect(texts(tree)).toContain('Bastilla');
    await type(tree, 'Servicio 1', 'servicio');
    expect(texts(tree)).not.toContain('Servicio retirado'); // inactivo en la PC
    const text = texts(tree);
    expect(text).toContain('lunes 7 de enero');
    expect(text).toContain('domingo cerrado');
    for (const gone of ['Medidas', 'Motivo de horario especial', 'Ubicación de las prendas', 'Mesa de práctica', 'una por renglón']) {
      expect(text).not.toContain(gone);
    }
  });

  it('el celular es de México: solo 10 números', async () => {
    setup();
    const tree = await render(<NuevoPedidoScreen />);
    expect(texts(tree)).toContain('+52 México');
    await type(tree, 'Celular de la clienta', '(81) 0000-0009 99');
    expect(fieldValue(tree, 'Celular de la clienta')).toBe('8100000009');
    expect(texts(tree)).toContain('10/10');
  });

  it('llena el precio del catálogo y, si se cambia, pide el motivo que exige la PC', async () => {
    setup({}, SALE, { config: async () => ({ ...CONFIG, catalog: [{ id: 3, name: 'Bastilla', active: 1, unit_minor: 25050 }] }) });
    const tree = await render(<NuevoPedidoScreen />);
    await fillValidOrder(tree); // escribe 300 en el precio
    await press(tree, 'Continuar');
    expect(stepOf(tree)).toBe('Paso 2 de 4: Servicio');
    expect(texts(tree)).toContain('El precio de Bastilla en la PC es $250.50. Escribe el motivo del cambio.');
    expect(await listOutbox(db, 1)).toHaveLength(0);
    await type(tree, 'Motivo del precio 1', 'Tela gruesa');
    await press(tree, 'Continuar');
    await press(tree, '50 %');
    await press(tree, 'Guardar pedido');
    const [item] = await listOutbox(db, 1);
    expect((JSON.parse(item.payload) as NewOrderPayload).items[0]).toMatchObject({ unit_minor: 30000, price_reason: 'Tela gruesa' });
  });

  it('al elegir un servicio con tarifa pone su precio, sin tocar uno ya escrito', async () => {
    setup({}, SALE, { config: async () => ({ ...CONFIG, catalog: [{ id: 3, name: 'Bastilla', active: 1, unit_minor: 25050 }] }) });
    const tree = await render(<NuevoPedidoScreen />);
    await type(tree, 'Servicio 1', 'basti');
    await press(tree, 'Bastilla');
    expect(fieldValue(tree, 'Precio 1')).toBe('250.50');
    expect(fieldValue(tree, 'Motivo del precio 1')).toBeUndefined();
    await type(tree, 'Precio 1', '260');
    await type(tree, 'Servicio 1', 'basti');
    await press(tree, 'Bastilla');
    expect(fieldValue(tree, 'Precio 1')).toBe('260');
  });

  it('el tabulador de la PC se ve completo con precios y al elegir pone nombre y precio', async () => {
    setup({}, SALE, { config: async () => ({ ...CONFIG, catalog: [
      { id: 3, name: 'Bastilla', active: 1, unit_minor: 25050 },
      { id: 4, name: 'Servicio retirado', active: 0, unit_minor: 100 },
      { id: 5, name: 'Parche', active: 1, unit_minor: null },
    ] }) });
    const tree = await render(<NuevoPedidoScreen />);
    expect(texts(tree)).toContain('Bastilla | $250.50 | Parche | Sin precio');
    expect(texts(tree)).not.toContain('Servicio retirado');
    await type(tree, 'Servicio 1', 'Otra cosa');
    expect(texts(tree)).not.toContain('Sin precio'); // al escribir se esconde
    await type(tree, 'Precio 1', '99');
    await press(tree, 'Ver tabulador');
    await press(tree, 'Bastilla');
    expect(fieldValue(tree, 'Servicio 1')).toBe('Bastilla');
    expect(fieldValue(tree, 'Precio 1')).toBe('250.50');
    expect(texts(tree)).toContain('Ver tabulador'); // se cierra solo
    expect(texts(tree)).not.toContain('Sin precio');
  });

  it('la ayuda 50 % llena el anticipo con la mitad del total', async () => {
    setup();
    const tree = await render(<NuevoPedidoScreen />);
    await fillValidOrder(tree);
    expect(texts(tree)).toContain('Total | $300.00');
    await press(tree, 'Continuar');
    await press(tree, '50 %');
    expect(fieldValue(tree, 'Anticipo')).toBe('150');
  });

  it('guarda en la cola de envíos, manda a sincronizar y abre Pendientes', async () => {
    const state = setup();
    const tree = await render(<NuevoPedidoScreen />);
    await fillValidOrder(tree);
    await press(tree, 'Agregar detalle');
    expect(texts(tree)).toContain('Puede aparecer en tickets emitidos desde la PC.');
    await type(tree, 'Detalle del servicio 1', 'Acabado a mano');
    await press(tree, 'Agregar notas del taller');
    await type(tree, 'Notas', 'Largo: 90 cm');
    await press(tree, 'Continuar');
    await press(tree, '50 %');
    await press(tree, 'Guardar pedido');

    const [item] = await listOutbox(db, 1);
    expect(item.status).toBe('pending');
    expect(item.label).toBe('Clienta Ficticia · $300.00');
    const payload = JSON.parse(item.payload) as NewOrderPayload;
    expect(payload.client).toEqual({ id: null, name: 'Clienta Ficticia', phone: '8100000009', confirm_new: false });
    expect(payload.items).toEqual([{ description: 'Bastilla', quantity: 1, unit_minor: 30000, catalog_id: 3, notes: 'Acabado a mano' }]);
    expect(payload.notes).toBe('Largo: 90 cm');
    expect(payload.payment).toEqual({ kind: 'advance', method: 'cash', amount_minor: 15000 });
    expect(payload.due_local).toBe('2030-01-07T12:00');
    expect(payload.location_id).toBeNull();
    expect(state.refreshQueue).toHaveBeenCalled();
    expect(state.syncNow).toHaveBeenCalledWith(false);
    expect(mockRouter.replace).toHaveBeenCalledWith('/pendientes');
  });

  it('si la PC lo recibe al momento, abre el ticket para mandarlo', async () => {
    const syncNow = jest.fn(async () => {
      const [item] = await listOutbox(db, 1);
      await markSent(db, item.id, 55, 'NC-000055', new Date().toISOString());
    });
    setup({ syncNow }, [...SALE, 'tickets.issue']);
    const tree = await render(<NuevoPedidoScreen />);
    await fillValidOrder(tree);
    await press(tree, 'Continuar');
    await press(tree, '50 %');
    await press(tree, 'Guardar pedido');
    expect(mockRouter.replace).toHaveBeenCalledWith('/ticket/55?nuevo=1');
  });

  it('si tocan dos veces y falla la conexión después de encolar, abre el comprobante una sola vez', async () => {
    const refreshQueue = jest.fn().mockRejectedValue(new Error('No se pudo leer el conteo'));
    const syncNow = jest.fn().mockRejectedValue(new Error('No se pudo confirmar la respuesta'));
    setup({ refreshQueue, syncNow }, [...SALE, 'tickets.issue']);
    const tree = await render(<NuevoPedidoScreen />);
    await fillValidOrder(tree);
    await press(tree, 'Continuar');
    await press(tree, '50 %');
    const save = button(tree, 'Guardar pedido');
    await act(async () => {
      save();
      save();
    });
    expect(await listOutbox(db, 1)).toHaveLength(1);
    expect(syncNow).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/ticket\/provisional\?key=nc-.+&nuevo=1$/));
  });

  it('si ya está sin conexión, abre el comprobante antes de que termine el intento de sincronizar', async () => {
    const syncNow = jest.fn(() => new Promise<void>(() => {}));
    setup({ offline: true, syncNow }, [...SALE, 'tickets.issue']);
    const tree = await render(<NuevoPedidoScreen />);
    await fillValidOrder(tree);
    await press(tree, 'Continuar');
    await press(tree, '50 %');
    await press(tree, 'Guardar pedido');
    expect(syncNow).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/ticket\/provisional\?key=nc-.+&nuevo=1$/));
    expect(await listOutbox(db, 1)).toHaveLength(1);
  });

  it('la confirmación tardía no cambia de pantalla si ya se salió del formulario', async () => {
    let finish = () => {};
    const syncNow = jest.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    setup({ syncNow }, [...SALE, 'tickets.issue']);
    const tree = await render(<NuevoPedidoScreen />);
    await fillValidOrder(tree);
    await press(tree, 'Continuar');
    await press(tree, '50 %');
    await press(tree, 'Guardar pedido');
    expect(syncNow).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
    mounted.splice(mounted.indexOf(tree), 1);
    await act(async () => finish());
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(await listOutbox(db, 1)).toHaveLength(1);
  });

  it('si la PC no responde en 3 segundos, no se queda esperando: da el comprobante provisional', async () => {
    const syncNow = jest.fn(() => new Promise<void>(() => {})); // la PC nunca contesta
    setup({ syncNow }, [...SALE, 'tickets.issue']);
    const tree = await render(<NuevoPedidoScreen />);
    await fillValidOrder(tree);
    await press(tree, 'Continuar');
    await press(tree, '50 %');
    await press(tree, 'Guardar pedido');
    expect(texts(tree)).toContain('Enviando a la PC…');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 3200));
    });
    expect(mockRouter.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/ticket\/provisional\?key=nc-.+&nuevo=1$/));
    expect((await listOutbox(db, 1))[0].status).toBe('pending'); // ya quedó guardado en el celular
  });

  it('si la PC lo rechaza no da comprobante: va a Pendientes', async () => {
    const syncNow = jest.fn(async () => {
      const [item] = await listOutbox(db, 1);
      await markFailed(db, item.id, 'conflict', 'Ya hay un cliente con ese nombre o celular.', new Date().toISOString());
    });
    setup({ syncNow }, [...SALE, 'tickets.issue']);
    const tree = await render(<NuevoPedidoScreen />);
    await fillValidOrder(tree);
    await press(tree, 'Continuar');
    await press(tree, '50 %');
    await press(tree, 'Guardar pedido');
    expect(mockRouter.replace).toHaveBeenCalledWith('/pendientes');
  });

  it('sin permiso de tickets va a Pendientes aunque ya se haya enviado', async () => {
    const syncNow = jest.fn(async () => {
      const [item] = await listOutbox(db, 1);
      await markSent(db, item.id, 55, 'NC-000055', new Date().toISOString());
    });
    setup({ syncNow });
    const tree = await render(<NuevoPedidoScreen />);
    await fillValidOrder(tree);
    await press(tree, 'Continuar');
    await press(tree, '50 %');
    await press(tree, 'Guardar pedido');
    expect(mockRouter.replace).toHaveBeenCalledWith('/pendientes');
  });

  it('el día se elige en el calendario del teléfono', async () => {
    setup();
    const tree = await render(<NuevoPedidoScreen />);
    await fillValidOrder(tree);
    await press(tree, 'Continuar');
    await press(tree, '50 %');
    await pick(tree, 'Día de entrega', new Date(2030, 0, 8, 9, 0));
    expect(texts(tree)).toContain('martes 8 de enero');
    // Cancelar el selector no cambia nada.
    mockOpen.mockImplementationOnce((o: { onChange: (e: { type: string }) => void }) => o.onChange({ type: 'dismissed' }));
    const node = tree.root.findAll((n) => n.props.accessibilityLabel === 'Día de entrega' && typeof n.props.onPress === 'function')[0];
    await act(async () => node.props.onPress());
    await press(tree, 'Guardar pedido');
    const [item] = await listOutbox(db, 1);
    expect((JSON.parse(item.payload) as NewOrderPayload).due_local).toBe('2030-01-08T12:00');
  });

  it('no guarda si faltan datos y dice qué falta', async () => {
    setup();
    const tree = await render(<NuevoPedidoScreen />);
    await press(tree, 'Continuar');
    expect(stepOf(tree)).toBe('Paso 1 de 4: Clienta');
    expect(texts(tree)).toContain('Escribe el nombre de la clienta');
    expect(texts(tree)).toContain(' (!)');
    expect(await listOutbox(db, 1)).toHaveLength(0);
    // Al corregir, el aviso se quita.
    await type(tree, 'Nombre de la clienta', 'Clienta Ficticia');
    expect(texts(tree)).not.toContain('Escribe el nombre de la clienta');
  });

  it('otra hora se elige en el reloj; fuera de horario no guarda', async () => {
    setup();
    const tree = await render(<NuevoPedidoScreen />);
    await fillValidOrder(tree);
    await pick(tree, 'Hora de entrega', new Date(2030, 0, 7, 20, 0));
    expect(texts(tree)).toContain('20:00');
    await press(tree, 'Continuar');
    expect(stepOf(tree)).toBe('Paso 2 de 4: Servicio');
    expect(texts(tree)).toContain('fuera del horario');
    expect(await listOutbox(db, 1)).toHaveLength(0);
    await pick(tree, 'Hora de entrega', new Date(2030, 0, 7, 13, 30));
    await press(tree, 'Continuar');
    await press(tree, '50 %');
    await press(tree, 'Guardar pedido');
    const [item] = await listOutbox(db, 1);
    expect((JSON.parse(item.payload) as NewOrderPayload).due_local).toBe('2030-01-07T13:30');
  });

  it('avanza por ventanas, resume el pedido en Cobro y regresa sin perder lo escrito', async () => {
    setup();
    const tree = await render(<NuevoPedidoScreen />);
    await fillValidOrder(tree);
    await press(tree, 'Continuar');
    expect(stepOf(tree)).toBe('Paso 3 de 4: Cobro');
    expect(texts(tree)).toContain('1 × Bastilla');
    const label = (text: string) => tree.root.findAll((n) => n.props.accessibilityLabel === text && typeof n.props.onPress === 'function')[0];
    await act(async () => label('Volver').props.onPress());
    expect(stepOf(tree)).toBe('Paso 2 de 4: Servicio');
    expect(mockRouter.back).not.toHaveBeenCalled();
    await act(async () => label('Cantidad 1: agregar uno').props.onPress());
    expect(texts(tree)).toContain('2 × Bastilla');
    await act(async () => label('Paso 1 de 4: Clienta, hecho').props.onPress());
    expect(fieldValue(tree, 'Nombre de la clienta')).toBe('Clienta Ficticia');
    await act(async () => label('Volver').props.onPress());
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('avisa de clienta duplicada y solo guarda si se confirma que es otra', async () => {
    await saveClients(db, [{ id: 5, name: 'Clienta Ficticia', phone: '8100000001' }], new Date().toISOString());
    setup();
    const tree = await render(<NuevoPedidoScreen />);
    await fillValidOrder(tree);
    expect(texts(tree)).toContain('ya está registrada');
    expect(stepOf(tree)).toBe('Paso 1 de 4: Clienta'); // no avanza hasta aclararlo
    await press(tree, 'Es otra clienta');
    await press(tree, 'Continuar');
    await press(tree, 'Continuar');
    await press(tree, '50 %');
    await press(tree, 'Guardar pedido');
    const [item] = await listOutbox(db, 1);
    expect((JSON.parse(item.payload) as NewOrderPayload).client.confirm_new).toBe(true);
  });

  it('elegir una clienta de la búsqueda usa su registro', async () => {
    setup({}, SALE, { searchClients: async () => [{ id: 9, name: 'Clienta Registrada', phone: '8100000002' }] });
    const tree = await render(<NuevoPedidoScreen />);
    await type(tree, 'Nombre de la clienta', 'Clienta Reg');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400)); // espera la búsqueda
    });
    expect(texts(tree)).toContain('Clienta Registrada · 8100000002');
    await type(tree, 'Nombre de la clienta', 'Otra búsqueda');
    expect(texts(tree)).not.toContain('Clienta Registrada · 8100000002');
    await type(tree, 'Nombre de la clienta', 'Clienta Reg');
    await press(tree, 'Clienta Registrada · 8100000002');
    await press(tree, 'Continuar');
    await type(tree, 'Servicio 1', 'Bastilla');
    await type(tree, 'Precio 1', '300');
    await press(tree, '12:00');
    await press(tree, 'Continuar');
    await press(tree, 'Pago completo');
    await press(tree, 'Guardar pedido');
    const payload = JSON.parse((await listOutbox(db, 1))[0].payload) as NewOrderPayload;
    expect(payload.client).toEqual({ id: 9, name: 'Clienta Registrada', phone: '8100000002', confirm_new: false });
    expect(payload.payment).toEqual({ kind: 'complete', method: 'cash', amount_minor: 30000 });
  });

  it('sin permiso de venta no muestra el formulario', async () => {
    setup({}, ['orders.read']);
    const text = texts(await render(<NuevoPedidoScreen />));
    expect(text).toContain('no tiene permiso para registrar pedidos');
    expect(text).not.toContain('Guardar pedido');
  });
});

async function queue(label: string, key: string) {
  const draft = {
    ...emptyDraft(DAY),
    clientName: label,
    clientPhone: '8100000003',
    lines: [{ description: 'Bastilla', quantity: '1', price: '100', notes: '' }],
    advance: '50',
    dueTime: '12:00',
  };
  const payload = buildPayload(draft, { catalog: [], now: new Date(), timezone: 'America/Monterrey', requestKey: key });
  return enqueueOrder(db, 1, payload, label, new Date().toISOString());
}

describe('Pendientes por enviar', () => {
  it('lista la cola con su estado y ofrece reintentar lo rechazado', async () => {
    await queue('Clienta Uno', 'nc-prueba-uno-0001');
    const bad = await queue('Clienta Dos', 'nc-prueba-dos-0002');
    await markFailed(db, bad, 'rejected', 'Datos inválidos', new Date().toISOString());
    const state = setup();
    const tree = await render(<PendientesScreen />);
    const text = texts(tree);
    expect(text).toContain('Clienta Uno');
    expect(text).toContain('Por enviar');
    expect(text).toContain('Rechazado por la PC');
    expect(text).toContain('Datos inválidos');

    await press(tree, 'Reintentar');
    const items = await listOutbox(db, 1);
    expect(items.find((i) => i.id === bad)?.status).toBe('pending');
    expect(state.refreshQueue).toHaveBeenCalled();
    expect(state.syncNow).toHaveBeenCalledWith(false);
  });

  it('descartar pide confirmación y borra solo ese pedido', async () => {
    await queue('Clienta Uno', 'nc-prueba-uno-0001');
    const bad = await queue('Clienta Dos', 'nc-prueba-dos-0002');
    await markFailed(db, bad, 'conflict', 'Clienta duplicada', new Date().toISOString());
    setup();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<PendientesScreen />);
    expect(texts(tree)).toContain('Conflicto');
    await press(tree, 'Descartar');
    expect(await listOutbox(db, 1)).toHaveLength(2); // todavía no: falta confirmar
    const buttons = alert.mock.calls[0][2] ?? [];
    await act(async () => {
      await buttons.find((b) => b.style === 'destructive')?.onPress?.();
    });
    const left = await listOutbox(db, 1);
    expect(left.map((i) => i.label)).toEqual(['Clienta Uno']);
  });

  it('clienta duplicada: ofrece enviarla como nueva tras confirmar', async () => {
    const id = await queue('Clienta Tres', 'nc-prueba-tres-0003');
    await markFailed(db, id, 'conflict', 'Ya hay un cliente con ese nombre o celular. Selecciónalo o confirma que es una persona distinta.', new Date().toISOString());
    const state = setup();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = await render(<PendientesScreen />);
    await press(tree, 'Es otra clienta: enviar como nueva');
    const buttons = alert.mock.calls[0][2] ?? [];
    await act(async () => {
      await buttons.find((b) => b.text === 'Es otra clienta')?.onPress?.();
    });
    const [item] = await listOutbox(db, 1);
    expect(item.status).toBe('pending');
    expect((JSON.parse(item.payload) as NewOrderPayload).client.confirm_new).toBe(true);
    expect(item.request_key).not.toBe('nc-prueba-tres-0003');
    expect(state.syncNow).toHaveBeenCalledWith(false);
  });

  it('lo que falta enviar ofrece el comprobante provisional solo con permiso', async () => {
    await queue('Clienta Uno', 'nc-prueba-uno-0001');
    setup({}, ['tickets.issue']);
    await press(await render(<PendientesScreen />), 'Comprobante provisional');
    expect(mockRouter.push).toHaveBeenCalledWith('/ticket/provisional?key=nc-prueba-uno-0001');
    setup({}, []);
    expect(texts(await render(<PendientesScreen />))).not.toContain('Comprobante provisional');
  });

  it('avisa de quién falta el ticket con QR hasta que se confirma', async () => {
    const id = await queue('Clienta Uno', 'nc-prueba-uno-0001');
    await markSent(db, id, 55, 'NC-000055', new Date().toISOString());
    const state = setup({}, ['tickets.issue']);
    const tree = await render(<PendientesScreen />);
    expect(texts(tree)).toContain('Falta mandar su ticket con QR · NC-000055');
    expect(texts(tree)).not.toContain('Enviado · NC-000055'); // no sale dos veces
    await press(tree, 'Mandar ticket');
    expect(mockRouter.push).toHaveBeenCalledWith('/ticket/55');
    await press(tree, 'Ya lo mandé');
    expect(await listTicketsDue(db, 1)).toEqual([]);
    expect(state.refreshQueue).toHaveBeenCalled();
    setup({}, []);
    await markSent(db, id, 55, 'NC-000055', new Date().toISOString());
    expect(texts(await render(<PendientesScreen />))).not.toContain('Falta mandar');
  });

  it('Inicio avisa cuántos tickets faltan, solo a quien puede darlos', async () => {
    const sync = { running: false, pending: 0, needsReview: 0, tickets: 2, lastSync: null, error: null, version: 0 };
    setup({ sync }, ['tickets.issue']);
    const tree = await render(<TicketsNotice />);
    await press(tree, 'Falta mandar 2 tickets con QR');
    expect(mockRouter.push).toHaveBeenCalledWith('/pendientes');
    setup({ sync }, []);
    expect(texts(await render(<TicketsNotice />))).toBe('');
    setup({ sync: { ...sync, tickets: 0 } }, ['tickets.issue']);
    expect(texts(await render(<TicketsNotice />))).toBe('');
  });

  it('lo ya enviado ofrece mandar el ticket solo con permiso', async () => {
    const id = await queue('Clienta Uno', 'nc-prueba-uno-0001');
    await markSent(db, id, 55, 'NC-000055', new Date().toISOString());
    await clearTicketDue(db, 1, 55);
    setup({}, ['tickets.issue']);
    const tree = await render(<PendientesScreen />);
    expect(texts(tree)).toContain('Enviado · NC-000055');
    await press(tree, 'Mandar ticket');
    expect(mockRouter.push).toHaveBeenCalledWith('/ticket/55');

    setup();
    expect(texts(await render(<PendientesScreen />))).not.toContain('Mandar ticket');
  });

  it('al sincronizar se actualiza sin quitar la lista (no vuelve a la ruedita)', async () => {
    await queue('Clienta Uno', 'nc-prueba-uno-0003');
    const state = setup();
    const tree = await render(<PendientesScreen />);
    expect(texts(tree)).toContain('Clienta Uno');
    mockUseAuth.mockReturnValue({ ...state, sync: { ...state.sync, version: 1 } });
    act(() => tree.update(<PendientesScreen />));
    expect(texts(tree)).toContain('Clienta Uno'); // en el mismo instante, sin ruedita
    await act(async () => {});
  });

  it('también lista los cobros y gastos que la PC rechazó y lleva a revisarlos', async () => {
    await savePending(db, { userId: 1, orderId: 77, folio: 'NC-000077', error: 'El pedido cambió.',
      payload: { kind: 'partial', method: 'cash', amount_minor: 15000, reference: '', version: 2, request_key: 'nc-cobro-rechazado-01' } satisfies PaymentPayload });
    await savePendingExpense(db, { userId: 1, error: 'Categoría inválida.',
      payload: { category: 'Hilos', date: DAY, amount_minor: 8000, request_key: 'nc-gasto-rechazado-01' } });
    await savePendingExpense(db, { userId: 1, payload: { category: 'Agujas', date: DAY, amount_minor: 1000, request_key: 'nc-gasto-pendiente-01' } });
    setup();
    const tree = await render(<PendientesScreen />);
    const text = texts(tree);
    expect(text).toContain('Cobro de NC-000077');
    expect(text).toContain('El pedido cambió.');
    expect(text).toContain('Gasto: Hilos');
    expect(text).not.toContain('Agujas'); // el que solo espera conexión no se muestra como rechazado
    await press(tree, 'Revisar cobro');
    expect(mockRouter.push).toHaveBeenCalledWith('/cobro/77');
    await press(tree, 'Revisar gasto');
    expect(mockRouter.push).toHaveBeenCalledWith('/gasto');
  });

  it('lista las entregas que van en camino y las que la PC rechazó', async () => {
    const delivery = { userId: 1, folio: 'NC-000077', name: 'Clienta Uno', version: 2, reason: '' };
    await savePendingDelivery(db, { ...delivery, orderId: 77 });
    await savePendingDelivery(db, { ...delivery, orderId: 78, folio: 'NC-000078', name: 'Clienta Dos', error: 'El pedido cambió.' });
    setup();
    const tree = await render(<PendientesScreen />);
    const text = texts(tree);
    for (const part of ['Entrega de NC-000077 · Clienta Uno', 'Por enviar', 'Entrega de NC-000078 · Clienta Dos', 'Rechazado por la PC', 'El pedido cambió.']) {
      expect(text).toContain(part);
    }
    await press(tree, 'Revisar entrega');
    expect(mockRouter.push).toHaveBeenCalledWith('/pedido/78');
  });

  it('sin nada capturado lo dice', async () => {
    setup();
    expect(texts(await render(<PendientesScreen />))).toContain('No hay pedidos capturados');
  });
});

describe('Cerrar sesión', () => {
  it('Tu cuenta dice cómo va la sincronización, lleva a Pendientes y se cierra al tocar fuera', async () => {
    setup({ serverUrl: 'http://100.64.0.1:8000' });
    let tree = await render(<CuentaScreen />);
    let text = texts(tree);
    expect(text).toContain('Usuario Demo');
    expect(text).toContain('Todo al día');
    expect(text).toContain('Última sincronización: nunca · nada por enviar');
    expect(text).toContain('En línea');
    expect(text).toContain('http://100.64.0.1:8000');
    await press(tree, 'Ver pendientes por enviar');
    expect(mockRouter.push).toHaveBeenCalledWith('/pendientes');
    const backdrop = tree.root.findAll((n) => n.props.accessibilityLabel === 'Cerrar' && typeof n.props.onPress === 'function')[0];
    act(() => backdrop.props.onPress());
    expect(mockRouter.back).toHaveBeenCalledTimes(1);

    setup({ sync: { running: false, pending: 2, needsReview: 1, lastSync: null, error: null, version: 0 } });
    expect(texts(await render(<CuentaScreen />))).toContain('2 por enviar · 1 por revisar');
    setup({ offline: true, sync: { running: false, pending: 2, needsReview: 0, lastSync: null, error: null, version: 0 } });
    tree = await render(<CuentaScreen />);
    text = texts(tree);
    expect(text).toContain('Sin conexión | Última sincronización: nunca · 2 por enviar');
    expect(text).not.toContain('En línea');
  });

  it('sin nada por subir, cierra; con capturas pendientes, avisa y espera la confirmación', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const logout = jest.fn(async () => {});
    setup({ logout });
    const tree = await render(<CuentaScreen />);
    await press(tree, 'Cerrar sesión');
    expect(logout).toHaveBeenCalledTimes(1);

    await queue('Clienta Uno', 'nc-prueba-salir-0001');
    await press(tree, 'Cerrar sesión');
    expect(logout).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0][1]).toContain('Falta 1 captura por subir');
    alert.mock.calls[0][2]?.find((b) => b.style === 'destructive')?.onPress?.();
    expect(logout).toHaveBeenCalledTimes(2);
  });
});

describe('Indicador de sincronización', () => {
  it('muestra sin conexión, lo pendiente y la última sincronización', async () => {
    setup({
      offline: true,
      sync: { running: false, pending: 2, needsReview: 1, lastSync: null, error: null, version: 0 },
    });
    const tree = await render(<SyncStatus />);
    const text = texts(tree);
    expect(text).toContain('Sin conexión · 2 por enviar · 1 por revisar');
    expect(text).toContain('Revisa que Tailscale esté encendido en el celular.');
    expect(text).toContain('Última sincronización: nunca');
    expect(text).not.toContain('Sincronizar ahora'); // sin botón: se jala la lista de Pendientes
  });

  it('en Pendientes, jalar hacia abajo sube lo capturado y baja lo nuevo', async () => {
    await queue('Clienta Uno', 'nc-prueba-jalar-0001');
    const state = setup();
    const tree = await render(<PendientesScreen />);
    const list = tree.root.findAll((n) => n.props.refreshControl !== undefined)[0];
    act(() => list.props.refreshControl.props.onRefresh());
    expect(state.syncNow).toHaveBeenCalledWith();
  });

  it('mientras sincroniza lo dice', async () => {
    setup({ sync: { running: true, pending: 0, needsReview: 0, lastSync: null, error: null, version: 0 } });
    const text = texts(await render(<SyncStatus />));
    expect(text).toContain('En línea');
    expect(text).toContain('Sincronizando…');
  });

  it('una lectura sin conexión no rompe la pantalla de pedido nuevo', async () => {
    setup({}, SALE, {
      config: async () => {
        throw new ApiError('network', null, 'sin red');
      },
    });
    const text = texts(await render(<NuevoPedidoScreen />));
    expect(text).toContain('Continuar');
  });
});

describe('isla de pestañas', () => {
  const NAMES = ['index', 'pedidos', 'agenda', 'ventas'];
  const island = () => {
    const props = {
      state: { index: 0, routes: NAMES.map((name) => ({ key: name, name })) },
      navigation: { emit: () => ({ defaultPrevented: false }), navigate: jest.fn() },
    };
    return <TabIsland {...(props as unknown as Parameters<typeof TabIsland>[0])} />;
  };
  const plus = (tree: ReactTestRenderer) =>
    tree.root.findAll((n) => n.props.accessibilityLabel === 'Nuevo pedido' && typeof n.props.onPress === 'function');

  it('el círculo del centro abre un pedido nuevo', async () => {
    setup({}, [...SALE, 'orders.read', 'agenda.read', 'sales.read']);
    const tree = await render(island());
    expect(texts(tree)).toBe('Inicio | Pedidos | Agenda | Ventas');
    await act(async () => plus(tree)[0].props.onPress());
    expect(mockRouter.push).toHaveBeenCalledWith('/nuevo-pedido');
  });

  it('quien no registra ventas no ve el círculo ni las pestañas sin permiso', async () => {
    setup({}, ['orders.read', 'agenda.read']);
    const tree = await render(island());
    expect(texts(tree)).toBe('Inicio | Pedidos | Agenda');
    expect(plus(tree)).toHaveLength(0);
  });
});
