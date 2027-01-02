import React from 'react';
import { Alert, Text, TextInput } from 'react-native';
import { act, create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';

import type { NcClient } from '../src/api/client';
import { ApiError } from '../src/api/errors';
import type { OrderDetail, OrderSummary } from '../src/api/types';
import { pendingDeliveryFor, savePendingDelivery } from '../src/sync/deliveries';
import { clearPending, savePending } from '../src/sync/payments';
import { createTestDb } from './helpers/testDb';

const mockUseAuth = jest.fn();
const mockParams = jest.fn(() => ({}));
const mockRouter = { push: jest.fn(), navigate: jest.fn(), back: jest.fn() };

jest.mock('../src/auth/AuthProvider', () => ({
  useAuth: () => mockUseAuth(),
  useSync: () => mockUseAuth().sync,
  errorText: () => 'No se pudo conectar con la PC.',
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

// Cuenta cuántas tarjetas se dibujan.
const mockCard = jest.fn();
jest.mock('../src/components/OrderCard', () => {
  const { OrderCard } = jest.requireActual('../src/components/OrderCard');
  return { OrderCard: (props: object) => { mockCard(); return OrderCard(props); } };
});

// Pantallas (se importan después de los mocks).
/* eslint-disable import/first */
import AgendaScreen from '../app/(tabs)/agenda';
import InicioScreen from '../app/(tabs)/index';
import PedidosScreen from '../app/(tabs)/pedidos';
import PedidoScreen from '../app/pedido/[id]';
/* eslint-enable import/first */

const order = (over: Partial<OrderSummary> = {}): OrderSummary => ({
  id: 12,
  folio: 'NC-000012',
  state: 'work',
  production_stage: 'sewing',
  late: false,
  due_local: '2026-12-10T12:00',
  due_at: '2026-12-10T18:00:00.000000+00:00',
  created_at: '2026-12-08T17:00:00.000000+00:00',
  name: 'Clienta Ficticia',
  summary: 'Ajuste de cintura',
  locations: 'DEMO-01',
  ...over,
});

const detail = (over: Partial<OrderDetail> = {}): OrderDetail => ({
  ...order(),
  client_id: 1,
  created_by: 1,
  updated_at: '2026-12-08T17:00:00.000000+00:00',
  version: 1,
  notes: '',
  garments: [{ id: 1, label: 'Vestido', location_id: 1, delivered_at: null, location: 'Mesa de práctica', code: 'DEMO-01' }],
  units: [
    { id: 1, garment_id: 1, assigned_to: null, started_at: null, completed_at: '2026-12-09T10:00', description: 'Ajuste de cintura', notes: '', garment: 'Vestido', worker: null, completed_name: null },
    { id: 2, garment_id: 1, assigned_to: null, started_at: null, completed_at: null, description: 'Bastilla', notes: 'Corta', garment: 'Vestido', worker: 'Ana', completed_name: null },
  ],
  phone: '0000000001',
  measurements: 'Cintura: 70 cm',
  total_minor: 45000,
  paid_minor: 22500,
  balance_minor: 22500,
  movements: [],
  ...over,
});

function setup(api: Partial<NcClient>, permissions: string[] = ['orders.read', 'agenda.read']) {
  mockUseAuth.mockReturnValue({
    user: { id: 1, name: 'Usuario Demo', roleLabel: 'Dirección operativa', permissions: {} },
    day: '2026-12-09',
    timezone: 'America/Monterrey',
    request: (call: (c: NcClient) => Promise<unknown>) => call(api as NcClient),
    read: (call: (c: NcClient) => Promise<unknown>) => call(api as NcClient),
    can: (permission: string) => permissions.includes(permission),
    offline: false,
    db: null,
    sync: { running: false, pending: 0, needsReview: 0, lastSync: null, error: null, version: 0 },
    syncNow: jest.fn(),
    refreshQueue: jest.fn(),
  });
}

const mounted: ReactTestRenderer[] = [];

async function render(element: React.ReactElement): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(element);
  });
  mounted.push(tree);
  await act(async () => {}); // deja terminar la carga
  return tree;
}

const textOf = (node: ReactTestInstance) =>
  [node.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join('');
const texts = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map(textOf).join(' | ');

async function press(tree: ReactTestRenderer, label: string) {
  let node: ReactTestInstance | null = tree.root.findAllByType(Text).find((t) => textOf(t) === label) ?? null;
  if (!node) throw new Error(`No se encontró "${label}"`);
  while (node && typeof node.props.onPress !== 'function') node = node.parent;
  if (!node) throw new Error(`"${label}" no se puede presionar`);
  const target = node;
  await act(async () => {
    await target.props.onPress();
  });
  await act(async () => {}); // deja terminar la carga que dispara
}

// La primera pantalla tarda en compilarse.
jest.setTimeout(30000);

afterEach(() => {
  // Desmontar detiene las cargas que sigan vivas.
  for (const tree of mounted.splice(0)) act(() => tree.unmount());
});

beforeEach(() => {
  jest.clearAllMocks();
  mockParams.mockReturnValue({});
});

describe('pantallas de la Fase 1', () => {
  const inicioHome = async () => ({ metrics: { pending: 5, today: 2, tomorrow: 1, overdue: 3, ready: 4, late: 3 }, day: '2026-12-09', timezone: 'x' });
  const inicioOrders = jest.fn(async () => ({
    orders: [
      order({ id: 21, due_local: '2026-12-09T16:00', name: 'Clienta Tarde', state: 'ready', production_stage: 'ready' }),
      order({ id: 20, due_local: '2026-12-09T10:30', name: 'Clienta Temprano' }),
    ],
    more: false,
  }));

  const account = (tree: ReactTestRenderer) =>
    tree.root.findAll((n) => n.props.accessibilityLabel === 'Tu cuenta' && typeof n.props.onPress === 'function')[0];

  it('Inicio muestra saludo, día y contadores', async () => {
    setup({ home: inicioHome, orders: inicioOrders });
    const text = texts(await render(<InicioScreen />));
    expect(text).toContain('Hola, Usuario Demo');
    expect(text).toContain('miércoles 9 de diciembre');
    for (const part of ['Al día', 'Entregas de hoy', '1 lista · 1 en taller', '1/2', '3 entregas atrasadas', 'Hoy, por hora', 'Mañana: 1 entrega']) {
      expect(text).toContain(part);
    }
    for (const gone of ['Pedidos pendientes', 'Listos para recoger', 'Agenda de entregas', 'Sincronizar ahora', 'Nuevo pedido']) {
      expect(text).not.toContain(gone);
    }
  });

  it('Inicio ordena las entregas de hoy por hora, abre el pedido y el aviso lleva a las atrasadas', async () => {
    setup({ home: inicioHome, orders: inicioOrders });
    const tree = await render(<InicioScreen />);
    const text = texts(tree);
    expect(inicioOrders).toHaveBeenCalledWith({ state: 'today', page: 1 });
    expect(text.indexOf('10:30')).toBeLessThan(text.indexOf('16:00'));
    expect(text.indexOf('Clienta Temprano')).toBeLessThan(text.indexOf('Clienta Tarde'));
    expect(text).toContain('En taller');
    expect(text).toContain('Lista');
    await press(tree, 'Clienta Temprano');
    expect(mockRouter.push).toHaveBeenCalledWith('/pedido/20');
    await press(tree, '3 entregas atrasadas');
    expect(mockRouter.navigate).toHaveBeenCalledWith({ pathname: '/pedidos', params: { state: 'overdue', t: expect.any(String) } });
  });

  it('Inicio abre la cuenta desde su botón, que dice lo que falta por enviar', async () => {
    setup({ home: inicioHome, orders: inicioOrders });
    mockUseAuth.mockReturnValue({ ...mockUseAuth(), sync: { running: false, pending: 2, needsReview: 0, lastSync: null, error: null, version: 0 } });
    const tree = await render(<InicioScreen />);
    expect(texts(tree)).toContain('2 por enviar');
    await act(async () => account(tree).props.onPress());
    expect(mockRouter.push).toHaveBeenCalledWith('/cuenta');
  });

  it('Inicio avisa lo que la PC rechazó, los tickets por mandar y la meta de la semana', async () => {
    const salesWeek = async () => ({ from: '2026-12-07', to: '2026-12-13', new_orders: 1, contracted_minor: 90000, received_minor: 0, expense_minor: 0, profit_minor: 0, goal_minor: 120000, days: [] });
    setup({ home: inicioHome, orders: inicioOrders, salesWeek }, ['orders.read', 'sales.read', 'tickets.issue']);
    mockUseAuth.mockReturnValue({ ...mockUseAuth(), sync: { running: false, pending: 2, needsReview: 1, tickets: 1, lastSync: null, error: null, version: 0 } });
    const text = texts(await render(<InicioScreen />));
    expect(text).toContain('1 por revisar');
    expect(text).not.toContain('Al día');
    expect(text).toContain('Falta mandar 1 ticket con QR');
    expect(text).toContain('Meta de la semana | 75 %');
  });

  it('Inicio sin permiso de pedidos no los ofrece', async () => {
    setup({ home: async () => ({ metrics: { pending: 0, today: 0, tomorrow: 0, overdue: 0, ready: 0, late: 0 }, day: '2026-12-09', timezone: 'x' }), orders: inicioOrders }, []);
    const tree = await render(<InicioScreen />);
    const text = texts(tree);
    // La cuenta (y cerrar sesión) siempre se alcanza desde la esquina.
    await act(async () => account(tree).props.onPress());
    expect(mockRouter.push).toHaveBeenCalledWith('/cuenta');
    expect(text).toContain('no tiene pedidos para consultar');
    expect(text).not.toContain('Entregas de hoy');
    expect(text).not.toContain('Hoy, por hora');
    expect(inicioOrders).not.toHaveBeenCalled();
  });

  it('Inicio muestra el error de conexión y pide deslizar, sin botón', async () => {
    setup({ home: async () => { throw new Error('sin red'); } });
    const text = texts(await render(<InicioScreen />));
    expect(text).toContain('No se pudo conectar con la PC.');
    expect(text).toContain('Desliza hacia abajo para volver a intentar.');
    expect(text).not.toContain('Reintentar');
  });

  it('Pedidos lista tarjetas con su avance y marca el chip del filtro que manda Inicio', async () => {
    mockParams.mockReturnValue({ state: 'today', t: '1' });
    const orders = jest.fn(async () => ({ orders: [order(), order({ id: 13, folio: 'NC-000013', name: 'Otra Clienta', late: true, state: 'ready', production_stage: 'ready' })], more: true }));
    setup({ orders });
    const tree = await render(<PedidosScreen />);
    const text = texts(tree);
    for (const part of ['NC-000012', 'Clienta Ficticia', 'Ajuste de cintura', '10 dic · 12:00', 'DEMO-01', 'Recibido', 'Costura', 'Listo', 'Entregado']) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain('Siguiente');
    expect(orders).toHaveBeenCalledWith({ q: '', state: 'today', page: 1 });
    const selected = (label: string) =>
      tree.root.findAll((n) => n.props.accessibilityState && n.findAllByType(Text).some((t) => textOf(t) === label))[0].props.accessibilityState.selected;
    expect(selected('Hoy')).toBe(true);
    expect(selected('Todos')).toBe(false);
    // Tocar el chip activo vuelve a Todos.
    await press(tree, 'Hoy');
    expect(orders).toHaveBeenLastCalledWith({ q: '', state: undefined, page: 1 });
  });

  it('Pedidos muestra "Mañana ✕" cuando Inicio manda mañana y lo quita al tocarlo', async () => {
    mockParams.mockReturnValue({ state: 'tomorrow', t: '1' });
    const orders = jest.fn(async () => ({ orders: [], more: false }));
    setup({ orders });
    const tree = await render(<PedidosScreen />);
    expect(orders).toHaveBeenCalledWith({ q: '', state: 'tomorrow', page: 1 });
    await press(tree, 'Mañana ✕');
    expect(texts(tree)).not.toContain('Mañana');
    expect(orders).toHaveBeenLastCalledWith({ q: '', state: undefined, page: 1 });
  });

  it('escribir en el buscador no vuelve a dibujar las tarjetas en cada letra', async () => {
    setup({ orders: async () => ({ orders: Array.from({ length: 10 }, (_, i) => order({ id: i + 1 })), more: false }) });
    const tree = await render(<PedidosScreen />);
    expect(mockCard).toHaveBeenCalled();
    mockCard.mockClear();
    const input = tree.root.findByType(TextInput);
    for (const text of ['c', 'cl', 'cli', 'clie', 'clien']) await act(async () => input.props.onChangeText(text));
    expect(mockCard).toHaveBeenCalledTimes(0);
  });

  it('Pedidos sin resultados dice "Sin coincidencias"', async () => {
    setup({ orders: async () => ({ orders: [], more: false }) });
    expect(texts(await render(<PedidosScreen />))).toContain('Sin coincidencias');
  });

  it('Pedidos suma la página siguiente al llegar al final y vuelve a la primera con Inicio o al deslizar', async () => {
    mockParams.mockReturnValue({ state: 'today', t: '1' });
    const orders = jest.fn(async ({ page = 1 }: { page?: number }) => ({
      orders: [order({ id: page, name: `Página ${page}` })],
      more: page < 2,
    }));
    setup({ orders });
    const tree = await render(<PedidosScreen />);
    const list = () => tree.root.findAll((n) => typeof n.props.onEndReached === 'function')[0];
    const pages = () => orders.mock.calls.map(([query]) => query.page);
    expect(texts(tree)).toContain('Página 1');

    // Repetir el filtro desde Inicio no vuelve a pedir la primera página.
    mockParams.mockReturnValue({ state: 'today', t: '2' });
    await act(async () => tree.update(<PedidosScreen />));
    expect(pages()).toEqual([1]);

    // Llegar al final dos veces seguidas pide la página 2 una sola vez y la agrega abajo.
    await act(async () => {
      list().props.onEndReached();
      list().props.onEndReached();
    });
    expect(pages()).toEqual([1, 2]);
    expect(texts(tree)).toContain('Página 1');
    expect(texts(tree)).toContain('Página 2');
    await act(async () => list().props.onEndReached()); // ya no hay más
    expect(pages()).toEqual([1, 2]);

    // Otra entrada desde Inicio vuelve a la primera página.
    mockParams.mockReturnValue({ state: 'today', t: '3' });
    await act(async () => tree.update(<PedidosScreen />));
    expect(texts(tree)).toContain('Página 1');
    expect(texts(tree)).not.toContain('Página 2');

    // Con la página 2 otra vez abajo, deslizar hacia abajo lee desde la primera.
    await act(async () => list().props.onEndReached());
    expect(texts(tree)).toContain('Página 2');
    await act(async () => list().props.refreshControl.props.onRefresh());
    expect(pages()).toEqual([1, 2, 2, 1]);
    expect(texts(tree)).not.toContain('Página 2');
  });

  it('Pedidos muestra la fila de filtros sin cobros y el chip activo vuelve a Todos', async () => {
    const orders = jest.fn(async () => ({ orders: [], more: false }));
    setup({ orders }, ['orders.read', 'sales.read']);
    const tree = await render(<PedidosScreen />);
    const text = texts(tree);
    for (const chip of ['Todos', 'Hoy', 'Atrasados', 'En taller', 'Sin lugar', 'Listos']) expect(text).toContain(chip);
    for (const gone of ['Pendientes de cobro', 'Por cobrar', 'Siguiente']) expect(text).not.toContain(gone);
    await press(tree, 'Atrasados');
    expect(orders).toHaveBeenLastCalledWith({ q: '', state: 'overdue', page: 1 });
    await press(tree, 'Atrasados');
    expect(orders).toHaveBeenLastCalledWith({ q: '', state: undefined, page: 1 });
  });

  it('Sin lugar deja solo pedidos sin hacer y sin ubicación, todos de una vez', async () => {
    const orders = jest.fn(async ({ page }: { page?: number }) =>
      page === 1
        ? { orders: [order({ id: 20, name: 'Clienta sin lugar', locations: null }), order({ id: 21, name: 'Clienta con lugar' })], more: true }
        : { orders: [order({ id: 22, name: 'Clienta sin lugar dos', locations: null })], more: false },
    );
    setup({ orders });
    const tree = await render(<PedidosScreen />);
    await press(tree, 'Sin lugar');
    const text = texts(tree);
    expect(orders).toHaveBeenCalledWith({ q: '', state: 'pending', page: 2 });
    expect(text).toContain('Clienta sin lugar');
    expect(text).toContain('Clienta sin lugar dos');
    expect(text).not.toContain('Clienta con lugar');
    // Ya vino todo: llegar al final no pide más.
    const calls = orders.mock.calls.length;
    await act(async () => tree.root.findAll((n) => typeof n.props.onEndReached === 'function')[0].props.onEndReached());
    expect(orders).toHaveBeenCalledTimes(calls);
  });

  it('Detalle muestra datos, avance, ubicación y dinero', async () => {
    mockParams.mockReturnValue({ id: '12' });
    setup({ order: async () => detail() });
    const text = texts(await render(<PedidoScreen />));
    for (const part of ['NC-000012', 'Clienta Ficticia', '0000000001', '10/12/2026 · 12:00', 'Cintura: 70 cm', 'Ajuste de cintura — Vestido', 'Bastilla — Vestido', 'Asignado a Ana', '1/3', 'Mesa de práctica', '$450.00', '$225.00', 'Saldo pendiente']) {
      expect(text).toContain(part);
    }
  });

  it('Detalle sin permiso de cobro no muestra importes ni teléfono', async () => {
    mockParams.mockReturnValue({ id: '12' });
    const hidden = detail();
    delete hidden.total_minor;
    delete hidden.paid_minor;
    delete hidden.balance_minor;
    delete hidden.phone;
    setup({ order: async () => hidden });
    const text = texts(await render(<PedidoScreen />));
    expect(text).not.toContain('Saldo pendiente');
    expect(text).not.toContain('0000000001');
    expect(text).toContain('NC-000012');
  });

  it('Detalle ofrece Registrar cobro solo con permiso y saldo', async () => {
    mockParams.mockReturnValue({ id: '12' });
    setup({ order: async () => detail() }, ['orders.read', 'payments.create']);
    const tree = await render(<PedidoScreen />);
    expect(texts(tree)).toContain('Registrar cobro');
    let node = tree.root.findAllByType(Text).find((t) => t.props.children === 'Registrar cobro') ?? null;
    while (node && typeof node.props.onPress !== 'function') node = node.parent;
    act(() => node?.props.onPress());
    expect(mockRouter.push).toHaveBeenCalledWith('/cobro/12');
    setup({ order: async () => detail({ balance_minor: 0 }) }, ['orders.read', 'payments.create']);
    expect(texts(await render(<PedidoScreen />))).not.toContain('Registrar cobro');
    setup({ order: async () => detail() });
    expect(texts(await render(<PedidoScreen />))).not.toContain('Registrar cobro');
  });

  it('Detalle de un pedido que no existe muestra el error', async () => {
    mockParams.mockReturnValue({ id: '999' });
    setup({ order: async () => { throw new Error('404'); } });
    expect(texts(await render(<PedidoScreen />))).toContain('Desliza hacia abajo para volver a intentar.');
  });

  it('Detalle asigna la ubicación con la versión del pedido', async () => {
    mockParams.mockReturnValue({ id: '12' });
    const unplaced = detail({ garments: [{ id: 1, label: 'Prenda 1', location_id: null, delivered_at: null, location: null, code: null }] });
    const moveGarments = jest.fn(async () => detail());
    const config = jest.fn(async () => ({
      locations: [{ id: 7, code: 'DEMO-01', label: 'Mesa de práctica', kind: 'pending' as const, active: 1 }],
      catalog: [],
      workers: [],
    }));
    setup({ order: async () => unplaced, config, moveGarments }, ['orders.read', 'locations.move']);
    const tree = await render(<PedidoScreen />);
    // Las ubicaciones están a la vista, sin abrir nada antes.
    expect(texts(tree)).toContain('Sin asignar');
    expect(texts(tree)).toContain('Rack Recibido');
    expect(texts(tree)).not.toContain('Rack de pedidos listos');
    await press(tree, 'Mesa de práctica');
    expect(moveGarments).toHaveBeenCalledWith(12, 7, 1);
  });

  describe('alta de estantes', () => {
    const ADMIN = ['orders.read', 'locations.move', 'settings.manage'];
    const empty = { locations: [], catalog: [], workers: [] };

    it('Administración agrega un estante y queda a la vista para asignarlo', async () => {
      mockParams.mockReturnValue({ id: '12' });
      let saved: Awaited<ReturnType<NcClient['config']>> = empty;
      const addLocation = jest.fn(async (spot: Parameters<NcClient['addLocation']>[0]) => (saved = { ...empty, locations: [{ id: 9, active: 1, ...spot }] }));
      const moveGarments = jest.fn(async () => detail());
      setup({ order: async () => detail(), config: async () => saved, addLocation, moveGarments }, ADMIN);
      const tree = await render(<PedidoScreen />);
      await press(tree, 'Agregar estante');
      await act(async () => tree.root.findByType(TextInput).props.onChangeText(' a1 '));
      await press(tree, 'Guardar estante');
      expect(addLocation).toHaveBeenCalledWith({ code: 'Recibido A1', label: 'Recibido A1', kind: 'pending' });
      await press(tree, 'A1');
      expect(moveGarments).toHaveBeenCalledWith(12, 9, 1);
    });

    it('si la PC lo rechaza dice por qué y conserva lo escrito', async () => {
      mockParams.mockReturnValue({ id: '12' });
      const addLocation = async () => { throw new ApiError('conflict', 409, 'Ya existe una opción con ese código o nombre.'); };
      setup({ order: async () => detail(), config: async () => empty, addLocation }, ADMIN);
      const tree = await render(<PedidoScreen />);
      await press(tree, 'Agregar estante');
      await act(async () => tree.root.findByType(TextInput).props.onChangeText('A1'));
      await press(tree, 'Guardar estante');
      expect(texts(tree)).toContain('Ya existe una opción con ese código o nombre.');
      expect(tree.root.findByType(TextInput).props.value).toBe('A1');
    });

    it('sin permiso no se ofrece y dice a quién pedirlo', async () => {
      mockParams.mockReturnValue({ id: '12' });
      setup({ order: async () => detail(), config: async () => empty }, ['orders.read', 'locations.move']);
      const text = texts(await render(<PedidoScreen />));
      expect(text).not.toContain('Agregar estante');
      expect(text).toContain('Pide a Administración');
    });
  });

  describe('avance y entrega', () => {
    const WORKER = ['orders.read', 'services.complete', 'orders.change', 'locations.move', 'deliveries.confirm'];
    const config = async () => ({
      locations: [
        { id: 1, code: 'DEMO-01', label: 'Lunes', kind: 'pending' as const, active: 1 },
        { id: 9, code: 'DEMO-09', label: 'Listos 1', kind: 'ready' as const, active: 1 },
      ],
      catalog: [],
      workers: [],
    });
    const finished = detail().units.map((u) => ({ ...u, completed_at: '2026-12-09T10:00' }));
    beforeEach(() => mockParams.mockReturnValue({ id: '12' }));
    afterEach(() => jest.restoreAllMocks());

    it('Marcar terminado avisa a la PC y la revisión aparece con lo que ella contestó', async () => {
      const after = detail({ version: 2, units: finished });
      const order = jest.fn(async () => detail());
      const changeUnit = jest.fn(async () => { order.mockResolvedValue(after); return after; });
      const approveReview = jest.fn(async () => detail({ version: 3, state: 'review', units: finished }));
      setup({ order, config, changeUnit, approveReview }, WORKER);
      const tree = await render(<PedidoScreen />);
      expect(texts(tree)).not.toContain('Aprobar revisión');
      await press(tree, 'Marcar terminado');
      expect(changeUnit).toHaveBeenCalledWith(12, 2, 'complete', 1);
      expect(texts(tree)).not.toContain('Marcar terminado');
      await press(tree, 'Aprobar revisión');
      expect(approveReview).toHaveBeenCalledWith(12, 2); // versión nueva, no la del inicio
      expect(texts(tree)).toContain('Marcar listo donde está');
    });

    it('con la revisión hecha, tocar el rack deja listo el pedido; el estante solo lo mueve', async () => {
      const markReady = jest.fn(async () => detail({ state: 'ready', version: 2, units: finished }));
      const moveGarments = jest.fn(async () => detail({ state: 'review', units: finished }));
      setup({ order: async () => detail({ state: 'review', units: finished }), config, markReady, moveGarments }, WORKER);
      const tree = await render(<PedidoScreen />);
      await press(tree, 'Lunes'); // ya está ahí: no manda nada
      expect(moveGarments).not.toHaveBeenCalled();
      await press(tree, 'Listos 1');
      expect(markReady).toHaveBeenCalledWith(12, 9, 1);
      expect(moveGarments).not.toHaveBeenCalled();
    });

    it('antes de la revisión, tocar el rack solo mueve las prendas', async () => {
      const markReady = jest.fn();
      const moveGarments = jest.fn(async () => detail({ version: 2 }));
      setup({ order: async () => detail(), config, markReady, moveGarments }, WORKER);
      await press(await render(<PedidoScreen />), 'Listos 1');
      expect(moveGarments).toHaveBeenCalledWith(12, 9, 1);
      expect(markReady).not.toHaveBeenCalled();
    });

    it('con un cobro por confirmar no cambia el pedido, para que la PC no rechace el cobro', async () => {
      const db = await createTestDb();
      const payment = {
        userId: 1, orderId: 12, folio: 'NC-000012',
        payload: { kind: 'partial' as const, method: 'cash' as const, amount_minor: 1000, reference: '', version: 1, request_key: 'nc-prueba-espera-0001' },
      };
      await savePending(db, payment);
      const changeUnit = jest.fn(async () => detail({ version: 2 }));
      setup({ order: async () => detail(), config, changeUnit }, WORKER);
      mockUseAuth.mockReturnValue({ ...mockUseAuth(), db });
      const tree = await render(<PedidoScreen />);
      await press(tree, 'Marcar terminado');
      expect(changeUnit).not.toHaveBeenCalled();
      expect(texts(tree)).toContain('Hay un cobro de este pedido por confirmar');
      await clearPending(db, 12, payment);
      await press(tree, 'Marcar terminado');
      expect(changeUnit).toHaveBeenCalledTimes(1);
    });

    it('dos toques seguidos mandan un solo cambio', async () => {
      const changeUnit = jest.fn(async () => detail({ version: 2 }));
      setup({ order: async () => detail(), config, changeUnit }, WORKER);
      const tree = await render(<PedidoScreen />);
      let node: ReactTestInstance | null = tree.root.findAllByType(Text).find((t) => textOf(t) === 'Marcar terminado') ?? null;
      while (node && typeof node.props.onPress !== 'function') node = node.parent;
      const tap = node?.props.onPress as () => void;
      await act(async () => { tap(); tap(); });
      expect(changeUnit).toHaveBeenCalledTimes(1);
    });

    it('entrega solo tras confirmar, y con saldo dice qué falta', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      const deliver = jest.fn(async () => detail({ state: 'delivered', version: 2, units: finished, balance_minor: 0 }));
      setup({ order: async () => detail({ state: 'ready', units: finished, balance_minor: 0 }), config, deliver }, WORKER);
      const tree = await render(<PedidoScreen />);
      await press(tree, 'Entregar pedido');
      expect(deliver).not.toHaveBeenCalled();
      await act(async () => alert.mock.calls[0][2]?.[1]?.onPress?.());
      expect(deliver).toHaveBeenCalledWith(12, 1, '');
      expect(texts(tree)).toContain('Salida registrada');

      setup({ order: async () => detail({ state: 'ready', units: finished }), config, deliver }, WORKER);
      const text = texts(await render(<PedidoScreen />));
      expect(text).toContain('Para entregar falta cobrar $225.00.');
      expect(text).not.toContain('Entregar pedido');
      expect(text).not.toContain('Entregar con excepción');
    });

    it('la excepción pide motivo y lo manda', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      const deliver = jest.fn(async () => detail({ state: 'delivered', version: 2 }));
      setup({ order: async () => detail({ state: 'ready', units: finished }), config, deliver }, [...WORKER, 'deliveries.override']);
      const tree = await render(<PedidoScreen />);
      await press(tree, 'Entregar con excepción');
      await act(async () => tree.root.findByType(TextInput).props.onChangeText(' Paga mañana '));
      await press(tree, 'Autorizar entrega');
      await act(async () => alert.mock.calls[0][2]?.[1]?.onPress?.());
      expect(deliver).toHaveBeenCalledWith(12, 1, 'Paga mañana');
    });

    it('si otra persona lo cambió antes, muestra lo que dijo la PC y vuelve a leer el pedido', async () => {
      const order = jest.fn(async () => detail());
      const changeUnit = jest.fn(async () => { throw new ApiError('conflict', 409, 'El pedido cambió. Abre su versión actual antes de continuar.'); });
      setup({ order, config, changeUnit }, WORKER);
      const tree = await render(<PedidoScreen />);
      await press(tree, 'Marcar terminado');
      expect(texts(tree)).toContain('El pedido cambió.');
      expect(order).toHaveBeenCalledTimes(2);
    });

    it('sin conexión los cambios quedan apagados y lo explica', async () => {
      setup({ order: async () => detail(), config }, WORKER);
      mockUseAuth.mockReturnValue({ ...mockUseAuth(), offline: true });
      const tree = await render(<PedidoScreen />);
      expect(texts(tree)).toContain('Sin conexión con la PC');
      const off = tree.root.findAll((n) => n.props.accessibilityLabel?.startsWith?.('Marcar terminado') && typeof n.props.onPress === 'function');
      expect(off.length).toBeGreaterThan(0);
      expect(off.every((n) => n.props.disabled)).toBe(true);
    });

    describe('entregar sin conexión', () => {
      const ready = (over: Partial<OrderDetail> = {}) => detail({ state: 'ready', units: finished, balance_minor: 0, ...over });
      const noNetwork = jest.fn(async () => { throw new ApiError('network', null, 'sin red'); });
      let alert: jest.SpyInstance;
      beforeEach(() => { alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {}); });
      const confirm = () => act(async () => alert.mock.calls.at(-1)[2][1].onPress());
      const open = async (order: OrderDetail, offline: boolean, deliver: jest.Mock = jest.fn(noNetwork)) => {
        const db = await createTestDb();
        setup({ order: async () => order, config, deliver }, WORKER);
        const state = { ...mockUseAuth(), db, offline };
        mockUseAuth.mockReturnValue(state);
        return { db, deliver, state, show: () => render(<PedidoScreen />) };
      };

      it('la guarda en el celular, lo dice y ya no deja entregar ni mover otra vez', async () => {
        const { db, deliver, state, show } = await open(ready(), true);
        const tree = await show();
        expect(texts(tree)).toContain('la entrega se guarda en el celular');
        await press(tree, 'Entregar pedido');
        expect(alert.mock.calls[0][1]).toContain('se confirma con la PC al volver la conexión');
        expect(await pendingDeliveryFor(db, 1, 12)).toBeNull(); // todavía no confirma
        await confirm();
        expect(deliver).not.toHaveBeenCalled();
        expect(await pendingDeliveryFor(db, 1, 12)).toEqual(
          { userId: 1, orderId: 12, folio: 'NC-000012', name: 'Clienta Ficticia', version: 1, reason: '' });
        expect(state.syncNow).toHaveBeenCalledWith(false);
        expect(texts(tree)).toContain('Entrega por confirmar con la PC');
        expect(texts(tree)).not.toContain('Entregar pedido');
        const racks = tree.root.findAll((n) => n.props.accessibilityLabel === 'Rack Recibido: Lunes' && typeof n.props.onPress === 'function');
        expect(racks.length).toBeGreaterThan(0);
        expect(racks.every((n) => n.props.disabled)).toBe(true);
      });

      it('si la conexión se corta al entregar, queda guardada en vez de perderse', async () => {
        const { db, deliver, show } = await open(ready(), false);
        await press(await show(), 'Entregar pedido');
        await confirm();
        expect(deliver).toHaveBeenCalledTimes(1);
        expect(await pendingDeliveryFor(db, 1, 12)).toMatchObject({ version: 1 });
      });

      it('cobrar el saldo y entregar: la entrega espera detrás del cobro', async () => {
        const { db, deliver, show } = await open(ready({ balance_minor: 22500 }), false);
        expect(texts(await show())).toContain('Para entregar falta cobrar $225.00.');
        await savePending(db, {
          userId: 1, orderId: 12, folio: 'NC-000012',
          payload: { kind: 'settlement', method: 'cash', amount_minor: 22500, reference: '', version: 1, request_key: 'nc-prueba-saldo-0001' },
        });
        await press(await show(), 'Entregar pedido');
        await confirm();
        expect(deliver).not.toHaveBeenCalled();
        expect(await pendingDeliveryFor(db, 1, 12)).toMatchObject({ version: 1 });
      });

      it('quien no ve el saldo no entrega sin conexión', async () => {
        const hidden = ready();
        delete hidden.balance_minor;
        const { show } = await open(hidden, true);
        const tree = await show();
        expect(texts(tree)).toContain('para cambiar el pedido hay que esperar');
        let node: ReactTestInstance | null = tree.root.findAllByType(Text).find((t) => textOf(t) === 'Entregar pedido') ?? null;
        while (node && typeof node.props.onPress !== 'function') node = node.parent;
        expect(node?.props.disabled).toBe(true);
      });

      it('si la PC la rechazó dice por qué; se descarta o se vuelve a entregar', async () => {
        const deliver = jest.fn(async () => ready({ state: 'delivered', version: 3 }));
        const { db, show } = await open(ready({ version: 2 }), false, deliver);
        const rejected = { userId: 1, orderId: 12, folio: 'NC-000012', name: 'Clienta Ficticia', version: 1, reason: '', error: 'El pedido cambió.' };
        await savePendingDelivery(db, rejected);
        let tree = await show();
        expect(texts(tree)).toContain('La PC no aceptó la entrega');
        expect(texts(tree)).toContain('El pedido cambió.');
        await press(tree, 'Descartar aviso');
        await confirm();
        expect(await pendingDeliveryFor(db, 1, 12)).toBeNull();

        await savePendingDelivery(db, rejected);
        tree = await show();
        await press(tree, 'Entregar pedido');
        await confirm();
        expect(deliver).toHaveBeenCalledWith(12, 2, ''); // con la versión actual
        expect(await pendingDeliveryFor(db, 1, 12)).toBeNull();
        expect(texts(tree)).not.toContain('La PC no aceptó la entrega');
      });
    });

    it('quien solo consulta no ve botones para cambiar el pedido', async () => {
      setup({ order: async () => detail({ state: 'ready', units: finished, balance_minor: 0 }), config });
      const text = texts(await render(<PedidoScreen />));
      for (const label of ['Marcar terminado', 'Reabrir', 'Aprobar revisión', 'Marcar listo', 'Entregar pedido', 'Mover de lugar']) {
        expect(text).not.toContain(label);
      }
    });
  });

  it('Detalle sin permiso de ubicaciones no ofrece cambiarla', async () => {
    mockParams.mockReturnValue({ id: '12' });
    setup({ order: async () => detail() });
    const words = texts(await render(<PedidoScreen />)).split(' | ');
    expect(words).not.toContain('Cambiar');
    expect(words).not.toContain('Asignar');
  });

  it('Agenda muestra la semana y las entregas del día elegido', async () => {
    const agenda = jest.fn(async () => [order({ due_local: '2026-12-09T09:30', name: 'Clienta de hoy' }), order({ id: 14, due_local: '2026-12-11T16:00', name: 'Clienta del viernes' })]);
    setup({ agenda });
    const tree = await render(<AgendaScreen />);
    const text = texts(tree);
    expect(agenda).toHaveBeenCalledWith('2026-12-07', '2026-12-14');
    expect(text).toContain('Agenda | diciembre 2026');
    expect(text).toContain('desliza la semana');
    expect(text).not.toContain('Hoy'); // ya es la semana de hoy
    expect(text).toContain('Miércoles 9');
    expect(text).toContain('1 entrega');
    expect(text).toContain('Clienta de hoy');
    expect(text).not.toContain('Clienta del viernes');
    expect(text).toContain('09:30');
    await press(tree, '11');
    expect(texts(tree)).toContain('Clienta del viernes');
    expect(texts(tree)).not.toContain('Clienta de hoy');
    expect(agenda).toHaveBeenCalledTimes(1);
  });

  it('Agenda cambia de semana al deslizar la tira y vuelve con Hoy', async () => {
    const agenda = jest.fn(async () => [order({ due_local: '2026-12-16T10:00', name: 'Clienta de la otra semana' })]);
    setup({ agenda });
    const tree = await render(<AgendaScreen />);
    const strip = tree.root.findAll((n) => n.props.pagingEnabled && typeof n.props.onMomentumScrollEnd === 'function')[0];
    await act(async () => strip.props.onLayout({ nativeEvent: { layout: { width: 300 } } }));
    // Soltar en la tercera página = semana siguiente, mismo día de la semana.
    await act(async () => strip.props.onMomentumScrollEnd({ nativeEvent: { contentOffset: { x: 600, y: 0 } } }));
    await act(async () => {});
    expect(agenda).toHaveBeenLastCalledWith('2026-12-14', '2026-12-21');
    expect(texts(tree)).toContain('Miércoles 16');
    expect(texts(tree)).toContain('Clienta de la otra semana');
    await press(tree, 'Hoy');
    expect(agenda).toHaveBeenLastCalledWith('2026-12-07', '2026-12-14');
    expect(texts(tree)).toContain('Miércoles 9');
    expect(texts(tree)).not.toContain('Hoy');
  });
});
