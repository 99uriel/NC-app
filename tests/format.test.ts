import { addDays, dueCaption, localDue, longDay, money, monthYear, stageLabel, weekStart } from '../src/format';
import { validFilter } from '../src/orders/filters';

describe('money (centavos MXN)', () => {
  it('formatea pesos con centavos', () => {
    expect(money(45000)).toBe('$450.00');
    expect(money(5)).toBe('$0.05');
    expect(money(0)).toBe('$0.00');
    expect(money(123456789)).toBe('$1,234,567.89');
    expect(money(-2550)).toBe('-$25.50');
  });
});

describe('fechas del taller', () => {
  it('localDue y dueCaption leen el texto sin convertir zonas', () => {
    expect(localDue('2026-12-12T12:00')).toBe('12/12/2026 · 12:00');
    expect(localDue('')).toBe('');
    expect(dueCaption('2026-12-09T09:30')).toBe('09 dic · 09:30');
  });

  it('suma días cruzando mes y año', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('la semana empieza en lunes', () => {
    expect(weekStart('2026-12-09')).toBe('2026-12-07'); // miércoles -> lunes
    expect(weekStart('2026-12-07')).toBe('2026-12-07'); // lunes
    expect(weekStart('2026-12-13')).toBe('2026-12-07'); // domingo
  });

  it('nombra el día y el mes en español', () => {
    expect(longDay('2026-12-09')).toBe('miércoles 9 de diciembre');
    expect(monthYear('2026-12-09')).toBe('diciembre 2026');
  });
});

describe('etapas', () => {
  it('usa la etapa de producción y respeta cancelado', () => {
    expect(stageLabel({ state: 'ironing', production_stage: 'sewing' })).toBe('En costura');
    expect(stageLabel({ state: 'ready', production_stage: 'ready' })).toBe('Listo');
    expect(stageLabel({ state: 'cancelled', production_stage: null })).toBe('Cancelado');
    expect(stageLabel({ state: 'pending', production_stage: null })).toBe('Recibido');
  });
});

describe('filtros', () => {
  it('descarta filtros desconocidos', () => {
    expect(validFilter('today')).toBe('today');
    expect(validFilter('inventado')).toBe('all');
    expect(validFilter(undefined)).toBe('all');
    expect(validFilter(['late'])).toBe('all');
  });
});
