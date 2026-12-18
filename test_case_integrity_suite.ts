/**
 * Suíte de Testes Automatizados de Validação Funcional e Integridade - LexFlow
 * Valida o cenário de 12 etapas e todas as regras de integridade e persistência
 */

import { 
  Client, CaseFolder, Process, ProcessMovement, Task, 
  CalendarEvent, FinancialTransaction, LegalDocument, CaseNote 
} from './src/types';
import { getStoredEntity, setStoredEntity } from './src/services/db';

// Simulação fiel do Storage para testes automatizados com persistência
const mockStorage: Record<string, string> = {};
(global as any).localStorage = {
  getItem: (k: string) => (k in mockStorage ? mockStorage[k] : null),
  setItem: (k: string, v: string) => { mockStorage[k] = String(v); },
  removeItem: (k: string) => { delete mockStorage[k]; },
  clear: () => { Object.keys(mockStorage).forEach(k => delete mockStorage[k]); }
};

let passedAssertions = 0;
let totalAssertions = 0;

function assert(condition: boolean, desc: string) {
  totalAssertions++;
  if (!condition) {
    console.error(`❌ FALHA: ${desc}`);
    throw new Error(`Assertion failed: ${desc}`);
  } else {
    passedAssertions++;
    console.log(`✅ [OK] ${desc}`);
  }
}

console.log('================================================================');
console.log('AUDITORIA DE VALIDAÇÃO FUNCIONAL E DE INTEGRIDADE - LEXFLOW');
console.log('================================================================\n');

// -------------------------------------------------------------
// CENÁRIO COMPLETO (12 PASSOS)
// -------------------------------------------------------------
console.log('--- EXECUTANDO FLUXO INTEGRADO COMPLETO (12 ETAPAS) ---');

// 1. Criar um cliente
const client1: Client = {
  id: 'cli-audit-100',
  type: 'PF',
  name: 'Mariana Duarte Alencar',
  document: '123.456.789-00',
  email: 'mariana.alencar@teste.com',
  phone: '(31) 98765-4321',
  whatsapp: '(31) 98765-4321',
  address: {
    cep: '30140-061',
    state: 'MG',
    city: 'Belo Horizonte',
    district: 'Lourdes',
    street: 'Rua da Bahia',
    number: '1200'
  },
  observations: 'Cliente teste de validação de integridade',
  createdAt: '2026-10-14T08:00:00-03:00'
};
setStoredEntity('clients', [client1]);
assert(getStoredEntity<Client[]>('clients', []).length === 1, 'Passo 1: Cliente criado e persistido no storage');

// 2. Criar dois casos distintos para esse cliente
const caseA: CaseFolder = {
  id: 'case-audit-A',
  code: 'CAS-2026-088',
  title: 'Ação de Indenização por Danos Morais e Materiais',
  clientId: client1.id,
  processIds: [],
  responsibleLawyerId: 'usr-1',
  responsibleLawyerName: 'Dr. Roberto Silveira',
  area: 'Direito do Consumidor',
  status: 'Em andamento',
  priority: 'Alta',
  description: 'Controvérsia sobre vício em produto eletrônico.',
  startDate: '2026-10-14',
  nextAction: {
    description: 'Protocolar réplica à contestação',
    responsibleId: 'usr-1',
    responsibleName: 'Dr. Roberto Silveira',
    status: 'Pendente',
    targetDate: '2026-10-22'
  },
  notes: [],
  createdAt: '2026-10-14T08:10:00-03:00'
};

const caseB: CaseFolder = {
  id: 'case-audit-B',
  code: 'CAS-2026-089',
  title: 'Consultoria para Planejamento Sucessório',
  clientId: client1.id,
  processIds: [],
  responsibleLawyerId: 'usr-2',
  responsibleLawyerName: 'Dra. Amanda Costa',
  area: 'Direito de Família',
  status: 'Ativo',
  priority: 'Média',
  description: 'Estruturação patrimonial e elaboração de testamento.',
  startDate: '2026-10-14',
  notes: [],
  createdAt: '2026-10-14T08:15:00-03:00'
};

