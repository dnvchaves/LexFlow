import type { FinancialTransaction, HonorariumPaymentRecord } from '../types';

export function transactionPaidAmount(transaction: FinancialTransaction): number {
  const amount = transaction.paidAmount ?? (transaction.status === 'Pago' ? transaction.value : 0);
  return Math.min(transaction.value, Math.max(0, amount));
}

export function transactionOutstandingAmount(transaction: FinancialTransaction): number {
  return Math.max(0, transaction.value - transactionPaidAmount(transaction));
}

export function paidAmountInPeriod(
  transaction: FinancialTransaction,
  history: HonorariumPaymentRecord[] | undefined,
  fromDate: string,
  toDate: string
): number {
  if (history?.length) {
    return history
      .filter(payment => payment.date >= fromDate && payment.date <= toDate)
      .reduce((sum, payment) => sum + payment.amount, 0);
  }
  const paymentDate = transaction.paymentDate || (transaction.status === 'Pago' ? transaction.dueDate : '');
  return paymentDate >= fromDate && paymentDate <= toDate ? transactionPaidAmount(transaction) : 0;
}

export function paidAmountAllTime(
  transaction: FinancialTransaction,
  history: HonorariumPaymentRecord[] | undefined
): number {
  return history?.length
    ? history.reduce((sum, payment) => sum + payment.amount, 0)
    : transactionPaidAmount(transaction);
}
