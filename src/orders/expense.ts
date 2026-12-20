// Gasto del taller (reporte por periodo). Mismas reglas que record_expense de office-8-bit.
import type { ExpenseMethod, ExpensePayload } from '../api/types';
import { cents } from '../format';
import { DraftError } from './draft';

// Catálogos del libro de egresos de la PC. Están disponibles también sin conexión.
export const EXPENSE_CATEGORIES = [
  ['materials', 'Materiales'],
  ['rent', 'Renta'],
  ['utilities', 'Servicios'],
  ['payroll', 'Personal'],
  ['maintenance', 'Mantenimiento'],
  ['marketing', 'Publicidad'],
  ['transport', 'Transporte'],
  ['other', 'Otros'],
] as const;

export const EXPENSE_METHODS = [
  ['transfer', 'Transferencia'],
  ['card', 'Tarjeta'],
  ['external_cash', 'Efectivo fuera de caja'],
] as const satisfies readonly (readonly [ExpenseMethod, string])[];

export interface ExpenseForm {
  category: string;
  method: string;
  concept: string;
  date: string;
  amount: string; // pesos
}

export function buildExpense(form: ExpenseForm, today: string, requestKey: string): ExpensePayload {
  if (!EXPENSE_CATEGORIES.some(([id]) => id === form.category)) {
    throw new DraftError('Elige una categoría del gasto.');
  }
  const method = EXPENSE_METHODS.find(([id]) => id === form.method)?.[0];
  if (!method) throw new DraftError('Elige una forma de pago. Si salió de la caja, anótalo en el corte.');
  const concept = form.concept.trim().replace(/\s+/g, ' ');
  if (concept.length > 150) throw new DraftError('El concepto admite hasta 150 caracteres.');
  const date = new Date(`${form.date}T12:00:00Z`);
  if (!/^\d{4}-\d\d-\d\d$/.test(form.date) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== form.date) {
    throw new DraftError('Elige la fecha del gasto.');
  }
  if (form.date > today) throw new DraftError('La fecha del gasto no puede ser futura.');
  const amount = cents(form.amount);
  if (amount === null || amount < 1) throw new DraftError('Escribe el monto en pesos, con hasta dos decimales.');
  if (amount > 999_999_999) throw new DraftError('El monto supera el máximo permitido por la PC.');
  return { category: form.category, method, concept, date: form.date, amount_minor: amount, request_key: requestKey };
}

export function expenseName(payload: Pick<ExpensePayload, 'category' | 'concept'>): string {
  return payload.concept || EXPENSE_CATEGORIES.find(([id]) => id === payload.category)?.[1] || payload.category;
}
