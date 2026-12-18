/**
 * Validação de vínculos entre registros (cliente, caso e processo).
 *
 * Garante que tarefas, eventos, andamentos e lançamentos só apontem para registros que existem e que
 * sejam coerentes entre si (o processo pertence ao caso; o caso e o processo pertencem ao mesmo cliente).
 * Extraída de App.tsx para ser testada diretamente.
 */
import { Client, CaseFolder, Process } from '../types';

export type RecordRelationInput = { caseId?: string; processId?: string; clientId?: string };

export interface RelationContext {
  cases: CaseFolder[];
  processes: Process[];
  clients: Client[];
}

export function resolveRecordRelations<T extends RecordRelationInput>(
  input: T,
  { cases, processes, clients }: RelationContext
): { error: string } | { value: T } {
  const linkedProcess = input.processId ? processes.find(p => p.id === input.processId) : undefined;
  if (input.processId && !linkedProcess) return { error: 'O processo selecionado não existe.' };

  const inferredCaseId = linkedProcess?.caseId || cases.find(c => c.processIds?.includes(linkedProcess?.id || ''))?.id;
  if (input.caseId && !cases.some(c => c.id === input.caseId)) return { error: 'O caso selecionado não existe.' };
  if (input.caseId && input.processId && !inferredCaseId) {
    return { error: 'O processo ainda não está vinculado a um caso. Vincule-o ao caso antes de relacionar este registro.' };
  }
  if (input.caseId && inferredCaseId && input.caseId !== inferredCaseId) {
    return { error: 'O processo selecionado está vinculado a outro caso.' };
  }

  const finalCaseId = input.caseId || inferredCaseId;
  const linkedCase = finalCaseId ? cases.find(c => c.id === finalCaseId) : undefined;
  const finalClientId = input.clientId || linkedProcess?.clientId || linkedCase?.clientId;

  if (finalCaseId && !linkedCase) return { error: 'Não foi possível localizar o caso relacionado.' };
  if (finalClientId && !clients.some(c => c.id === finalClientId)) return { error: 'O cliente relacionado não existe.' };
  if (linkedCase && finalClientId && linkedCase.clientId !== finalClientId) {
    return { error: 'O cliente informado não corresponde ao cliente titular do caso.' };
  }
  if (linkedProcess && finalClientId && linkedProcess.clientId !== finalClientId) {
    return { error: 'O cliente informado não corresponde ao cliente do processo.' };
  }
  if (linkedCase && linkedProcess && linkedCase.clientId !== linkedProcess.clientId) {
    return { error: 'O processo e o caso possuem clientes titulares diferentes.' };
  }

  return { value: { ...input, ...(finalCaseId ? { caseId: finalCaseId } : {}), ...(finalClientId ? { clientId: finalClientId } : {}) } };
}
