import { buildPayload, checkDue, cleanPhone, DraftError, draftTotal, emptyDraft, halfAdvance, looksDuplicate, makeRequestKey, orderLabel, paidAmount, quickHours } from '../src/orders/draft';
import type { OrderDraft } from '../src/orders/draft';
import { cents, dayInZone, zonedParts } from '../src/format';
import { normalizeName } from '../src/sync/cache';

const TZ = 'America/Monterrey';
// Miércoles 9 de diciembre de 2026, 10:00 en Monterrey (UTC-6).
const NOW = new Date('2026-12-09T16:00:00Z');
const CATALOG = [{ id: 3, name: 'Ajuste de cintura', active: 1 }];

const line = (description: string, quantity: string, price: string, notes = '') => ({ description, quantity, price, notes });

function draft(over: Partial<OrderDraft> = {}): OrderDraft {
  return {
    ...emptyDraft('2026-12-09'),
    clientName: 'Clienta Ficticia',
    clientPhone: '81 0000 0001',
    lines: [line('Ajuste de cintura', '1', '450')],
    advance: '200',
    dueDay: '2026-12-11',
    dueTime: '12:00',
    ...over,
  };
}
const build = (d: OrderDraft, now = NOW) => buildPayload(d, { catalog: CATALOG, now, timezone: TZ, requestKey: 'nc-clave-de-prueba-0001' });
const fails = (d: OrderDraft, message: RegExp, now = NOW) => expect(() => build(d, now)).toThrow(message);

describe('zona del taller', () => {
  it('calcula día y hora en Monterrey con el reloj del celular', () => {
    expect(zonedParts(NOW, TZ)).toEqual({ day: '2026-12-09', minutes: 600 });
    // 03:00 UTC del 10 sigue siendo el 9 en Monterrey.
    expect(dayInZone(new Date('2026-12-10T03:00:00Z'), TZ)).toBe('2026-12-09');
    // Respaldo UTC-6 si no hay zona.
    expect(zonedParts(NOW, null)).toEqual({ day: '2026-12-09', minutes: 600 });
  });
});

describe('importes', () => {
  it('lee pesos a centavos', () => {
    expect(cents('450')).toBe(45000);
    expect(cents('450.5')).toBe(45050);
    expect(cents('1,200.25')).toBe(120025);
    expect(cents('1,234,567')).toBe(123456700);
    expect(cents('4.505')).toBeNull();
    // Coma con uno o dos números al final: son centavos, igual que en la PC. "450,50" no son $45,050.00.
    expect(cents('450,50')).toBe(45050);
    expect(cents('85,5')).toBe(8550);
    for (const typo of ['12,34,567', '1200,000', '1,200,5', ',500', '1,20.5']) expect(cents(typo)).toBeNull();
    expect(cents('abc')).toBeNull();
    expect(cents('')).toBeNull();
  });
  it('suma el total y lo cobrado', () => {
    const d = draft({ lines: [line('A', '2', '100.50'), line('B', '1', '50')] });
    expect(draftTotal(d)).toBe(25100);
    expect(paidAmount({ ...d, kind: 'complete' })).toBe(25100);
    expect(paidAmount({ ...d, kind: 'advance', advance: '100' })).toBe(10000);
    expect(paidAmount({ ...d, kind: 'pending' })).toBe(0);
  });
});

describe('fecha de entrega (horario del taller)', () => {
  it('acepta lunes a viernes de 9 a 19 y sábado de 9 a 15', () => {
    expect(checkDue('2026-12-11', '12:00', NOW, TZ)).toBe('2026-12-11T12:00');
    expect(checkDue('2026-12-11', '19:00', NOW, TZ)).toBe('2026-12-11T19:00');
    expect(checkDue('2026-12-12', '15:00', NOW, TZ)).toBe('2026-12-12T15:00');
  });
  it('rechaza fuera de horario, domingo y fechas pasadas', () => {
    expect(() => checkDue('2026-12-11', '19:30', NOW, TZ)).toThrow(/fuera del horario/);
    expect(() => checkDue('2026-12-11', '08:30', NOW, TZ)).toThrow(/fuera del horario/);
    expect(() => checkDue('2026-12-12', '16:00', NOW, TZ)).toThrow(/fuera del horario/); // sábado
    expect(() => checkDue('2026-12-13', '12:00', NOW, TZ)).toThrow(/fuera del horario/); // domingo
    expect(() => checkDue('2026-12-09', '09:30', NOW, TZ)).toThrow(/ya pasó/);
  });
  it('pide fecha y hora', () => {
    expect(() => checkDue('2026-12-11', '', NOW, TZ)).toThrow(DraftError);
  });
  it('las horas rápidas caben en el horario de ese día', () => {
    expect(quickHours('2026-12-11')).toEqual(['10:00', '12:00', '14:00', '17:00']); // viernes
    expect(quickHours('2026-12-12')).toEqual(['10:00', '12:00', '14:00']); // sábado cierra a las 15:00
    for (const hour of [...quickHours('2026-12-11')]) expect(checkDue('2026-12-11', hour, NOW, TZ)).toBe(`2026-12-11T${hour}`);
    for (const hour of quickHours('2026-12-12')) expect(checkDue('2026-12-12', hour, NOW, TZ)).toBe(`2026-12-12T${hour}`);
  });
});

