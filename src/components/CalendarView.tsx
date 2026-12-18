import React, { useState, useMemo } from 'react';
import { CalendarEvent, Client, Process, User, EventType, CaseFolder, Task, ProcessMovement } from '../types';
import ConfirmModal from './ConfirmModal';
import AgendaPeriodView from './AgendaPeriodView';
import { AgendaEntry, buildAgendaEntries, compareAgendaEntries, formatEntryTime, addDays, toLocalISO, weekDays } from '../services/agendaItems';
import { getToday, getTodayDate } from '../services/clock';
import { 
  Plus, Calendar as CalendarIcon, Clock, MapPin, 
  ChevronLeft, ChevronRight, X, UserCheck, Briefcase, Info, List,
  CalendarDays, AlertCircle
} from 'lucide-react';

interface CalendarViewProps {
  events: CalendarEvent[];
  cases: CaseFolder[];
  clients: Client[];
  processes: Process[];
  /** Tarefas e andamentos alimentam a agenda (prazos e vencimentos), sem duplicar registros. */
  tasks?: Task[];
  movements?: ProcessMovement[];
  currentUser: User;
  onAddEvent: (event: Omit<CalendarEvent, 'id' | 'createdAt'>) => Promise<boolean | void> | void;
  onDeleteEvent: (id: string) => Promise<boolean | void> | void;
}

interface CalendarCell {
  day: number;
  dateStr: string;
  isCurrentMonth: boolean;
  monthOffset: -1 | 0 | 1;
}

