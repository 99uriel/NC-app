// Gasto del taller (reporte por periodo). Mismas reglas que record_expense de office-8-bit.
import type { ExpensePayload } from '../api/types';
import { cents } from '../format';
import { DraftError } from './draft';

export interface ExpenseForm {
  category: string;
  date: string;
  amount: string; // pesos
}

export function buildExpense(form: ExpenseForm, today: string, requestKey: string): ExpensePayload {
  const category = form.category.split(/\s+/).filter(Boolean).join(' ');
  if (!category || category.length > 80) throw new DraftError('Escribe el concepto del gasto (hasta 80 letras).');
  if (!/^\d{4}-\d\d-\d\d$/.test(form.date) || Number.isNaN(Date.parse(`${form.date}T12:00:00Z`))) {
    throw new DraftError('Elige la fecha del gasto.');
  }
  if (form.date > today) throw new DraftError('La fecha del gasto no puede ser futura.');
  const amount = cents(form.amount);
  if (amount === null || amount < 1) throw new DraftError('Escribe el monto en pesos, con hasta dos decimales.');
  return { category, date: form.date, amount_minor: amount, request_key: requestKey };
}