describe('cuerpo del pedido', () => {
  it('arma el pedido de una clienta nueva con el detalle del servicio y anticipo', () => {
    expect(build(draft({ lines: [line('Ajuste de cintura', '1', '450', ' Acabado a mano ')], notes: ' Cintura: 70 cm ' }))).toEqual({
      client: { id: null, name: 'Clienta Ficticia', phone: '8100000001', confirm_new: false },
      items: [{ description: 'Ajuste de cintura', quantity: 1, unit_minor: 45000, catalog_id: 3, notes: 'Acabado a mano' }],
      garments: ['Prenda 1'],
      due_local: '2026-12-11T12:00',
      notes: 'Cintura: 70 cm',
      schedule_reason: '',
      location_id: null, // la ubicación se asigna después, en el detalle
      payment: { kind: 'advance', method: 'cash', amount_minor: 20000 },
      request_key: 'nc-clave-de-prueba-0001',
    });
  });
  it('una clienta existente va solo con su id y sin medidas', () => {
    const payload = build(draft({ clientId: 7, clientPhone: '8100000001' }));
    expect(payload.client).toEqual({ id: 7, name: 'Clienta Ficticia', phone: '8100000001', confirm_new: false });
    expect('measurements' in payload.client).toBe(false);
  });
  it('servicios fuera del catálogo van sin catalog_id y las prendas se numeran', () => {
    const payload = build(draft({ lines: [line('Bordado especial', '2', '99')], garmentCount: '2', advance: '50' }));
    expect(payload.items[0].catalog_id).toBeNull();
    expect(payload.garments).toEqual(['Prenda 1', 'Prenda 2']);
  });
  it('pago completo cobra el total y pendiente cobra cero', () => {
    expect(build(draft({ kind: 'complete' })).payment.amount_minor).toBe(45000);
    expect(build(draft({ kind: 'pending' })).payment.amount_minor).toBe(0);
  });
  it('valida lo mismo que el servidor', () => {
    fails(draft({ clientName: '  ' }), /nombre/);
    fails(draft({ clientPhone: '123' }), /10 dígitos/);
    fails(draft({ lines: [line('', '1', '10')] }), /descripción/);
    fails(draft({ lines: [line('X', '0', '10')] }), /cantidad/);
    fails(draft({ lines: [line('X', '101', '10')] }), /cantidad/);
    fails(draft({ lines: [line('X', '1', '10.999')] }), /precio/);
    fails(draft({ lines: [line('X', '1', '0')] }), /total/);
    fails(draft({ lines: [line('X', '1', '10', 'x'.repeat(501))] }), /detalle de cada servicio/);
    fails(draft({ advance: '0' }), /anticipo/);
    fails(draft({ advance: '450' }), /anticipo/); // todo el total es "Pago completo"
    fails(draft({ advance: '500' }), /anticipo/);
    fails(draft({ garmentCount: '0' }), /prendas/);
    fails(draft({ garmentCount: '101' }), /prendas/);
    fails(draft({ dueTime: '' }), /fecha y la hora/);
    fails(draft({ dueTime: '22:00' }), /fuera del horario/);
  });
  it('cada error dice en qué apartado está, para llevar la pantalla ahí', () => {
    const field = (d: OrderDraft) => {
      try {
        build(d);
      } catch (e) {
        return (e as DraftError).field;
      }
      return null;
    };
    expect(field(draft({ clientName: '' }))).toBe('client');
    expect(field(draft({ clientPhone: '81' }))).toBe('phone');
    expect(field(draft({ lines: [line('', '1', '10')] }))).toBe('services');
    expect(field(draft({ advance: '0' }))).toBe('payment');
    expect(field(draft({ dueTime: '' }))).toBe('due');
    expect(field(draft({ garmentCount: '' }))).toBe('garments');
    expect(field(draft({ notes: 'x'.repeat(1001) }))).toBe('notes');
    expect(field(draft())).toBeNull();
  });
  it('la etiqueta de la cola muestra clienta y total', () => {
    expect(orderLabel(build(draft()))).toBe('Clienta Ficticia · $450.00');
  });
});

describe('identificador del intento', () => {
  it('cumple el formato del servidor y no se repite', () => {
    const keys = new Set(Array.from({ length: 200 }, () => makeRequestKey()));
    expect(keys.size).toBe(200);
    for (const key of keys) expect(key).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
  });
});

describe('clientas', () => {
  it('limpia el celular como el servidor', () => {
    expect(cleanPhone('+52 (81) 1234-5678')).toBe('8112345678');
    expect(() => cleanPhone('81123')).toThrow(DraftError);
  });
  it('detecta una clienta nueva que se parece a una existente', () => {
    const known = [{ name_normalized: 'maria lopez', phone: '8100000002' }];
    const base = { clientId: null, clientName: 'María López', clientPhone: '8199999999' };
    expect(looksDuplicate(base, known, normalizeName)).toBe(true); // mismo nombre sin acentos
    expect(looksDuplicate({ ...base, clientName: 'Otra', clientPhone: '81 0000 0002' }, known, normalizeName)).toBe(true); // mismo celular
    expect(looksDuplicate({ ...base, clientName: 'Otra' }, known, normalizeName)).toBe(false);
    expect(looksDuplicate({ ...base, clientId: 5 }, known, normalizeName)).toBe(false);
  });
});

describe('ayuda 50 %', () => {
  const lines = (price: string, quantity = '1') => ({ ...emptyDraft('2026-12-09'), lines: [line('Bastilla', quantity, price)] });
  it('da la mitad del total en pesos', () => {
    expect(halfAdvance(lines('300'))).toBe('150');
    expect(halfAdvance(lines('451'))).toBe('225.50');
    expect(halfAdvance(lines('100.05'))).toBe('50.03'); // se redondea al centavo
    expect(halfAdvance(lines('250', '3'))).toBe('375');
  });
  it('sin total no sugiere nada útil', () => {
    expect(halfAdvance(lines(''))).toBe('0');
  });
});
