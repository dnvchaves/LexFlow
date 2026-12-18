import React from 'react';
import { Plus, Clock, CheckSquare, Scale } from 'lucide-react';
import { EventType } from '../types';
import { AgendaEntry, compareAgendaEntries, formatEntryTime, toLocalISO, weekDays } from '../services/agendaItems';

interface BadgeStyle {
  pill: string;
  dot: string;
  text: string;
}

interface AgendaPeriodViewProps {
  mode: 'semana' | 'dia';
  anchor: Date;
  entries: AgendaEntry[];
  todayISO: string;
  getStyle: (type: EventType) => BadgeStyle;
  onSelect: (entry: AgendaEntry) => void;
  onCreateAt: (dateISO: string) => void;
}

const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function originLabel(entry: AgendaEntry) {
  if (entry.origin === 'tarefa') return { text: 'Tarefa', icon: <CheckSquare size={10} /> };
  if (entry.origin === 'providencia') return { text: 'Providência', icon: <Scale size={10} /> };
  return null;
}

function EntryRow({ entry, getStyle, onSelect, large }: {
  entry: AgendaEntry;
  getStyle: AgendaPeriodViewProps['getStyle'];
  onSelect: AgendaPeriodViewProps['onSelect'];
  large?: boolean;
}) {
  const style = getStyle(entry.type);
  const origin = originLabel(entry);
  return (
    <button
      type="button"
      onClick={() => onSelect(entry)}
      title={`${formatEntryTime(entry)} — ${entry.title}`}
      className={`w-full text-left rounded-lg border p-2 transition-all cursor-pointer ${style.pill} ${large ? 'text-xs' : 'text-[11px]'}`}
    >
      <span className="flex items-center gap-1.5 font-bold text-[10px]">
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.dot}`} />
        <Clock size={10} className="shrink-0" />
        {formatEntryTime(entry)}
        {origin && (
          <span className="ml-auto inline-flex items-center gap-0.5 uppercase text-[8px] tracking-wide opacity-80">
            {origin.icon}
            {origin.text}
          </span>
        )}
      </span>
      <span className={`block font-semibold mt-0.5 ${large ? '' : 'truncate'}`}>{entry.title}</span>
      {large && entry.location && <span className="block text-[11px] opacity-80 mt-0.5">{entry.location}</span>}
    </button>
  );
}

export default function AgendaPeriodView({ mode, anchor, entries, todayISO, getStyle, onSelect, onCreateAt }: AgendaPeriodViewProps) {
  const days = mode === 'semana' ? weekDays(anchor) : [anchor];

  const forDay = (iso: string) => entries.filter((e) => e.date === iso).sort(compareAgendaEntries);

  if (mode === 'dia') {
    const iso = toLocalISO(anchor);
    const dayEntries = forDay(iso);
    return (
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-3" data-testid="agenda-dia">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-slate-900 text-sm first-letter:uppercase">
            {anchor.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}
            {iso === todayISO && <span className="ml-2 text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5 normal-case">Hoje</span>}
          </h3>
          <button
            type="button"
            onClick={() => onCreateAt(iso)}
            className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
          >
            <Plus size={13} /> Adicionar neste dia
          </button>
        </div>
        {dayEntries.length === 0 ? (
          <p className="text-xs text-slate-400 py-8 text-center">Nenhum compromisso, prazo ou tarefa neste dia.</p>
        ) : (
          <div className="space-y-2">
            {dayEntries.map((e) => (
              <EntryRow key={e.id} entry={e} getStyle={getStyle} onSelect={onSelect} large />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2" data-testid="agenda-semana">
      {days.map((d) => {
        const iso = toLocalISO(d);
        const isToday = iso === todayISO;
        const dayEntries = forDay(iso);
        return (
          <div
            key={iso}
            className={`rounded-xl border p-2 min-h-[160px] flex flex-col gap-1.5 ${
              isToday ? 'bg-blue-50/40 border-blue-300 ring-2 ring-blue-500/20' : 'bg-white border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-700">
                {WEEKDAY_SHORT[d.getDay()]}{' '}
                <span className={isToday ? 'inline-flex w-5 h-5 items-center justify-center rounded-full bg-blue-600 text-white' : ''}>
                  {d.getDate()}
                </span>
              </span>
              <button
                type="button"
                onClick={() => onCreateAt(iso)}
                title="Adicionar neste dia"
                className="text-slate-400 hover:text-blue-600 p-0.5 rounded hover:bg-slate-100 cursor-pointer"
              >
                <Plus size={13} />
              </button>
            </div>
            {dayEntries.length === 0 ? (
              <p className="text-[10px] text-slate-300 mt-1">Sem itens</p>
            ) : (
              dayEntries.map((e) => <EntryRow key={e.id} entry={e} getStyle={getStyle} onSelect={onSelect} />)
            )}
          </div>
        );
      })}
    </div>
  );
}
