import type {
  CalendarEvent,
  CaseFolder,
  ClientPortalLink,
  FinancialTransaction, HonorariumContract,
  Process,
  Task
} from '../types';

/**
 * Resolve os processos de um caso considerando os dois formatos de vínculo
 * mantidos pelo LexFlow: process.caseId e case.processIds.
 * A união evita deixar processos órfãos em registros legados/incompletos.
 */
export function getProcessesLinkedToCase(
  caseId: string,
  cases: CaseFolder[],
  processes: Process[]
): Process[] {
  const caseRecord = cases.find((item) => item.id === caseId);
  const caseProcessIds = new Set(caseRecord?.processIds || []);
  return processes.filter(
    (process) => process.caseId === caseId || (!process.caseId && caseProcessIds.has(process.id))
  );
}

export interface ClientLinkedRecordCounts {
  cases: number;
  processes: number;
  tasks: number;
  events: number;
  transactions: number;
  honorariumContracts: number;
  portalLinks: number;
}

export function getClientLinkedRecordCounts(params: {
  clientId: string;
  cases: CaseFolder[];
  processes: Process[];
  tasks: Task[];
  events: CalendarEvent[];
  transactions: FinancialTransaction[];
  honorariumContracts?: HonorariumContract[];
  portalLinks: ClientPortalLink[];
}): ClientLinkedRecordCounts {
  const { clientId, cases, processes, tasks, events, transactions, honorariumContracts = [], portalLinks } = params;
  return {
    // Inclui casos arquivados: arquivamento não rompe a relação com o cliente.
    cases: cases.filter((item) => item.clientId === clientId).length,
    processes: processes.filter((item) => item.clientId === clientId).length,
    tasks: tasks.filter((item) => item.clientId === clientId).length,
    events: events.filter((item) => item.clientId === clientId).length,
    transactions: transactions.filter((item) => item.clientId === clientId).length,
    honorariumContracts: honorariumContracts.filter((item) => item.clientId === clientId).length,
    portalLinks: portalLinks.filter((item) => item.clientId === clientId).length
  };
}