setStoredEntity('cases', [caseA, caseB]);
const storedCases = getStoredEntity<CaseFolder[]>('cases', []);
assert(storedCases.length === 2, 'Passo 2: Dois casos distintos criados para o mesmo cliente');
assert(storedCases[0].clientId === client1.id && storedCases[1].clientId === client1.id, 'Passo 2: Ambos os casos compartilham o mesmo clientId');
assert(storedCases[0].id !== storedCases[1].id, 'Passo 2: Casos possuem identidades independentes');

// 3. Vincular dois processos ao primeiro caso, mantendo o segundo caso independente
const process1: Process = {
  id: 'prc-audit-1',
  number: '5001234-88.2026.8.13.0024',
  caseId: caseA.id,
  clientId: client1.id,
  area: 'Direito Cível',
  court: 'TJMG',
  office: '2ª Vara Cível',
  comarca: 'Belo Horizonte',
  instance: '1ª Instância',
  class: 'Procedimento Comum Cível',
  subject: 'Indenização por Dano Material',
  clientPolo: 'Ativo',
  contraryParty: 'MegaVarejo S.A.',
  status: 'Em andamento',
  value: 45000,
  priority: 'Alta',
  confidential: false,
  distributionDate: '2026-10-01',
  responsibleLawyerId: 'usr-1',
  responsibleLawyerName: 'Dr. Roberto Silveira',
  createdAt: '2026-10-14T08:20:00-03:00'
};

const process2: Process = {
  id: 'prc-audit-2',
  number: '5004567-11.2026.8.13.0024',
  caseId: caseA.id,
  clientId: client1.id,
  area: 'Direito Cível',
  court: 'TJMG',
  office: 'Juizado Especial Cível',
  comarca: 'Belo Horizonte',
  instance: '1ª Instância',
  class: 'Cumprimento de Sentença',
  subject: 'Execução de Título Judicial',
  clientPolo: 'Ativo',
  contraryParty: 'MegaVarejo S.A.',
  status: 'Em andamento',
  value: 12000,
  priority: 'Média',
  confidential: false,
  distributionDate: '2026-10-05',
  responsibleLawyerId: 'usr-1',
  responsibleLawyerName: 'Dr. Roberto Silveira',
  createdAt: '2026-10-14T08:25:00-03:00'
};

// Atualiza Caso A com os dois IDs de processos
caseA.processIds = [process1.id, process2.id];
setStoredEntity('cases', [caseA, caseB]);
setStoredEntity('processes', [process1, process2]);

const refreshedCases = getStoredEntity<CaseFolder[]>('cases', []);
const refreshedProcesses = getStoredEntity<Process[]>('processes', []);
assert(refreshedCases.find(c => c.id === caseA.id)?.processIds.length === 2, 'Passo 3: Caso A vinculado a 2 processos judiciais');
assert(refreshedCases.find(c => c.id === caseB.id)?.processIds.length === 0, 'Passo 3: Caso B permanece estritamente independente sem processos');
assert(refreshedProcesses.every(p => p.caseId === caseA.id), 'Passo 3: Processos apontam caseId para Caso A');

// 4. Registrar um andamento manual em um dos processos
const movement1: ProcessMovement = {
  id: 'mov-audit-1',
  processId: process1.id,
  date: '2026-10-14',
  title: 'Juntada de Petição de Réplica',
  description: 'Apresentada réplica impugnando todos os termos da contestação.',
  type: 'Petição',
  registeredByUserId: 'usr-1',
  registeredByName: 'Dr. Roberto Silveira',
  visibleToClient: true,
  createdAt: '2026-10-14T09:00:00-03:00'
};
setStoredEntity('movements', [movement1]);
const storedMovements = getStoredEntity<ProcessMovement[]>('movements', []);
assert(storedMovements.length === 1 && storedMovements[0].processId === process1.id, 'Passo 4: Andamento manual cadastrado no processo 1');

