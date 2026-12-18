import type { ProcessMovement, MovementActionStatus, Task, TaskStatus, User } from '../types';
import { isPastDate } from './clock';

/** Valores do formulário de providência (compartilhado entre Processos e Pasta do Caso). */
export interface MovementActionForm {
  actionRequired: string;
  actionDueDate: string; // '' = sem data-limite
  actionStatus: MovementActionStatus;
  createTask: boolean;
}

export const EMPTY_MOVEMENT_ACTION_FORM: MovementActionForm = {
  actionRequired: '',
  actionDueDate: '',
  actionStatus: 'Pendente',
  createTask: true
};

export function movementToActionForm(m: Pick<ProcessMovement, 'actionRequired' | 'actionDueDate' | 'actionStatus'>): MovementActionForm {
  return {
    actionRequired: m.actionRequired ?? '',
    actionDueDate: m.actionDueDate ?? '',
    actionStatus: m.actionStatus ?? 'Pendente',
    createTask: false // a tarefa só é gerada no lançamento; na edição, não duplica
  };
}

/**
 * Campos de providência prontos para gravar: omite o que está vazio (o Firestore não aceita
 * `undefined`) e só mantém data-limite/situação se houver providência descrita.
 */
export function buildActionFields(form: MovementActionForm): Partial<ProcessMovement> {
  const required = form.actionRequired.trim();
  if (!required) return {};
  const out: Partial<ProcessMovement> = { actionRequired: required, actionStatus: form.actionStatus };
  if (form.actionDueDate) out.actionDueDate = form.actionDueDate;
  return out;
}

/** Campos de providência que devem ser removidos do documento ao editar (limpou o texto/data). */
export function actionFieldsToDelete(form: MovementActionForm): string[] {
  const required = form.actionRequired.trim();
  if (!required) return ['actionRequired', 'actionDueDate', 'actionStatus'];
  return form.actionDueDate ? [] : ['actionDueDate'];
}

/** Erro de validação do formulário de providência, ou null se estiver coerente. */
export function validateActionForm(form: MovementActionForm): string | null {
  const required = form.actionRequired.trim();
  if (!required) {
    if (form.actionDueDate) return 'Informe a providência necessária ou remova a data-limite.';
    return null;
  }
  if (form.createTask && !form.actionDueDate) {
    return 'Para gerar a tarefa, informe a data-limite da providência.';
  }
  if (form.actionDueDate && !/^\d{4}-\d{2}-\d{2}$/.test(form.actionDueDate)) {
    return 'Data-limite da providência inválida.';
  }
  return null;
}

/** Providência pendente com data-limite vencida (comparação por data local, via clock). */
export function isActionOverdue(m: Pick<ProcessMovement, 'actionRequired' | 'actionStatus' | 'actionDueDate'>): boolean {
  return Boolean(m.actionRequired) && (m.actionStatus ?? 'Pendente') === 'Pendente' && isPastDate(m.actionDueDate);
}

/** Tarefa gerada a partir de uma providência. */
export function buildActionTaskPayload(params: {
  movement: Pick<ProcessMovement, 'id' | 'title' | 'date' | 'processId'>;
  actionRequired: string;
  actionDueDate: string;
  processNumber?: string;
  clientId?: string;
  caseId?: string;
  user: Pick<User, 'id' | 'name'>;
}): Omit<Task, 'id' | 'createdAt'> {
  const { movement, actionRequired, actionDueDate, processNumber, clientId, caseId, user } = params;
  const task: Omit<Task, 'id' | 'createdAt'> = {
    title: `Providência: ${actionRequired.trim()}`,
    description: `Decorrente do andamento "${movement.title}" (${movement.date.split('-').reverse().join('/')})${processNumber ? ` — processo ${processNumber}` : ''}. Conferir a contagem do prazo.`,
    processId: movement.processId,
    movementId: movement.id,
    responsibleId: user.id,
    responsibleName: user.name,
    priority: 'Alta',
    dueDate: actionDueDate,
    status: 'A fazer',
    category: 'Prazo processual'
  };
  if (clientId) task.clientId = clientId;
  if (caseId) task.caseId = caseId;
  return task;
}

/** Tarefa concluída/cancelada → situação equivalente da providência (null = não muda). */
export function actionStatusFromTaskStatus(status: TaskStatus): MovementActionStatus | null {
  if (status === 'Concluída') return 'Cumprida';
  if (status === 'Cancelada') return 'Dispensada';
  return null;
}

/** Providência cumprida/dispensada → status que a tarefa vinculada deve assumir (null = não muda). */
export function taskStatusFromActionStatus(status: MovementActionStatus): TaskStatus | null {
  if (status === 'Cumprida') return 'Concluída';
  if (status === 'Dispensada') return 'Cancelada';
  return null;
}

/** Tarefas vinculadas ao andamento que ainda estão abertas. */
export function openTasksForMovement(tasks: Task[], movementId: string): Task[] {
  return tasks.filter(t => t.movementId === movementId && (t.status === 'A fazer' || t.status === 'Em andamento'));
}

export function completeTaskFields(status: TaskStatus): Pick<Task, 'status'> & { completedAt?: string } {
  return status === 'Concluída' ? { status, completedAt: new Date().toISOString() } : { status };
}
