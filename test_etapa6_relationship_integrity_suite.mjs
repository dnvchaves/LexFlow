import { getClientLinkedRecordCounts, getProcessesLinkedToCase } from './src/services/relationshipIntegrity.ts';

function assert(condition, message) {
  if (!condition) throw new Error(`Falha: ${message}`);
  console.log(`✓ ${message}`);
}

const cases = [
  { id: 'case-active', clientId: 'client-1', processIds: ['legacy-process'], isArchived: false },
  { id: 'case-archived', clientId: 'client-1', processIds: [], isArchived: true }
];
const processes = [
  { id: 'legacy-process', caseId: undefined, clientId: 'client-1' },
  { id: 'modern-process', caseId: 'case-active', clientId: 'client-1' },
  { id: 'other-process', caseId: 'other-case', clientId: 'client-2' },
  { id: 'conflicting-process', caseId: 'other-case', clientId: 'client-1' }
];
const linked = getProcessesLinkedToCase('case-active', cases, processes);
assert(linked.length === 2, 'exclusão de caso reconhece os dois formatos de vínculo processual');
assert(linked.some((item) => item.id === 'legacy-process'), 'processo legado listado apenas em case.processIds é localizado');
assert(!linked.some((item) => item.id === 'conflicting-process'), 'processo com vínculo explícito a outro caso não é desvinculado por engano');

const counts = getClientLinkedRecordCounts({
  clientId: 'client-1',
  cases,
  processes,
  tasks: [{ id: 'task-1', clientId: 'client-1' }],
  events: [{ id: 'event-1', clientId: 'client-1' }],
  transactions: [{ id: 'trx-1', clientId: 'client-1' }],
  portalLinks: [{ id: 'link-1', clientId: 'client-1' }]
});
assert(counts.cases === 2, 'casos ativos e arquivados impedem exclusão do cliente');
assert(counts.processes === 3, 'todos os processos do cliente são contabilizados, inclusive os vinculados a outro caso');
assert(counts.tasks === 1 && counts.events === 1 && counts.transactions === 1, 'tarefas, compromissos e lançamentos sem processo são protegidos');
assert(counts.portalLinks === 1, 'links de portal vinculados também são protegidos');
assert(Object.values(counts).reduce((sum, count) => sum + count, 0) === 9, 'resumo de dependências retorna contagem completa e consistente');
console.log('Suíte de integridade relacional — 8/8 aprovada.');