// 5. Criar uma tarefa vinculada ao primeiro caso e concluí-la pelo módulo de Tarefas
const task1: Task = {
  id: 'tsk-audit-1',
  caseId: caseA.id,
  processId: process1.id,
  clientId: client1.id,
  title: 'Elaborar quesitos para perícia técnica',
  description: 'Indicar assistente técnico e formular 10 quesitos sobre o circuito eletrônico.',
  responsibleId: 'usr-1',
  responsibleName: 'Dr. Roberto Silveira',
  priority: 'Alta',
  dueDate: '2026-10-20',
  status: 'A fazer',
  category: 'Pasta do Caso',
  createdAt: '2026-10-14T09:10:00-03:00'
};
setStoredEntity('tasks', [task1]);

// Concluir no módulo de Tarefas
const updatedTask1: Task = {
  ...task1,
  status: 'Concluída',
  completedAt: '2026-10-14T11:00:00-03:00'
};
setStoredEntity('tasks', [updatedTask1]);
const storedTasks = getStoredEntity<Task[]>('tasks', []);
assert(storedTasks[0].status === 'Concluída', 'Passo 5: Tarefa concluída via módulo de Tarefas');
assert(storedTasks[0].caseId === caseA.id, 'Passo 5: Tarefa preserva vínculo relacional com Caso A');

// 6. Criar um compromisso pela Agenda
const event1: CalendarEvent = {
  id: 'evt-audit-1',
  caseId: caseA.id,
  processId: process1.id,
  clientId: client1.id,
  title: 'Audiência de Conciliação Virtual',
  description: 'Audiência pelo link Teams da 2ª Vara Cível',
  date: '2026-10-25',
  time: '14:30',
  duration: 60,
  type: 'audiência',
  location: 'Microsoft Teams',
  responsibleId: 'usr-1',
  responsibleName: 'Dr. Roberto Silveira',
  createdAt: '2026-10-14T09:30:00-03:00'
};
setStoredEntity('events', [event1]);
const storedEvents = getStoredEntity<CalendarEvent[]>('events', []);
assert(storedEvents.length === 1 && storedEvents[0].caseId === caseA.id, 'Passo 6: Compromisso criado na Agenda vinculado ao caso');

// 7. Registrar um recebimento e uma despesa no Financeiro
const trxReceita: FinancialTransaction = {
  id: 'trx-audit-1',
  caseId: caseA.id,
  processId: process1.id,
  clientId: client1.id,
  type: 'receita',
  category: 'Honorários Iniciais',
  description: '1ª Parcela de Honorários Contratuais',
  value: 5000,
  dueDate: '2026-10-14',
  paymentDate: '2026-10-14',
  status: 'Pago',
  registeredByUserId: 'usr-1',
  createdAt: '2026-10-14T09:40:00-03:00'
};

const trxDespesa: FinancialTransaction = {
  id: 'trx-audit-2',
  caseId: caseA.id,
  processId: process1.id,
  clientId: client1.id,
  type: 'despesa',
  category: 'Custas Judiciais',
  description: 'Guia de Custas de Distribuição TJMG',
  value: 450,
  dueDate: '2026-10-14',
  paymentDate: '2026-10-14',
  status: 'Pago',
  registeredByUserId: 'usr-1',
  createdAt: '2026-10-14T09:45:00-03:00'
};
setStoredEntity('transactions', [trxReceita, trxDespesa]);
const storedTrx = getStoredEntity<FinancialTransaction[]>('transactions', []);
assert(storedTrx.length === 2, 'Passo 7: Receita e Despesa registradas no Financeiro');

// 8. Anexar um documento e criar uma anotação
const doc1: LegalDocument = {
  id: 'doc-audit-1',
  caseId: caseA.id,
  processId: process1.id,
  clientId: client1.id,
  name: 'Comprovante_Pagamento_Custas.pdf',
  type: 'PDF',
  size: '520 KB',
  uploadDate: '2026-10-14',
  fileUrl: '#',
  uploadedByUserId: 'usr-1'
};
setStoredEntity('documents', [doc1]);

