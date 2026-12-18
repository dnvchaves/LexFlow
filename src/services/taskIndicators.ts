/**
 * Indicadores de prazo das tarefas (seção 3.5): pendentes, atrasadas, vencendo em breve e concluídas.
 * Tudo calculado com datas locais (AAAA-MM-DD), nunca em UTC.
 */
import { Task } from '../types';
import { addDays, toLocalISO } from './agendaItems';

export type TaskIndicatorFilter = 'todas' | 'pendentes' | 'atrasadas' | 'proximas' | 'concluidas';

/** Quantos dias à frente uma tarefa pendente é considerada "com vencimento próximo". */
export const DUE_SOON_DAYS = 7;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const isPending = (t: Task) => t.status === 'A fazer' || t.status === 'Em andamento';

export function isTaskOverdue(task: Task, todayISO: string): boolean {
  return isPending(task) && ISO_DATE.test(task.dueDate || '') && task.dueDate < todayISO;
}

export function isTaskDueSoon(task: Task, todayISO: string): boolean {
  if (!isPending(task) || !ISO_DATE.test(task.dueDate || '')) return false;
  const [y, m, d] = todayISO.split('-').map(Number);
  const limit = toLocalISO(addDays(new Date(y, m - 1, d, 12), DUE_SOON_DAYS));
  return task.dueDate >= todayISO && task.dueDate <= limit;
}

export function matchesIndicator(task: Task, filter: TaskIndicatorFilter, todayISO: string): boolean {
  switch (filter) {
    case 'pendentes': return isPending(task);
    case 'atrasadas': return isTaskOverdue(task, todayISO);
    case 'proximas': return isTaskDueSoon(task, todayISO);
    case 'concluidas': return task.status === 'Concluída';
    default: return true;
  }
}

export function computeTaskIndicators(tasks: Task[], todayISO: string) {
  return {
    pendentes: tasks.filter((t) => matchesIndicator(t, 'pendentes', todayISO)).length,
    atrasadas: tasks.filter((t) => matchesIndicator(t, 'atrasadas', todayISO)).length,
    proximas: tasks.filter((t) => matchesIndicator(t, 'proximas', todayISO)).length,
    concluidas: tasks.filter((t) => matchesIndicator(t, 'concluidas', todayISO)).length,
  };
}