export default function CalendarView({
  events,
  cases,
  clients,
  processes,
  tasks = [],
  movements = [],
  currentUser,
  onAddEvent,
  onDeleteEvent
}: CalendarViewProps) {
  // Reference date: Oct 7, 2026
  const [currentDate, setCurrentDate] = useState(() => getTodayDate());
  const [viewMode, setViewMode] = useState<'mes' | 'semana' | 'dia' | 'agenda'>('mes');
  const [selectedEvent, setSelectedEvent] = useState<AgendaEntry | null>(null);
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [viewingDayModal, setViewingDayModal] = useState<{
    dateStr: string;
    formattedDate: string;
    dayNum: number;
    events: AgendaEntry[];
  } | null>(null);

  // Form states
  const [title, setTitle] = useState('');
  const [type, setType] = useState<EventType>('compromisso');
  const [dateStr, setDateStr] = useState(getToday());
  const [timeStr, setTimeStr] = useState('09:00');
  const [duration, setDuration] = useState(60);
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [caseId, setCaseId] = useState('');
  const [processId, setProcessId] = useState('');
  const [clientId, setClientId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [deletingEventId, setDeletingEventId] = useState<string | null>(null);

  // Date constants
  // Agenda integrada: eventos + tarefas em aberto + providências pendentes (itens derivados, somente leitura)
  const allEvents = useMemo(
    () => buildAgendaEntries({ events, tasks, movements, processes }),
    [events, tasks, movements, processes]
  );

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth(); // 0-indexed (9 = Outubro)

  const monthNames = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];

  const weekdayNames = [
    { short: 'Dom', full: 'Domingo', weekend: true },
    { short: 'Seg', full: 'Segunda-feira', weekend: false },
    { short: 'Ter', full: 'Terça-feira', weekend: false },
    { short: 'Qua', full: 'Quarta-feira', weekend: false },
    { short: 'Qui', full: 'Quinta-feira', weekend: false },
    { short: 'Sex', full: 'Sexta-feira', weekend: false },
    { short: 'Sáb', full: 'Sábado', weekend: true },
  ];

  // Calendar matrix calculation with previous and next month padded days
  const calendarCells = useMemo<CalendarCell[]>(() => {
    const firstDayIndex = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const prevMonthDays = new Date(year, month, 0).getDate();

    const cells: CalendarCell[] = [];

    // Trailing days of previous month
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const day = prevMonthDays - i;
      const d = new Date(year, month - 1, day);
      const dStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      cells.push({
        day,
        dateStr: dStr,
        isCurrentMonth: false,
        monthOffset: -1
      });
    }

    // Days of current month
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(year, month, day);
      const dStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      cells.push({
        day,
        dateStr: dStr,
        isCurrentMonth: true,
        monthOffset: 0
      });
    }

    // Next month days to complete grid (multiples of 7: 35 or 42 cells)
    const targetLength = Math.ceil(cells.length / 7) * 7;
    const remainingDays = targetLength - cells.length;
    for (let day = 1; day <= remainingDays; day++) {
      const d = new Date(year, month + 1, day);
      const dStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      cells.push({
        day,
        dateStr: dStr,
        isCurrentMonth: false,
        monthOffset: 1
      });
    }

    return cells;
  }, [year, month]);

  // Events of current displayed month
  const monthEvents = useMemo(() => {
    return allEvents.filter(e => {
      const evDate = new Date(e.date + 'T12:00:00');
      return evDate.getFullYear() === year && evDate.getMonth() === month;
    });
  }, [allEvents, year, month]);

  // Upcoming events for sidebar (from today onwards or chronological for month)
  const upcomingEvents = useMemo(() => {
    const todayStr = getToday();
    // Sorted chronologically
    return [...allEvents]
      .filter(e => {
        // Events in current viewed month or near
        const evDate = new Date(e.date + 'T12:00:00');
        return evDate.getFullYear() === year && evDate.getMonth() === month;
      })
      .sort(compareAgendaEntries);
  }, [allEvents, year, month]);

  // Event category counts for current month
  const eventStats = useMemo(() => {
    const stats = {
      audiencia: 0,
      reuniao: 0,
      prazo: 0,
      outros: 0
    };
    monthEvents.forEach(e => {
      if (e.type === 'audiência') stats.audiencia++;
      else if (e.type === 'reunião') stats.reuniao++;
      else if (e.type === 'prazo') stats.prazo++;
      else stats.outros++;
    });
    return stats;
  }, [monthEvents]);

  const getEventsForDate = (dateStrTarget: string) => {
    return allEvents.filter(e => e.date === dateStrTarget).sort(compareAgendaEntries);
  };

  const handleCellClick = (cell: CalendarCell) => {
    setDateStr(cell.dateStr);
    setTitle('');
    setDescription('');
    setLocation('');
    setCaseId('');
    setProcessId('');
    setClientId('');
    setFormError('');
    setIsNewModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !dateStr || !timeStr) {
      setFormError('Por favor, preencha o título, a data e o horário.');
      return;
    }

    setFormError('');
    setIsSubmitting(true);
    try {
      const ok = await onAddEvent({
        title,
        type,
        date: dateStr,
        time: timeStr,
        duration: Number(duration),
        location: location || undefined,
        description: description || undefined,
        caseId: caseId || undefined,
        processId: processId || undefined,
        clientId: clientId || undefined,
        responsibleId: currentUser.id,
        responsibleName: currentUser.name
      });

      if (ok === false) {
        setFormError('Não foi possível confirmar o agendamento no Cloud Firestore. Tente novamente.');
        return;
      }

      setIsNewModalOpen(false);
      // Reset
      setTitle('');
      setDescription('');
      setLocation('');
      setCaseId('');
      setProcessId('');
      setClientId('');
    } catch (err: any) {
      setFormError(err?.message || 'Erro ao agendar compromisso no banco de dados.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Helper for event badge color styling
  const getEventBadgeStyle = (eventType: EventType) => {
    switch (eventType) {
      case 'audiência':
        return {
          pill: 'bg-rose-50 text-rose-800 border-rose-200/90 hover:bg-rose-100/90',
          dot: 'bg-rose-500',
          text: 'text-rose-700'
        };
      case 'reunião':
        return {
          pill: 'bg-blue-50 text-blue-800 border-blue-200/90 hover:bg-blue-100/90',
          dot: 'bg-blue-500',
          text: 'text-blue-700'
        };
      case 'prazo':
        return {
          pill: 'bg-amber-50 text-amber-900 border-amber-200/90 hover:bg-amber-100/90',
          dot: 'bg-amber-500',
          text: 'text-amber-800'
        };
      case 'atendimento':
      case 'diligência':
        return {
          pill: 'bg-emerald-50 text-emerald-800 border-emerald-200/90 hover:bg-emerald-100/90',
          dot: 'bg-emerald-500',
          text: 'text-emerald-700'
        };
      default:
        return {
          pill: 'bg-slate-50 text-slate-700 border-slate-200/90 hover:bg-slate-100/90',
          dot: 'bg-slate-400',
          text: 'text-slate-600'
        };
    }
  };

  const todayISO = getToday();
  const anchorISO = toLocalISO(currentDate);

  const goToPeriod = (direction: -1 | 1) => {
    if (viewMode === 'semana') setCurrentDate(addDays(currentDate, 7 * direction));
    else if (viewMode === 'dia') setCurrentDate(addDays(currentDate, direction));
    else setCurrentDate(new Date(year, month + direction, 7));
  };

  const periodLabel = (() => {
    if (viewMode === 'dia') {
      return currentDate.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
    }
    if (viewMode === 'semana') {
      const days = weekDays(currentDate);
      const fmt = (d: Date) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
      return `${fmt(days[0])} – ${fmt(days[6])} de ${days[6].getFullYear()}`;
    }
    return `${monthNames[month]} de ${year}`;
  })();

  const isViewingToday = (() => {
    if (viewMode === 'dia') return anchorISO === todayISO;
    if (viewMode === 'semana') return weekDays(currentDate).some((d) => toLocalISO(d) === todayISO);
    return anchorISO.slice(0, 7) === todayISO.slice(0, 7);
  })();

  const handleCreateAt = (iso: string) => {
    setDateStr(iso);
    setTitle('');
    setDescription('');
    setLocation('');
    setCaseId('');
    setProcessId('');
    setClientId('');
    setFormError('');
    setIsNewModalOpen(true);
  };

  return (
    <div className="space-y-6">
      {/* Header controls */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Agenda e Calendário Jurídico</h2>
          <p className="text-xs text-slate-500 font-medium">Controle audiências, reuniões, visitas a fóruns e prazos peremptórios.</p>
        </div>
        <div className="flex gap-2 w-full sm:w-auto">
          <div className="bg-slate-100 p-1 rounded-lg border border-slate-200 flex text-xs font-semibold">
            <button
              onClick={() => setViewMode('mes')}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 cursor-pointer transition-all ${
                viewMode === 'mes' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <CalendarIcon size={13} />
              Mês
            </button>
            <button
              onClick={() => setViewMode('semana')}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 cursor-pointer transition-all ${
                viewMode === 'semana' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <CalendarDays size={13} />
              Semana
            </button>
            <button
              onClick={() => setViewMode('dia')}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 cursor-pointer transition-all ${
                viewMode === 'dia' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <CalendarIcon size={13} />
              Dia
            </button>
            <button
              onClick={() => setViewMode('agenda')}
              className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 cursor-pointer transition-all ${
                viewMode === 'agenda' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <List size={13} />
              Agenda (Linha)
            </button>
          </div>
          <button
            onClick={() => {
              setDateStr(getToday());
              setTitle('');
              setDescription('');
              setLocation('');
              setCaseId('');
              setProcessId('');
              setClientId('');
              setIsNewModalOpen(true);
            }}
            className="bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs px-4 py-2 rounded-lg flex items-center gap-1.5 cursor-pointer shadow-xs ml-auto sm:ml-0 transition-colors"
          >
            <Plus size={15} />
            Novo Compromisso
          </button>
        </div>
      </div>

      {/* Navegação do período (mês, semana ou dia) */}
      <div className="bg-white p-3 sm:p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
        <div className="flex items-center gap-2">
          <button 
            onClick={() => goToPeriod(-1)}
            className="p-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer text-slate-600 transition-colors"
            title={viewMode === 'semana' ? 'Semana anterior' : viewMode === 'dia' ? 'Dia anterior' : 'Mês anterior'}
          >
            <ChevronLeft size={16} />
          </button>
          <span className="font-bold text-slate-900 text-base sm:text-lg min-w-[170px] text-center">
            {periodLabel}
          </span>
          <button 
            onClick={() => goToPeriod(1)}
            className="p-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer text-slate-600 transition-colors"
            title={viewMode === 'semana' ? 'Próxima semana' : viewMode === 'dia' ? 'Próximo dia' : 'Próximo mês'}
          >
            <ChevronRight size={16} />
          </button>

          {!isViewingToday && (
            <button
              onClick={() => setCurrentDate(getTodayDate())}
              className="text-xs font-semibold text-blue-600 hover:text-blue-700 hover:bg-blue-50 px-2.5 py-1 rounded-md border border-blue-200 cursor-pointer transition-colors"
            >
              Ir para Hoje
            </button>
          )}
        </div>

        {/* Quick Month Metrics */}
        <div className="flex items-center gap-4 text-xs">
          <div className="flex items-center gap-1.5 text-slate-600 bg-slate-50 px-2.5 py-1 rounded-md border border-slate-150">
            <span className="w-2 h-2 rounded-full bg-rose-500"></span>
            <span>{eventStats.audiencia} {eventStats.audiencia === 1 ? 'Audiência' : 'Audiências'}</span>
          </div>
          <div className="flex items-center gap-1.5 text-slate-600 bg-slate-50 px-2.5 py-1 rounded-md border border-slate-150">
            <span className="w-2 h-2 rounded-full bg-amber-500"></span>
            <span>{eventStats.prazo} {eventStats.prazo === 1 ? 'Prazo' : 'Prazos'}</span>
          </div>
          <div className="flex items-center gap-1.5 text-slate-600 bg-slate-50 px-2.5 py-1 rounded-md border border-slate-150">
            <span className="w-2 h-2 rounded-full bg-blue-500"></span>
            <span>{eventStats.reuniao} {eventStats.reuniao === 1 ? 'Reunião' : 'Reuniões'}</span>
          </div>
          <span className="text-[11px] text-slate-400 font-medium hidden md:inline-block">
            Brasília (GMT-3)
          </span>
        </div>
      </div>

      {viewMode === 'semana' || viewMode === 'dia' ? (
        <AgendaPeriodView
          mode={viewMode}
          anchor={currentDate}
          entries={allEvents}
          todayISO={todayISO}
          getStyle={getEventBadgeStyle}
          onSelect={setSelectedEvent}
          onCreateAt={handleCreateAt}
        />
      ) : viewMode === 'mes' ? (
        /* MODERN MONTH VIEW WITH SIDEBAR */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Main Calendar Grid (9 columns on 2xl, 8 on xl) */}
          <div className="xl:col-span-8 2xl:col-span-9 bg-slate-50/50 p-3 sm:p-4 rounded-2xl border border-slate-200/80 shadow-2xs">
            {/* Weekday headers */}
            <div className="grid grid-cols-7 gap-2 sm:gap-2.5 mb-2.5 text-center">
              {weekdayNames.map((wd, idx) => (
                <div 
                  key={idx} 
                  className={`py-1.5 text-xs font-semibold tracking-wide uppercase ${
                    wd.weekend ? 'text-slate-400' : 'text-slate-600'
                  }`}
                >
                  <span className="sm:hidden">{wd.short.slice(0, 1)}</span>
                  <span className="hidden sm:inline">{wd.short}</span>
                </div>
              ))}
            </div>

            {/* Day Cards Grid */}
            <div className="grid grid-cols-7 gap-2 sm:gap-2.5">
              {calendarCells.map((cell, idx) => {
                const dayEvents = getEventsForDate(cell.dateStr);
                const isToday = cell.dateStr === getToday();
                const maxVisible = 2;
                const visibleEvents = dayEvents.slice(0, maxVisible);
                const overflowCount = dayEvents.length - maxVisible;

                return (
                  <div
                    key={`${cell.dateStr}-${idx}`}
                    onClick={() => handleCellClick(cell)}
                    className={`group relative min-h-[108px] sm:min-h-[118px] p-2 sm:p-2.5 rounded-xl transition-all duration-150 flex flex-col justify-between text-left cursor-pointer border ${
                      !cell.isCurrentMonth
                        ? 'bg-slate-100/60 border-slate-200/50 opacity-50 hover:opacity-85 hover:bg-white hover:border-slate-300'
                        : isToday
                        ? 'bg-blue-50/40 border-blue-300 ring-2 ring-blue-500/20 shadow-xs hover:border-blue-400'
                        : 'bg-white border-slate-200/80 hover:border-blue-400 hover:shadow-xs'
                    }`}
                  >
                    {/* Header: Day number + Add action */}
                    <div className="flex items-center justify-between mb-1.5">
                      <span
                        className={`text-xs flex items-center justify-center font-bold transition-transform ${
                          isToday
                            ? 'w-6 h-6 rounded-full bg-blue-600 text-white shadow-xs'
                            : !cell.isCurrentMonth
                            ? 'text-slate-400 font-medium'
                            : 'w-6 h-6 rounded-full text-slate-700 group-hover:bg-slate-100'
                        }`}
                      >
                        {cell.day}
                      </span>

                      {/* Hover action to schedule directly on this day */}
                      <span className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-blue-600 transition-opacity p-0.5 rounded hover:bg-slate-100">
                        <Plus size={13} />
                      </span>
                    </div>

                    {/* Events List for this Day */}
                    <div className="space-y-1 flex-1 overflow-hidden flex flex-col justify-start">
                      {visibleEvents.map(ev => {
                        const style = getEventBadgeStyle(ev.type);
                        return (
                          <div
                            key={ev.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedEvent(ev);
                            }}
                            title={`${formatEntryTime(ev)} - ${ev.title} (${ev.type})`}
                            className={`p-1 rounded-md text-[10px] font-medium border flex items-center gap-1.5 truncate shadow-2xs transition-all ${style.pill}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.dot}`} />
                            <span className="font-bold text-[9px] shrink-0">{ev.time || '•'}</span>
                            <span className="truncate">{ev.title}</span>
                          </div>
                        );
                      })}

                      {/* Overflow Indicator */}
                      {overflowCount > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setViewingDayModal({
                              dateStr: cell.dateStr,
                              formattedDate: new Date(cell.dateStr + 'T12:00:00').toLocaleDateString('pt-BR', {
                                weekday: 'long',
                                day: '2-digit',
                                month: 'long'
                              }),
                              dayNum: cell.day,
                              events: dayEvents
                            });
                          }}
                          className="mt-0.5 text-[10px] font-semibold text-slate-500 hover:text-blue-600 hover:bg-blue-50/80 px-1 py-0.5 rounded transition-colors text-left flex items-center gap-1 w-fit"
                        >
                          +{overflowCount} mais
                        </button>
                      )}
                    </div>

                    {/* Today indicator label if active */}
                    {isToday && (
                      <div className="mt-1 pt-1 border-t border-blue-200/50 flex items-center justify-between text-[9px] font-bold text-blue-700">
                        <span>Hoje</span>
                        <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse"></span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Compact Sidebar: Próximos Compromissos (4 columns on xl, 3 on 2xl) */}
          <div className="xl:col-span-4 2xl:col-span-3 space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-3">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-blue-50 text-blue-600 rounded-lg border border-blue-100">
                    <CalendarDays size={16} />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">Próximos Compromissos</h3>
                    <p className="text-[11px] text-slate-500">{monthNames[month]} de {year}</p>
                  </div>
                </div>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                  {upcomingEvents.length} total
                </span>
              </div>

              {/* Event list */}
              {upcomingEvents.length === 0 ? (
                <div className="py-8 text-center text-slate-400">
                  <CalendarIcon size={24} className="mx-auto mb-2 opacity-40" />
                  <p className="text-xs font-medium">Nenhum compromisso agendado para este mês.</p>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[480px] overflow-y-auto pr-1">
                  {upcomingEvents.map(ev => {
                    const style = getEventBadgeStyle(ev.type);
                    const isEvToday = ev.date === getToday();
                    const evDateObj = new Date(ev.date + 'T12:00:00');
                    const dayFormatted = evDateObj.toLocaleDateString('pt-BR', { day: '2-digit' });
                    const weekdayFormatted = evDateObj.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');

                    return (
                      <div
                        key={ev.id}
                        onClick={() => setSelectedEvent(ev)}
                        className={`p-3 rounded-xl border transition-all text-left cursor-pointer flex gap-3 items-start group ${
                          isEvToday 
                            ? 'bg-blue-50/30 border-blue-200 hover:border-blue-400 hover:bg-blue-50/60'
                            : 'bg-white border-slate-200/90 hover:border-blue-300 hover:bg-slate-50/50'
                        }`}
                      >
                        {/* Day pill */}
                        <div className={`p-1.5 rounded-lg border text-center shrink-0 min-w-[46px] ${
                          isEvToday ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-800 border-slate-200'
                        }`}>
                          <span className={`block text-[9px] uppercase font-bold ${isEvToday ? 'text-blue-100' : 'text-slate-400'}`}>
                            {weekdayFormatted}
                          </span>
                          <span className="block text-sm font-extrabold leading-tight">
                            {dayFormatted}
                          </span>
                        </div>

                        {/* Event content */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 mb-1">
                            <span className={`text-[8px] font-bold uppercase px-1.5 py-0.5 rounded border ${style.pill}`}>
                              {ev.type}
                            </span>
                            <span className="text-[10px] text-slate-500 font-medium flex items-center gap-0.5">
                              <Clock size={10} />
                              {formatEntryTime(ev)}
                            </span>
                          </div>

                          <h4 className="font-bold text-slate-900 text-xs leading-snug truncate group-hover:text-blue-600 transition-colors">
                            {ev.title}
                          </h4>

                          {ev.location && (
                            <p className="text-[11px] text-slate-500 truncate mt-1 flex items-center gap-1">
                              <MapPin size={10} className="shrink-0 text-slate-400" />
                              {ev.location}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Quick schedule shortcut */}
              <div className="mt-4 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setDateStr(getToday());
                    setTitle('');
                    setDescription('');
                    setLocation('');
                    setCaseId('');
                    setProcessId('');
                    setClientId('');
                    setIsNewModalOpen(true);
                  }}
                  className="w-full py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus size={14} />
                  Adicionar ao Calendário
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* AGENDA LIST VIEW */
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs divide-y divide-slate-100">
          {[...allEvents].sort(compareAgendaEntries).map(ev => {
            const client = clients.find(c => c.id === ev.clientId);
            const proc = processes.find(p => p.id === ev.processId);

            return (
              <div 
                key={ev.id}
                onClick={() => setSelectedEvent(ev)}
                className="p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 hover:bg-slate-50/50 cursor-pointer transition-colors text-left"
              >
                <div className="flex gap-4 items-center">
                  <div className="bg-slate-100 p-2.5 rounded-lg border border-slate-200 text-center min-w-[75px]">
                    <span className="block text-[10px] uppercase font-bold text-slate-500">
                      {new Date(ev.date + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'short' })}
                    </span>
                    <span className="block text-lg font-extrabold text-slate-800">
                      {new Date(ev.date + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit' })}
                    </span>
                  </div>

                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`text-[8px] font-bold uppercase px-1.5 rounded ${
                        ev.type === 'audiência' ? 'bg-red-50 text-red-700 border border-red-200' :
                        ev.type === 'reunião' ? 'bg-blue-50 text-blue-700 border border-blue-200' :
                        ev.type === 'prazo' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                        'bg-slate-100 text-slate-600'
                      }`}>
                        {ev.type}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono font-medium flex items-center gap-0.5">
                        <Clock size={10} />
                        {formatEntryTime(ev)}{ev.duration > 0 ? ` (${ev.duration} min)` : ''}
                      </span>
                    </div>
                    <h4 className="font-bold text-slate-800 text-sm mt-1">{ev.title}</h4>
                    {ev.location && <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5"><MapPin size={10} /> {ev.location}</p>}
                  </div>
                </div>

                <div className="text-right text-xs text-slate-400 space-y-0.5">
                  {client && <p className="font-medium text-slate-600">Cliente: {client.name}</p>}
                  {proc && <p className="font-mono text-[10px]">Ação: {proc.number}</p>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL: LIST OF EVENTS FOR A SPECIFIC OVERFLOW DAY */}
      {viewingDayModal && (
        <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-6 text-left">
            <div className="flex justify-between items-start border-b border-slate-100 pb-3 mb-4">
              <div>
                <span className="text-[11px] font-semibold text-blue-600 capitalize">
                  {viewingDayModal.formattedDate}
                </span>
                <h3 className="font-bold text-slate-900 text-base mt-0.5">
                  Compromissos do Dia
                </h3>
              </div>
              <button
                onClick={() => setViewingDayModal(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2.5 max-h-[360px] overflow-y-auto mb-4">
              {viewingDayModal.events.map(ev => {
                const style = getEventBadgeStyle(ev.type);
                return (
                  <div
                    key={ev.id}
                    onClick={() => {
                      setSelectedEvent(ev);
                      setViewingDayModal(null);
                    }}
                    className="p-3 rounded-xl border border-slate-200 hover:border-blue-300 hover:bg-slate-50/60 transition-all cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 mb-1">
                      <span className={`text-[8px] font-bold uppercase px-1.5 py-0.5 rounded border ${style.pill}`}>
                        {ev.type}
                      </span>
                      <span className="text-[10px] text-slate-500 font-mono flex items-center gap-0.5">
                        <Clock size={10} />
                        {formatEntryTime(ev)}{ev.duration > 0 ? ` (${ev.duration} min)` : ''}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-900">{ev.title}</p>
                    {ev.location && (
                      <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-1">
                        <MapPin size={10} />
                        {ev.location}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex justify-between items-center pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setDateStr(viewingDayModal.dateStr);
                  setTitle('');
                  setDescription('');
                  setLocation('');
                  setCaseId('');
                  setProcessId('');
                  setClientId('');
                  setViewingDayModal(null);
                  setIsNewModalOpen(true);
                }}
                className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1"
              >
                <Plus size={14} />
                Novo compromisso nesta data
              </button>
              <button
                type="button"
                onClick={() => setViewingDayModal(null)}
                className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold cursor-pointer transition-colors"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EVENT DETAILS DRAWER */}
      {selectedEvent && (
        <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-md w-full p-6 text-left">
            <div className="flex justify-between items-start border-b border-slate-100 pb-3 mb-4">
              <div>
                <span className={`px-2 py-0.5 rounded text-[8px] font-bold uppercase ${
                  selectedEvent.type === 'audiência' ? 'bg-red-50 text-red-700 border border-red-200' :
                  selectedEvent.type === 'reunião' ? 'bg-blue-50 text-blue-700 border border-blue-200' :
                  selectedEvent.type === 'prazo' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                  'bg-slate-100 text-slate-600'
                }`}>
                  {selectedEvent.type}
                </span>
                <h3 className="font-bold text-slate-900 text-base mt-1">{selectedEvent.title}</h3>
              </div>
              <button 
                onClick={() => setSelectedEvent(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div className="flex items-center gap-2.5 text-slate-700">
                <Clock size={16} className="text-blue-600" />
                <div>
                  <p className="font-bold">Horário e Duração</p>
                  <p className="text-slate-500">
                    {new Date(selectedEvent.date + 'T12:00:00').toLocaleDateString('pt-BR')} {selectedEvent.time ? `às ${selectedEvent.time}` : '(dia todo)'}{selectedEvent.duration > 0 ? ` — Duração: ${selectedEvent.duration} min` : ''}
                  </p>
                </div>
              </div>

              {selectedEvent.location && (
                <div className="flex items-center gap-2.5 text-slate-700">
                  <MapPin size={16} className="text-blue-600" />
                  <div>
                    <p className="font-bold">Localidade / Endereço</p>
                    <p className="text-slate-500">{selectedEvent.location}</p>
                  </div>
                </div>
              )}

              {selectedEvent.description && (
                <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-slate-600">
                  <p className="font-bold text-slate-800 flex items-center gap-1 mb-1">
                    <Info size={12} />
                    Descrição de Pauta
                  </p>
                  <p className="leading-relaxed">{selectedEvent.description}</p>
                </div>
              )}

              {/* Connected details */}
              {(selectedEvent.caseId || selectedEvent.clientId || selectedEvent.processId || selectedEvent.responsibleName) && (
                <div className="border-t border-slate-100 pt-3 space-y-1.5 text-[11px]">
                  {selectedEvent.responsibleName && (
                    <p className="text-slate-600 flex items-center gap-1.5">
                      <UserCheck size={12} />
                      Responsável: <span className="font-bold text-slate-800">{selectedEvent.responsibleName}</span>
                    </p>
                  )}
                  {selectedEvent.caseId && (
                    <p className="text-slate-600 flex items-center gap-1.5">
                      <Briefcase size={12} />
                      Caso: <span className="font-bold text-slate-800">{cases.find(c => c.id === selectedEvent.caseId)?.code || 'Caso não localizado'}</span>
                    </p>
                  )}
                  {selectedEvent.clientId && (
                    <p className="text-slate-600 flex items-center gap-1.5">
                      <UserCheck size={12} />
                      Cliente: <span className="font-bold text-slate-800">{clients.find(c => c.id === selectedEvent.clientId)?.name}</span>
                    </p>
                  )}
                  {selectedEvent.processId && (
                    <p className="text-slate-600 font-mono flex items-center gap-1.5">
                      <Briefcase size={12} />
                      Nº Processo: <span className="font-bold text-slate-800">{processes.find(p => p.id === selectedEvent.processId)?.number}</span>
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-3 border-t border-slate-100 pt-4 mt-6">
              {selectedEvent.origin ? (
                <p className="mr-auto text-[11px] text-slate-500 font-medium self-center">
                  {selectedEvent.origin === 'tarefa'
                    ? 'Item vindo de Tarefas: conclua ou edite no módulo Tarefas.'
                    : 'Item vindo de uma providência do processo: gerencie nos andamentos.'}
                </p>
              ) : (
              <button
                onClick={() => setDeletingEventId(selectedEvent.id)}
                className="px-3 py-1.5 text-red-600 hover:text-white hover:bg-red-600 rounded-lg text-xs font-semibold cursor-pointer border border-red-200 transition-colors"
              >
                Excluir Evento
              </button>
              )}
              <button
                onClick={() => setSelectedEvent(null)}
                className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold cursor-pointer transition-colors"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* NEW EVENT CREATOR MODAL */}
      {isNewModalOpen && (
        <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-lg w-full max-h-[90vh] overflow-y-auto text-left">
            <div className="bg-slate-50 px-6 py-4 border-b border-slate-100 flex justify-between items-center">
              <h3 className="font-bold text-slate-900 text-base">Agendar Compromisso no Calendário</h3>
              <button 
                onClick={() => setIsNewModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg text-xs flex items-center gap-2 font-semibold">
                  <AlertCircle size={14} className="shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Título do Compromisso *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Audiência com juiz da 2ª vara"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Tipo de Evento</label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as any)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                  >
                    <option value="audiência">Audiência</option>
                    <option value="reunião">Reunião</option>
                    <option value="prazo">Prazo fatal</option>
                    <option value="compromisso">Compromisso</option>
                    <option value="diligência">Diligência</option>
                    <option value="atendimento">Atendimento</option>
                    <option value="outro">Outro</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Duração Estimada (min)</label>
                  <input
                    type="number"
                    value={duration}
                    onChange={(e) => setDuration(Number(e.target.value))}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Data *</label>
                  <input
                    type="date"
                    required
                    value={dateStr}
                    onChange={(e) => setDateStr(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Horário *</label>
                  <input
                    type="time"
                    required
                    value={timeStr}
                    onChange={(e) => setTimeStr(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Local / Endereço (Link de videochamada)</label>
                <input
                  type="text"
                  placeholder="Ex: Fórum Lafayette, Google Meet"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                />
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
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer text-slate-700"
                >
                  <option value="">Nenhum</option>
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
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer text-slate-700 disabled:opacity-60"
                  >
                    <option value="">Nenhum</option>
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
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer text-slate-700"
                  >
                    <option value="">Nenhum</option>
                    {processes.filter(p => !caseId || p.caseId === caseId || cases.find(c => c.id === caseId)?.processIds?.includes(p.id)).map(p => (
                      <option key={p.id} value={p.id}>{p.number}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Pauta / Observações</label>
                <textarea
                  placeholder="Notas adicionais sobre o compromisso..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  rows={2}
                />
              </div>

              <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setIsNewModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-lg text-xs font-bold cursor-pointer transition-colors shadow-xs"
                >
                  {isSubmitting ? 'Salvando...' : 'Confirmar Agendamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmação de Exclusão de Evento */}
      <ConfirmModal
        isOpen={!!deletingEventId}
        title="Cancelar Compromisso da Agenda"
        message="Tem certeza de que deseja remover este compromisso do calendário?"
        details="O evento deixará de ser exibido na agenda diária e nos compromissos do processo ou cliente correspondente."
        confirmLabel="Sim, Cancelar Evento"
        onConfirm={async () => {
          if (deletingEventId) {
            const ok = await onDeleteEvent(deletingEventId);
            if (ok !== false) {
              setSelectedEvent(null);
            }
            setDeletingEventId(null);
          }
        }}
        onCancel={() => setDeletingEventId(null)}
      />
    </div>
  );
}