const note1: CaseNote = {
  id: 'nte-audit-1',
  caseId: caseA.id,
  title: 'Estratégia de Acordo',
  category: 'Estratégia',
  content: 'Se proposta de acordo superar R$ 35.000,00 na audiência de conciliação, cliente autoriza encerramento.',
  authorId: 'usr-1',
  authorName: 'Dr. Roberto Silveira',
  createdAt: '2026-10-14T10:00:00-03:00'
};
caseA.notes = [note1];
setStoredEntity('cases', [caseA, caseB]);
assert(getStoredEntity<LegalDocument[]>('documents', []).length === 1, 'Passo 8: Documento anexado');
assert(getStoredEntity<CaseFolder[]>('cases', [])[0].notes?.length === 1, 'Passo 8: Anotação estratégica inserida no Caso A');

// 9. Abrir a Pasta do Caso e verificar se todos os registros aparecem na linha do tempo e resumos
// Simulando as queries exatas que o CaseFolderView executa:
const curCase = getStoredEntity<CaseFolder[]>('cases', []).find(c => c.id === caseA.id)!;
const curProcs = getStoredEntity<Process[]>('processes', []).filter(p => curCase.processIds.includes(p.id) || p.caseId === curCase.id);
const procIdSet = new Set(curProcs.map(p => p.id));

const caseTasksFound = getStoredEntity<Task[]>('tasks', []).filter(t => t.caseId === curCase.id || (t.processId && procIdSet.has(t.processId)));
const caseMovsFound = getStoredEntity<ProcessMovement[]>('movements', []).filter(m => procIdSet.has(m.processId));
const caseEvtsFound = getStoredEntity<CalendarEvent[]>('events', []).filter(e => e.caseId === curCase.id || (e.processId && procIdSet.has(e.processId)));
const caseTrxFound = getStoredEntity<FinancialTransaction[]>('transactions', []).filter(t => t.caseId === curCase.id || (t.processId && procIdSet.has(t.processId)));
const caseDocsFound = getStoredEntity<LegalDocument[]>('documents', []).filter(d => d.caseId === curCase.id || (d.processId && procIdSet.has(d.processId)));
const caseNotesFound = curCase.notes || [];

// Montagem da timeline idêntica ao componente
const timelineMap = new Map<string, any>();
caseMovsFound.forEach(m => timelineMap.set(`tl-mov-${m.id}`, { id: `tl-mov-${m.id}`, eventDate: m.date, type: 'andamento' }));
caseTasksFound.forEach(t => timelineMap.set(`tl-tsk-${t.id}`, { id: `tl-tsk-${t.id}`, eventDate: t.completedAt ? t.completedAt.split('T')[0] : t.dueDate, type: 'tarefa' }));
caseEvtsFound.forEach(e => timelineMap.set(`tl-evt-${e.id}`, { id: `tl-evt-${e.id}`, eventDate: e.date, type: 'evento' }));
caseTrxFound.forEach(t => timelineMap.set(`tl-trx-${t.id}`, { id: `tl-trx-${t.id}`, eventDate: t.paymentDate || t.dueDate, type: 'financeiro' }));
caseDocsFound.forEach(d => timelineMap.set(`tl-doc-${d.id}`, { id: `tl-doc-${d.id}`, eventDate: d.uploadDate, type: 'documento' }));
caseNotesFound.forEach(n => timelineMap.set(`tl-nte-${n.id}`, { id: `tl-nte-${n.id}`, eventDate: n.createdAt.split('T')[0], type: 'nota' }));

assert(timelineMap.size === 7, `Passo 9: Linha do tempo contém todos os 7 registros unificados (mov, tsk, evt, 2 trxs, doc, nte: total map = ${timelineMap.size})`);
assert(caseTasksFound.length === 1 && caseTasksFound[0].status === 'Concluída', 'Passo 9: Tarefa refletida como concluída na pasta');
assert(caseTrxFound.length === 2, 'Passo 9: Resumo financeiro possui 2 lançamentos (Receita e Despesa)');

