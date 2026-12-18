import React, { useState, useRef } from 'react';
import { OfficeSettings, User } from '../types';
import { 
  Building, ShieldCheck, Clock, Download, Upload, RefreshCw, 
  Save, AlertTriangle, CheckCircle, FileText, ShieldAlert,
  RotateCcw, Check, X
} from 'lucide-react';
import { 
  validateImportBackup, 
  validateBackupFileSize,
  MAX_BACKUP_SIZE_BYTES,
  BackupValidationResult, 
  DatabaseSnapshot,
  getSafetyBackupMeta,
  CURRENT_SCHEMA_VERSION
} from '../services/dataBackupService';

interface ConfiguracoesProps {
  settings: OfficeSettings;
  currentUser: User;
  onSaveSettings: (settings: OfficeSettings) => Promise<boolean | void> | void;
  onResetDatabase: () => void;
  onExportFullBackup: () => Promise<boolean | void> | void;
  onApplyImport: (snapshot: DatabaseSnapshot) => Promise<boolean | void> | void;
  onRestoreSafetyBackup: () => Promise<boolean | void> | void;
  onShowToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export default function Configuracoes({
  settings,
  currentUser,
  onSaveSettings,
  onResetDatabase,
  onExportFullBackup,
  onApplyImport,
  onRestoreSafetyBackup,
  onShowToast
}: ConfiguracoesProps) {
  const [formData, setFormData] = useState<OfficeSettings>(settings);
  const [successMsg, setSuccessMsg] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  // Estados de Importação e Validação
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [validationModalOpen, setValidationModalOpen] = useState(false);
  const [validationResult, setValidationResult] = useState<BackupValidationResult | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [safetyMeta, setSafetyMeta] = useState(() => getSafetyBackupMeta());
  const [isProcessingBackup, setIsProcessingBackup] = useState(false);
  const [importApplyError, setImportApplyError] = useState<string | null>(null);

  // Estado da Chave Secreta Administrativa Local (para conexão com backend)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg(false);
    setIsSavingSettings(true);
    try {
      const ok = await onSaveSettings(formData);
      if (ok === false) {
        setErrorMsg('Não foi possível salvar as configurações no Cloud Firestore. Nenhuma alteração remota foi confirmada.');
        return;
      }
      setSuccessMsg(true);
      setTimeout(() => setSuccessMsg(false), 3000);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao gravar configurações no banco de dados.');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // 1. Validação do tamanho físico do arquivo ANTES de carregar na memória
    const sizeValidation = validateBackupFileSize(file.size);
    if (!sizeValidation.isValid) {
      onShowToast(sizeValidation.error || 'Arquivo selecionado excede o limite máximo permitido de 15 MB.', 'error');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setImportFileName(file.name);
    const reader = new FileReader();

    reader.onload = (event) => {
      try {
        const content = event.target?.result as string;
        const result = validateImportBackup(content);
        setImportApplyError(null);
        setValidationResult(result);
        setValidationModalOpen(true);
      } catch (err: any) {
        onShowToast(`Erro ao ler arquivo: ${err.message}`, 'error');
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };

    reader.onerror = () => {
      onShowToast('Falha na leitura física do arquivo selecionado.', 'error');
      if (fileInputRef.current) fileInputRef.current.value = '';
    };

    reader.readAsText(file);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div>
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">Configurações do Escritório</h2>
        <p className="text-xs text-slate-500 mt-1">
          Gerencie dados institucionais, parâmetros de segurança, exportação/importação com validação de integridade e credenciais de servidor.
        </p>
      </div>

      {successMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs flex items-center gap-2 animate-in fade-in">
          <CheckCircle size={16} className="text-emerald-600 shrink-0" />
          <span className="font-semibold">Configurações institucionais atualizadas com sucesso!</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-xl text-xs flex items-center gap-2 animate-in fade-in">
          <AlertTriangle size={16} className="text-red-600 shrink-0" />
          <span className="font-semibold">{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Bloco 1: Dados Institucionais */}
        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Building size={16} className="text-slate-600" />
            <h3 className="text-sm font-bold text-slate-900">Identificação & Registro OAB</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="font-bold text-slate-500 block mb-1">Razão Social / Nome da Sociedade *</label>
              <input 
                type="text" 
                required
                value={formData.officeName}
                onChange={(e) => setFormData({ ...formData, officeName: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium disabled:opacity-60"
              />
            </div>

            <div>
              <label className="font-bold text-slate-500 block mb-1">Nome Fantasia</label>
              <input 
                type="text" 
                value={formData.tradeName || ''}
                onChange={(e) => setFormData({ ...formData, tradeName: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium disabled:opacity-60"
              />
            </div>

            <div>
              <label className="font-bold text-slate-500 block mb-1">CNPJ da Sociedade *</label>
              <input 
                type="text" 
                required
                value={formData.cnpj}
                onChange={(e) => setFormData({ ...formData, cnpj: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium disabled:opacity-60"
              />
            </div>

            <div>
              <label className="font-bold text-slate-500 block mb-1">Registro na OAB (Sociedade de Advogados) *</label>
              <input 
                type="text" 
                required
                value={formData.oabRegistration}
                onChange={(e) => setFormData({ ...formData, oabRegistration: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium disabled:opacity-60"
              />
            </div>

            <div>
              <label className="font-bold text-slate-500 block mb-1">E-mail Institucional *</label>
              <input 
                type="email" 
                required
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium disabled:opacity-60"
              />
            </div>

            <div>
              <label className="font-bold text-slate-500 block mb-1">Telefone Fixo / WhatsApp</label>
              <input 
                type="text" 
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium disabled:opacity-60"
              />
            </div>
          </div>
        </div>

        {/* Bloco 2: Segurança & Parâmetros do Portal */}
        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Clock size={16} className="text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">Segurança & Validade dos Links do Portal</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="font-bold text-slate-500 block mb-1">Validade Padrão dos Links (Dias) *</label>
              <input 
                type="number" 
                min="1"
                max="365"
                required
                value={formData.portalLinkExpirationDays}
                onChange={(e) => setFormData({ ...formData, portalLinkExpirationDays: Number(e.target.value) })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium disabled:opacity-60"
              />
              <span className="text-[10px] text-slate-400 mt-1 block">
                Após este período, o link expira automaticamente e requer renovação por segurança.
              </span>
            </div>

            <div>
              <label className="font-bold text-slate-500 block mb-1">Termo de Privacidade / Política LGPD (URL)</label>
              <input 
                type="url" 
                value={formData.lgpdPrivacyPolicyUrl}
                onChange={(e) => setFormData({ ...formData, lgpdPrivacyPolicyUrl: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium disabled:opacity-60"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="font-bold text-slate-500 block mb-1">Mensagem de Boas-Vindas no Portal</label>
              <textarea 
                rows={2}
                value={formData.portalWelcomeMessage}
                onChange={(e) => setFormData({ ...formData, portalWelcomeMessage: e.target.value })}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium disabled:opacity-60"
              />
            </div>
          </div>
        </div>

        {/* Botão de Gravação de Configurações */}
        {(
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSavingSettings}
              className="bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-bold text-xs px-5 py-2.5 rounded-lg flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
            >
              <Save size={14} />
              {isSavingSettings ? 'Salvando...' : 'Salvar Configurações Institucionais'}
            </button>
          </div>
        )}
      </form>

      {/* Bloco 3: Gestão de Dados, Exportação e Importação com Integridade */}
      {(
        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <ShieldCheck size={16} className="text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900">Manutenção de Dados, Exportação & Importação Segura</h3>
            </div>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
              Schema v{CURRENT_SCHEMA_VERSION} • Checksum SHA-256
            </span>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            O utilitário abaixo exporta e importa a base completa de dados com validação de schema, hash criptográfico de integridade 
            e checagem estrita de integridade referencial (impedindo casos órfãos ou processos desconectados). 
            Toda importação gera automaticamente um backup de segurança prévio no navegador (tentativa de reversão por gravações compensatórias em caso de falha de escrita). Limite de 15 MB por arquivo.
          </p>

          {/* Backup de Segurança Anterior Detectado */}
          {safetyMeta && (
            <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                <RotateCcw size={16} className="text-blue-600 shrink-0" />
                <div>
                  <span className="font-bold text-blue-900">Backup Automático de Segurança Pré-Importação Disponível</span>
                  <p className="text-[11px] text-blue-700 mt-0.5">
                    Criado em: {new Date(safetyMeta.timestamp).toLocaleString('pt-BR')} • {safetyMeta.recordCounts.clientes} clientes, {safetyMeta.recordCounts.casos} casos, {safetyMeta.recordCounts.processos} processos.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isProcessingBackup}
                onClick={async () => {
                  if (isProcessingBackup) return;
                  if (confirm('Deseja reverter imediatamente para o backup automático gravado antes da última importação?')) {
                    setIsProcessingBackup(true);
                    try {
                      await onRestoreSafetyBackup();
                      setSafetyMeta(getSafetyBackupMeta());
                    } finally {
                      setIsProcessingBackup(false);
                    }
                  }
                }}
                className="bg-white hover:bg-blue-100 disabled:opacity-50 text-blue-700 border border-blue-300 font-bold text-xs px-3 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
              >
                <RotateCcw size={13} />
                Restaurar Backup Pré-Importação
              </button>
            </div>
          )}

          {/* Botões de Ação */}
          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              disabled={isProcessingBackup}
              onClick={async () => {
                if (isProcessingBackup) return;
                setIsProcessingBackup(true);
                try {
                  await onExportFullBackup();
                } finally {
                  setIsProcessingBackup(false);
                }
              }}
              className="bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold text-xs px-4 py-2.5 rounded-lg flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-xs"
            >
              <Download size={14} />
              Exportar Backup Completo (JSON com Checksum)
            </button>

            {/* Input de Arquivo Oculto */}
            <input
              type="file"
              ref={fileInputRef}
              accept=".json"
              onChange={handleFileSelected}
              className="hidden"
            />

            <button
              type="button"
              disabled={isProcessingBackup}
              onClick={() => fileInputRef.current?.click()}
              className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs px-4 py-2.5 rounded-lg flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-xs"
            >
              <Upload size={14} />
              Importar & Validar Backup (JSON)
            </button>

            <button
              type="button"
              disabled={isProcessingBackup}
              onClick={onResetDatabase}
              className="bg-red-50 hover:bg-red-100 disabled:opacity-50 text-red-700 border border-red-200 font-bold text-xs px-4 py-2.5 rounded-lg flex items-center justify-center gap-2 cursor-pointer transition-colors ml-auto"
            >
              <RefreshCw size={14} />
              Restaurar Dados Originais de Fábrica (Demo)
            </button>
          </div>
        </div>
      )}

      {/* MODAL DE VALIDAÇÃO DE IMPORTAÇÃO */}
      {validationModalOpen && validationResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                {validationResult.isValid ? (
                  <CheckCircle size={20} className="text-emerald-600" />
                ) : (
                  <ShieldAlert size={20} className="text-red-600" />
                )}
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {validationResult.isValid ? 'Backup Validado com Sucesso' : 'Falha na Validação do Backup'}
                  </h3>
                  <span className="text-[11px] text-slate-500 font-mono">{importFileName}</span>
                </div>
              </div>
              <button 
                type="button"
                disabled={isProcessingBackup}
                onClick={() => !isProcessingBackup && setValidationModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <X size={18} />
              </button>
            </div>

            {/* Metadados e Checksum */}
            {validationResult.metadata && (
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs space-y-2">
                <div className="grid grid-cols-2 gap-2 text-slate-600">
                  <div><span className="font-bold text-slate-700">Sistema:</span> {validationResult.metadata.system}</div>
                  <div><span className="font-bold text-slate-700">Versão:</span> v{validationResult.metadata.schemaVersion}</div>
                  <div><span className="font-bold text-slate-700">Data de Exportação:</span> {new Date(validationResult.metadata.exportedAt).toLocaleString('pt-BR')}</div>
                  <div><span className="font-bold text-slate-700">Autor:</span> {validationResult.metadata.exportedBy}</div>
                </div>

                <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                  <span className="font-bold text-slate-700">Checksum de Integridade (SHA-256):</span>
                  {validationResult.checksumVerified ? (
                    <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded font-mono text-[10px] font-bold flex items-center gap-1">
                      <Check size={12} /> Autêntico & Íntegro
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 bg-amber-100 text-amber-800 rounded font-mono text-[10px] font-bold">
                      Não verificado ou ausente
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Quadro de Contagem de Entidades */}
            <div className="space-y-1.5">
              <span className="text-xs font-bold text-slate-700 block">Registros Identificados:</span>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 text-[11px]">
                {Object.entries(validationResult.entityCounts).map(([entity, count]) => (
                  <div key={entity} className="p-2 bg-slate-50 rounded-lg border border-slate-100">
                    <span className="text-slate-400 capitalize block">{entity}:</span>
                    <span className="font-bold text-slate-800 text-xs">{count}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Erros Encontrados (se houver) */}
            {validationResult.errors.length > 0 && (
              <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs space-y-2">
                <div className="flex items-center gap-1.5 font-bold text-red-900">
                  <AlertTriangle size={15} className="text-red-600" />
                  <span>Erros impeditivos de segurança e integridade referencial ({validationResult.errors.length}):</span>
                </div>
                <ul className="list-disc list-inside space-y-1 text-red-700 font-medium max-h-36 overflow-y-auto">
                  {validationResult.errors.map((err, idx) => (
                    <li key={idx} className="leading-tight">{err}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Avisos não impeditivos */}
            {validationResult.warnings.length > 0 && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs space-y-1">
                <span className="font-bold text-amber-900">Observações:</span>
                <ul className="list-disc list-inside text-amber-800">
                  {validationResult.warnings.map((warn, idx) => (
                    <li key={idx}>{warn}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Mensagem de Segurança */}
            {validationResult.isValid && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-start gap-2">
                <ShieldCheck size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                <p>
                  Todas as verificações de schema e integridade referencial foram aprovadas. Ao confirmar, um 
                  <strong> backup automático de segurança</strong> do estado atual será criado antes da substituição.
                </p>
              </div>
            )}

            {/* Erro ao tentar aplicar restauração (ex.: modo Firestore bloqueado) */}
            {importApplyError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800 flex items-start gap-2">
                <AlertTriangle size={16} className="text-red-600 shrink-0 mt-0.5" />
                <p className="font-semibold leading-snug">{importApplyError}</p>
              </div>
            )}

            {/* Ações do Modal */}
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isProcessingBackup}
                onClick={() => !isProcessingBackup && setValidationModalOpen(false)}
                className="px-4 py-2 border border-slate-300 text-slate-700 hover:bg-slate-50 font-bold text-xs rounded-xl cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Fechar
              </button>

              {validationResult.isValid && validationResult.snapshot && (
                <button
                  type="button"
                  disabled={isProcessingBackup}
                  onClick={async () => {
                    if (isProcessingBackup) return;
                    setImportApplyError(null);
                    setIsProcessingBackup(true);
                    try {
                      const applied = await onApplyImport(validationResult.snapshot!);
                      if (applied) {
                        setValidationModalOpen(false);
                      } else {
                        setImportApplyError(
                          'Não foi possível aplicar a restauração. Nenhum dado remoto ou local foi sobrescrito — os dados validados permanecem disponíveis.'
                        );
                      }
                    } catch (err: any) {
                      setImportApplyError(err?.message || 'Erro inesperado ao aplicar a restauração.');
                    } finally {
                      setIsProcessingBackup(false);
                    }
                  }}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Check size={14} />
                  {isProcessingBackup ? 'Processando...' : 'Confirmar e Restaurar Base'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
