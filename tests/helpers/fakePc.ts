// PC falsa para cobros y entregas: copia las reglas de order_action("payment" y "delivery") de office-8-bit.
// Un mismo request_key con el mismo cuerpo devuelve el pedido sin crear otro cobro; con otro
// cuerpo da 409; si la versión no coincide da 409; el cobro sube la versión.
import { ApiError } from '../../src/api/errors';
import type { OrderDetail, OrderState, Payment, PaymentPayload } from '../../src/api/types';

export function createFakePc(total = 60000, state: OrderState = 'pending') {
  const deliveries: string[] = [];
  const payments: (Payment & { key: string; body: string })[] = [];
  let version = 1;
  const order = (): OrderDetail => {
    const paid = payments.filter((p) => !p.reversed_at).reduce((s, p) => s + p.amount_minor, 0);
    return {
      id: 7, folio: 'NC-000007', state, production_stage: 'received', late: false,
      due_local: '2030-01-07T12:00', due_at: '2030-01-07T18:00:00+00:00', created_at: '2026-12-09T16:00:00+00:00',
      name: 'Clienta Ficticia', summary: 'Bastilla', locations: null, client_id: 3, created_by: 1,
      updated_at: '2026-12-09T16:00:00+00:00', version, notes: '', garments: [], units: [],
      total_minor: total, paid_minor: paid, balance_minor: total - paid,
      payments: payments.map(({ key, body, ...p }) => p),
    };
  };
  const pc = {
    payments,
    deliveries,
    order,
    // Simula a otra persona cambiando el pedido en la PC.
    touch: () => {
      version += 1;
    },
    async addPayment(orderId: number, payload: PaymentPayload): Promise<OrderDetail> {
      const body = JSON.stringify(payload, Object.keys(payload).sort());
      const prior = payments.find((p) => p.key === payload.request_key);
      if (prior) {
        if (prior.body !== body) throw new ApiError('conflict', 409, 'Ese intento ya corresponde a otro cobro.');
        return order();
      }
      if (payload.version !== version) throw new ApiError('conflict', 409, 'El pedido cambió. Actualiza la pantalla.');
      const balance = order().balance_minor as number;
      if (payload.amount_minor > balance || (payload.kind === 'settlement') !== (payload.amount_minor === balance)) {
        throw new ApiError('server', 422, 'El importe debe corresponder al tipo de cobro y no exceder el saldo.');
      }
      payments.push({
        id: payments.length + 1, amount_minor: payload.amount_minor, method: payload.method, kind: payload.kind,
        received_at: '2026-12-10T17:00:00+00:00', reference: payload.reference, reversed_at: null,
        key: payload.request_key, body,
      });
      version += 1;
      return order();
    },
    // Entregado: contesta con el pedido sin registrar otra salida, aunque la versión ya sea otra.
    async deliver(orderId: number, sent: number, reason = ''): Promise<OrderDetail> {
      if (state === 'delivered') return order();
      if (sent !== version) throw new ApiError('conflict', 409, 'El pedido cambió. Actualiza la pantalla.');
      if (!reason && (state !== 'ready' || order().balance_minor !== 0)) {
        throw new ApiError('server', 422, 'Falta terminar o liquidar el pedido. Registra el motivo para autorizar la entrega.');
      }
      deliveries.push(reason);
      state = 'delivered';
      version += 1;
      return order();
    },
  };
  return pc;
}
