import React from 'react';
import { Text, TextInput } from 'react-native';
import { act, create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';

import type { NcClient } from '../src/api/client';
import type { OrderDetail, OrderSummary } from '../src/api/types';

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
    setup({ home: inicioHome, orders: inicioOrders }, ['orders.read', 'orders.create', 'orders.schedule', 'prices.authorize']);
    mockUseAuth.mockReturnValue({ ...mockUseAuth(), sync: { running: false, pending: 2, needsReview: 0, lastSync: null, error: null, version: 0 } });
    const tree = await render(<InicioScreen />);
    expect(texts(tree)).toContain('2 por enviar');
    const account = tree.root.findAll((n) => n.props.accessibilityLabel === 'Tu cuenta' && typeof n.props.onPress === 'function')[0];
    await act(async () => account.props.onPress());
    expect(mockRouter.push).toHaveBeenCalledWith('/cuenta');
    await press(tree, 'Nuevo pedido');
    expect(mockRouter.push).toHaveBeenCalledWith('/nuevo-pedido');
  });

  it('Inicio sin permiso de pedidos no los ofrece', async () => {
    setup({ home: async () => ({ metrics: { pending: 0, today: 0, tomorrow: 0, overdue: 0, ready: 0, late: 0 }, day: '2026-12-09', timezone: 'x' }), orders: inicioOrders }, []);
    const text = texts(await render(<InicioScreen />));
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
    expect(texts(tree)).toContain('Sin asignar');
    expect(config).not.toHaveBeenCalled();
    await press(tree, 'Asignar');
    expect(config).toHaveBeenCalledTimes(1);
    await press(tree, 'Mesa de práctica');
    expect(moveGarments).toHaveBeenCalledWith(12, 7, 1);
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
