// Pantalla Corte de caja contra una PC simulada (tests/helpers/fakeCash.ts). Datos ficticios.
import React from 'react';
import { Alert, Text, TextInput } from 'react-native';
import { act, create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';

import { ApiError } from '../src/api/errors';
import type { CashApprovePayload, CashClosePayload } from '../src/api/types';
import { createFakeCash } from './helpers/fakeCash';

const mockUseAuth = jest.fn();
jest.mock('../src/auth/AuthProvider', () => ({
  useAuth: () => mockUseAuth(),
  errorText: (e: Error) => e.message,
}));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
    useFocusEffect: (callback: () => void | (() => void)) => useEffect(callback, [callback]),
  };
});
jest.mock('@react-native-community/datetimepicker', () => ({ DateTimePickerAndroid: { open: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View, SafeAreaProvider: View };
});

/* eslint-disable import/first */
import CorteScreen from '../app/corte';
/* eslint-enable import/first */

let pc: ReturnType<typeof createFakeCash>;
let online = true;

function login(role: 'nancy' | 'admin', permissions: string[] = ['cash.close']) {
  const isAdmin = role === 'admin';
  const api = {
    cash: async () => {
      if (!online) throw new ApiError('network', null, 'Sin conexión con la PC.');
      return pc.state(isAdmin);
    },
    closeCash: async (p: CashClosePayload) => pc.submit(p),
    approveCash: async (p: CashApprovePayload) => pc.approve(p),
  };
  mockUseAuth.mockReturnValue({
    user: { id: isAdmin ? 1 : 2, role },
    day: '2026-12-10',
    timezone: 'America/Monterrey',
    can: (p: string) => permissions.includes(p),
    request: (call: (c: typeof api) => Promise<unknown>) => call(api),
  });
}

const textOf = (n: ReactTestInstance) =>
  [n.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join('');
const texts = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map(textOf).join(' | ');
async function render() {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<CorteScreen />);
  });
  await act(async () => {});
  return tree;
}
async function press(tree: ReactTestRenderer, label: string) {
  const up = (t: ReactTestInstance) => {
    let n: ReactTestInstance | null = t;
    while (n && typeof n.props.onPress !== 'function') n = n.parent;
    return n;
  };
  const target = tree.root.findAllByType(Text).filter((t) => textOf(t) === label).map(up).find(Boolean);
  if (!target) throw new Error(`No se encontró el botón "${label}"`);
  await act(async () => {
    await target.props.onPress();
  });
  await act(async () => {});
}
async function type(tree: ReactTestRenderer, label: string, value: string) {
  const input = tree.root.findAllByType(TextInput).find((n) => n.props.accessibilityLabel === label);
  if (!input) throw new Error(`No se encontró el campo "${label}"`);
  await act(async () => input.props.onChangeText(value));
}

beforeEach(() => {
  jest.clearAllMocks();
  online = true;
  // Fondo $500, cobros en efectivo $300, transferencias $300 (no van en caja).
  pc = createFakeCash({ opening: 50000, cashSales: 30000, transfers: 30000 });
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => void buttons?.[1]?.onPress?.());
});

