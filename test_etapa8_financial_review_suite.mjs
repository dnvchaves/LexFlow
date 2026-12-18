import { filterFinancialTransactionsByMonth, getFinancialCashTotals, getFinancialCategoryTotals, validateFinancialTransaction } from './src/services/financialReviewRules.ts';
const base = { id:'x', description:'Honorários', clientId:'c1', category:'Honorários', value:100, dueDate:'2026-12-01', status:'Pago', registeredByUserId:'u1', createdAt:'2026-01-01' };
const rows = [
  { ...base, id:'paid-dec', paymentDate:'2026-12-02', type:'receita' },
  { ...base, id:'paid-nov', dueDate:'2026-12-01', paymentDate:'2026-11-30', type:'despesa' },
  { ...base, id:'pending-dec', status:'Pendente', paymentDate:undefined, type:'receita' },
  { ...base, id:'cancel-dec', status:'Cancelado', type:'despesa', category:'Cancelada' },
  { ...base, id:'overdue-dec', status:'Pendente', dueDate:'2026-11-01', paymentDate:undefined, type:'despesa', category:'Vencida' }
];
let passed=0;
function assert(ok,msg){ if(!ok) throw new Error(msg); passed++; console.log('✓ '+msg); }
const dec = filterFinancialTransactionsByMonth(rows,'2026-12');
assert(dec.some(x=>x.id==='paid-dec') && !dec.some(x=>x.id==='paid-nov'), 'filtro mensal usa data efetiva de pagamento para lançamentos pagos');
assert(dec.some(x=>x.id==='pending-dec'), 'filtro mensal usa vencimento para lançamentos em aberto');
const cash=getFinancialCashTotals(rows);
assert(cash.receitas===100 && cash.despesas===100, 'fluxo de caixa soma somente receitas e despesas pagas');
const cats=getFinancialCategoryTotals(rows);
assert(cats['Cancelada']===undefined && cats['Vencida']===100, 'gráfico por categoria exclui cancelamentos e preserva despesas em aberto');
assert(validateFinancialTransaction({...base,value:0})!==null, 'valor zero é rejeitado');
assert(validateFinancialTransaction({...base,status:'Pago',paymentDate:undefined})!==null, 'status pago exige data de pagamento');
assert(validateFinancialTransaction({...base,status:'Pendente',paymentDate:undefined})===null, 'pendência sem data de pagamento é válida');
console.log(`Etapa 8 — ${passed}/7 verificações aprovadas.`);
