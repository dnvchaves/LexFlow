import { computeTaskIndicators, isTaskOverdue, isTaskDueSoon, matchesIndicator } from './src/services/taskIndicators';
import { buildAgendaEntries, compareAgendaEntries, formatEntryTime, weekDays, addDays, toLocalISO } from './src/services/agendaItems';

let passed = 0, failed = 0;
const ok = (c: boolean, m: string) => { if (c) { passed++; console.log(`  ✓ ${m}`); } else { failed++; console.error(`  ✗ ${m}`); } };

const base = { responsibleId: 'u', responsibleName: 'U', createdAt: '2026-01-01T00:00:00Z' };
const events: any[] = [{ id: 'e1', title: 'Audiência', type: 'audiência', date: '2026-12-15', time: '14:00', duration: 60, ...base }];
const tasks: any[] = [
  { id: 't1', title: 'Protocolar', description: 'x', priority: 'Alta', dueDate: '2026-12-15', status: 'A fazer', category: 'Prazo Processual', processId: 'p1', ...base },
  { id: 't2', title: 'Ligar', description: '', priority: 'Média', dueDate: '2026-12-16', dueTime: '10:30', status: 'Em andamento', category: 'Administrativa', ...base },
  { id: 't3', title: 'Feita', description: '', priority: 'Baixa', dueDate: '2026-12-15', status: 'Concluída', category: 'Administrativa', ...base },
  { id: 't4', title: 'Cancelada', description: '', priority: 'Baixa', dueDate: '2026-12-15', status: 'Cancelada', category: 'Administrativa', ...base },
  { id: 't5', title: 'Sem data', description: '', priority: 'Baixa', dueDate: '', status: 'A fazer', category: 'Administrativa', ...base },
  { id: 't6', title: 'Vinda da providência', description: '', priority: 'Alta', dueDate: '2026-12-18', status: 'A fazer', category: 'Prazo', movementId: 'm2', ...base },
];
const movements: any[] = [
  { id: 'm1', processId: 'p1', title: 'Intimação', actionRequired: 'Manifestar-se', actionDueDate: '2026-12-20', actionStatus: 'Pendente', registeredByUserId: 'u', registeredByName: 'U', createdAt: 'x' },
  { id: 'm2', processId: 'p1', title: 'Decisão', actionRequired: 'Recorrer', actionDueDate: '2026-12-18', actionStatus: 'Pendente', registeredByUserId: 'u', registeredByName: 'U', createdAt: 'x' },
  { id: 'm3', processId: 'p1', title: 'Despacho', actionRequired: 'Cumprida', actionDueDate: '2026-12-19', actionStatus: 'Cumprida', registeredByUserId: 'u', registeredByName: 'U', createdAt: 'x' },
  { id: 'm4', processId: 'p1', title: 'Sem prazo', actionRequired: 'Algo', actionStatus: 'Pendente', registeredByUserId: 'u', registeredByName: 'U', createdAt: 'x' },
];
const processes: any[] = [{ id: 'p1', caseId: 'k1', clientId: 'c1' }];

console.log('\nAgenda integrada: tarefas e providências');
const all = buildAgendaEntries({ events, tasks, movements, processes });
const ids = all.map((e) => e.id);
ok(ids.includes('e1'), 'Eventos da agenda são mantidos');
ok(ids.includes('tarefa:t1') && ids.includes('tarefa:t2'), 'Tarefas em aberto com vencimento aparecem na agenda');
ok(!ids.includes('tarefa:t3'), 'Tarefa concluída não aparece');
ok(!ids.includes('tarefa:t4'), 'Tarefa cancelada não aparece');
ok(!ids.includes('tarefa:t5'), 'Tarefa sem data válida não aparece');
ok(all.find((e) => e.id === 'tarefa:t1')?.type === 'prazo', 'Tarefa de categoria "Prazo" vira item do tipo prazo');
ok(all.find((e) => e.id === 'tarefa:t2')?.type === 'compromisso' && all.find((e) => e.id === 'tarefa:t2')?.time === '10:30', 'Tarefa administrativa mantém o horário informado');
ok(ids.includes('providencia:m1'), 'Providência pendente com data-limite aparece');
ok(!ids.includes('providencia:m2') && ids.includes('tarefa:t6'), 'Providência que já virou tarefa aparece só como tarefa (sem duplicidade)');
ok(!ids.includes('providencia:m3'), 'Providência cumprida não aparece');
ok(!ids.includes('providencia:m4'), 'Providência sem data-limite não aparece');
const prov = all.find((e) => e.id === 'providencia:m1')!;
ok(prov.caseId === 'k1' && prov.clientId === 'c1' && prov.origin === 'providencia', 'Providência herda caso e cliente do processo');
ok(events.length === 1 && tasks.length === 6, 'Entradas originais não são alteradas');