describe('Corte de caja', () => {
  it('la colaboradora captura efectivo y gastos de caja y queda para validar, sin ver lo esperado', async () => {
    login('nancy');
    const tree = await render();
    expect(texts(tree)).not.toContain('Esperado');
    await type(tree, 'Efectivo contado', '780');
    await press(tree, 'Agregar gasto');
    await type(tree, 'Concepto 1', 'Hilos');
    await type(tree, 'Monto 1', '20');
    await press(tree, 'Enviar corte');
    expect(pc.history).toHaveLength(1);
    expect(pc.history[0]).toMatchObject({ counted_minor: 78000, expenses: [{ concept: 'Hilos', amount_minor: 2000 }], status: 'review' });
    expect(texts(tree)).toContain('Falta que administración lo valide');
    expect(texts(tree)).not.toContain('Enviar corte');
    expect(texts(tree)).not.toContain('Esperado');
  });

  it('si no cuadra pide volver a contar y después de 3 intentos se bloquea', async () => {
    login('nancy');
    const tree = await render();
    for (let i = 0; i < 3; i++) {
      await type(tree, 'Efectivo contado', '700');
      await press(tree, 'Enviar corte');
    }
    expect(pc.history.map((a) => a.status)).toEqual(['mismatch', 'mismatch', 'mismatch']);
    expect(texts(tree)).toContain('Se usaron los 3 intentos');
    expect(texts(tree)).not.toContain('Enviar corte');
  });

  it('valida antes de enviar', async () => {
    login('nancy');
    const tree = await render();
    await press(tree, 'Agregar gasto');
    await type(tree, 'Efectivo contado', '780');
    await type(tree, 'Monto 1', '20');
    await press(tree, 'Enviar corte');
    expect(texts(tree)).toContain('Escribe el concepto del gasto 1');
    expect(pc.history).toHaveLength(0);
  });

  it('administración ve lo esperado y autoriza; con diferencia mayor a $10 pide motivo', async () => {
    pc.submit({ day: '2026-12-10', counted_minor: 76000, expenses: [{ concept: 'Hilos', amount_minor: 2000 }], notes: '' });
    login('admin', []);
    const tree = await render();
    expect(texts(tree)).toContain('Esperado en caja: $780.00');
    expect(texts(tree)).toContain('Gasto: Hilos · $20.00');
    expect(texts(tree)).not.toContain('Enviar corte'); // admin sin cash.close no captura
    await press(tree, 'Autorizar corte');
    expect(texts(tree)).toContain('escribe el motivo para autorizar');
    await type(tree, 'Motivo de la autorización', 'Faltante revisado con la colaboradora');
    await press(tree, 'Autorizar corte');
    expect(texts(tree)).toContain('Corte autorizado.');
    expect(texts(tree)).not.toContain('Autorizar corte');
  });

  it('sin conexión avisa que el corte necesita la PC', async () => {
    login('nancy');
    online = false;
    const tree = await render();
    expect(texts(tree)).toContain('El corte necesita conexión con la PC');
    expect(texts(tree)).not.toContain('Enviar corte');
  });

  it('sin permiso no muestra el corte', async () => {
    login('nancy', []);
    expect(texts(await render())).toContain('no tiene permiso para hacer el corte');
  });
});

it('si se cae la conexión después de que la PC lo guardó, no deja enviarlo otra vez', async () => {
  login('nancy');
  const tree = await render();
  const real = pc.submit.bind(pc);
  pc.submit = (p) => {
    real(p);
    throw new ApiError('network', null, 'Sin conexión con la PC.');
  };
  await type(tree, 'Efectivo contado', '780');
  await press(tree, 'Agregar gasto');
  await type(tree, 'Concepto 1', 'Hilos');
  await type(tree, 'Monto 1', '20');
  await press(tree, 'Enviar corte');
  expect(pc.history).toHaveLength(1);
  expect(texts(tree)).toContain('Falta que administración lo valide');
  expect(texts(tree)).not.toContain('Enviar corte');
});

it('dos toques en Autorizar mandan una sola autorización', async () => {
  pc.submit({ day: '2026-12-10', counted_minor: 80000, expenses: [], notes: '' });
  const approve = jest.spyOn(pc, 'approve');
  login('admin');
  const tree = await render();
  let node: ReactTestInstance | null = tree.root.findAllByType(Text).find((t) => textOf(t) === 'Autorizar corte')!;
  while (node && typeof node.props.onPress !== 'function') node = node.parent;
  const { onPress } = node!.props;
  await act(async () => {
    onPress();
    onPress();
  });
  await act(async () => {});
  expect(approve).toHaveBeenCalledTimes(1);
  expect(texts(tree)).toContain('Corte autorizado.');
});