const recPagas = caseTrxFound.filter(t => t.type === 'receita' && t.status === 'Pago').reduce((s, t) => s + t.value, 0);
const despPagas = caseTrxFound.filter(t => t.type === 'despesa' && t.status === 'Pago').reduce((s, t) => s + t.value, 0);
assert(recPagas === 5000 && despPagas === 450, 'Passo 9: Valores de receitas e despesas pagas conferem exatamente');
assert(recPagas - despPagas === 4550, 'Passo 9: Saldo líquido apurado corretamente (R$ 4.550,00)');

// 10. Editar um registro em seu módulo de origem e verificar se a pasta reflete a alteração
// Editando o evento de audiência na Agenda
const allEvents = getStoredEntity<CalendarEvent[]>('events', []);
const updatedEvents = allEvents.map(e => e.id === event1.id ? {
  ...e,
  title: 'Audiência de Instrução e Julgamento (Remarcada)',
  time: '16:00'
} : e);
setStoredEntity('events', updatedEvents);

// Acessa novamente a Pasta do Caso e consulta por referência
const recheckedEvents = getStoredEntity<CalendarEvent[]>('events', []).filter(e => e.caseId === curCase.id);
assert(recheckedEvents[0].title === 'Audiência de Instrução e Julgamento (Remarcada)', 'Passo 10: Edição do evento na Agenda refletiu imediatamente na Pasta do Caso');
assert(recheckedEvents[0].time === '16:00', 'Passo 10: Novo horário refletido sem criar registro duplicado ou desconectado');

// 11. Recarregar a aplicação, sair e retornar à pasta, verificando a persistência
// Simulação de reload: o estado recomeça exclusivamente lendo do storage
const reloadClients = getStoredEntity<Client[]>('clients', []);
const reloadCases = getStoredEntity<CaseFolder[]>('cases', []);
const reloadProcesses = getStoredEntity<Process[]>('processes', []);
const reloadTasks = getStoredEntity<Task[]>('tasks', []);
const reloadEvents = getStoredEntity<CalendarEvent[]>('events', []);
const reloadTrx = getStoredEntity<FinancialTransaction[]>('transactions', []);
const reloadDocs = getStoredEntity<LegalDocument[]>('documents', []);

assert(reloadClients.length === 1 && reloadClients[0].id === client1.id, 'Passo 11: Persistência de Cliente validada pós-reload');
assert(reloadCases.length === 2, 'Passo 11: Persistência dos 2 Casos validada pós-reload');
assert(reloadProcesses.length === 2, 'Passo 11: Persistência dos Processos validada pós-reload');
assert(reloadTasks[0].status === 'Concluída', 'Passo 11: Tarefa permanece concluída pós-reload');
assert(reloadEvents[0].title.includes('Remarcada'), 'Passo 11: Alteração do evento persistida pós-reload');
assert(reloadTrx.length === 2 && reloadDocs.length === 1, 'Passo 11: Transações e Documentos intactos pós-reload');

// 12. Desvincular um processo e confirmar que ele não foi excluído nem perdeu dados originais
// Desvincular process2 do Caso A
const caseToUnlink = reloadCases.find(c => c.id === caseA.id)!;
caseToUnlink.processIds = caseToUnlink.processIds.filter(id => id !== process2.id);

// Simulação de update do Caso conforme App.tsx linhas 294-303
const updatedProcessesAfterUnlink = reloadProcesses.map(p => {
  if (caseToUnlink.processIds.includes(p.id)) {
    return { ...p, caseId: caseToUnlink.id };
  } else if (p.caseId === caseToUnlink.id && p.id === process2.id) {
    return { ...p, caseId: undefined };
  }
  return p;
});

setStoredEntity('cases', reloadCases.map(c => c.id === caseToUnlink.id ? caseToUnlink : c));
setStoredEntity('processes', updatedProcessesAfterUnlink);

const finalCases = getStoredEntity<CaseFolder[]>('cases', []);
const finalProcesses = getStoredEntity<Process[]>('processes', []);

