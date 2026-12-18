import React, { useMemo } from 'react';
import { withEffectiveStatus } from '../services/businessRules';
import { Client, Process, Task, CalendarEvent, FinancialTransaction, AuditLog, CaseFolder, User, HonorariumContract } from '../types';
import { 
  Users, Briefcase, CheckSquare, Calendar as CalendarIcon, 
  ArrowUpRight, ArrowDownRight, Clock, AlertTriangle, 
  Plus, Search, RefreshCw, ChevronRight, UserCheck, ShieldAlert, FolderKanban, Database
} from 'lucide-react';
import { isDemoEnvironment } from '../services/appEnv';
import { getToday, getCurrentMonthPrefix, isDemoClockPinned, isPastDate } from '../services/clock';
import { daysBetween, longDatePT } from '../services/brazilianCalendar';

interface DashboardProps {
  clients: Client[];
  cases?: CaseFolder[];
  processes: Process[];
  tasks: Task[];
  events: CalendarEvent[];
  transactions: FinancialTransaction[];
  honorariumContracts?: HonorariumContract[];
  logs: AuditLog[];
  onNavigate: (tab: string, arg?: string) => void;
  onResetData: () => void;
  onOpenQuickEvent: () => void;
  onOpenQuickTask: () => void;
  currentUser?: User | null;
  onOpenSeedDemo?: () => void;
}