console.log('\nOrdenação e rótulos');
const sorted = [...all].filter((e) => e.date === '2026-12-15').sort(compareAgendaEntries).map((e) => e.id);
ok(sorted[0] === 'tarefa:t1' && sorted[sorted.length - 1] === 'e1', 'Itens "dia todo" vêm antes dos horários marcados');
ok(formatEntryTime(prov) === 'Dia todo' && formatEntryTime(events[0]) === '14:00', 'Rótulo de horário: "Dia todo" ou HH:MM');

console.log('\nDatas locais (semana e dia)');
const wk = weekDays(new Date(2026, 11, 16, 23, 30)); // quarta-feira, 16/12/2026
ok(wk.length === 7 && toLocalISO(wk[0]) === '2026-12-13' && toLocalISO(wk[6]) === '2026-12-19', 'Semana de domingo (13/12) a sábado (19/12)');
ok(toLocalISO(addDays(new Date(2026, 11, 31, 22, 0), 1)) === '2027-01-01', 'Avanço de dia atravessa o ano corretamente');
ok(toLocalISO(new Date(2026, 11, 14, 23, 59)) === '2026-12-14', 'Data local às 23:59 não vira o dia seguinte (sem UTC)');

console.log('\nIndicadores de prazo das tarefas');
{
  const t = (id: string, due: string, status: string): any => ({ id, title: id, description: '', priority: 'Média', dueDate: due, status, category: 'x', responsibleId: 'u', responsibleName: 'U', createdAt: 'x' });
  const today = '2026-12-15';
  const list = [
    t('a', '2026-12-14', 'A fazer'),        // atrasada
    t('b', '2026-12-15', 'Em andamento'),   // vence hoje (próxima)
    t('c', '2026-12-22', 'A fazer'),        // limite de 7 dias (próxima)
    t('d', '2026-12-23', 'A fazer'),        // além de 7 dias
    t('e', '2026-12-10', 'Concluída'),      // concluída nunca é atrasada
    t('f', '2026-12-10', 'Cancelada'),      // cancelada não conta
    t('g', '', 'A fazer'),                  // sem data
  ];
  const ind = computeTaskIndicators(list, today);
  ok(ind.pendentes === 5, 'Pendentes = A fazer + Em andamento (5)');
  ok(ind.atrasadas === 1 && isTaskOverdue(list[0], today), 'Atrasadas: só pendentes com vencimento anterior a hoje (1)');
  ok(ind.proximas === 2 && isTaskDueSoon(list[1], today) && isTaskDueSoon(list[2], today) && !isTaskDueSoon(list[3], today), 'Vencem em 7 dias: de hoje até hoje+7 inclusive (2)');
  ok(ind.concluidas === 1, 'Concluídas (1)');
  ok(!isTaskOverdue(list[4], today) && !matchesIndicator(list[5], 'pendentes', today), 'Concluída e cancelada nunca entram como atrasada/pendente');
  ok(!isTaskOverdue(list[6], today), 'Tarefa sem data não é considerada atrasada');
  ok(isTaskDueSoon(t('x', '2026-12-31', 'A fazer'), '2026-12-28') && !isTaskDueSoon(t('y', '2027-01-05', 'A fazer'), '2026-12-28'), 'Janela de 7 dias atravessa a virada do ano corretamente');
  ok(list.filter((x) => matchesIndicator(x, 'todas', today)).length === list.length, 'Filtro "todas" não exclui nada');
}

console.log(`\nResultado: ${passed} aprovados, ${failed} reprovados.`);
if (failed > 0) process.exit(1);
