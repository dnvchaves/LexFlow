import React, { useState } from 'react';
import { 
  Database, 
  AlertTriangle, 
  X, 
  Loader2, 
  CheckCircle, 
  ShieldCheck, 
  Server, 
  FileText 
} from 'lucide-react';
import { executeDemoSeed, SeedExecutionResult } from '../services/seedService';
import { User } from '../types';

interface SeedDemoModalProps {
  isOpen: boolean;
  currentUser: User | null;
  onClose: () => void;
  onSuccess: (result: SeedExecutionResult) => void;
}

export default function SeedDemoModal({
  isOpen,
  currentUser,
  onClose,
  onSuccess
}: SeedDemoModalProps) {
  const [confirmationInput, setConfirmationInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [progressStep, setProgressStep] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<SeedExecutionResult | null>(null);

  if (!isOpen) return null;

  const handleStartSeed = async () => {
    if (!currentUser) {
      setErrorMessage('Nenhum usuário administrador autenticado no sistema.');
      return;
    }

    if (confirmationInput.trim() !== 'DEMO') {
      setErrorMessage("É obrigatório digitar exatamente 'DEMO' para confirmar a operação.");
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setProgressStep('Iniciando checagens de segurança...');

    try {
      const seedResult = await executeDemoSeed({
        confirmationText: confirmationInput.trim(),
        currentUser,
        onProgress: (step) => setProgressStep(step)
      });

      setResult(seedResult);
      onSuccess(seedResult);
    } catch (err: any) {
      console.error('[LexFlow Seed Modal Error]', err);
      setErrorMessage(err.message || 'Ocorreu uma falha inesperada durante a carga de dados.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleClose = () => {
    if (isLoading) return; // Não fecha durante a execução
    setConfirmationInput('');
    setErrorMessage(null);
    setResult(null);
    setProgressStep('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-fade-in text-left">
      <div className="bg-white rounded-2xl max-w-lg w-full border border-slate-200 shadow-2xl p-6 space-y-5 relative max-h-[90vh] overflow-y-auto">
        {!isLoading && (
          <button
            onClick={handleClose}
            className="absolute top-4 right-4 p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer transition-colors"
          >
            <X size={18} />
          </button>
        )}

        {/* Cabeçalho */}
        <div className="flex items-start gap-3.5">
          <div className="p-3 bg-blue-50 text-blue-600 border border-blue-100 rounded-xl shrink-0">
            <Database size={24} />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Carga Controlada de Dados de Demonstração
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Ambiente de Demonstração (Homologação) • Cloud Firestore
            </p>
          </div>
        </div>

        {/* Estado 1: Formulário de Confirmação com Trava de Digitação */}
        {!result && !isLoading && (
          <div className="space-y-4">
            <div className="p-3.5 bg-amber-50/80 border border-amber-200/80 rounded-xl text-xs text-amber-900 space-y-2">
              <div className="flex items-center gap-2 font-bold text-amber-950">
                <AlertTriangle size={16} className="text-amber-600 shrink-0" />
                <span>Atenção: Injeção de Dados Fictícios</span>
              </div>
              <p className="leading-relaxed">
                Esta ação gravará o dataset completo de demonstração (clientes, casos, processos, tarefas, audiências, andamentos e financeiro) no Cloud Firestore do ambiente de testes.
              </p>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5 text-xs text-slate-600">
              <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-emerald-600" />
                Garantias de Preservação e Segurança:
              </div>
              <ul className="list-disc list-inside space-y-1 pl-1 text-[11px] text-slate-600">
                <li>O seu perfil de administrador autenticado permanece integralmente preservado.</li>
                <li>As configurações institucionais do escritório não serão alteradas.</li>
                <li>Tokens de portal gerados são exclusivos, isolados e criptograficamente protegidos.</li>
                <li>Logs históricos fictícios estão terminantemente excluídos.</li>
              </ul>
            </div>

            <div className="space-y-1.5 pt-1">
              <label className="block text-xs font-semibold text-slate-700">
                Para autorizar o envio, digite <span className="font-mono font-bold text-blue-700 bg-blue-50 px-1 py-0.5 rounded">DEMO</span> no campo abaixo:
              </label>
              <input
                type="text"
                value={confirmationInput}
                onChange={(e) => setConfirmationInput(e.target.value)}
                placeholder="Digite DEMO"
                autoFocus
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm font-mono tracking-wider focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-hidden uppercase transition-all"
              />
            </div>

            {errorMessage && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 leading-relaxed">
                {errorMessage}
              </div>
            )}

            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 border border-slate-200 text-slate-700 font-semibold text-xs rounded-xl hover:bg-slate-50 cursor-pointer transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleStartSeed}
                disabled={confirmationInput.trim() !== 'DEMO'}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs rounded-xl cursor-pointer transition-colors shadow-xs flex items-center gap-1.5"
              >
                <Server size={14} />
                Carregar Dados de Demonstração
              </button>
            </div>
          </div>
        )}

        {/* Estado 2: Executando Carga em Lotes */}
        {isLoading && (
          <div className="py-8 text-center space-y-4">
            <div className="inline-flex p-3 bg-blue-50 text-blue-600 rounded-2xl animate-pulse">
              <Loader2 size={32} className="animate-spin text-blue-600" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-slate-900">Gravando no Cloud Firestore...</h4>
              <p className="text-xs text-slate-500 mt-1">{progressStep || 'Processando lotes com segurança...'}</p>
            </div>
            <p className="text-[11px] text-slate-400 italic">
              Não feche esta janela. As operações estão sendo efetuadas com validação transacional em lotes.
            </p>
          </div>
        )}

        {/* Estado 3: Relatório Final de Conclusão */}
        {result && !isLoading && (
          <div className="space-y-4">
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-3">
              <CheckCircle size={22} className="text-emerald-600 shrink-0" />
              <div>
                <h4 className="text-xs font-bold text-emerald-950">
                  Carga Concluída com Sucesso!
                </h4>
                <p className="text-[11px] text-emerald-800 mt-0.5">
                  Os dados fictícios foram inseridos no Cloud Firestore do ambiente de demonstração.
                </p>
              </div>
            </div>

            {/* Métricas e Detalhes */}
            <div className="grid grid-cols-2 gap-3 text-left">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Inseridos</span>
                <span className="text-lg font-bold text-emerald-600">{result.insertedCount}</span>
                <span className="text-[10px] text-slate-500 block">novos documentos</span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Atualizados</span>
                <span className="text-lg font-bold text-blue-600">{result.updatedCount}</span>
                <span className="text-[10px] text-slate-500 block">documentos preservados</span>
              </div>
            </div>

            {/* Situação da Trilha de Auditoria */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                  <FileText size={14} className="text-slate-500" />
                  Registro de Auditoria:
                </span>
                {result.auditStatus === 'registrado' ? (
                  <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-800">
                    Registrado
                  </span>
                ) : (
                  <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-100 text-amber-800">
                    Auditoria Pendente
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                {result.auditStatus === 'registrado'
                  ? 'Evento oficial de carga registrado na coleção audit_logs com carimbo de data/hora real.'
                  : `A carga foi gravada, mas o registro de log ficou pendente: ${result.auditError || 'falha de escrita'}`}
              </p>
            </div>

            {/* Coleções Processadas */}
            <div className="space-y-1 text-left">
              <span className="text-[11px] font-semibold text-slate-700 block">
                Coleções Processadas ({result.collectionsProcessed.length}):
              </span>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-1.5 bg-slate-50 rounded-xl border border-slate-100 text-[10px] text-slate-600">
                {result.collectionsProcessed.map((col) => (
                  <span key={col} className="px-2 py-0.5 bg-white border border-slate-200 rounded-md font-mono">
                    {col}
                  </span>
                ))}
              </div>
            </div>

            {result.failures && result.failures.length > 0 && (
              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800">
                <span className="font-bold block">Observações:</span>
                {result.failures.join(', ')}
              </div>
            )}

            <div className="flex justify-end pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={handleClose}
                className="w-full sm:w-auto px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl cursor-pointer transition-colors shadow-xs"
              >
                Concluir e Atualizar Painel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
