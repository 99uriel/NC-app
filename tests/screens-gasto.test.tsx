// Pantallas Registrar gasto y menú de Ventas.
import React from 'react';
import { Text, TextInput } from 'react-native';
import { act, create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';

import { ApiError } from '../src/api/errors';
import type { ExpensePayload } from '../src/api/types';
import type { Db } from '../src/db/types';
import { listPendingExpenses } from '../src/sync/expenses';
import { createTestDb } from './helpers/testDb';

const mockUseAuth = jest.fn();
const mockPush = jest.fn();
const mockOpen = jest.fn();
jest.mock('../src/auth/AuthProvider', () => ({
  useAuth: () => mockUseAuth(),
  useSync: () => mockUseAuth().sync,
  errorText: () => 'No se pudo conectar con la PC.',
}));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ push: mockPush, back: jest.fn() }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (callback: () => void | (() => void)) => useEffect(callback, [callback]),
  };
});
jest.mock('@react-native-community/datetimepicker', () => ({ DateTimePickerAndroid: { open: (o: unknown) => mockOpen(o) } }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View, SafeAreaProvider: View };
});

/* eslint-disable import/first */
import VentasScreen from '../app/(tabs)/ventas';
import GastoScreen from '../app/gasto';
/* eslint-enable import/first */

let db: Db;
let online = true;
const sent: ExpensePayload[] = [];

function setup(permissions = ['expenses.manage'], extra: object = {}) {
  const api = {
    addExpense: async (p: ExpensePayload) => {
      if (!online) throw new ApiError('network', null, 'sin red');
      sent.push(p);
      return { id: sent.length };
    },
    ...extra,
  };
  const state = {
    user: { id: 1 },
    db,
    day: '2026-12-10',
    timezone: 'America/Monterrey',
    can: (p: string) => permissions.includes(p),
    request: (call: (c: unknown) => Promise<unknown>) => call(api),
    read: (call: (c: unknown) => Promise<unknown>) => call(api),
    refreshQueue: jest.fn(async () => {}),
    sync: { running: false, pending: 0, needsReview: 0, lastSync: null, error: null, version: 0 },
  };
  mockUseAuth.mockReturnValue(state);
  return state;
}

const textOf = (n: ReactTestInstance) =>
  [n.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join('');
const texts = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map(textOf).join(' | ');
async function render(element: React.ReactElement) {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(element);
  });
  await act(async () => {});
  return tree;
}
function button(tree: ReactTestRenderer, label: string) {
  const up = (t: ReactTestInstance) => {
    let n: ReactTestInstance | null = t;
    while (n && typeof n.props.onPress !== 'function') n = n.parent;
    return n;
  };
  const target = tree.root.findAllByType(Text).filter((t) => textOf(t) === label).map(up).find(Boolean);
  if (!target) throw new Error(`No se encontró el botón "${label}"`);
  return target.props.onPress as () => void;
}
async function press(tree: ReactTestRenderer, label: string) {
  const onPress = button(tree, label);
  await act(async () => {
    onPress();
  });
}
async function type(tree: ReactTestRenderer, label: string, value: string) {
  const input = tree.root.findAllByType(TextInput).find((n) => n.props.accessibilityLabel === label);
  await act(async () => input?.props.onChangeText(value));
}

jest.setTimeout(30000);
beforeEach(async () => {
  jest.clearAllMocks();
  sent.length = 0;
  online = true;
  db = await createTestDb();
});

