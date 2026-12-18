/**
 * Resumos e linha do tempo da Pasta do Caso (funções puras, sem estado de tela).
 * Extraídos de CaseFolderView.tsx para reduzir o componente e permitir testes diretos.
 */
import { CaseFolder, Process, ProcessMovement, Task, CalendarEvent, FinancialTransaction } from '../types';
import { formatCurrency, formatDate } from './formatters';

export interface TimelineItem {
  id: string;
  eventDate: string; // Data efetiva do acontecimento
  recordedAt: string; // Data em que o registro foi incluído no sistema
  type: 'andamento' | 'tarefa' | 'evento' | 'financeiro' | 'nota' | 'providencia';
  title: string;
  description: string;
  author?: string;
  badge: string;
  badgeColor: string;
  originSource: string; // Registro manual, Comunicação WhatsApp, etc.
  subtext?: string;
  whatsappSentAt?: string;
  whatsappSentTo?: string;
  originalRecord: any;
}

export type TimelineFilter = 'todos' | 'andamento' | 'tarefa' | 'evento' | 'financeiro' | 'nota';

/** Totais financeiros do caso: o que já foi pago e o que ainda está em aberto. */
export function computeCaseFinancialSummary(caseTransactions: FinancialTransaction[]) {
  const receitasPagas = caseTransactions
    .filter(t => t.type === 'receita' && t.status === 'Pago')
    .reduce((sum, t) => sum + t.value, 0);

  const receitasPendentes = caseTransactions
    .filter(t => t.type === 'receita' && (t.status === 'Pendente' || t.status === 'Vencido'))
    .reduce((sum, t) => sum + t.value, 0);

  const despesasPagas = caseTransactions
    .filter(t => t.type === 'despesa' && t.status === 'Pago')
    .reduce((sum, t) => sum + t.value, 0);

  const despesasPendentes = caseTransactions
    .filter(t => t.type === 'despesa' && (t.status === 'Pendente' || t.status === 'Vencido'))
    .reduce((sum, t) => sum + t.value, 0);

  const saldoLiquido = receitasPagas - despesasPagas;

  return {
    receitasPagas,
    receitasPendentes,
    despesasPagas,
    despesasPendentes,
    saldoLiquido,
    totalGeral: receitasPagas + receitasPendentes
  };
}

/** Linha do tempo unificada do caso (andamentos, tarefas, eventos, financeiro e notas), do mais recente ao mais antigo. */
export function buildCaseTimeline(input: {
  currentCase: CaseFolder | null | undefined;
  caseMovements: ProcessMovement[];
  caseTasks: Task[];
  caseEvents: CalendarEvent[];
  caseTransactions: FinancialTransaction[];
  processes: Process[];
  timelineFilter: TimelineFilter;
}): TimelineItem[] {
  const { currentCase, caseMovements, caseTasks, caseEvents, caseTransactions, processes, timelineFilter } = input;
  if (!currentCase) return [];


  const itemMap = new Map<string, TimelineItem>();

  // 1. Andamentos
  caseMovements.forEach(m => {
    const proc = processes.find(p => p.id === m.processId);
    const key = `tl-mov-${m.id}`;
    itemMap.set(key, {
      id: key,
      eventDate: m.date,
      recordedAt: m.createdAt,
      type: 'andamento',
      title: m.title,
      description: m.description,
      author: m.registeredByName,
      badge: 'Andamento Manual',
      badgeColor: 'bg-blue-100 text-blue-700 border-blue-200',
      originSource: 'Registro manual',
      subtext: proc ? `Processo nº ${proc.number}` : undefined,
      whatsappSentAt: m.whatsappSentAt,
      whatsappSentTo: m.whatsappSentTo,
      originalRecord: m
    });
  });

  // 2. Tarefas
  caseTasks.forEach(t => {
    const key = `tl-tsk-${t.id}`;
    itemMap.set(key, {
      id: key,
      eventDate: t.completedAt ? t.completedAt.split('T')[0] : t.dueDate,
      recordedAt: t.createdAt,
      type: 'tarefa',
      title: `Tarefa: ${t.title}`,
      description: t.description || `Prazo limite: ${formatDate(t.dueDate)} | Prioridade: ${t.priority}`,
      author: t.responsibleName,
      badge: `Tarefa (${t.status})`,
      badgeColor: t.status === 'Concluída' 
        ? 'bg-emerald-100 text-emerald-700 border-emerald-200' 
        : 'bg-amber-100 text-amber-700 border-amber-200',
      originSource: 'Gestão Interna de Tarefas',
      originalRecord: t
    });
  });

  // 3. Agenda / Audiências / Compromissos
  caseEvents.forEach(e => {
    const key = `tl-evt-${e.id}`;
    itemMap.set(key, {
      id: key,
      eventDate: e.date,
      recordedAt: e.createdAt,
      type: 'evento',
      title: `${e.type.toUpperCase()}: ${e.title}`,
      description: `${e.time ? `Horário: ${e.time} | ` : ''}${e.location ? `Local: ${e.location} | ` : ''}${e.description || ''}`,
      author: e.responsibleName,
      badge: `Agenda (${e.type})`,
      badgeColor: 'bg-purple-100 text-purple-700 border-purple-200',
      originSource: 'Agenda do Escritório',
      originalRecord: e
    });
  });

  // 4. Lançamentos Financeiros
  caseTransactions.forEach(t => {
    const key = `tl-trx-${t.id}`;
    itemMap.set(key, {
      id: key,
      eventDate: t.paymentDate || t.dueDate,
      recordedAt: t.createdAt,
      type: 'financeiro',
      title: `${t.type === 'receita' ? 'Receita' : 'Despesa'}: ${t.description}`,
      description: `Valor: ${formatCurrency(t.value)} | Vencimento: ${formatDate(t.dueDate)} | Status: ${t.status}`,
      author: t.type === 'receita' ? 'Recebimento' : 'Despesa/Custas',
      badge: `${t.type === 'receita' ? '+' : '-'}${formatCurrency(t.value)}`,
      badgeColor: t.type === 'receita' 
        ? 'bg-emerald-100 text-emerald-800 border-emerald-300' 
        : 'bg-rose-100 text-rose-800 border-rose-300',
      originSource: 'Módulo Financeiro',
      originalRecord: t
    });
  });

  // 6. Anotações do Caso
  if (currentCase.notes) {
    currentCase.notes.forEach(n => {
      const key = `tl-nte-${n.id}`;
      itemMap.set(key, {
        id: key,
        eventDate: n.createdAt.split('T')[0],
        recordedAt: n.createdAt,
        type: 'nota',
        title: `Anotação: ${n.title}`,
        description: n.content,
        author: n.authorName,
        badge: `Nota (${n.category})`,
        badgeColor: 'bg-amber-100 text-amber-800 border-amber-300',
        originSource: 'Notas Estratégicas da Pasta',
        originalRecord: n
      });
    });
  }

  // Ordenar timeline por data do acontecimento decrescente
  const allItems = Array.from(itemMap.values()).sort(
    (a, b) => new Date(b.eventDate).getTime() - new Date(a.eventDate).getTime()
  );

  // Aplicar filtro de categoria se selecionado
  if (timelineFilter === 'todos') {
    return allItems;
  }
  return allItems.filter(item => item.type === timelineFilter);
}
