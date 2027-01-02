// Reglas de los botones del pedido: las mismas que comprueba la PC.
import { ApiError } from '../src/api/errors';
import type { OrderDetail, OrderState, ServiceUnit } from '../src/api/types';
import { afterPayment, canMarkReady, canReview, deliveryBlockers, deliveryMode, spotRows, unitAction, workErrorText } from '../src/orders/work';

const unit = (completed: boolean): ServiceUnit => ({
  id: completed ? 1 : 2, garment_id: 1, assigned_to: null, started_at: null, completed_at: completed ? '2030-01-07T10:00' : null,
  description: 'Bastilla', notes: '', garment: 'Prenda 1', worker: null, completed_name: null,
});
const order = (state: OrderState, over: Partial<OrderDetail> = {}): OrderDetail => ({
  id: 7, folio: 'NC-000007', state, production_stage: null, late: false, due_local: '2030-01-07T12:00', due_at: '2030-01-07T18:00:00Z',
  created_at: '2026-12-09T16:00:00Z', name: 'Clienta Ficticia', summary: null, locations: null, client_id: 1, created_by: 1,
  updated_at: '2026-12-09T16:00:00Z', version: 1, notes: '', units: [unit(true)],
  garments: [{ id: 1, label: 'Prenda 1', location_id: 4, delivered_at: null, location: 'Lunes', code: 'L' }],
  total_minor: 60000, paid_minor: 60000, balance_minor: 0, ...over,
});
const only = (...permissions: string[]) => (permission: string) => permissions.includes(permission);
const all = () => true;

describe('avance del trabajo', () => {
  it('se termina un servicio solo con permiso y antes de la revisión', () => {
    expect(unitAction(order('work'), unit(false), only('services.complete'))).toBe('complete');
    expect(unitAction(order('pending'), unit(false), all)).toBe('complete');
    expect(unitAction(order('work'), unit(false), only('orders.change'))).toBeNull();
    for (const state of ['review', 'ready', 'delivered', 'cancelled'] as const) {
      expect(unitAction(order(state), unit(false), all)).toBeNull();
    }
  });

  it('reabrir pide además permiso para cambiar pedidos y que el pedido siga abierto', () => {
    expect(unitAction(order('ready'), unit(true), all)).toBe('reopen');
    expect(unitAction(order('work'), unit(true), only('services.complete'))).toBeNull();
    expect(unitAction(order('delivered'), unit(true), all)).toBeNull();
  });

  it('la revisión exige todos los servicios terminados; listo exige la revisión', () => {
    expect(canReview(order('work'), all)).toBe(true);
    expect(canReview(order('work', { units: [unit(true), unit(false)] }), all)).toBe(false);
    expect(canReview(order('review'), all)).toBe(false);
    expect(canReview(order('work'), only('services.complete'))).toBe(false);
    expect(canMarkReady(order('review'), all)).toBe(true);
    expect(canMarkReady(order('work'), all)).toBe(false);
    expect(canMarkReady(order('review'), only('orders.change'))).toBe(false);
  });
});

describe('entrega', () => {
  const garments = [{ id: 1, label: 'Prenda 1', location_id: null, delivered_at: null, location: null, code: null }];

  it('normal: listo, sin saldo y con ubicación', () => {
    expect(deliveryMode(order('ready'), only('deliveries.confirm'))).toBe('normal');
    expect(deliveryMode(order('ready'), only('orders.read'))).toBeNull();
    expect(deliveryMode(order('delivered'), all)).toBeNull();
    expect(deliveryMode(order('cancelled'), all)).toBeNull();
  });

  it('dice todo lo que falta', () => {
    expect(deliveryBlockers(order('work', { balance_minor: 30000, garments }))).toEqual([
      'marcar listo el pedido', 'cobrar $300.00', 'asignar la ubicación de las prendas',
    ]);
  });

  it('un cobro en camino ya cuenta para entregar, salvo rechazado o de otra versión', () => {
    const owing = order('ready', { balance_minor: 30000 });
    const payment = (version: number, error?: string) => ({
      userId: 1, orderId: 7, folio: 'NC-000007', error,
      payload: { kind: 'settlement' as const, method: 'cash' as const, amount_minor: 30000, reference: '', version, request_key: 'nc-cobro-camino-01' },
    });
    expect(deliveryBlockers(afterPayment(owing, payment(1)))).toEqual([]);
    for (const other of [null, payment(1, 'No aceptado'), payment(2)]) expect(afterPayment(owing, other)).toBe(owing);
  });

  it('con algo pendiente solo entrega quien autoriza excepciones', () => {
    const owing = order('ready', { balance_minor: 30000 });
    expect(deliveryMode(owing, only('deliveries.confirm'))).toBe('blocked');
    expect(deliveryMode(owing, only('deliveries.confirm', 'deliveries.override'))).toBe('exception');
    expect(deliveryMode(order('work'), only('deliveries.confirm'))).toBeNull();
  });
});

describe('mensajes de la PC', () => {
  it('muestra la explicación de la PC y, sin conexión, pide revisar antes de repetir', () => {
    expect(workErrorText(new ApiError('server', 422, 'Confirma la ubicación.'))).toBe('Confirma la ubicación.');
    expect(workErrorText(new ApiError('conflict', 409, 'Error 409'))).toContain('Alguien más cambió esto');
    expect(workErrorText(new ApiError('server', 500, 'traza interna'))).not.toContain('traza');
    expect(workErrorText(new ApiError('timeout', null, ''))).toContain('antes de repetirlo');
  });
});

describe('racks en cuadrícula', () => {
  const rows = (...labels: string[]) => spotRows(labels.map((label, id) => ({ id, label }))).map((row) => row.map((spot) => spot.short));

  it('un renglón por letra, en orden de número', () => {
    expect(rows('Recibido B1', 'Recibido A10', 'Recibido A2', 'Recibido A1', 'Recibido B2')).toEqual([['A1', 'A2', 'A10'], ['B1', 'B2']]);
    expect(rows('A1', 'R-B-2')).toEqual([['A1'], ['B2']]);
  });

  it('otros nombres van completos al final y los repetidos no se abrevian', () => {
    expect(rows('Miércoles', 'Recibido A1', 'Listos 1')).toEqual([['A1'], ['Miércoles', 'Listos 1']]);
    expect(rows('Recibido A1', 'Costura A1', 'Costura A2')).toEqual([['Recibido A1', 'Costura A1', 'A2']]);
  });
});
