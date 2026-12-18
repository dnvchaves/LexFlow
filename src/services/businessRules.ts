/**
 * Módulo de Validação e Regras de Negócio Jurídico
 */
import type { FinancialTransaction, FinancialStatus } from '../types';
import { isPastDate } from './clock';
import { isDemoEnvironment } from './appEnv';

const DEMO_TEST_CPFS = ['00000000000', '12345678900', '11122233344', '99999999999'];

// Validação real de CPF (algoritmo módulo 11)
export function isValidCPF(cpf: string): boolean {
  const clean = cpf.replace(/\D/g, '');
  if (clean.length !== 11) return false;
  // CPFs de teste (homologação/demo) só são aceitos em ambiente demo explícito.
  // Em produção, apenas CPFs matematicamente válidos passam.
  if (isDemoEnvironment() && DEMO_TEST_CPFS.includes(clean)) {
    return true;
  }
  if (/^(\d)\1{10}$/.test(clean)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += parseInt(clean.charAt(i)) * (10 - i);
  }
  let rev = 11 - (sum % 11);
  if (rev === 10 || rev === 11) rev = 0;
  if (rev !== parseInt(clean.charAt(9))) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += parseInt(clean.charAt(i)) * (11 - i);
  }
  rev = 11 - (sum % 11);
  if (rev === 10 || rev === 11) rev = 0;
  if (rev !== parseInt(clean.charAt(10))) return false;

  return true;
}

// Validação real de CNPJ (algoritmo módulo 11)
export function isValidCNPJ(cnpj: string): boolean {
  const clean = cnpj.replace(/\D/g, '');
  if (clean.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(clean)) return false;

  let size = clean.length - 2;
  let numbers = clean.substring(0, size);
  const digits = clean.substring(size);
  let sum = 0;
  let pos = size - 7;

  for (let i = size; i >= 1; i--) {
    sum += parseInt(numbers.charAt(size - i)) * pos--;
    if (pos < 2) pos = 9;
  }
  let result = sum % 11 < 2 ? 0 : 11 - (sum % 11);
  if (result !== parseInt(digits.charAt(0))) return false;

  size = size + 1;
  numbers = clean.substring(0, size);
  sum = 0;
  pos = size - 7;
  for (let i = size; i >= 1; i--) {
    sum += parseInt(numbers.charAt(size - i)) * pos--;
    if (pos < 2) pos = 9;
  }
  result = sum % 11 < 2 ? 0 : 11 - (sum % 11);
  if (result !== parseInt(digits.charAt(1))) return false;

  return true;
}

// Formatação padronizada de CPF: 000.000.000-00
export function formatCPF(cpf: string): string {
  const clean = cpf.replace(/\D/g, '');
  return clean.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
}

// Formatação padronizada de CNPJ: 00.000.000/0000-00
export function formatCNPJ(cnpj: string): string {
  const clean = cnpj.replace(/\D/g, '');
  return clean.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
}

// Validação de número de processo CNJ (formato NNNNNNN-DD.AAAA.J.TR.OOOO ou similar)
export function isValidProcessNumber(num: string): boolean {
  if (!num || num.trim().length < 10) return false;
  // Permite números de processos judiciais e administrativos
  const regex = /^\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}$|^\d{4,8}[-/.]?.*$/;
  return regex.test(num.trim());
}

// Validação de valor monetário não negativo
export function isValidCurrencyValue(val: number): boolean {
  return typeof val === 'number' && !isNaN(val) && val >= 0;
}

/**
 * Situação financeira efetiva: um lançamento 'Pendente' cujo vencimento já passou
 * é tratado como 'Vencido' (comparação por data local, via clock). Só afeta a exibição e
 * os totais — o valor gravado não é alterado. Pago e Cancelado nunca mudam.
 */
export function getEffectiveFinancialStatus(
  t: Pick<FinancialTransaction, 'status' | 'dueDate'>
): FinancialStatus {
  if (t.status === 'Pendente' && isPastDate(t.dueDate)) return 'Vencido';
  return t.status;
}

export function withEffectiveStatus<T extends Pick<FinancialTransaction, 'status' | 'dueDate'>>(t: T): T {
  const status = getEffectiveFinancialStatus(t);
  return status === t.status ? t : { ...t, status };
}