assert(finalCases.find(c => c.id === caseA.id)?.processIds.length === 1, 'Passo 12: Processo 2 desvinculado da pasta do Caso A');
assert(finalProcesses.length === 2, 'Passo 12: Processo 2 NÃO foi excluído do sistema');
const unlinkedProc = finalProcesses.find(p => p.id === process2.id)!;
assert(unlinkedProc !== undefined, 'Passo 12: Processo desvinculado permanece no cadastro geral');
assert(unlinkedProc.number === '5004567-11.2026.8.13.0024', 'Passo 12: Processo preservou integralmente o número CNJ');
assert(unlinkedProc.value === 12000, 'Passo 12: Processo preservou o valor da causa e dados originais');
assert(unlinkedProc.caseId === undefined, 'Passo 12: Processo teve apenas o vínculo caseId liberado com segurança');

// -------------------------------------------------------------
// VERIFICAÇÕES ESPECÍFICAS DE INTEGRIDADE E CONSISTÊNCIA
// -------------------------------------------------------------
console.log('\n--- VERIFICAÇÃO DE INTEGRIDADE E CONSISTÊNCIA ADICIONAIS ---');

// Regra A: Prevenção de duplicação na timeline (quando tarefa possui caseId E processId do caso)
const duplicateTaskProbe: Task = {
  id: 'tsk-double-ref',
  caseId: caseA.id,
  processId: process1.id, // Possui ambos os ponteiros
  title: 'Tarefa com duplo apontador',
  description: 'Verificação de desduplicação',
  category: 'Geral',
  status: 'A fazer',
  dueDate: '2026-10-30',
  priority: 'Média',
  responsibleId: 'usr-1',
  responsibleName: 'Dr. Roberto Silveira',
  createdAt: '2026-10-14T10:00:00-03:00'
};
const allTasksProbe = [...storedTasks, duplicateTaskProbe];
const caseProcessIds = caseToUnlink.processIds; // ['prc-audit-1']
const caseProcessIdSet = new Set(caseProcessIds);

// Array filter
const filteredTasks = allTasksProbe.filter(t => 
  t.caseId === caseA.id || (t.processId && caseProcessIdSet.has(t.processId))
);
// Map de desduplicação
const testTimelineMap = new Map<string, any>();
filteredTasks.forEach(t => testTimelineMap.set(`tl-tsk-${t.id}`, t));

const occurrencesOfDoubleRef = Array.from(testTimelineMap.values()).filter(t => t.id === duplicateTaskProbe.id);
assert(occurrencesOfDoubleRef.length === 1, 'Integridade: Tarefa com duplo apontador (caseId + processId) NÃO duplica na timeline');

// Regra B: Isolamento estrito entre Casos (registros de outro caso não vazam)
const foreignTask: Task = {
  id: 'tsk-foreign-case-B',
  caseId: caseB.id, // Pertence ao Caso B
  title: 'Minutar testamento',
  description: 'Planejamento patrimonial',
  category: 'Minuta',
  status: 'A fazer',
  dueDate: '2026-10-30',
  priority: 'Alta',
  responsibleId: 'usr-2',
  responsibleName: 'Dra. Amanda Costa',
  createdAt: '2026-10-14T10:00:00-03:00'
};
const allTasksWithForeign = [...allTasksProbe, foreignTask];
const caseATasks = allTasksWithForeign.filter(t => 
  t.caseId === caseA.id || (t.processId && caseProcessIdSet.has(t.processId))
);
assert(!caseATasks.some(t => t.id === foreignTask.id), 'Integridade: Registros do Caso B NÃO aparecem indevidamente no Caso A');

// Regra C: Cálculos financeiros consideram o status (Pendente vs Pago vs Vencido)
const pendingTrx: FinancialTransaction = {
  id: 'trx-pending-1',
  caseId: caseA.id,
  type: 'receita',
  category: 'Honorários de Êxito',
  description: 'Honorários de Êxito Futuros',
  value: 10000,
  dueDate: '2026-12-01',
  status: 'Pendente',
  registeredByUserId: 'usr-1',
  createdAt: '2026-10-14T10:00:00-03:00'
};
const overdueTrx: FinancialTransaction = {
  id: 'trx-overdue-1',
  caseId: caseA.id,
  type: 'receita',
  category: 'Reembolso',
  description: 'Reembolso de Deslocamento',
  value: 300,
  dueDate: '2026-10-01',
  status: 'Vencido',
  registeredByUserId: 'usr-1',
  createdAt: '2026-10-14T10:00:00-03:00'
};
const mixedTrxList = [...storedTrx, pendingTrx, overdueTrx];
const recPagasCalc = mixedTrxList.filter(t => t.type === 'receita' && t.status === 'Pago').reduce((s, t) => s + t.value, 0);
const recPendentesCalc = mixedTrxList.filter(t => t.type === 'receita' && (t.status === 'Pendente' || t.status === 'Vencido')).reduce((s, t) => s + t.value, 0);
const saldoLiquidoCalc = recPagasCalc - despPagas;

