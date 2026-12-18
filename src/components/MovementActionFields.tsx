import React from 'react';
import { ClipboardCheck } from 'lucide-react';
import { MovementActionForm } from '../services/movementActions';
import { MovementActionStatus } from '../types';

interface Props {
  value: MovementActionForm;
  onChange: (next: MovementActionForm) => void;
  /** Data sugerida pelo assistente (calculada), exibida como atalho — a conferência é sempre do advogado. */
  suggestedDueDate?: string | null;
  /** Em edição, a tarefa não é gerada de novo: oculta a opção. */
  allowCreateTask?: boolean;
  /** Em edição de andamento existente, permite alterar a situação da providência. */
  showStatus?: boolean;
}

const STATUS_OPTIONS: MovementActionStatus[] = ['Pendente', 'Cumprida', 'Dispensada'];

export default function MovementActionFields({
  value,
  onChange,
  suggestedDueDate,
  allowCreateTask = true,
  showStatus = false
}: Props) {
  const hasAction = value.actionRequired.trim().length > 0;
  const set = (patch: Partial<MovementActionForm>) => onChange({ ...value, ...patch });

  return (
    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5" data-testid="movement-action-fields">
      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600">
        <ClipboardCheck size={13} /> Providência necessária <span className="font-normal text-slate-400">(opcional)</span>
      </div>

      <input
        type="text"
        value={value.actionRequired}
        onChange={e => set({ actionRequired: e.target.value })}
        placeholder="Ex.: Manifestar-se sobre o laudo pericial"
        maxLength={200}
        className="w-full p-2 bg-white border border-slate-200 rounded-lg text-sm"
        aria-label="Providência necessária"
      />

      {hasAction && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-bold text-slate-500 block mb-1">Data-limite</label>
              <input
                type="date"
                value={value.actionDueDate}
                onChange={e => set({ actionDueDate: e.target.value })}
                className="w-full p-2 bg-white border border-slate-200 rounded-lg text-sm"
                aria-label="Data-limite da providência"
              />
              {suggestedDueDate && suggestedDueDate !== value.actionDueDate && (
                <button
                  type="button"
                  onClick={() => set({ actionDueDate: suggestedDueDate })}
                  className="mt-1 text-[11px] text-blue-700 underline cursor-pointer"
                >
                  Usar data sugerida pelo assistente ({suggestedDueDate.split('-').reverse().join('/')})
                </button>
              )}
            </div>

            {showStatus && (
              <div>
                <label className="text-[11px] font-bold text-slate-500 block mb-1">Situação</label>
                <select
                  value={value.actionStatus}
                  onChange={e => set({ actionStatus: e.target.value as MovementActionStatus })}
                  className="w-full p-2 bg-white border border-slate-200 rounded-lg text-sm cursor-pointer"
                  aria-label="Situação da providência"
                >
                  {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            )}
          </div>

          {allowCreateTask && (
            <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={value.createTask}
                onChange={e => set({ createTask: e.target.checked })}
                className="w-4 h-4 rounded cursor-pointer"
              />
              Gerar tarefa com esta data-limite
            </label>
          )}
          <p className="text-[10px] text-slate-500 leading-relaxed">
            A data-limite é a que você conferir — o sistema não presume a contagem do prazo. Esta providência é de uso interno e não aparece no portal do cliente.
          </p>
        </>
      )}
    </div>
  );
}
