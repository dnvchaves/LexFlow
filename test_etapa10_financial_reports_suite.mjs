import assert from 'node:assert/strict';
import { paidAmountInPeriod, paidAmountAllTime, transactionOutstandingAmount } from './src/services/financialReportRules.ts';

const installment = {
  id: 'trx-1', type: 'receita', description: 'Honorários - parcela 1', category: 'Honorários',
  value: 1000, paidAmount: 600, dueDate: '2026-12-10', paymentDate: '2026-12-03',
  status: 'Pendente', registeredByUserId: 'owner', createdAt: '2026-11-01'
};
const history = [
  { id: 'p1', amount: 250, date: '2026-11-20', method: 'PIX', registeredByUserId: 'owner', createdAt: '2026-11-20' },
  { id: 'p2', amount: 350, date: '2026-12-03', method: 'PIX', registeredByUserId: 'owner', createdAt: '2026-12-03' }
];
assert.equal(paidAmountInPeriod(installment, history, '2026-11-01', '2026-11-30'), 250, 'parcela parcial considera recebimentos realizados no mês correto');
assert.equal(paidAmountInPeriod(installment, history, '2026-12-01', '2026-12-31'), 350, 'recebimento posterior é atribuído ao mês da data efetiva');
assert.equal(paidAmountAllTime(installment, history), 600, 'total recebido usa soma do histórico de pagamentos');
assert.equal(transactionOutstandingAmount(installment), 400, 'saldo pendente desconta pagamentos parciais');
const paidLegacy = { ...installment, status: 'Pago', paidAmount: undefined, paymentDate: undefined };
assert.equal(paidAmountInPeriod(paidLegacy, undefined, '2026-12-01', '2026-12-31'), 1000, 'registros legados quitados usam vencimento como referência quando não há data de pagamento');
const noHistory = { ...installment, paymentDate: '2026-12-03' };
assert.equal(paidAmountInPeriod(noHistory, undefined, '2026-12-01', '2026-12-31'), 600, 'lançamento sem histórico detalhado usa paidAmount e paymentDate');
console.log('Etapa 10 — Relatórios financeiros: 6/6 testes aprovados.');