describe('Registrar gasto', () => {
  it('guarda el gasto en la PC con la fecha elegida en el calendario', async () => {
    setup();
    const tree = await render(<GastoScreen />);
    expect(texts(tree)).toContain('jueves 10 de diciembre');
    await press(tree, 'Materiales');
    await press(tree, 'Transferencia');
    await type(tree, 'Concepto del gasto', 'Hilos');
    await type(tree, 'Monto del gasto', '150');
    mockOpen.mockImplementationOnce((o: { onChange: (e: { type: string }, d: Date) => void }) => o.onChange({ type: 'set' }, new Date(2026, 11, 9, 12)));
    const date = tree.root.findAll((n) => n.props.accessibilityLabel === 'Fecha del gasto' && typeof n.props.onPress === 'function')[0];
    await act(async () => date.props.onPress());
    await press(tree, 'Guardar gasto');
    expect(sent).toEqual([expect.objectContaining({
      category: 'materials', method: 'transfer', concept: 'Hilos', date: '2026-12-09', amount_minor: 15000,
    })]);
    expect(texts(tree)).toContain('Gasto registrado en la PC: Hilos · $150.00.');
    expect(await listPendingExpenses(db, 1)).toEqual([]);
  });

  it('sin conexión lo deja por confirmar y lo muestra', async () => {
    setup();
    online = false;
    const tree = await render(<GastoScreen />);
    await press(tree, 'Servicios');
    await press(tree, 'Tarjeta');
    await type(tree, 'Concepto del gasto', 'Luz');
    await type(tree, 'Monto del gasto', '300');
    await press(tree, 'Guardar gasto');
    expect(texts(tree)).toContain('se envía solo al volver la conexión');
    expect(await listPendingExpenses(db, 1)).toEqual([
      expect.objectContaining({ payload: expect.objectContaining({ category: 'utilities', method: 'card', concept: 'Luz' }) }),
    ]);
    expect(texts(await render(<GastoScreen />))).toContain('Gastos por confirmar');
  });

  it('dos toques seguidos dejan un solo gasto si falla la confirmación después de guardarlo', async () => {
    const state = setup();
    const request = jest.fn().mockRejectedValue(new Error('La confirmación no llegó'));
    mockUseAuth.mockReturnValue({ ...state, request });
    const tree = await render(<GastoScreen />);
    await press(tree, 'Servicios');
    await press(tree, 'Efectivo fuera de caja');
    await type(tree, 'Concepto del gasto', 'Luz');
    await type(tree, 'Monto del gasto', '300');
    const save = button(tree, 'Guardar gasto');
    await act(async () => {
      save();
      save();
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(await listPendingExpenses(db, 1)).toHaveLength(1);
    expect(texts(tree)).toContain('El gasto quedó guardado en el celular');
    expect(texts(tree)).toContain('Gastos por confirmar');
    expect(tree.root.findAllByType(TextInput).map((input) => input.props.value)).toEqual(['', '']);
  });

  it('valida antes de enviar', async () => {
    setup();
    const tree = await render(<GastoScreen />);
    await press(tree, 'Guardar gasto');
    expect(texts(tree)).toContain('Elige una categoría del gasto');
    await press(tree, 'Materiales');
    await press(tree, 'Guardar gasto');
    expect(texts(tree)).toContain('Elige una forma de pago');
    expect(sent).toEqual([]);
  });

  it('sin permiso no muestra el formulario', async () => {
    setup([]);
    expect(texts(await render(<GastoScreen />))).toContain('no tiene permiso para registrar gastos');
  });
});

describe('Ventas', () => {
  it('ofrece Registrar gasto solo con permiso', async () => {
    setup();
    const tree = await render(<VentasScreen />);
    expect(texts(tree)).not.toContain('POR COBRAR'); // sin permiso de ventas no pide saldos
    expect(texts(tree)).not.toContain('Corte de caja');
    await press(tree, 'Registrar gasto');
    expect(mockPush).toHaveBeenCalledWith('/gasto');
    setup([]);
    expect(texts(await render(<VentasScreen />))).toContain('no tiene opciones de ventas');
  });

  it('Por cobrar suma los saldos y abre el pedido', async () => {
    const balances = async () => ({
      balance_minor: 72000,
      clients: [
        { id: 1, name: 'Clienta Saldo', balance_minor: 50000, orders: [{ id: 30, folio: 'NC-000030', balance_minor: 50000 }] },
        { id: 2, name: 'Otra Clienta', balance_minor: 22000, orders: [{ id: 31, folio: 'NC-000031', balance_minor: 22000 }] },
      ],
    });
    setup(['sales.read'], { balances });
    const tree = await render(<VentasScreen />);
    const text = texts(tree);
    for (const part of ['POR COBRAR', '$720.00', '2 clientas', 'NC-000030', '$500.00', 'Otra Clienta', '$220.00']) expect(text).toContain(part);
    expect(text).not.toContain('no tiene opciones de ventas');
    await press(tree, 'Clienta Saldo');
    expect(mockPush).toHaveBeenCalledWith('/pedido/30');
    setup(['sales.read'], { balances: async () => ({ balance_minor: 0, clients: [] }) });
    expect(texts(await render(<VentasScreen />))).toContain('Sin saldos por cobrar');
  });
});
