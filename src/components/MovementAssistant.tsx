import React from 'react';
import { AlertTriangle, CalendarClock, Info, Zap } from 'lucide-react';
import { ProcessMovement } from '../types';
import { formatDateBR, parseISODate, weekdayPT } from '../services/brazilianCalendar';
import {
  DEADLINE_DISCLAIMER,
  MOVEMENT_TEMPLATES,
  MovementTemplate,
  checkDeadlineApplicability,
  findDeadlineRule,
  findTemplate,
  suggestDeadlineDate
} from '../services/movementTemplates';

export interface MovementAssistantState {
  templateId: string | null;
  deadlineId: string | null;
  createEvent: boolean;
}

export const INITIAL_MOVEMENT_ASSISTANT_STATE: MovementAssistantState = {
  templateId: null,
  deadlineId: null,
  createEvent: true
};

interface MovementAssistantProps {
  state: MovementAssistantState;
  onChange: (next: MovementAssistantState) => void;
  /** Chamado ao escolher um modelo; o formulário pai preenche seus próprios campos. */
  onApplyTemplate: (template: MovementTemplate) => void;
  /** Número do processo de destino (define se os prazos do CPC se aplicam). */
  processNumber?: string;
  /** Nome do tribunal cadastrado no processo (segunda checagem do regime de prazos). */
  processCourt?: string;
  /** Data do andamento (YYYY-MM-DD): base de contagem do prazo. */
  movementDate: string;
  /** Andamento já existente com mesma data/título no mesmo processo, se houver. */
  duplicateOf?: ProcessMovement;
  /** Só a tela que sabe criar eventos de agenda oferece a opção de criar o prazo. */
  canCreateEvent?: boolean;
}

/**
 * Resolve a sugestão de prazo vigente para o estado atual (ou null se não houver uma utilizável).
 * Exportada para o formulário pai usar exatamente a mesma conta que o usuário viu na tela.
 */
export function resolveActiveDeadline(
  state: MovementAssistantState,
  movementDate: string,
  processNumber?: string,
  processCourt?: string
) {
  const template = findTemplate(state.templateId);
  const rule = findDeadlineRule(template, state.deadlineId);
  if (!template || !rule) return null;
  if (!checkDeadlineApplicability(processNumber, processCourt).applicable) return null;
  if (!parseISODate(movementDate)) return null;
  const dueISO = suggestDeadlineDate(movementDate, rule);
  return dueISO ? { template, rule, dueISO } : null;
}

export default function MovementAssistant({
  state,
  onChange,
  onApplyTemplate,
  processNumber,
  processCourt,
  movementDate,
  duplicateOf,
  canCreateEvent = false
}: MovementAssistantProps) {
  const template = findTemplate(state.templateId);
  const applicability = checkDeadlineApplicability(processNumber, processCourt);
  const hasValidDate = Boolean(parseISODate(movementDate));
  const active = resolveActiveDeadline(state, movementDate, processNumber, processCourt);

  const handleChipClick = (t: MovementTemplate) => {
    if (state.templateId === t.id) {
      // Segundo clique desfaz a seleção sem apagar o que já foi preenchido
      onChange({ ...INITIAL_MOVEMENT_ASSISTANT_STATE });
      return;
    }
    onApplyTemplate(t);
    onChange({ templateId: t.id, deadlineId: t.deadlines[0]?.id ?? null, createEvent: true });
  };

  return (
    <div className="space-y-2.5" data-testid="movement-assistant">
      <div>
        <div className="flex items-center gap-1.5 mb-1.5">
          <Zap size={12} className="text-amber-500" />
          <span className="font-bold text-slate-700">Modelos rápidos</span>
          <span className="text-[10px] text-slate-400">(opcional, tudo continua editável)</span>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Modelos de andamento">
          {MOVEMENT_TEMPLATES.map(t => {
            const selected = state.templateId === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={selected}
                onClick={() => handleChipClick(t)}
                className={
                  'px-2 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ' +
                  (selected
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-700 border-slate-300 hover:border-blue-400 hover:text-blue-700')
                }
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {template && template.deadlines.length > 0 && !applicability.applicable && (
        <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 flex gap-2" role="note">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span className="text-[11px] leading-relaxed">{applicability.reason}</span>
        </div>
      )}

      {template && template.deadlines.length > 0 && applicability.applicable && (
        <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-lg space-y-2" role="group" aria-label="Prazo sugerido">
          <div className="flex items-center gap-1.5 text-blue-900 font-bold">
            <CalendarClock size={13} />
            Prazo sugerido
          </div>

          <div className="space-y-1">
            {template.deadlines.map(rule => {
              const due = hasValidDate ? suggestDeadlineDate(movementDate, rule) : null;
              return (
                <label key={rule.id} className="flex items-start gap-2 cursor-pointer text-slate-800">
                  <input
                    type="radio"
                    name="movement-deadline-rule"
                    checked={state.deadlineId === rule.id}
                    onChange={() => onChange({ ...state, deadlineId: rule.id })}
                    className="mt-0.5 cursor-pointer"
                  />
                  <span className="leading-snug">
                    <strong>{rule.label}</strong> · {rule.days} dias úteis
                    <span className="text-slate-500"> ({rule.basis})</span>
                    {due && (
                      <span className="block text-blue-800 font-semibold">
                        Vence em {formatDateBR(due)} ({weekdayPT(due)})
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
            <label className="flex items-center gap-2 cursor-pointer text-slate-600">
              <input
                type="radio"
                name="movement-deadline-rule"
                checked={state.deadlineId === null}
                onChange={() => onChange({ ...state, deadlineId: null })}
                className="cursor-pointer"
              />
              Não registrar prazo
            </label>
          </div>

          {!hasValidDate && (
            <p className="text-[11px] text-amber-800">Informe a data do andamento para calcular o vencimento.</p>
          )}

          {canCreateEvent && active && (
            <label className="flex items-center gap-2 cursor-pointer text-slate-800 font-semibold pt-1 border-t border-blue-200">
              <input
                type="checkbox"
                checked={state.createEvent}
                onChange={e => onChange({ ...state, createEvent: e.target.checked })}
                className="w-4 h-4 rounded cursor-pointer"
              />
              Criar este prazo na agenda ao registrar o andamento
            </label>
          )}

          <p className="flex gap-1.5 text-[10px] text-slate-500 leading-relaxed">
            <Info size={11} className="shrink-0 mt-0.5" />
            <span>{DEADLINE_DISCLAIMER}</span>
          </p>
        </div>
      )}

      {duplicateOf && (
        <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-amber-900 flex gap-2" role="alert">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span className="text-[11px] leading-relaxed">
            <strong>Possível duplicidade:</strong> já existe um andamento com este título em {formatDateBR(duplicateOf.date)} neste
            processo. Você pode registrar mesmo assim, se for outro ato.
          </span>
        </div>
      )}
    </div>
  );
}