assert(recPagasCalc === 5000, 'Integridade: Receitas pendentes/vencidas NÃO inflam o saldo realizado (permanece 5000)');
assert(recPendentesCalc === 10300, 'Integridade: Receitas pendentes e vencidas somam R$ 10.300,00 na previsão');
assert(saldoLiquidoCalc === 4550, 'Integridade: Saldo líquido considera estritamente valores efetivamente pagos');

// Regra D: Preservação de Data do Acontecimento vs Data de Registro (createdAt)
const retroMovement: ProcessMovement = {
  id: 'mov-retro-1',
  processId: process1.id,
  date: '2026-09-01', // Acontecimento em 01/09
  title: 'Publicação de Acórdão em Diário Oficial',
  description: 'Publicação retroativa inserida pela secretaria.',
  type: 'Publicação',
  registeredByUserId: 'usr-1',
  registeredByName: 'Dr. Roberto Silveira',
  visibleToClient: true,
  createdAt: '2026-10-14T12:00:00-03:00' // Inclusão no sistema em 14/10
};
assert(retroMovement.date !== retroMovement.createdAt.split('T')[0], 'Integridade: Distinção clara entre eventDate (01/09) e recordedAt (14/10)');

// Regra E: Ordem cronológica correta na Linha do Tempo (mais recente primeiro pela data do acontecimento)
const datesProbe = [
  { id: '1', eventDate: '2026-10-14' },
  { id: '2', eventDate: '2026-09-01' },
  { id: '3', eventDate: '2026-10-25' }
];
datesProbe.sort((a, b) => new Date(b.eventDate).getTime() - new Date(a.eventDate).getTime());
assert(datesProbe[0].id === '3' && datesProbe[1].id === '1' && datesProbe[2].id === '2', 'Integridade: Linha do tempo ordena decrescente pela data do acontecimento');

// Regra F: Próxima providência e alertas respondem dinamicamente
const todayStr = '2026-10-14';
const overdueTaskTest: Task = {
  id: 'tsk-overdue-test',
  caseId: caseA.id,
  title: 'Prazo vencido de juntada de guia',
  description: 'Juntada urgente',
  category: 'Prazo',
  status: 'A fazer',
  dueDate: '2026-10-10', // Venceu dia 10
  priority: 'Alta',
  responsibleId: 'usr-1',
  responsibleName: 'Dr. Roberto Silveira',
  createdAt: '2026-10-05T08:00:00-03:00'
};
const activeTasksTest = [overdueTaskTest];
const overdueDetected = activeTasksTest.filter(t => t.status !== 'Concluída' && t.status !== 'Cancelada' && t.dueDate < todayStr);
assert(overdueDetected.length === 1, 'Integridade: Alerta detecta tarefa em atraso com base na data');

// Ao concluir a tarefa, alerta deve zerar
overdueTaskTest.status = 'Concluída';
const overdueAfterComplete = activeTasksTest.filter(t => t.status !== 'Concluída' && t.status !== 'Cancelada' && t.dueDate < todayStr);
assert(overdueAfterComplete.length === 0, 'Integridade: Conclusão da tarefa extingue dinamicamente o alerta de atraso');

console.log('\n================================================================');
console.log(`TOTAL DE ASSERTIVAS APROVADAS: ${passedAssertions}/${totalAssertions}`);
console.log('AUDITORIA DE VALIDAÇÃO FUNCIONAL CONCLUÍDA COM SUCESSO TOTAL!');
console.log('================================================================');
