/**
 * Agenda integrada (seção 3.6): reúne, numa única lista, os compromissos cadastrados na agenda,
 * as tarefas com vencimento e as providências pendentes de andamentos.
 *
 * Os itens de tarefa e de providência são DERIVADOS: não são gravados como eventos, para não duplicar
 * informação. Eles só aparecem enquanto a tarefa/providência estiver em aberto.
 */
import { CalendarEvent, Task, ProcessMovement, Process, EventType } from '../types';

export type AgendaOrigin = 'tarefa' | 'providencia';

export type AgendaEntry = CalendarEvent & {
  /** Presente apenas em itens derivados (somente leitura na agenda). */
  origin?: AgendaOrigin;
  /** Id do registro de origem (tarefa ou andamento). */
  sourceId?: string;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function buildAgendaEntries(input: {
  events: CalendarEvent[];
  tasks?: Task[];
  movements?: ProcessMovement[];
  processes?: Process[];
}): AgendaEntry[] {
  const { events, tasks = [], movements = [], processes = [] } = input;
  const entries: AgendaEntry[] = [...events];

  const openTasks = tasks.filter(
    (t) => (t.status === 'A fazer' || t.status === 'Em andamento') && ISO_DATE.test(t.dueDate || '')
  );

  for (const task of openTasks) {
    const type: EventType = /prazo/i.test(task.category || '') ? 'prazo' : 'compromisso';
    entries.push({
      id: `tarefa:${task.id}`,
      origin: 'tarefa',
      sourceId: task.id,
      caseId: task.caseId,
      title: `Tarefa: ${task.title}`,
      type,
      date: task.dueDate,
      time: task.dueTime || '',
      duration: 0,
      description: task.description || undefined,
      processId: task.processId,
      clientId: task.clientId,
      responsibleId: task.responsibleId,
      responsibleName: task.responsibleName,
      createdAt: task.createdAt,
    });
  }

  // Uma providência que já virou tarefa (em aberto) aparece só como tarefa, sem duplicidade.
  const movementIdsWithOpenTask = new Set(
    tasks
      .filter((t) => t.movementId && t.status !== 'Cancelada')
      .map((t) => t.movementId as string)
  );
  const processById = new Map(processes.map((p) => [p.id, p]));

  for (const movement of movements) {
    if (movement.actionStatus !== 'Pendente') continue;
    if (!ISO_DATE.test(movement.actionDueDate || '')) continue;
    if (movementIdsWithOpenTask.has(movement.id)) continue;
    const process = processById.get(movement.processId);
    entries.push({
      id: `providencia:${movement.id}`,
      origin: 'providencia',
      sourceId: movement.id,
      caseId: process?.caseId,
      title: `Providência: ${movement.actionRequired || movement.title}`,
      type: 'prazo',
      date: movement.actionDueDate as string,
      time: '',
      duration: 0,
      description: movement.title,
      processId: movement.processId,
      clientId: process?.clientId,
      responsibleId: movement.registeredByUserId,
      responsibleName: movement.registeredByName,
      createdAt: movement.createdAt,
    });
  }

  return entries;
}

export function compareAgendaEntries(a: CalendarEvent, b: CalendarEvent): number {
  // Itens sem horário ("dia todo") vêm antes dos horários marcados no mesmo dia.
  return a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '') || a.title.localeCompare(b.title);
}

/** "14:00" ou "Dia todo" quando o item não tem horário. */
export function formatEntryTime(entry: CalendarEvent): string {
  return entry.time ? entry.time : 'Dia todo';
}

// ---------- Datas para as visões semanal e diária (sempre em data local, nunca UTC) ----------

export function toLocalISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 12, 0, 0);
}

/** Domingo a sábado da semana que contém a data informada. */
export function weekDays(anchor: Date): Date[] {
  const start = addDays(anchor, -anchor.getDay());
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}
