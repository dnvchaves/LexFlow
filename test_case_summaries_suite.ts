import { buildCaseTimeline, computeCaseFinancialSummary } from './src/services/caseSummaries';
import { formatCurrency, formatDate, formatDateTime } from './src/services/formatters';

let passed = 0, failed = 0;
const ok = (c: boolean, m: string) => { if (c) { passed++; console.log(`  ✓ ${m}`); } else { failed++; console.error(`  ✗ ${m}`); } };

console.log('\nFormatadores');
ok(formatDate('2026-12-14') === '14/12/2026' && formatDate('2026-12-14T23:59:00.000Z') === '14/12/2026', 'formatDate converte AAAA-MM-DD sem mudar de dia');
ok(formatDate(undefined) === '-' && formatDate('') === '-', 'formatDate devolve "-" quando vazio');
ok(formatDateTime('não é data') === 'não é data' && formatDateTime(undefined) === '-', 'formatDateTime tolera valores inválidos');
ok(/R\$\s?1\.234,50/.test(formatCurrency(1234.5)), 'formatCurrency usa o formato brasileiro');

console.log('\nResumo financeiro do caso');
const tr = (id: string, type: string, value: number, status: string): any => ({ id, type, value, status, description: id, category: 'c', dueDate: '2026-12-01', registeredByUserId: 'u', createdAt: 'x' });
const fin = computeCaseFinancialSummary([tr('a', 'receita', 1000, 'Pago'), tr('b', 'receita', 500, 'Pendente'), tr('c', 'receita', 200, 'Vencido'), tr('d', 'despesa', 300, 'Pago'), tr('e', 'despesa', 100, 'Pendente'), tr('f', 'receita', 999, 'Cancelado')]);
ok(fin.receitasPagas === 1000 && fin.receitasPendentes === 700, 'Receitas: pagas e pendentes (inclui vencidas); cancelada ignorada');
ok(fin.despesasPagas === 300 && fin.despesasPendentes === 100, 'Despesas: pagas e pendentes');
ok(fin.saldoLiquido === 700 && fin.totalGeral === 1700, 'Saldo líquido = receitas pagas - despesas pagas; total geral = recebido + a receber');

console.log('\nLinha do tempo do caso');
const base = { responsibleId: 'u', responsibleName: 'U', createdAt: '2026-12-01T10:00:00Z' };
const input: any = {
  currentCase: { id: 'k1', clientId: 'c1' },
  caseMovements: [{ id: 'm1', processId: 'p1', date: '2026-12-10', title: 'Despacho', description: 'd', type: 'Despacho', registeredByName: 'U', createdAt: '2026-12-10T10:00:00Z' }],
  caseTasks: [{ id: 't1', title: 'Tarefa', description: '', priority: 'Alta', dueDate: '2026-12-12', status: 'A fazer', category: 'x', ...base }],
  caseEvents: [{ id: 'e1', title: 'Audiência', type: 'audiência', date: '2026-12-15', time: '14:00', duration: 60, ...base }],
  caseTransactions: [tr('x', 'receita', 100, 'Pago')],
  processes: [{ id: 'p1', number: '0001' }],
  timelineFilter: 'todos',
};
const all = buildCaseTimeline(input);
ok(all.length >= 4, `Reúne andamento, tarefa, evento e financeiro (${all.length} itens)`);
ok(all.every((it, i) => i === 0 || new Date(all[i - 1].eventDate).getTime() >= new Date(it.eventDate).getTime()), 'Ordem decrescente pela data do acontecimento');
const mov = all.find((it) => it.type === 'andamento')!;
ok(mov.badge === 'Andamento Manual' && mov.originSource === 'Registro manual' && /0001/.test(mov.subtext || ''), 'Andamento sai como "Andamento Manual" e cita o processo');
ok(buildCaseTimeline({ ...input, timelineFilter: 'tarefa' }).every((it) => it.type === 'tarefa'), 'Filtro por categoria funciona');
ok(buildCaseTimeline({ ...input, currentCase: null }).length === 0, 'Sem caso selecionado, a linha do tempo é vazia');

console.log(`\nResultado: ${passed} aprovados, ${failed} reprovados.`);
if (failed > 0) process.exit(1);
