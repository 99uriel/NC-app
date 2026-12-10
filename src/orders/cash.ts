// Corte de caja ciego. Mismas reglas que submit/approve de operativo_cash.py en office-8-bit.
import type { CashApprovePayload, CashClosePayload, CashState } from '../api/types';
import { cents } from '../format';
import { DraftError } from './draft';

export const CASH_TOLERANCE = 1000; // $10.00
export const CASH_MAX_ATTEMPTS = 3;

export interface CashLine {
  concept: string;
  amount: string; // pesos
}

export interface CashForm {
  counted: string; // pesos
  lines: CashLine[];
  notes: string;
}

export function buildCashClose(form: CashForm, day: string): CashClosePayload {
  const counted = cents(form.counted);
  if (counted === null) throw new DraftError('Escribe el efectivo contado en pesos (puede ser 0).');
  const lines = form.lines.filter((l) => l.concept.trim() || l.amount.trim());
  if (lines.length > 50) throw new DraftError('Son demasiados gastos (máximo 50).');
  const expenses = lines.map((l, i) => {
    const concept = l.concept.trim();
    if (!concept || concept.length > 150) throw new DraftError(`Escribe el concepto del gasto ${i + 1} (hasta 150 letras).`);
    const amount = cents(l.amount);
    if (amount === null || amount < 1) throw new DraftError(`Escribe el monto del gasto ${i + 1} en pesos.`);
    return { concept, amount_minor: amount };
  });
  const notes = form.notes.trim();
  if (notes.length > 500) throw new DraftError('Las observaciones son de hasta 500 letras.');
  return { day, counted_minor: counted, expenses, notes };
}

export function needsReason(state: CashState): boolean {
  const last = state.history?.at(-1);
  return !!last && state.expected_minor !== undefined && Math.abs(last.counted_minor - state.expected_minor) > CASH_TOLERANCE;
}

// Autoriza el último intento contra lo esperado que vio Uriel; si la PC cambió, responde 409.
export function buildApproval(state: CashState, reason: string): CashApprovePayload {
  const last = state.history?.at(-1);
  if (!last || state.expected_minor === undefined || state.status === 'approved') throw new DraftError('No hay un corte pendiente.');
  const text = reason.trim();
  if (needsReason(state) && !text) throw new DraftError('La diferencia pasa de $10.00: escribe el motivo para autorizar.');
  if (text.length > 500) throw new DraftError('El motivo es de hasta 500 letras.');
  return { day: state.day, attempt_id: last.id, expected_minor: state.expected_minor, reason: text };
}
