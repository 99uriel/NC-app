// Cobro posterior al alta (abono). Mismas reglas que payment_values de office-8-bit; la PC las
// vuelve a validar. La liquidación (cobrar todo el saldo) es la siguiente pieza de la Fase 3.
import type { OrderDetail, PaymentMethod, PaymentPayload } from '../api/types';
import { cents } from '../format';
import { DraftError } from './draft';

export interface PaymentForm {
  amount: string; // pesos, como se escribe
  method: PaymentMethod;
  reference: string;
}

export function buildPayment(
  order: Pick<OrderDetail, 'state' | 'version' | 'balance_minor'>,
  form: PaymentForm,
  requestKey: string,
): PaymentPayload {
  if (order.state === 'cancelled') throw new DraftError('El pedido está cancelado.');
  const balance = order.balance_minor ?? 0;
  if (balance <= 0) throw new DraftError('Este pedido no tiene saldo pendiente.');
  const amount = cents(form.amount);
  if (amount === null || amount < 1) throw new DraftError('Escribe el importe en pesos, con hasta dos decimales.');
  if (amount > balance) throw new DraftError('El importe es mayor que el saldo pendiente.');
  // shortcut: solo abonos; cobrar el saldo completo (liquidación) llega en la siguiente pieza.
  if (amount === balance) throw new DraftError('Eso liquida el saldo completo. La liquidación todavía no está en la app: regístrala en la PC.');
  const reference = form.reference.trim();
  if (reference.length > 120) throw new DraftError('La referencia admite hasta 120 letras.');
  return { kind: 'partial', method: form.method, amount_minor: amount, reference, version: order.version, request_key: requestKey };
}
