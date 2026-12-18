/**
 * Data de competência dos lançamentos (seção 3.7): mês ao qual a receita/despesa pertence,
 * independentemente de quando vence ou é paga. Lançamentos antigos, sem o campo, usam o vencimento.
 */
import { FinancialTransaction } from '../types';

export function getCompetenceDate(t: Pick<FinancialTransaction, 'competenceDate' | 'dueDate'>): string {
  return (t.competenceDate || t.dueDate || '').slice(0, 10);
}

export interface CompetenceRow {
  month: string; // AAAA-MM
  revenue: number;
  expense: number;
  result: number;
}

/** Resultado por competência: soma do valor lançado (não do efetivamente pago), por mês, sem cancelados. */
export function competenceMonthlyRows(
  transactions: FinancialTransaction[],
  fromDate: string,
  toDate: string
): CompetenceRow[] {
  const map = new Map<string, CompetenceRow>();
  for (const t of transactions) {
    if (t.status === 'Cancelado') continue;
    const date = getCompetenceDate(t);
    if (!date || date < fromDate || date > toDate) continue;
    const key = date.slice(0, 7);
    const row = map.get(key) || { month: key, revenue: 0, expense: 0, result: 0 };
    if (t.type === 'receita') row.revenue += t.value;
    else row.expense += t.value;
    row.result = row.revenue - row.expense;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => a.month.localeCompare(b.month));
}
