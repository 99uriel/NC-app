// Imita operativo_cash.py (office-8-bit) para probar la pantalla del corte sin la PC.
import { ApiError } from '../../src/api/errors';
import type { CashAttempt, CashClosePayload, CashState } from '../../src/api/types';

export function createFakeCash(opts: { opening: number; cashSales: number; transfers: number }) {
  const history: CashAttempt[] = [];
  let approved = false;
  const expected = (spent: number) => opts.opening + opts.cashSales - spent;

  function state(admin: boolean): CashState {
    const last = history.at(-1);
    const status = approved ? 'approved' : !last ? 'new' : last.status === 'review' ? 'review' : history.length >= 3 ? 'locked' : 'mismatch';
    const result: CashState = { day: '2026-12-10', status };
    if (last) Object.assign(result, { counted_minor: last.counted_minor, expenses: last.expenses, notes: last.notes });
    if (admin) {
      const spent = last ? last.expenses.reduce((s, x) => s + x.amount_minor, 0) : 0;
      Object.assign(result, {
        opening_minor: opts.opening, withdrawals_minor: 0, cash_minor: opts.cashSales, transfer_minor: opts.transfers,
        expected_minor: expected(spent), history: history.map((a) => ({ ...a })),
      });
    }
    return result;
  }

  return {
    history,
    state,
    submit(p: CashClosePayload): CashState {
      const before = state(false).status;
      if (['approved', 'review', 'locked'].includes(before)) throw new ApiError('conflict', 409, 'Corte pendiente de administración o ya autorizado.');
      const spent = p.expenses.reduce((s, x) => s + x.amount_minor, 0);
      const exp = expected(spent);
      history.push({
        id: history.length + 1, actor: 'Colaboradora de prueba', counted_minor: p.counted_minor, expected_minor: exp,
        difference_minor: p.counted_minor - exp, expenses: p.expenses, notes: p.notes,
        status: Math.abs(p.counted_minor - exp) <= 1000 ? 'review' : 'mismatch', sent_at: '2026-12-11T02:00:00Z',
      });
      return state(false);
    },
    approve(p: { attempt_id: number; expected_minor: number; reason: string }): CashState {
      const now = state(true);
      if (now.status === 'approved' || !history.length) throw new ApiError('conflict', 409, 'No hay un corte pendiente.');
      if (p.attempt_id !== history.at(-1)!.id || p.expected_minor !== now.expected_minor) throw new ApiError('conflict', 409, 'El corte cambió. Actualiza la pantalla.');
      if (Math.abs(history.at(-1)!.counted_minor - now.expected_minor!) > 1000 && !p.reason.trim()) throw new ApiError('invalid', 400, 'Revisa el campo motivo.');
      approved = true;
      return state(true);
    },
  };
}
