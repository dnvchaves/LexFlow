import { getEffectiveFinancialStatus, withEffectiveStatus } from './src/services/businessRules';
import { getToday, isPastDate } from './src/services/clock';
import { demoOnly } from './src/services/db';

let passed = 0, failed = 0;
function assert(cond: boolean, msg: string) {
  if (cond) { passed++; console.log(`  ✓ ${msg}`); } else { failed++; console.error(`  ✗ ${msg}`); }
}
const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};
const today = getToday();

console.log('1. Status financeiro efetivo');
assert(getEffectiveFinancialStatus({ status: 'Pendente', dueDate: addDays(today, -1) }) === 'Vencido', 'Pendente com vencimento ontem vira Vencido');
assert(getEffectiveFinancialStatus({ status: 'Pendente', dueDate: today }) === 'Pendente', 'Pendente que vence hoje continua Pendente');
assert(getEffectiveFinancialStatus({ status: 'Pendente', dueDate: addDays(today, 5) }) === 'Pendente', 'Pendente futuro continua Pendente');
assert(getEffectiveFinancialStatus({ status: 'Pago', dueDate: addDays(today, -30) }) === 'Pago', 'Pago nunca vira Vencido');
assert(getEffectiveFinancialStatus({ status: 'Cancelado', dueDate: addDays(today, -30) }) === 'Cancelado', 'Cancelado nunca vira Vencido');
assert(getEffectiveFinancialStatus({ status: 'Vencido', dueDate: addDays(today, -2) }) === 'Vencido', 'Vencido manual é preservado');
const original: { status: 'Pendente' | 'Vencido'; dueDate: string; value: number } = { status: 'Pendente', dueDate: addDays(today, -3), value: 100 };
const mapped = withEffectiveStatus(original);
assert(mapped.status === 'Vencido' && original.status === 'Pendente', 'withEffectiveStatus não altera o objeto original');
const same = { status: 'Pago' as const, dueDate: today };
assert(withEffectiveStatus(same) === same, 'sem mudança, devolve a mesma referência');

console.log('2. Atraso de tarefa por data (sem desvio de fuso)');
assert(!isPastDate(today), 'tarefa que vence hoje NÃO está atrasada');
assert(isPastDate(addDays(today, -1)), 'tarefa de ontem está atrasada');
assert(!isPastDate(addDays(today, 1)), 'tarefa de amanhã não está atrasada');

console.log('3. Dados de demonstração só em ambiente demo');
const prevEnv = process.env.VITE_APP_ENV;
process.env.VITE_APP_ENV = 'production';
assert(demoOnly([1, 2, 3]).length === 0, 'produção: estado inicial vazio');
process.env.VITE_APP_ENV = '';
assert(demoOnly([1, 2, 3]).length === 0, 'ambiente desconhecido: estado inicial vazio');
process.env.VITE_APP_ENV = 'demo';
assert(demoOnly([1, 2, 3]).length === 3, 'demo: mantém dados de demonstração');
if (prevEnv === undefined) delete process.env.VITE_APP_ENV; else process.env.VITE_APP_ENV = prevEnv;

console.log(`\nRESULTADO FINAL: ${passed} aprovados | ${failed} falharam`);
process.exit(failed ? 1 : 0);
