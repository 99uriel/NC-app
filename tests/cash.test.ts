import type { CashState } from '../src/api/types';
import { buildApproval, buildCashClose, needsReason } from '../src/orders/cash';

const day = '2026-12-10';
const admin = (counted: number, expected: number): CashState => ({
  day, status: 'review', expected_minor: expected,
  history: [{ id: 4, actor: 'X', counted_minor: counted, expected_minor: expected, difference_minor: counted - expected, expenses: [], notes: '', status: 'review', sent_at: '' }],
});

describe('Corte de caja: reglas', () => {
  it('arma el corte con efectivo contado y gastos con concepto y monto', () => {
    expect(
      buildCashClose({ counted: '780', lines: [{ concept: ' Hilos ', amount: '20' }, { concept: '', amount: '' }], notes: ' ok ' }, day),
    ).toEqual({ day, counted_minor: 78000, expenses: [{ concept: 'Hilos', amount_minor: 2000 }], notes: 'ok' });
  });

  it('acepta caja en cero pero no un importe vacío', () => {
    expect(buildCashClose({ counted: '0', lines: [], notes: '' }, day).counted_minor).toBe(0);
    expect(() => buildCashClose({ counted: '', lines: [], notes: '' }, day)).toThrow('efectivo contado');
  });

  it('pide concepto y monto de cada gasto', () => {
    expect(() => buildCashClose({ counted: '1', lines: [{ concept: '', amount: '5' }], notes: '' }, day)).toThrow('concepto del gasto 1');
    expect(() => buildCashClose({ counted: '1', lines: [{ concept: 'Luz', amount: '0' }], notes: '' }, day)).toThrow('monto del gasto 1');
  });

  it('solo pide motivo si la diferencia pasa de $10.00', () => {
    expect(needsReason(admin(80999, 80000))).toBe(false);
    expect(needsReason(admin(81001, 80000))).toBe(true);
    expect(() => buildApproval(admin(81001, 80000), ' ')).toThrow('motivo');
    expect(buildApproval(admin(80500, 80000), '')).toEqual({ day, attempt_id: 4, expected_minor: 80000, reason: '' });
  });

  it('no autoriza si no hay intento o ya está autorizado', () => {
    expect(() => buildApproval({ day, status: 'new', expected_minor: 0, history: [] }, '')).toThrow('No hay un corte pendiente');
    expect(() => buildApproval({ ...admin(1, 1), status: 'approved' }, '')).toThrow('No hay un corte pendiente');
  });
});
