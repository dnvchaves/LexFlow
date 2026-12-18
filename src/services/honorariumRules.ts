import type { FinancialTransaction } from '../types';

export interface InstallmentDraft {
  amount: number;
  dueDate: string;
}

/** Divide o total em parcelas exatas em centavos e preserva o dia do mês sempre que possível. */
export function buildHonorariumInstallments(
  totalAmount: number,
  count: number,
  firstDueDate: string,
  intervalMonths: number
): InstallmentDraft[] {
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) throw new Error('O valor total deve ser maior que zero.');
  if (!Number.isInteger(count) || count < 1 || count > 60) throw new Error('A quantidade deve estar entre 1 e 60 parcelas.');
  if (!Number.isInteger(intervalMonths) || intervalMonths < 1 || intervalMonths > 24) throw new Error('O intervalo deve estar entre 1 e 24 meses.');
  const [year, month, day] = firstDueDate.split('-').map(Number);
  const initial = new Date(year, month - 1, day, 12);
  if (!firstDueDate || Number.isNaN(initial.getTime()) || initial.getFullYear() !== year || initial.getMonth() !== month - 1 || initial.getDate() !== day) {
    throw new Error('A data do primeiro vencimento é inválida.');
  }
  const totalCents = Math.round(totalAmount * 100);
  if (totalCents < count) throw new Error('A quantidade de parcelas não pode ser maior que o total disponível em centavos.');
  const baseCents = Math.floor(totalCents / count);
  const extraCents = totalCents - baseCents * count;
  return Array.from({ length: count }, (_, index) => {
    const targetMonth = month - 1 + index * intervalMonths;
    const targetYear = year + Math.floor(targetMonth / 12);
    const normalizedMonth = targetMonth % 12;
    const lastDay = new Date(targetYear, normalizedMonth + 1, 0).getDate();
    const due = new Date(targetYear, normalizedMonth, Math.min(day, lastDay), 12);
    return {
      amount: (baseCents + (index < extraCents ? 1 : 0)) / 100,
      dueDate: `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`
    };
  });
}

export function getTransactionPaidAmount(transaction?: FinancialTransaction): number {
  if (!transaction) return 0;
  return Math.min(transaction.value, Math.max(0, transaction.paidAmount ?? (transaction.status === 'Pago' ? transaction.value : 0)));
}

export function validatePartialPayment(currentPaid: number, totalAmount: number, paymentAmount: number): boolean {
  return Number.isFinite(currentPaid) && Number.isFinite(totalAmount) && Number.isFinite(paymentAmount)
    && currentPaid >= 0 && totalAmount > 0 && currentPaid <= totalAmount
    && paymentAmount > 0 && paymentAmount <= totalAmount - currentPaid;
}
