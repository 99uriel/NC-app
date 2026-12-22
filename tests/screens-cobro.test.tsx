// Pantalla Registrar cobro con SQLite de verdad y la PC falsa con las reglas de office-8-bit.
import React from 'react';
import { Text, TextInput } from 'react-native';
import { act, create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';

import { ApiError } from '../src/api/errors';
import type { Db } from '../src/db/types';
import { listPending } from '../src/sync/payments';
import { createFakePc } from './helpers/fakePc';
import { createTestDb } from './helpers/testDb';

const mockUseAuth = jest.fn();
jest.mock('../src/auth/AuthProvider', () => ({
  useAuth: () => mockUseAuth(),
  useSync: () => mockUseAuth().sync,
  errorText: () => 'No se pudo conectar con la PC.',
}));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
    useLocalSearchParams: () => ({ id: '7' }),
    useFocusEffect: (callback: () => void | (() => void)) => useEffect(callback, [callback]),
  };
});
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View, SafeAreaProvider: View };
});

/* eslint-disable import/first */
import CobroScreen from '../app/cobro/[id]';
/* eslint-enable import/first */

let db: Db;
let online = true;

function setup(pc: ReturnType<typeof createFakePc>, permissions = ['payments.create']) {
  const api = {
    order: async () => pc.order(),
    addPayment: async (id: number, body: never) => {
      if (!online) throw new ApiError('network', null, 'sin red');
      return pc.addPayment(id, body);
    },
  };
  const state = {
    user: { id: 1 },
    db,
    timezone: 'America/Monterrey',
    can: (p: string) => permissions.includes(p),
    read: (call: (c: unknown) => Promise<unknown>) => call(api),
    request: (call: (c: unknown) => Promise<unknown>) => call(api),
    refreshQueue: jest.fn(async () => {}),
    sync: { running: false, pending: 0, needsReview: 0, lastSync: null, error: null, version: 0 },
  };
  mockUseAuth.mockReturnValue(state);
  return state;
}

const textOf = (n: ReactTestInstance) =>
  [n.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join('');
const texts = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map(textOf).join(' | ');

async function render() {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<CobroScreen />);
  });
  await act(async () => {});
  return tree;
}
function button(tree: ReactTestRenderer, label: string) {
  // El título también puede decir lo mismo: se usa el texto que está dentro de un botón.
  const pressable = (t: ReactTestInstance) => {
    let node: ReactTestInstance | null = t;
    while (node && typeof node.props.onPress !== 'function') node = node.parent;
    return node;
  };
  const target = tree.root.findAllByType(Text).filter((t) => textOf(t) === label).map(pressable).find(Boolean);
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
  online = true;
  db = await createTestDb();
});

describe('Registrar cobro', () => {
  it('folio de $600: abono de $300 por transferencia deja un cobro y saldo de $300', async () => {
    const pc = createFakePc(60000);
    setup(pc);
    const tree = await render();
    expect(texts(tree)).toContain('$600.00');
    await type(tree, 'Importe del cobro', '300');
    await press(tree, 'Transferencia');
    await press(tree, 'Registrar cobro');
    const text = texts(tree);
    expect(text).toContain('Cobro registrado en la PC: $300.00.');
    expect(text).toContain('Abono · Transferencia');
    expect(text.match(/Abono · Transferencia/g)).toHaveLength(1);
    expect(text).toMatch(/Saldo pendiente \| \$300\.00/);
    expect(pc.payments).toHaveLength(1);
    expect(await listPending(db, 1)).toEqual([]);
  });

  it('sin conexión lo guarda por confirmar, oculta el formulario y al reintentar no duplica', async () => {
    const pc = createFakePc(60000);
    setup(pc);
    online = false;
    const tree = await render();
    await type(tree, 'Importe del cobro', '300');
    await press(tree, 'Registrar cobro');
    expect(texts(tree)).toContain('se confirma solo al volver la conexión, sin duplicarse');
    expect(await listPending(db, 1)).toHaveLength(1);

    // Al volver a abrir la pantalla se ve el cobro por confirmar y no se puede capturar otro.
    const again = await render();
    expect(texts(again)).toContain('Cobro por confirmar con la PC');
    expect(again.root.findAllByType(TextInput)).toHaveLength(0);
    online = true;
    await press(again, 'Reintentar ahora');
    expect(pc.payments).toHaveLength(1);
    expect(await listPending(db, 1)).toEqual([]);
  });

  it('dos toques guardan un solo cuerpo y lo muestran si falla la confirmación', async () => {
    const state = setup(createFakePc(60000));
    const request = jest.fn().mockRejectedValue(new Error('La confirmación no llegó'));
    mockUseAuth.mockReturnValue({ ...state, request });
    const tree = await render();
    await type(tree, 'Importe del cobro', '300');
    const save = button(tree, 'Registrar cobro');
    await act(async () => {
      save();
      save();
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(await listPending(db, 1)).toEqual([
      expect.objectContaining({ payload: expect.objectContaining({ amount_minor: 30000 }) }),
    ]);
    expect(texts(tree)).toContain('El cobro quedó guardado en el celular');
    expect(texts(tree)).toContain('Cobro por confirmar con la PC');
    expect(tree.root.findAllByType(TextInput)).toHaveLength(0);
  });

  it('Liquidar saldo llena el saldo exacto y deja el pedido sin saldo', async () => {
    const pc = createFakePc(60000);
    setup(pc);
    const tree = await render();
    await press(tree, 'Liquidar saldo ($600.00)');
    const input = tree.root.findAllByType(TextInput).find((n) => n.props.accessibilityLabel === 'Importe del cobro');
    expect(input?.props.value).toBe('600');
    await press(tree, 'Registrar cobro');
    const text = texts(tree);
    expect(text).toContain('Liquidación · Efectivo');
    expect(text).toContain('Este pedido no tiene saldo pendiente.');
    expect(pc.payments).toHaveLength(1);
  });

  it('no deja pasar del saldo', async () => {
    const pc = createFakePc(60000);
    setup(pc);
    const tree = await render();
    await type(tree, 'Importe del cobro', '600.01');
    await press(tree, 'Registrar cobro');
    expect(texts(tree)).toContain('mayor que el saldo');
    expect(pc.payments).toHaveLength(0);
    expect(await listPending(db, 1)).toEqual([]);
  });

  it('sin permiso de cobro no muestra el formulario', async () => {
    setup(createFakePc(60000), ['orders.read']);
    const text = texts(await render());
    expect(text).toContain('no tiene permiso para registrar cobros');
  });
});
