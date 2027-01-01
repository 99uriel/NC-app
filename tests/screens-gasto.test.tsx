// Pantallas Registrar gasto y menú de Ventas.
import React from 'react';
import { Text, TextInput } from 'react-native';
import { act, create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';

import { ApiError } from '../src/api/errors';
import type { ExpensePayload, SalesPeriod } from '../src/api/types';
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
    useRouter: () => ({ push: mockPush, back: jest.fn(), navigate: jest.fn() }),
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
import { GoalCard } from '../src/components/GoalCard';
import GastoScreen from '../app/gasto';
/* eslint-enable import/first */

let db: Db;
let online = true;
const sent: ExpensePayload[] = [];

const WEEK: SalesPeriod = {
  from: '2026-12-07', to: '2026-12-13', new_orders: 3, contracted_minor: 90000, received_minor: 55500, expense_minor: 10000, profit_minor: 45500,
  days: [{ day: '2026-12-08', new_orders: 2, contracted_minor: 60000 }, { day: '2026-12-10', new_orders: 1, contracted_minor: 30000 }],
};
const owed = (id: number) => ({ id, name: `Clienta ${id}`, balance_minor: id * 1000, orders: [{ id, folio: `NC-00000${id}`, balance_minor: id * 1000 }] });

function setup(permissions = ['expenses.manage'], role = 'nancy') {
  const api = {
    salesWeek: async (day: string) => (day === '2026-12-07' ? WEEK : { ...WEEK, new_orders: 0, contracted_minor: 0, days: [] }),
    balances: async () => ({ balance_minor: 15000, clients: [1, 2, 3, 4, 5].map(owed) }),
    addExpense: async (p: ExpensePayload) => {
      if (!online) throw new ApiError('network', null, 'sin red');
      sent.push(p);
      return { id: sent.length };
    },
  };
  const state = {
    user: { id: 1, role },
    db,
    day: '2026-12-10',
    timezone: 'America/Monterrey',
    can: (p: string) => permissions.includes(p),
    request: (call: (c: unknown) => Promise<unknown>) => call(api),
    read: (call: (c: unknown) => Promise<unknown>, fallback: (d: Db) => Promise<unknown>) => (online ? call(api) : fallback(db)),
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
    expect(texts(tree)).not.toContain('Por cobrar'); // sin permiso de ventas no pide saldos
    expect(texts(tree)).not.toContain('Corte de caja');
    await press(tree, 'Registrar gasto');
    expect(mockPush).toHaveBeenCalledWith('/gasto');
    setup([]);
    expect(texts(await render(<VentasScreen />))).toContain('no tiene opciones de ventas');
  });

  const label = (tree: ReactTestRenderer, text: string) =>
    tree.root.findAll((n) => n.props.accessibilityLabel === text && typeof n.props.onPress === 'function')[0];

  it('muestra lo vendido por día y los saldos más grandes; lo cobrado, solo a Administración', async () => {
    setup(['sales.read', 'cash.close']);
    const tree = await render(<VentasScreen />);
    let text = texts(tree);
    for (const part of ['Vendido esta semana', '$900.00', '3 pedidos · 07 dic al 13 dic', 'Jueves 10', '$300.00 · 1 pedido', 'Por cobrar', '$150.00', 'Corte de caja']) {
      expect(text).toContain(part);
    }
    // El corte es a ciegas: ni lo cobrado ni la ganancia.
    for (const hidden of ['Cobrado', 'Ganancia', '$555.00', '$455.00']) expect(text).not.toContain(hidden);
    expect(text.indexOf('Clienta 5')).toBeLessThan(text.indexOf('Clienta 2'));
    expect(text).not.toContain('Clienta 1');
    await act(async () => label(tree, 'martes 8 de diciembre: $600.00, 2 pedidos').props.onPress());
    expect(texts(tree)).toContain('$600.00 · 2 pedidos');
    await press(tree, 'Ver los 5 pedidos');
    expect(texts(tree)).toContain('Clienta 1'); // la lista completa se abre aquí mismo
    await press(tree, 'Clienta 1');
    expect(mockPush).toHaveBeenCalledWith('/pedido/1');
    await press(tree, 'Ver menos');
    expect(texts(tree)).not.toContain('Clienta 1');

    await act(async () => label(tree, 'Semana anterior').props.onPress());
    await act(async () => {});
    text = texts(tree);
    expect(text).toContain('Vendido en la semana');
    expect(text).toContain('Sin ventas');

    setup(['sales.read'], 'admin');
    expect(texts(await render(<VentasScreen />))).toContain('Cobrado | $555.00 | Gastos | $100.00 | Ganancia | $455.00');
  });

  it('la meta de la semana motiva: en Ventas con importes, en Inicio solo el porcentaje', async () => {
    const goal = async (minor: number | null) => {
      WEEK.goal_minor = minor;
      setup(['sales.read']);
      return [texts(await render(<VentasScreen />)), texts(await render(<GoalCard today="2026-12-07" />))];
    };
    let [sales, home] = await goal(120000);
    expect(sales).toContain('Faltan $300.00 | 75 % de $1,200.00');
    expect(home).toBe('¡Ya casi llegamos! | Meta de la semana | 75 %');
    [sales, home] = await goal(90001);
    expect(home).toContain('99 %');
    [sales, home] = await goal(60000);
    expect(sales).toContain('¡Meta cumplida! | 150 % de $600.00');
    expect(home).toContain('¡Meta cumplida!');
    [sales, home] = await goal(null); // sin meta en la PC
    expect(sales).not.toContain(' % de ');
    expect(home).toBe('');
    WEEK.goal_minor = 120000;
    setup([]);
    expect(texts(await render(<GoalCard today="2026-12-07" />))).toBe('');
    delete WEEK.goal_minor;
  });

  it('sin conexión conserva los saldos de la copia y dice qué falta', async () => {
    online = false;
    setup(['sales.read', 'expenses.manage']);
    const text = texts(await render(<VentasScreen />));
    online = true;
    expect(text).toContain('necesitan conexión con la PC');
    expect(text).toContain('Sin saldos pendientes');
    expect(text).toContain('Registrar gasto');
  });
});
