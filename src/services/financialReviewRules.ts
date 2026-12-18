import type { FinancialTransaction } from '../types';

function effectiveStatus(transaction: FinancialTransaction): FinancialTransaction['status'] {
  if (transaction.status === 'Pendente' && transaction.dueDate) {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (transaction.dueDate < today) return 'Vencido';
  }
  return transaction.status;
}

export function filterFinancialTransactionsByMonth(
  transactions: FinancialTransaction[], monthPrefix: string
): FinancialTransaction[] {
  return transactions.filter((raw) => {
    const transaction = { ...raw, status: effectiveStatus(raw) };
    const referenceDate = transaction.status === 'Pago'
      ? (transaction.paymentDate || transaction.dueDate)
      : transaction.dueDate;
    return (referenceDate || '').startsWith(monthPrefix);
  });
}

export function getFinancialCashTotals(transactions: FinancialTransaction[]) {
  return transactions.reduce((totals, raw) => {
    const transaction = { ...raw, status: effectiveStatus(raw) };
    if (transaction.status !== 'Pago' || transaction.type === undefined) return totals;
    if (transaction.type === 'receita') totals.receitas += transaction.value;
    if (transaction.type === 'despesa') totals.despesas += transaction.value;
    return totals;
  }, { receitas: 0, despesas: 0 });
}

export function getFinancialCategoryTotals(transactions: FinancialTransaction[]) {
  return transactions.reduce<Record<string, number>>((totals, raw) => {
    const transaction = { ...raw, status: effectiveStatus(raw) };
    if (transaction.type === 'despesa' && transaction.status !== 'Cancelado') {
      totals[transaction.category] = (totals[transaction.category] || 0) + transaction.value;
    }
    return totals;
  }, {});
}

export function validateFinancialTransaction(input: Pick<FinancialTransaction, 'description' | 'value' | 'dueDate' | 'status' | 'paymentDate'>): string | null {
  if (!input.description.trim() || !input.dueDate) return 'Descrição e vencimento são obrigatórios.';
  if (!Number.isFinite(input.value) || input.value <= 0) return 'O valor deve ser maior que zero.';
  if (input.status === 'Pago' && !input.paymentDate) return 'Pagamento/recebimento exige data.';
  return null;
}
