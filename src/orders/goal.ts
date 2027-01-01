import type { SalesPeriod } from '../api/types';

export interface WeekGoal {
  goal: number;
  // Se redondea hacia abajo: 99.9 % todavía no es meta cumplida.
  percent: number;
  missing: number;
  done: boolean;
  cheer: string;
}

// Avance de la semana contra la meta de la PC. null si no hay meta (o la PC es una versión anterior).
export function weekGoal(sales: SalesPeriod | null | undefined): WeekGoal | null {
  const goal = sales?.goal_minor ?? 0;
  if (!sales || goal <= 0) return null;
  const percent = Math.max(0, Math.floor((sales.contracted_minor * 100) / goal));
  const done = percent >= 100;
  const cheer = done ? '¡Meta cumplida!' : percent >= 75 ? '¡Ya casi llegamos!' : percent >= 40 ? '¡Vamos muy bien!' : '¡Vamos por la meta!';
  return { goal, percent, missing: Math.max(0, goal - sales.contracted_minor), done, cheer };
}
