import React, { useState } from 'react';
import { Task, Process, Client, User, PriorityLevel, TaskStatus, CaseFolder } from '../types';
import ConfirmModal from './ConfirmModal';
import { getToday, isPastDate } from '../services/clock';
import { TaskIndicatorFilter, computeTaskIndicators, matchesIndicator } from '../services/taskIndicators';
import { 
  Plus, Search, CheckSquare, List, Kanban, Clock, Trash2, 
  Edit, Check, X, AlertTriangle, UserCheck, Briefcase, ChevronRight, RefreshCw,
  GripVertical
} from 'lucide-react';

interface TasksProps {
  tasks: Task[];
  cases: CaseFolder[];
  processes: Process[];
  clients: Client[];
  currentUser: User;
  onAddTask: (task: Omit<Task, 'id' | 'createdAt'>) => Promise<boolean | void> | void;
  onUpdateTask: (task: Task) => Promise<boolean | void> | void;
  onDeleteTask: (id: string) => Promise<boolean | void> | void;
}

export default function Tasks({
  tasks,
  cases,
  processes,
  clients,
  currentUser,
  onAddTask,
  onUpdateTask,
  onDeleteTask
}: TasksProps) {
  // As duas visualizações originais com Lista à esquerda e Kanban à direita no seletor
  const [viewMode, setViewMode] = useState<'lista' | 'kanban'>('lista');
  const [searchTerm, setSearchTerm] = useState('');
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);

  // Drag and Drop state para movimentação entre colunas do Kanban
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<TaskStatus | null>(null);

  // Form states
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [caseId, setCaseId] = useState('');
  const [processId, setProcessId] = useState('');
  const [clientId, setClientId] = useState('');
  // Responsável: sistema de usuário único. Tarefas antigas preservam o responsável gravado.
  const [responsibleId, setResponsibleId] = useState('');
  const [responsibleName, setResponsibleName] = useState('');
  const [priority, setPriority] = useState<PriorityLevel>('Média');
  const [dueDate, setDueDate] = useState(getToday());
  const [dueTime, setDueTime] = useState('');
  const [status, setStatus] = useState<TaskStatus>('A fazer');
  const [category, setCategory] = useState('Petição');

  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);


  // Reset form
  const resetForm = () => {
    setTitle('');
    setDescription('');
    setCaseId('');
    setProcessId('');
    setClientId('');
    setResponsibleId(currentUser.id);
    setResponsibleName(currentUser.name);
    setPriority('Média');
    setDueDate(getToday());
    setDueTime('');
    setStatus('A fazer');
    setCategory('Petição');
    setFormError('');
    setSelectedTask(null);
  };

  // Open edit modal
  const handleOpenEdit = (task: Task) => {
    setSelectedTask(task);
    setTitle(task.title);
    setDescription(task.description || '');
    const processCase = task.processId ? cases.find(c => c.processIds?.includes(task.processId!) || processes.find(p => p.id === task.processId)?.caseId === c.id) : undefined;
    setCaseId(task.caseId || processCase?.id || '');
    setProcessId(task.processId || '');
    setClientId(task.clientId || '');
    setResponsibleId(task.responsibleId);
    setResponsibleName(task.responsibleName);
    setPriority(task.priority);
    setDueDate(task.dueDate);
    setDueTime(task.dueTime || '');
    setStatus(task.status);
    setCategory(task.category);
    setIsEditMode(true);
    setIsNewModalOpen(true);
    setFormError('');
  };

  // Handle form submission (Etapa 4.1.48: aguarda confirmação remota)
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('O título da tarefa é obrigatório.');
      return;
    }
    if (!dueDate) {
      setFormError('O prazo fatal é obrigatório.');
      return;
    }

    setFormError('');
    setIsSubmitting(true);
    try {
      let ok: boolean | void = true;
      if (isEditMode && selectedTask) {
        ok = await onUpdateTask({
          ...selectedTask,
          title: title.trim(),
          description: description.trim(),
          caseId: caseId || undefined,
          processId: processId || undefined,
          clientId: clientId || undefined,
          responsibleId,
          responsibleName,
          priority,
          dueDate,
          dueTime: dueTime || undefined,
          status,
          category
        });
      } else {
        ok = await onAddTask({
          title: title.trim(),
          description: description.trim(),
          caseId: caseId || undefined,
          processId: processId || undefined,
          clientId: clientId || undefined,
          responsibleId,
          responsibleName,
          priority,
          dueDate,
          dueTime: dueTime || undefined,
          status,
          category
        });
      }

      if (ok === false) {
        setFormError('Não foi possível confirmar o salvamento da tarefa no Cloud Firestore. Tente novamente.');
        return;
      }

      setIsNewModalOpen(false);
      resetForm();
    } catch (err: any) {
      setFormError(err?.message || 'Ocorreu um erro ao salvar a tarefa.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Move status quick helper
  const handleMoveStatus = async (task: Task, newStatus: TaskStatus) => {
    await onUpdateTask({
      ...task,
      status: newStatus
    });
  };

  // HTML5 Drag and Drop Handlers for Kanban
  const handleDragStart = (e: React.DragEvent, taskId: string) => {
    setDraggedTaskId(taskId);
    e.dataTransfer.setData('text/plain', taskId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragEnd = () => {
    setDraggedTaskId(null);
    setDragOverColumn(null);
  };

  const handleDragOver = (e: React.DragEvent, columnStatus: TaskStatus) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverColumn !== columnStatus) {
      setDragOverColumn(columnStatus);
    }
  };

  const handleDragLeave = (e: React.DragEvent, columnStatus: TaskStatus) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    if (dragOverColumn === columnStatus) {
      setDragOverColumn(null);
    }
  };

  const handleDrop = (e: React.DragEvent, newStatus: TaskStatus) => {
    e.preventDefault();
    const taskId = e.dataTransfer.getData('text/plain') || draggedTaskId;
    setDragOverColumn(null);
    setDraggedTaskId(null);

    if (!taskId) return;
    const taskToMove = tasks.find(t => t.id === taskId);
    if (taskToMove && taskToMove.status !== newStatus) {
      handleMoveStatus(taskToMove, newStatus);
    }
  };

  // Check if task is overdue
  const isOverdue = (task: Task) => {
    const isPending = task.status === 'A fazer' || task.status === 'Em andamento';
    return isPending && isPastDate(task.dueDate);
  };

  // Indicadores de prazo (clicáveis: funcionam como filtro rápido)
  const [indicatorFilter, setIndicatorFilter] = useState<TaskIndicatorFilter>('todas');
  const todayISO = getToday();
  const indicators = computeTaskIndicators(tasks, todayISO);

  // Search filter
  const filteredTasks = tasks.filter(t => {
    const term = searchTerm.toLowerCase();
    const matchesSearch = t.title.toLowerCase().includes(term) || t.description.toLowerCase().includes(term);
    return matchesSearch && matchesIndicator(t, indicatorFilter, todayISO);
  });

  // Kanban Column Categorization
  const todoTasks = filteredTasks.filter(t => t.status === 'A fazer');
  const inProgressTasks = filteredTasks.filter(t => t.status === 'Em andamento');
  const completedTasks = filteredTasks.filter(t => t.status === 'Concluída');

  // Render Task List View
  const renderTaskList = () => (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
      <div className="p-4 border-b border-slate-100 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CheckSquare className="text-blue-600" size={18} />
          <span className="font-bold text-slate-800 text-sm">Tarefas Cadastradas</span>
          <span className="text-xs text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full font-semibold">
            {filteredTasks.length} {filteredTasks.length === 1 ? 'tarefa' : 'tarefas'}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50/80 text-slate-400 text-[10px] font-bold uppercase border-b border-slate-200/80">
              <th className="py-2.5 px-3">Prazo</th>
              <th className="py-2.5 px-3">Tarefa</th>
              <th className="py-2.5 px-3">Relacionados</th>
              <th className="py-2.5 px-3">Prioridade</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
            {filteredTasks.length > 0 ? (
              filteredTasks.map(task => {
                const client = clients.find(c => c.id === task.clientId);
                const proc = processes.find(p => p.id === task.processId);
                const linkedCase = cases.find(c => c.id === task.caseId);
                const overdue = isOverdue(task);

                return (
                  <tr key={task.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-3 text-xs font-semibold whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        {overdue ? (
                          <span className="bg-red-50 text-red-700 border border-red-200 px-1.5 py-0.5 rounded text-[9px] font-bold flex items-center gap-1 animate-pulse">
                            <AlertTriangle size={10} />
                            Atrasada
                          </span>
                        ) : (
                          <span className="text-slate-600 flex items-center gap-1 text-[11px]">
                            <Clock size={11} className="text-slate-400" />
                            {new Date(task.dueDate + 'T12:00:00').toLocaleDateString('pt-BR')}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 max-w-[280px]">
                      <p className="font-bold text-slate-800 text-xs">{task.title}</p>
                      {task.description && (
                        <p className="text-[11px] text-slate-400 line-clamp-1 mt-0.5">{task.description}</p>
                      )}
                    </td>
                    <td className="py-3 px-3 text-xs space-y-0.5 whitespace-nowrap">
                      {linkedCase && (
                        <div className="flex items-center gap-1 text-blue-700 text-[10px] font-semibold">
                          <Briefcase size={10} />
                          <span className="truncate max-w-[140px]">{linkedCase.code}</span>
                        </div>
                      )}
                      {client && (
                        <div className="flex items-center gap-1 text-slate-600 text-[11px]">
                          <UserCheck size={10} className="text-slate-400" />
                          <span className="truncate max-w-[140px]">{client.name}</span>
                        </div>
                      )}
                      {proc && (
                        <div className="flex items-center gap-1 text-slate-400 font-mono text-[10px]">
                          <Briefcase size={10} />
                          <span>{proc.number}</span>
                        </div>
                      )}
                      {!linkedCase && !client && !proc && <span className="text-slate-300 text-xs">—</span>}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        task.priority === 'Urgente' ? 'bg-red-50 text-red-700 border border-red-100' :
                        task.priority === 'Alta' ? 'bg-amber-50 text-amber-700 border border-amber-100' :
                        task.priority === 'Média' ? 'bg-blue-50 text-blue-700 border border-blue-100' :
                        'bg-slate-100 text-slate-600'
                      }`}>
                        {task.priority}
                      </span>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        task.status === 'Concluída' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' :
                        task.status === 'Em andamento' ? 'bg-blue-50 text-blue-800 border border-blue-200' :
                        'bg-slate-100 text-slate-600'
                      }`}>
                        {task.status}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="flex justify-end gap-1">
                        {task.status !== 'Concluída' && (
                          <button
                            onClick={() => handleMoveStatus(task, 'Concluída')}
                            className="p-1.5 text-emerald-600 hover:text-white bg-emerald-50 hover:bg-emerald-600 border border-emerald-200 rounded-md cursor-pointer transition-colors"
                            title="Concluir tarefa"
                          >
                            <Check size={11} />
                          </button>
                        )}
                        <button
                          onClick={() => handleOpenEdit(task)}
                          className="p-1.5 text-slate-600 hover:text-blue-600 bg-slate-50 hover:bg-blue-50 border border-slate-200 rounded-md cursor-pointer transition-colors"
                          title="Editar"
                        >
                          <Edit size={11} />
                        </button>
                        <button
                          onClick={() => setDeletingTaskId(task.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 bg-slate-50 hover:bg-red-50 border border-slate-200 rounded-md cursor-pointer transition-colors"
                          title="Excluir"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  <CheckSquare size={32} className="mx-auto text-slate-300 mb-2" />
                  <p className="font-semibold text-slate-700 text-xs">Nenhuma tarefa encontrada.</p>
                  <p className="text-[11px] text-slate-400 mt-1 mb-3">Tente outro termo de busca ou cadastre uma nova providência.</p>
                  <button
                    onClick={() => {
                      resetForm();
                      setIsEditMode(false);
                      setIsNewModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Plus size={13} /> Nova Tarefa
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  // Render Kanban Board View
  const renderKanbanBoard = () => (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {/* TO DO (A FAZER) */}
      <div 
        onDragOver={(e) => handleDragOver(e, 'A fazer')}
        onDragLeave={(e) => handleDragLeave(e, 'A fazer')}
        onDrop={(e) => handleDrop(e, 'A fazer')}
        className={`p-3.5 rounded-xl border flex flex-col min-h-[480px] transition-all duration-200 ${
          dragOverColumn === 'A fazer'
            ? 'bg-blue-50/70 border-blue-400 shadow-md ring-2 ring-blue-300/40'
            : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex justify-between items-center pb-2.5 border-b border-slate-200/80 mb-3">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-slate-400"></span>
            <span className="text-xs font-extrabold text-slate-700 uppercase tracking-wide">A Fazer</span>
          </div>
          <span className="w-5 h-5 rounded-full bg-slate-200 text-[10px] font-bold text-slate-600 flex items-center justify-center">
            {todoTasks.length}
          </span>
        </div>

        <div className="space-y-2.5 flex-1 overflow-y-auto pr-0.5">
          {todoTasks.map(task => (
            <KanbanCard 
              key={task.id} 
              task={task} 
              clients={clients} 
              processes={processes} 
              overdue={isOverdue(task)}
              isDragging={draggedTaskId === task.id}
              onDragStart={(e) => handleDragStart(e, task.id)}
              onDragEnd={handleDragEnd}
              onEdit={handleOpenEdit}
              onDelete={(id) => setDeletingTaskId(id)}
              onMove={(newSt) => handleMoveStatus(task, newSt)}
            />
          ))}
          {todoTasks.length === 0 && (
            <div className={`h-28 border border-dashed rounded-xl flex items-center justify-center text-center p-3 transition-colors ${
              dragOverColumn === 'A fazer' ? 'border-blue-400 bg-blue-100/40 text-blue-700' : 'border-slate-200 text-slate-400'
            }`}>
              <span className="text-[11px] font-medium">Solte tarefas aqui para marcar como "A fazer"</span>
            </div>
          )}
        </div>
      </div>

      {/* IN PROGRESS (EM ANDAMENTO) */}
      <div 
        onDragOver={(e) => handleDragOver(e, 'Em andamento')}
        onDragLeave={(e) => handleDragLeave(e, 'Em andamento')}
        onDrop={(e) => handleDrop(e, 'Em andamento')}
        className={`p-3.5 rounded-xl border flex flex-col min-h-[480px] transition-all duration-200 ${
          dragOverColumn === 'Em andamento'
            ? 'bg-blue-50/70 border-blue-500 shadow-md ring-2 ring-blue-300/40'
            : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex justify-between items-center pb-2.5 border-b border-slate-200/80 mb-3">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-blue-500"></span>
            <span className="text-xs font-extrabold text-blue-700 uppercase tracking-wide">Em Andamento</span>
          </div>
          <span className="w-5 h-5 rounded-full bg-blue-100 text-[10px] font-bold text-blue-700 flex items-center justify-center">
            {inProgressTasks.length}
          </span>
        </div>

        <div className="space-y-2.5 flex-1 overflow-y-auto pr-0.5">
          {inProgressTasks.map(task => (
            <KanbanCard 
              key={task.id} 
              task={task} 
              clients={clients} 
              processes={processes} 
              overdue={isOverdue(task)}
              isDragging={draggedTaskId === task.id}
              onDragStart={(e) => handleDragStart(e, task.id)}
              onDragEnd={handleDragEnd}
              onEdit={handleOpenEdit}
              onDelete={(id) => setDeletingTaskId(id)}
              onMove={(newSt) => handleMoveStatus(task, newSt)}
            />
          ))}
          {inProgressTasks.length === 0 && (
            <div className={`h-28 border border-dashed rounded-xl flex items-center justify-center text-center p-3 transition-colors ${
              dragOverColumn === 'Em andamento' ? 'border-blue-400 bg-blue-100/40 text-blue-700' : 'border-slate-200 text-slate-400'
            }`}>
              <span className="text-[11px] font-medium">Solte tarefas aqui para marcar como "Em andamento"</span>
            </div>
          )}
        </div>
      </div>

      {/* COMPLETED (CONCLUÍDAS) */}
      <div 
        onDragOver={(e) => handleDragOver(e, 'Concluída')}
        onDragLeave={(e) => handleDragLeave(e, 'Concluída')}
        onDrop={(e) => handleDrop(e, 'Concluída')}
        className={`p-3.5 rounded-xl border flex flex-col min-h-[480px] transition-all duration-200 ${
          dragOverColumn === 'Concluída'
            ? 'bg-emerald-50/70 border-emerald-500 shadow-md ring-2 ring-emerald-300/40'
            : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex justify-between items-center pb-2.5 border-b border-slate-200/80 mb-3">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
            <span className="text-xs font-extrabold text-emerald-700 uppercase tracking-wide">Concluídas</span>
          </div>
          <span className="w-5 h-5 rounded-full bg-emerald-100 text-[10px] font-bold text-emerald-700 flex items-center justify-center">
            {completedTasks.length}
          </span>
        </div>

        <div className="space-y-2.5 flex-1 overflow-y-auto pr-0.5">
          {completedTasks.map(task => (
            <KanbanCard 
              key={task.id} 
              task={task} 
              clients={clients} 
              processes={processes} 
              overdue={false}
              isDragging={draggedTaskId === task.id}
              onDragStart={(e) => handleDragStart(e, task.id)}
              onDragEnd={handleDragEnd}
              onEdit={handleOpenEdit}
              onDelete={(id) => setDeletingTaskId(id)}
              onMove={(newSt) => handleMoveStatus(task, newSt)}
            />
          ))}
          {completedTasks.length === 0 && (
            <div className={`h-28 border border-dashed rounded-xl flex items-center justify-center text-center p-3 transition-colors ${
              dragOverColumn === 'Concluída' ? 'border-emerald-400 bg-emerald-100/40 text-emerald-700' : 'border-slate-200 text-slate-400'
            }`}>
              <span className="text-[11px] font-medium">Solte tarefas aqui para marcar como "Concluída"</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Módulo de Tarefas e Prazos</h2>
          <p className="text-xs text-slate-500">Acompanhe as providências internas, confecções de recursos e divida em fluxo Kanban.</p>
        </div>
        <div className="flex flex-wrap sm:flex-nowrap gap-2 self-stretch sm:self-auto">
          {/* Seletor com Lista à esquerda e Kanban à direita */}
          <div className="bg-slate-100 p-1 rounded-lg border border-slate-200 flex text-xs font-semibold">
            <button
              onClick={() => setViewMode('lista')}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 cursor-pointer transition-colors ${
                viewMode === 'lista' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <List size={13} />
              Lista
            </button>
            <button
              onClick={() => setViewMode('kanban')}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 cursor-pointer transition-colors ${
                viewMode === 'kanban' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Kanban size={13} />
              Kanban
            </button>
          </div>

          <button
            onClick={() => {
              resetForm();
              setIsEditMode(false);
              setIsNewModalOpen(true);
            }}
            className="bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs px-4 py-2.5 rounded-lg flex items-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap"
          >
            <Plus size={16} />
            Nova Tarefa
          </button>
        </div>
      </div>

      {/* Indicadores de prazo */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="task-indicators">
        {([
          { key: 'pendentes', label: 'Pendentes', value: indicators.pendentes, tone: 'text-slate-900', ring: 'border-slate-200' },
          { key: 'atrasadas', label: 'Atrasadas', value: indicators.atrasadas, tone: 'text-red-600', ring: 'border-red-200' },
          { key: 'proximas', label: 'Vencem em 7 dias', value: indicators.proximas, tone: 'text-amber-600', ring: 'border-amber-200' },
          { key: 'concluidas', label: 'Concluídas', value: indicators.concluidas, tone: 'text-emerald-600', ring: 'border-emerald-200' },
        ] as const).map((card) => {
          const active = indicatorFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setIndicatorFilter(active ? 'todas' : card.key)}
              aria-pressed={active}
              title={active ? 'Clique para mostrar todas as tarefas' : `Mostrar apenas: ${card.label.toLowerCase()}`}
              className={`text-left bg-white rounded-xl border p-3 transition-all cursor-pointer hover:shadow-xs ${card.ring} ${active ? 'ring-2 ring-blue-500/40' : ''}`}
            >
              <span className="block text-[11px] font-bold uppercase tracking-wide text-slate-500">{card.label}</span>
              <span className={`block text-2xl font-bold mt-0.5 ${card.tone}`}>{card.value}</span>
            </button>
          );
        })}
      </div>

      {/* Search Input */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
            <Search size={18} />
          </div>
          <input
            type="text"
            placeholder="Pesquisar por título ou descrição da tarefa..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
          />
        </div>
      </div>

      {/* Main Views: Lista ou Kanban */}
      {viewMode === 'lista' ? (
        renderTaskList()
      ) : (
        renderKanbanBoard()
      )}

      {/* NEW/EDIT MODAL */}
      {isNewModalOpen && (
        <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-lg w-full max-h-[90vh] overflow-y-auto">
            <div className="bg-slate-50 px-6 py-4 border-b border-slate-100 flex justify-between items-center">
              <h3 className="font-bold text-slate-900 text-base">
                {isEditMode ? 'Editar Tarefa' : 'Criar Nova Tarefa / Providência'}
              </h3>
              <button 
                onClick={() => setIsNewModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg text-xs font-semibold">
                  {formError}
                </div>
              )}

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Título da Tarefa *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Elaborar minuta de réplica"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Descrição</label>
                <textarea
                  placeholder="Detalhamento das premissas ou particularidades da tarefa..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  rows={2}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Categoria</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                  >
                    <option value="Petição">Petição</option>
                    <option value="Custas">Custas</option>
                    <option value="Reunião">Reunião</option>
                    <option value="Estudo">Estudo</option>
                    <option value="Documentação">Documentação</option>
                    <option value="Audiência">Audiência</option>
                    <option value="Prazo processual">Prazo processual</option>
                    <option value="Diligência">Diligência</option>
                    <option value="Outro">Outro</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Prioridade</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                  >
                    <option value="Baixa">Baixa</option>
                    <option value="Média">Média</option>
                    <option value="Alta">Alta</option>
                    <option value="Urgente">Urgente</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Prazo Fatal (Data) *</label>
                  <input
                    type="date"
                    required
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Horário Limite</label>
                  <input
                    type="time"
                    value={dueTime}
                    onChange={(e) => setDueTime(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Caso Vinculado</label>
                <select
                  value={caseId}
                  onChange={(e) => {
                    const nextCaseId = e.target.value;
                    const selectedCase = cases.find(c => c.id === nextCaseId);
                    setCaseId(nextCaseId);
                    setClientId(selectedCase?.clientId || '');
                    setProcessId('');
                  }}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                >
                  <option value="">Nenhum (atividade geral)</option>
                  {cases.filter(c => !c.isArchived || c.id === caseId).map(c => (
                    <option key={c.id} value={c.id}>{c.code} — {c.title}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Cliente Vinculado</label>
                  <select
                    value={clientId}
                    disabled={!!caseId}
                    onChange={(e) => setClientId(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer disabled:opacity-60"
                  >
                    <option value="">Nenhum (Geral do Escritório)</option>
                    {clients.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Processo Vinculado</label>
                  <select
                    value={processId}
                    onChange={(e) => {
                      const nextProcessId = e.target.value;
                      const selectedProcess = processes.find(p => p.id === nextProcessId);
                      const linkedCase = selectedProcess ? cases.find(c => c.id === selectedProcess.caseId || c.processIds?.includes(selectedProcess.id)) : undefined;
                      setProcessId(nextProcessId);
                      if (selectedProcess) {
                        setClientId(selectedProcess.clientId);
                        if (linkedCase) setCaseId(linkedCase.id);
                      }
                    }}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                  >
                    <option value="">Nenhum (Administrativo / Não contencioso)</option>
                    {processes.filter(p => !caseId || p.caseId === caseId || cases.find(c => c.id === caseId)?.processIds?.includes(p.id)).map(p => (
                      <option key={p.id} value={p.id}>{p.number} - {p.area}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Status da Tarefa</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TaskStatus)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                >
                  <option value="A fazer">A fazer</option>
                  <option value="Em andamento">Em andamento</option>
                  <option value="Concluída">Concluída</option>
                </select>
              </div>

              <div className="pt-4 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsNewModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer shadow-xs disabled:opacity-50"
                >
                  {isSubmitting ? 'Salvando...' : isEditMode ? 'Salvar Alterações' : 'Criar Tarefa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      <ConfirmModal
        isOpen={!!deletingTaskId}
        title="Excluir Tarefa"
        message="Tem certeza que deseja excluir esta tarefa permanentemente? Esta ação não pode ser desfeita."
        confirmLabel="Sim, Excluir Tarefa"
        onConfirm={async () => {
          if (deletingTaskId) {
            await onDeleteTask(deletingTaskId);
            setDeletingTaskId(null);
          }
        }}
        onCancel={() => setDeletingTaskId(null)}
      />
    </div>
  );
}

// Sub-component for Kanban card with HTML5 Drag & Drop
function KanbanCard({
  task,
  clients,
  processes,
  overdue,
  isDragging,
  onDragStart,
  onDragEnd,
  onEdit,
  onDelete,
  onMove
}: {
  task: Task;
  clients: Client[];
  processes: Process[];
  overdue: boolean;
  isDragging?: boolean;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  onEdit: (t: Task) => void;
  onDelete: (id: string) => void;
  onMove: (newSt: TaskStatus) => void;
}) {
  const client = clients.find(c => c.id === task.clientId);
  const proc = processes.find(p => p.id === task.processId);
  return (
    <div 
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={`bg-white p-3.5 rounded-xl border transition-all select-none group space-y-2.5 cursor-grab active:cursor-grabbing ${
        isDragging 
          ? 'opacity-40 scale-95 border-blue-400 shadow-lg ring-2 ring-blue-300' 
          : 'border-slate-200 shadow-2xs hover:shadow-md hover:border-slate-300'
      }`}
    >
      <div className="flex justify-between items-start gap-1.5">
        <div className="flex items-center gap-1.5">
          <GripVertical size={13} className="text-slate-300 group-hover:text-slate-500 transition-colors" />
          <span className="text-[10px] font-bold text-slate-500 uppercase bg-slate-100 px-1.5 py-0.5 rounded">
            {task.category}
          </span>
        </div>
        <div className="flex gap-1">
          <button 
            onClick={(e) => { e.stopPropagation(); onEdit(task); }}
            className="p-1 text-slate-400 hover:text-blue-600 rounded bg-slate-50/50 hover:bg-blue-50 transition-colors cursor-pointer"
            title="Editar Tarefa"
          >
            <Edit size={11} />
          </button>
          <button 
            onClick={(e) => { e.stopPropagation(); onDelete(task.id); }}
            className="p-1 text-slate-400 hover:text-red-600 rounded bg-slate-50/50 hover:bg-red-50 transition-colors cursor-pointer"
            title="Excluir Tarefa"
          >
            <Trash2 size={11} />
          </button>
        </div>
      </div>

      <div>
        <h4 className="text-xs font-bold text-slate-800 line-clamp-2 leading-tight">{task.title}</h4>
        {task.description && <p className="text-[10px] text-slate-400 mt-1 line-clamp-2">{task.description}</p>}
      </div>

      {/* Relational Indicators */}
      <div className="border-t border-slate-100 pt-2 space-y-1 text-[9px] text-slate-500">
        {client && (
          <div className="flex items-center gap-1">
            <UserCheck size={9} className="text-slate-400" />
            <span className="truncate">Cliente: {client.name}</span>
          </div>
        )}
        {proc && (
          <div className="flex items-center gap-1 font-mono">
            <Briefcase size={9} className="text-slate-400" />
            <span className="truncate">Proc: {proc.number}</span>
          </div>
        )}
      </div>

      <div className="border-t border-slate-100 pt-2 flex justify-between items-center gap-1">
        {/* Overdue alert */}
        <div>
          {overdue ? (
            <span className="bg-red-50 text-red-700 border border-red-200 px-1.5 py-0.5 rounded text-[9px] font-bold flex items-center gap-0.5 animate-pulse">
              <AlertTriangle size={8} />
              Atrasada
            </span>
          ) : (
            <span className="text-[9px] text-slate-400 flex items-center gap-0.5 font-medium">
              <Clock size={9} />
              {new Date(task.dueDate + 'T12:00:00').toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })}
            </span>
          )}
        </div>

        {/* Transition Quick-Move Buttons (Alternative to Drag & Drop) */}
        <div className="flex gap-1">
          {task.status === 'A fazer' && (
            <button
              onClick={(e) => { e.stopPropagation(); onMove('Em andamento'); }}
              className="bg-blue-50 hover:bg-blue-600 text-blue-600 hover:text-white px-1.5 py-0.5 rounded text-[9px] font-extrabold cursor-pointer border border-blue-200/50 flex items-center gap-0.5 transition-colors"
              title="Mover para Em andamento"
            >
              Iniciar
              <ChevronRight size={10} />
            </button>
          )}
          {task.status === 'Em andamento' && (
            <div className="flex gap-1">
              <button
                onClick={(e) => { e.stopPropagation(); onMove('A fazer'); }}
                className="bg-slate-100 hover:bg-slate-600 text-slate-600 hover:text-white px-1 py-0.5 rounded text-[9px] font-semibold cursor-pointer transition-colors"
                title="Voltar para A fazer"
              >
                Voltar
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); onMove('Concluída'); }}
                className="bg-emerald-50 hover:bg-emerald-600 text-emerald-600 hover:text-white px-1.5 py-0.5 rounded text-[9px] font-extrabold cursor-pointer border border-emerald-200/50 flex items-center gap-0.5 transition-colors"
                title="Mover para Concluída"
              >
                <Check size={9} />
                Concluir
              </button>
            </div>
          )}
          {task.status === 'Concluída' && (
            <button
              onClick={(e) => { e.stopPropagation(); onMove('Em andamento'); }}
              className="bg-slate-50 hover:bg-slate-600 text-slate-500 hover:text-white px-1.5 py-0.5 rounded text-[9px] font-semibold cursor-pointer border border-slate-200/50 flex items-center gap-0.5 transition-colors"
              title="Reabrir para Em andamento"
            >
              <RefreshCw size={8} />
              Reabrir
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