export default function Dashboard({
  clients,
  cases = [],
  processes,
  tasks,
  events,
  transactions: rawTransactions,
  honorariumContracts = [],
  logs,
  onNavigate,
  onResetData,
  onOpenQuickEvent,
  onOpenQuickTask,
  currentUser,
  onOpenSeedDemo
}: DashboardProps) {
  const transactions = useMemo(() => rawTransactions.map(withEffectiveStatus), [rawTransactions]);
  // "Hoje" vem do relógio único da aplicação (data real local; fixada só em demo com VITE_DEMO_TODAY)
  const today = getToday();

  const isDateToday = (d: string) => (d || '').slice(0, 10) === today;

  // Metrics calculation
  const totalClients = clients.length;
  const activeProcesses = processes.filter(p => p.status === 'Em andamento' || p.status === 'Aguardando decisão' || p.status === 'Aguardando providência').length;
  const closedProcesses = processes.filter(p => p.status === 'Encerrado' || p.status === 'Arquivado').length;
  const pendingProvidence = processes.filter(p => p.status === 'Aguardando providência').length;

  const pendingTasks = tasks.filter(t => t.status === 'A fazer' || t.status === 'Em andamento').length;
  const overdueTasks = tasks.filter(t => {
    const isPending = t.status === 'A fazer' || t.status === 'Em andamento';
    return isPending && isPastDate(t.dueDate);
  }).length;

  // Events of today
  const todayEvents = events.filter(e => isDateToday(e.date))
    .sort((a, b) => a.time.localeCompare(b.time));

  // Next deadlines (within next 7 days)
  const nextDeadlines = events.filter(e => {
    const diffDays = daysBetween(today, (e.date || '').slice(0, 10));
    return diffDays !== null && diffDays >= 0 && diffDays <= 7 && e.type === 'prazo';
  });

  // Financeiro do mês corrente (segue o relógio da aplicação, não um mês fixo)
  const currentMonthPrefix = getCurrentMonthPrefix();
  // Caixa realizado: receitas/despesas são apropriadas pela data efetiva do pagamento/recebimento.
  // Para parcelas de honorários, considera o histórico de recebimentos parciais, sem duplicar valores.
  const monthlyRevenue = transactions.filter(t => t.type === 'receita' && t.status !== 'Cancelado').reduce((sum, t) => {
    const contract = t.contractId ? honorariumContracts.find(item => item.id === t.contractId) : undefined;
    const installment = contract?.installments.find(item => item.transactionId === t.id);
    if (installment?.paymentHistory?.length) return sum + installment.paymentHistory.filter(payment => payment.date.startsWith(currentMonthPrefix)).reduce((part, payment) => part + payment.amount, 0);
    const paymentDate = t.paymentDate || (t.status === 'Pago' ? t.dueDate : '');
    if (!paymentDate.startsWith(currentMonthPrefix)) return sum;
    return sum + (t.paidAmount ?? (t.status === 'Pago' ? t.value : 0));
  }, 0);

  const monthlyExpense = transactions.filter(t => t.type === 'despesa' && t.status === 'Pago').reduce((sum, t) => {
    const paymentDate = t.paymentDate || t.dueDate;
    return sum + (paymentDate.startsWith(currentMonthPrefix) ? (t.paidAmount ?? t.value) : 0);
  }, 0);

  const pendingReceivable = transactions
    .filter(t => t.type === 'receita' && t.status === 'Pendente')
    .reduce((sum, t) => sum + Math.max(0, t.value - (t.paidAmount ?? 0)), 0);

  const overdueReceivable = transactions
    .filter(t => t.type === 'receita' && t.status === 'Vencido')
    .reduce((sum, t) => sum + Math.max(0, t.value - (t.paidAmount ?? 0)), 0);

  const activeCases = cases.filter(item => !item.isArchived && !['Encerrado', 'Arquivado'].includes(item.status));
  const nextCaseActions = activeCases
    .filter(item => item.nextAction && ['Pendente', 'Em andamento'].includes(item.nextAction.status))
    .sort((a, b) => (a.nextAction?.targetDate || '9999-12-31').localeCompare(b.nextAction?.targetDate || '9999-12-31'))
    .slice(0, 5);
  const upcomingEvents = events.filter(event => {
    const diff = daysBetween(today, (event.date || '').slice(0, 10));
    return diff !== null && diff >= 0 && diff <= 7;
  }).sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)).slice(0, 6);
  const honorariumReceivable = transactions.filter(t => t.type === 'receita' && !!t.contractId && t.status !== 'Cancelado')
    .reduce((sum, t) => sum + Math.max(0, t.value - (t.paidAmount ?? (t.status === 'Pago' ? t.value : 0))), 0);
  const honorariumOverdue = transactions.filter(t => t.type === 'receita' && !!t.contractId && t.status === 'Vencido')
    .reduce((sum, t) => sum + Math.max(0, t.value - (t.paidAmount ?? 0)), 0);

  // Format currency helper
  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);
  };

  // Recent activity logs (take last 5)
  const recentLogs = [...logs]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 5);

  return (
    <div className="space-y-6">
      {/* Simulation/Demo Banner: exibido exclusivamente no Ambiente de Demonstração (Etapa 4.1.40) */}
      {isDemoEnvironment() && (
        <div className="bg-slate-900 border border-slate-800 text-white p-4 rounded-xl shadow-xs flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-500/20 text-blue-400 rounded-lg">
              <ShieldAlert size={20} />
            </div>
            <div>
              <h3 className="font-bold text-sm">Ambiente de Demonstração (LexFlow)</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                O sistema está pré-carregado com dados fictícios para fins de apresentação {isDemoClockPinned() && (<>(Data atual simulada: <span className="font-semibold text-slate-200">{longDatePT(today)}</span>)</>)}.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {onOpenSeedDemo && (
              <button 
                onClick={onOpenSeedDemo}
                className="bg-blue-600 hover:bg-blue-500 text-white px-3 py-1.5 rounded-lg border border-blue-500 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all shadow-xs"
                title="Carregar dataset de demonstração no Cloud Firestore"
              >
                <Database size={13} />
                Carregar Dados de Demonstração
              </button>
            )}
            <button 
              onClick={onResetData}
              className="bg-slate-800 text-slate-300 hover:text-white px-3 py-1.5 rounded-lg border border-slate-700 hover:border-slate-600 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all"
            >
              <RefreshCw size={13} />
              Reiniciar Dados
            </button>
          </div>
        </div>
      )}

      {/* Destaque Central: Pastas de Casos */}
      <div 
        onClick={() => onNavigate('casos')}
        className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 border border-slate-800 hover:border-blue-500/50 p-4 rounded-xl shadow-xs flex flex-col md:flex-row items-center justify-between gap-4 cursor-pointer transition-all group"
      >
        <div className="flex items-center gap-3.5">
          <div className="p-2.5 bg-blue-600 text-white rounded-xl shadow-xs group-hover:scale-105 transition-transform">
            <FolderKanban size={22} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-sm text-white">Módulo Central: Pastas de Casos</h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/20 text-blue-300 border border-blue-400/30">
                Visão 360° Unificada
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Acompanhe seus {cases.length} casos jurídicos com clientes, múltiplos processos, andamentos, prazos e finanças consolidados.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs font-bold text-blue-400 group-hover:text-blue-300">
          <span>Acessar Pastas dos Casos</span>
          <ChevronRight size={16} className="group-hover:translate-x-1 transition-transform" />
        </div>
      </div>

      {/* Main Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Clients */}
        <div 
          onClick={() => onNavigate('clientes')}
          className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs hover:shadow-md hover:border-blue-300 transition-all cursor-pointer group"
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase">Clientes Cadastrados</p>
              <h3 className="text-2xl font-black text-slate-900 mt-1">{totalClients}</h3>
            </div>
            <div className="p-2.5 bg-blue-50 text-blue-600 rounded-lg group-hover:bg-blue-600 group-hover:text-white transition-colors">
              <Users size={18} />
            </div>
          </div>
          <div className="mt-4 flex items-center text-xs text-slate-500 gap-1">
            <span className="font-semibold text-slate-700">Ativos no sistema</span>
            <ChevronRight size={12} className="ml-auto text-slate-400" />
          </div>
        </div>

        {/* Processes */}
        <div 
          onClick={() => onNavigate('processos')}
          className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs hover:shadow-md hover:border-indigo-300 transition-all cursor-pointer group"
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase">Processos Ativos</p>
              <h3 className="text-2xl font-black text-slate-900 mt-1">{activeProcesses}</h3>
            </div>
            <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-lg group-hover:bg-indigo-600 group-hover:text-white transition-colors">
              <Briefcase size={18} />
            </div>
          </div>
          <div className="mt-4 flex items-center text-xs text-slate-500 gap-2">
            <span className="bg-amber-50 text-amber-700 border border-amber-200 px-1.5 py-0.5 rounded text-[10px]">
              {pendingProvidence} em providência
            </span>
            <span className="text-[10px] text-slate-400">({closedProcesses} encerrados)</span>
            <ChevronRight size={12} className="ml-auto text-slate-400" />
          </div>
        </div>

        {/* Tasks */}
        <div 
          onClick={() => onNavigate('tarefas')}
          className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs hover:shadow-md hover:border-violet-300 transition-all cursor-pointer group"
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase">Tarefas Pendentes</p>
              <h3 className="text-2xl font-black text-slate-900 mt-1">{pendingTasks}</h3>
            </div>
            <div className="p-2.5 bg-violet-50 text-violet-600 rounded-lg group-hover:bg-violet-600 group-hover:text-white transition-colors">
              <CheckSquare size={18} />
            </div>
          </div>
          <div className="mt-4 flex items-center text-xs text-slate-500 gap-2">
            {overdueTasks > 0 ? (
              <span className="bg-red-50 text-red-700 border border-red-200 px-1.5 py-0.5 rounded text-[10px] flex items-center gap-1 font-bold animate-pulse">
                <AlertTriangle size={10} />
                {overdueTasks} atrasada{overdueTasks > 1 ? 's' : ''}
              </span>
            ) : (
              <span className="text-emerald-600 text-[10px] font-semibold">Tudo em dia!</span>
            )}
            <ChevronRight size={12} className="ml-auto text-slate-400" />
          </div>
        </div>

        {/* Today's appointments */}
        <div 
          onClick={() => onNavigate('calendario')}
          className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs hover:shadow-md hover:border-amber-300 transition-all cursor-pointer group"
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase">Compromissos de Hoje</p>
              <h3 className="text-2xl font-black text-slate-900 mt-1">{todayEvents.length}</h3>
            </div>
            <div className="p-2.5 bg-amber-50 text-amber-600 rounded-lg group-hover:bg-amber-600 group-hover:text-white transition-colors">
              <CalendarIcon size={18} />
            </div>
          </div>
          <div className="mt-4 flex items-center text-xs text-slate-500 gap-1">
            <span className="font-semibold text-slate-700">{todayEvents.length > 0 ? 'Ver horários e locais' : 'Nenhum evento hoje'}</span>
            <ChevronRight size={12} className="ml-auto text-slate-400" />
          </div>
        </div>
      </div>

      {/* Visão executiva: casos, providências e agenda próxima */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <section className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-3"><div><h3 className="text-sm font-bold text-slate-900">Casos em acompanhamento</h3><p className="text-[11px] text-slate-500">Pastas não arquivadas e não encerradas</p></div><Briefcase size={18} className="text-blue-600" /></div>
          <p className="text-3xl font-black text-slate-900">{activeCases.length}</p>
          <button onClick={() => onNavigate('casos')} className="mt-3 text-xs font-bold text-blue-700 hover:text-blue-900">Acessar casos <ChevronRight size={13} className="inline" /></button>
        </section>
        <section className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-3"><div><h3 className="text-sm font-bold text-slate-900">Próximas providências</h3><p className="text-[11px] text-slate-500">Registradas diretamente nas pastas dos casos</p></div><CheckSquare size={18} className="text-violet-600" /></div>
          {nextCaseActions.length ? <div className="space-y-2">{nextCaseActions.map(item => <div key={item.id} className="border-b border-slate-100 pb-2 last:border-0"><p className="text-xs font-semibold text-slate-800 line-clamp-2">{item.nextAction?.description}</p><p className="text-[10px] text-slate-500 mt-0.5">{item.title} · {item.nextAction?.targetDate ? new Date(item.nextAction.targetDate + 'T12:00:00').toLocaleDateString('pt-BR') : 'Sem data prevista'}</p></div>)}</div> : <p className="text-xs text-slate-500 py-3">Nenhuma providência pendente registrada nas pastas.</p>}
          <button onClick={() => onNavigate('casos')} className="mt-2 text-xs font-bold text-blue-700 hover:text-blue-900">Ver pastas <ChevronRight size={13} className="inline" /></button>
        </section>
        <section className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-3"><div><h3 className="text-sm font-bold text-slate-900">Agenda dos próximos 7 dias</h3><p className="text-[11px] text-slate-500">Prazos, audiências e compromissos</p></div><CalendarIcon size={18} className="text-amber-600" /></div>
          {upcomingEvents.length ? <div className="space-y-2">{upcomingEvents.map(event => <div key={event.id} className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2 last:border-0"><div className="min-w-0"><p className="text-xs font-semibold text-slate-800 truncate">{event.title}</p><p className="text-[10px] text-slate-500">{event.type} · {new Date(event.date + 'T12:00:00').toLocaleDateString('pt-BR')} às {event.time}</p></div>{event.type === 'audiência' || event.type === 'prazo' ? <span className="text-[9px] font-bold uppercase text-amber-700">Importante</span> : null}</div>)}</div> : <p className="text-xs text-slate-500 py-3">Nenhum evento previsto para os próximos 7 dias.</p>}
          <button onClick={() => onNavigate('calendario')} className="mt-2 text-xs font-bold text-blue-700 hover:text-blue-900">Abrir calendário <ChevronRight size={13} className="inline" /></button>
        </section>
        <section className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-3"><div><h3 className="text-sm font-bold text-slate-900">Tarefas atrasadas</h3><p className="text-[11px] text-slate-500">Pendências que exigem atenção</p></div><AlertTriangle size={18} className="text-red-600" /></div>
          {tasks.filter(task => ['A fazer', 'Em andamento'].includes(task.status) && isPastDate(task.dueDate)).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 4).length ? <div className="space-y-2">{tasks.filter(task => ['A fazer', 'Em andamento'].includes(task.status) && isPastDate(task.dueDate)).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 4).map(task => <div key={task.id} className="border-b border-slate-100 pb-2 last:border-0"><p className="text-xs font-semibold text-slate-800 line-clamp-2">{task.title}</p><p className="text-[10px] text-red-600 mt-0.5">Vencida em {new Date(task.dueDate + 'T12:00:00').toLocaleDateString('pt-BR')}</p></div>)}</div> : <p className="text-xs text-slate-500 py-3">Nenhuma tarefa atrasada.</p>}
          <button onClick={() => onNavigate('tarefas')} className="mt-2 text-xs font-bold text-blue-700 hover:text-blue-900">Ver tarefas <ChevronRight size={13} className="inline" /></button>
        </section>
      </div>

      {/* Indicadores de honorários: subconjunto dos lançamentos de receita, não somar novamente ao caixa */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <button onClick={() => onNavigate('honorarios')} className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-amber-300 transition-all">
          <p className="text-[10px] font-bold text-slate-500 uppercase">Honorários a receber</p><p className="text-xl font-black text-slate-900 mt-1">{formatCurrency(honorariumReceivable)}</p><p className="text-[10px] text-slate-500 mt-1">Saldo em aberto dos contratos com parcelas geradas</p>
        </button>
        <button onClick={() => onNavigate('honorarios')} className="text-left bg-white p-4 rounded-xl border border-slate-200 hover:border-red-300 transition-all">
          <p className="text-[10px] font-bold text-slate-500 uppercase">Honorários em atraso</p><p className="text-xl font-black text-red-700 mt-1">{formatCurrency(honorariumOverdue)}</p><p className="text-[10px] text-slate-500 mt-1">Parcelas vencidas e ainda não quitadas</p>
        </button>
      </div>

      {/* Financial Quick Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-emerald-100 text-emerald-800 rounded-lg">
            <ArrowUpRight size={18} />
          </div>
          <div>
            <p className="text-[10px] font-bold text-slate-500 uppercase">Receitas Recebidas (Mês)</p>
            <p className="text-base font-extrabold text-slate-900">{formatCurrency(monthlyRevenue)}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 border-t sm:border-t-0 sm:border-x border-slate-200 pt-3 sm:pt-0 sm:px-4">
          <div className="p-2 bg-red-100 text-red-800 rounded-lg">
            <ArrowDownRight size={18} />
          </div>
          <div>
            <p className="text-[10px] font-bold text-slate-500 uppercase">Despesas Pagas (Mês)</p>
            <p className="text-base font-extrabold text-slate-900">{formatCurrency(monthlyExpense)}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 border-t sm:border-t-0 pt-3 sm:pt-0">
          <div className="p-2 bg-amber-100 text-amber-800 rounded-lg">
            <Clock size={18} />
          </div>
          <div>
            <p className="text-[10px] font-bold text-slate-500 uppercase">Receitas em aberto (Financeiro)</p>
            <p className="text-base font-extrabold text-slate-900">
              {formatCurrency(pendingReceivable)} <span className="text-xs text-red-600 font-semibold">({formatCurrency(overdueReceivable)} vencidos)</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 border-t xl:border-t-0 xl:border-l border-slate-200 pt-3 xl:pt-0 xl:pl-4">
          <div className="p-2 bg-blue-100 text-blue-800 rounded-lg"><ArrowUpRight size={18} /></div>
          <div><p className="text-[10px] font-bold text-slate-500 uppercase">Resultado de caixa (Mês)</p><p className={`text-base font-extrabold ${monthlyRevenue - monthlyExpense >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{formatCurrency(monthlyRevenue - monthlyExpense)}</p></div>
        </div>
      </div>

      <div className="flex justify-end -mt-3"><button onClick={() => onNavigate('financeiro')} className="text-xs font-bold text-blue-700 hover:text-blue-900">Abrir Financeiro <ChevronRight size={13} className="inline" /></button></div>

      {/* Main Grid: Agenda & Recent Activities */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left column: Agenda de Hoje (8 cols) */}
        <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs lg:col-span-7">
          <div className="flex justify-between items-center mb-5">
            <div>
              <h3 className="text-lg font-bold text-slate-900">Agenda de Hoje</h3>
              <p className="text-xs text-slate-500">Compromissos, reuniões e audiências para {new Date(today + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            </div>
            <button 
              onClick={onOpenQuickEvent}
              className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus size={14} />
              Novo Compromisso
            </button>
          </div>

          {todayEvents.length > 0 ? (
            <div className="space-y-3">
              {todayEvents.map(event => (
                <div 
                  key={event.id}
                  className="flex gap-4 p-4 rounded-xl border border-slate-100 bg-slate-50/50 hover:bg-slate-50 transition-colors"
                >
                  <div className="text-center flex flex-col justify-center border-r border-slate-200 pr-4 min-w-[70px]">
                    <span className="text-base font-extrabold text-slate-800">{event.time}</span>
                    <span className="text-[10px] font-medium text-slate-500 uppercase">{event.duration} min</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                        event.type === 'audiência' ? 'bg-red-50 text-red-700 border border-red-200' :
                        event.type === 'reunião' ? 'bg-blue-50 text-blue-700 border border-blue-200' :
                        event.type === 'prazo' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                        'bg-slate-100 text-slate-700'
                      }`}>
                        {event.type}
                      </span>
                      {event.location && (
                        <span className="text-[10px] text-slate-400 truncate flex items-center gap-1">
                          <MapPinIcon size={10} />
                          {event.location}
                        </span>
                      )}
                    </div>
                    <h4 className="text-sm font-bold text-slate-800 mt-1.5 truncate">{event.title}</h4>
                    {event.description && <p className="text-xs text-slate-500 mt-1 line-clamp-1">{event.description}</p>}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-12 border border-dashed border-slate-200 rounded-xl bg-slate-50/30">
              <CalendarIcon size={32} className="mx-auto text-slate-300 mb-2" />
              <p className="text-sm font-medium text-slate-600">Nenhum compromisso marcado para hoje.</p>
              <p className="text-xs text-slate-400 mt-0.5">Aproveite para adiantar as tarefas pendentes.</p>
            </div>
          )}

          {/* Overdue/Next deadlines overview */}
          {nextDeadlines.length > 0 && (
            <div className="mt-6 pt-5 border-t border-slate-100">
              <h4 className="text-xs font-extrabold text-slate-800 uppercase mb-3 flex items-center gap-1.5">
                <AlertTriangle size={13} className="text-amber-500" />
                Prazos Fatais nos próximos 7 dias
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {nextDeadlines.map(deadline => (
                  <div key={deadline.id} className="p-3 bg-amber-50/40 border border-amber-200/50 rounded-lg flex justify-between items-center">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-800 truncate">{deadline.title}</p>
                    </div>
                    <span className="bg-amber-100 text-amber-800 font-bold text-[10px] px-2 py-0.5 rounded">
                      {new Date(deadline.date + 'T12:00:00').toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right column: Recent activities (5 cols) */}
        <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs lg:col-span-5 flex flex-col">
          <h3 className="text-lg font-bold text-slate-900 mb-1">Atividades Recentes</h3>
          <p className="text-xs text-slate-500 mb-5">Histórico e auditoria de ações no sistema</p>

          <div className="flex-1 relative border-l border-slate-100 ml-2 pl-4 space-y-6">
            {recentLogs.map(log => (
              <div key={log.id} className="relative">
                {/* Visual marker */}
                <span className="absolute -left-[21px] top-1.5 flex h-2 w-2 rounded-full bg-slate-300 border border-white" />
                
                <div>
                  <div className="flex justify-between items-start gap-2">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide bg-slate-100 px-1.5 py-0.5 rounded">
                      {log.action}
                    </span>
                    <span className="text-[10px] text-slate-400 font-medium">
                      {new Date(log.timestamp).toLocaleDateString('pt-BR')} · {new Date(log.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-slate-800 mt-1">{log.details}</p>
                  <p className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1">
                    <UserCheck size={10} />
                    {log.userName}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <button 
            onClick={() => onNavigate('relatorios')} 
            className="mt-6 w-full py-2 bg-slate-50 hover:bg-slate-100 text-slate-700 hover:text-slate-950 rounded-lg text-xs font-bold border border-slate-200 text-center transition-all cursor-pointer"
          >
            Ver Relatórios Completos de Auditoria
          </button>
        </div>

      </div>
    </div>
  );
}

function MapPinIcon({ size }: { size: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/>
      <circle cx="12" cy="10" r="3"/>
    </svg>
  );
}
