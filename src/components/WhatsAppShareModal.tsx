import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  MessageCircle, Copy, Check, AlertCircle, Phone, 
  User, FileText, Calendar, X, ExternalLink, ShieldCheck, 
  RotateCcw, Save, Smartphone, Smile, Type
} from 'lucide-react';
import { ProcessMovement, Client, Process, CaseFolder } from '../types';
import { 
  normalizeAndValidatePhone, 
  buildDefaultWhatsAppMessage, 
  generateWhatsAppWebLink,
  generateWhatsAppApiLink,
  removeEmojisFromMessage,
  sanitizeUnicodeMessage,
  executeWhatsAppConfirmedOpen
} from '../services/whatsappService';

interface WhatsAppShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  movement: ProcessMovement | null;
  client: Client | null;
  process?: Process | null;
  caseFolder?: CaseFolder | null;
  lawyerName?: string;
  officeName?: string;
  onUpdateClient?: (updatedClient: Client) => Promise<boolean | void> | void;
  onRecordSent?: (movementId: string, phoneUsed: string) => Promise<boolean | void> | void;
}

export const WhatsAppShareModal: React.FC<WhatsAppShareModalProps> = ({
  isOpen,
  onClose,
  movement,
  client,
  process,
  caseFolder,
  lawyerName,
  officeName = 'LexFlow Advocacia',
  onUpdateClient,
  onRecordSent
}) => {
  // Telefone atual inicial (prioriza whatsapp, fallback phone)
  const initialPhone = client?.whatsapp || client?.phone || '';
  const [phoneInput, setPhoneInput] = useState(initialPhone);
  const [savePhoneToClient, setSavePhoneToClient] = useState(false);
  const [complementaryNote, setComplementaryNote] = useState('');
  const [copied, setCopied] = useState(false);
  const [hasOpenedWhatsApp, setHasOpenedWhatsApp] = useState(false);
  const [isPersistingOpen, setIsPersistingOpen] = useState(false);
  const [persistError, setPersistError] = useState<string | null>(null);
  const [popupBlockedUrl, setPopupBlockedUrl] = useState<string | null>(null);
  const [popupBlockedChannel, setPopupBlockedChannel] = useState<'app' | 'web' | null>(null);
  const [includeEmojis, setIncludeEmojis] = useState(true);
  const persistInFlightRef = useRef(false);

  // Inicializa a mensagem com base no modelo profissional Unicode
  const [messageText, setMessageText] = useState('');

  // Ao abrir o modal ou mudar o andamento/cliente, reinicia os estados
  useEffect(() => {
    if (isOpen && movement) {
      const p = client?.whatsapp || client?.phone || '';
      setPhoneInput(p);
      setSavePhoneToClient(false);
      setComplementaryNote('');
      setCopied(false);
      setHasOpenedWhatsApp(false);
      setPersistError(null);
      setPopupBlockedUrl(null);
      setPopupBlockedChannel(null);
      setIncludeEmojis(true);

      const generated = buildDefaultWhatsAppMessage({
        clientName: client?.name || 'Cliente',
        caseTitle: caseFolder?.title,
        caseCode: caseFolder?.code,
        processNumber: process?.number,
        movementType: movement.type,
        movementDate: movement.date,
        movementDescription: movement.description,
        lawyerName: lawyerName || movement.registeredByName,
        officeName,
        includeEmojis: true
      });
      setMessageText(generated);
    }
  }, [isOpen, movement, client, process, caseFolder, lawyerName, officeName]);

  // Validação do telefone em tempo real
  const phoneValidation = useMemo(() => {
    return normalizeAndValidatePhone(phoneInput);
  }, [phoneInput]);

  // Alternar opção de incluir/remover emojis
  const handleToggleEmojis = () => {
    if (!movement) return;
    const nextState = !includeEmojis;
    setIncludeEmojis(nextState);

    if (!nextState) {
      // Usuário solicitou explicitamente mensagem sem emojis
      setMessageText(prev => removeEmojisFromMessage(prev));
    } else {
      // Reconstrói a mensagem com emojis
      const updated = buildDefaultWhatsAppMessage({
        clientName: client?.name || 'Cliente',
        caseTitle: caseFolder?.title,
        caseCode: caseFolder?.code,
        processNumber: process?.number,
        movementType: movement.type,
        movementDate: movement.date,
        movementDescription: movement.description,
        complementaryNote,
        lawyerName: lawyerName || movement.registeredByName,
        officeName,
        includeEmojis: true
      });
      setMessageText(updated);
    }
  };

  // Atualiza a mensagem quando o usuário adiciona observação complementar
  const handleApplyComplementaryNote = (note: string) => {
    if (!movement) return;
    setComplementaryNote(note);
    const updated = buildDefaultWhatsAppMessage({
      clientName: client?.name || 'Cliente',
      caseTitle: caseFolder?.title,
      caseCode: caseFolder?.code,
      processNumber: process?.number,
      movementType: movement.type,
      movementDate: movement.date,
      movementDescription: movement.description,
      complementaryNote: note,
      lawyerName: lawyerName || movement.registeredByName,
      officeName,
      includeEmojis
    });
    setMessageText(updated);
  };

  // Restaurar mensagem original
  const handleResetMessage = () => {
    if (!movement) return;
    setIncludeEmojis(true);
    const original = buildDefaultWhatsAppMessage({
      clientName: client?.name || 'Cliente',
      caseTitle: caseFolder?.title,
      caseCode: caseFolder?.code,
      processNumber: process?.number,
      movementType: movement.type,
      movementDate: movement.date,
      movementDescription: movement.description,
      complementaryNote: '',
      lawyerName: lawyerName || movement.registeredByName,
      officeName,
      includeEmojis: true
    });
    setMessageText(original);
    setComplementaryNote('');
  };

  // Links gerados com sanitização Unicode direta (evitando o redirect com perdas do wa.me)
  const whatsappWebUrl = useMemo(() => {
    if (!phoneValidation.isValid) return '';
    return generateWhatsAppWebLink(phoneValidation.formattedInternational, messageText);
  }, [phoneValidation, messageText]);

  const whatsappAppUrl = useMemo(() => {
    if (!phoneValidation.isValid) return '';
    return generateWhatsAppApiLink(phoneValidation.formattedInternational, messageText);
  }, [phoneValidation, messageText]);

  // Copiar mensagem com todos os emojis e caracteres especiais para a área de transferência
  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(sanitizeUnicodeMessage(messageText));
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      setPersistError('Não foi possível acessar a área de transferência automaticamente. Selecione e copie o texto manualmente.');
    }
  };

  // Ação ao disparar a abertura do WhatsApp (aguarda confirmação antes de abrir janela externa)
  const handleProceedWhatsApp = async (
    e: React.MouseEvent<HTMLAnchorElement>,
    channel: 'app' | 'web',
    targetUrl: string
  ) => {
    e.preventDefault();
    if (!phoneValidation.isValid || isPersistingOpen || persistInFlightRef.current || !targetUrl) {
      return;
    }

    persistInFlightRef.current = true;
    setIsPersistingOpen(true);
    setPersistError(null);
    setPopupBlockedUrl(null);
    setPopupBlockedChannel(null);
    setHasOpenedWhatsApp(false);

    try {
      const result = await executeWhatsAppConfirmedOpen({
        targetUrl,
        shouldUpdateClient: Boolean(savePhoneToClient && client && onUpdateClient),
        persistClient:
          savePhoneToClient && client && onUpdateClient
            ? () =>
                onUpdateClient({
                  ...client,
                  whatsapp: phoneValidation.displayFormat || phoneInput,
                  phone: client.phone || phoneValidation.displayFormat || phoneInput
                })
            : undefined,
        persistMovementSent:
          onRecordSent && movement
            ? () => onRecordSent(movement.id, phoneValidation.displayFormat)
            : undefined,
        openExternalUrl: (url) => {
          if (typeof window === 'undefined' || typeof window.open !== 'function') {
            return null;
          }
          return window.open(url, '_blank', 'noopener,noreferrer');
        }
      });

      if (result.status === 'persistence_failed') {
        setPersistError(
          result.errorMessage || 'Não foi possível confirmar o registro no banco de dados. O WhatsApp não foi aberto.'
        );
        return;
      }

      if (result.status === 'popup_blocked') {
        setPopupBlockedUrl(targetUrl);
        setPopupBlockedChannel(channel);
        return;
      }

      setHasOpenedWhatsApp(true);
    } finally {
      persistInFlightRef.current = false;
      setIsPersistingOpen(false);
    }
  };

  const handleRequestClose = () => {
    if (isPersistingOpen || persistInFlightRef.current) return;
    onClose();
  };

  if (!isOpen || !movement) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <div 
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden animate-scaleUp"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho do Modal */}
        <div className="px-6 py-4.5 bg-gradient-to-r from-emerald-600 to-teal-700 text-white flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur-sm flex items-center justify-center text-white border border-white/20 shadow-inner">
              <MessageCircle size={22} className="text-emerald-200" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-white tracking-tight">
                  Enviar Atualização ao Cliente via WhatsApp
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/20 text-white uppercase tracking-wider">
                  Unicode UTF-8
                </span>
              </div>
              <p className="text-xs text-emerald-100 mt-0.5">
                Revise a mensagem pré-preenchida e abra a conversa no WhatsApp Web ou App com emojis preservados.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isPersistingOpen}
            onClick={handleRequestClose}
            className="p-1.5 text-white/80 hover:text-white hover:bg-white/15 rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            title="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        {/* Corpo do Modal com rolagem suave */}
        <div className="p-6 overflow-y-auto space-y-5 text-slate-700 text-xs">
          {/* Card com Dados do Cliente e Validação de Telefone */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-800 font-bold flex items-center justify-center text-xs">
                  {client ? client.name.charAt(0).toUpperCase() : <User size={14} />}
                </div>
                <div>
                  <div className="font-bold text-sm text-slate-800 flex items-center gap-2">
                    {client?.name || 'Cliente não identificado'}
                    <span className="text-[10px] font-normal text-slate-400">
                      ({client?.type === 'PJ' ? 'Pessoa Jurídica' : 'Pessoa Física'})
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    CPF/CNPJ: <span className="font-mono text-slate-700">{client?.document || 'Não informado'}</span>
                  </div>
                </div>
              </div>

              {/* Status do telefone */}
              <div className="text-right">
                {phoneValidation.isValid ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                    <Check size={12} className="text-emerald-600" />
                    Telefone Validado ({phoneValidation.formattedInternational})
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                    <AlertCircle size={12} className="text-amber-600" />
                    Telefone Incompleto ou Ausente
                  </span>
                )}
              </div>
            </div>

            {/* Campo para editar/corrigir número */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1 flex items-center gap-1.5">
                  <Phone size={13} className="text-emerald-600" />
                  Número de WhatsApp do Destinatário
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={phoneInput}
                    onChange={(e) => {
                      setPhoneInput(e.target.value);
                      if (client && e.target.value !== (client.whatsapp || client.phone)) {
                        setSavePhoneToClient(true);
                      }
                    }}
                    placeholder="(DDD) 99999-9999 ou +55 DDD..."
                    className={`w-full px-3 py-2 text-xs font-medium rounded-lg border focus:outline-none focus:ring-2 transition-all ${
                      phoneValidation.isValid 
                        ? 'border-emerald-300 bg-white focus:ring-emerald-500/20 focus:border-emerald-500 text-slate-800' 
                        : 'border-amber-300 bg-amber-50/40 focus:ring-amber-500/20 focus:border-amber-500 text-amber-900'
                    }`}
                  />
                </div>
                {phoneValidation.errorMessage && (
                  <p className="text-[10px] text-amber-600 mt-1 font-medium flex items-center gap-1">
                    <AlertCircle size={10} />
                    {phoneValidation.errorMessage}
                  </p>
                )}
              </div>

              <div className="flex flex-col justify-end">
                <label className="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200 cursor-pointer hover:bg-slate-50 transition-colors">
                  <input
                    type="checkbox"
                    checked={savePhoneToClient}
                    onChange={(e) => setSavePhoneToClient(e.target.checked)}
                    className="w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300"
                  />
                  <span className="text-[11px] font-medium text-slate-700 flex items-center gap-1">
                    <Save size={12} className="text-slate-500" />
                    Salvar este número no cadastro do cliente
                  </span>
                </label>
              </div>
            </div>
          </div>

          {/* Resumo do Andamento Vinculado */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-150 pb-2">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-700 uppercase tracking-wide">
                  {movement.type}
                </span>
                <span className="text-xs font-bold text-slate-800">
                  {movement.title}
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <span className="flex items-center gap-1">
                  <Calendar size={12} className="text-slate-400" />
                  {new Date(movement.date + 'T12:00:00').toLocaleDateString('pt-BR')}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-600 pt-1">
              {process && (
                <div>
                  <span className="text-slate-400 block font-medium">Processo Judicial</span>
                  <span className="font-semibold text-slate-800 font-mono">{process.number}</span>
                </div>
              )}
              {caseFolder && (
                <div>
                  <span className="text-slate-400 block font-medium">Pasta do Caso</span>
                  <span className="font-semibold text-slate-800">{caseFolder.code} - {caseFolder.title}</span>
                </div>
              )}
            </div>

            <div className="pt-1">
              <span className="text-slate-400 text-[10px] block font-medium">Conteúdo Registrado</span>
              <p className="text-slate-700 bg-slate-50 p-2 rounded-lg border border-slate-100 mt-0.5 text-[11px] leading-relaxed">
                {movement.description}
              </p>
            </div>
          </div>

          {/* Campo Opcional: Observação Complementar */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                <FileText size={12} className="text-slate-500" />
                Observação Complementar para o Cliente (Opcional)
              </label>
              <span className="text-[10px] text-slate-400">
                Será inserida no modelo abaixo
              </span>
            </div>
            <input
              type="text"
              value={complementaryNote}
              onChange={(e) => handleApplyComplementaryNote(e.target.value)}
              placeholder="Ex: Solicitamos o envio do comprovante bancário até sexta-feira."
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-slate-800"
            />
          </div>

          {/* Mensagem Pré-preenchida & Editor */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-1.5">
                <label className="text-[11px] font-bold text-slate-700">
                  Mensagem que será enviada ao cliente
                </label>
                <span className="text-[10px] text-slate-400">
                  (Você pode editar livremente)
                </span>
              </div>
              <div className="flex items-center gap-2">
                {/* Opção para alternar com/sem emojis */}
                <button
                  type="button"
                  onClick={handleToggleEmojis}
                  className={`text-[10px] px-2 py-0.5 rounded border flex items-center gap-1 transition-colors cursor-pointer ${
                    includeEmojis
                      ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                  }`}
                  title={includeEmojis ? 'Alternar para versão formal sem emojis' : 'Restaurar emojis no texto'}
                >
                  {includeEmojis ? <Type size={11} /> : <Smile size={11} />}
                  <span>{includeEmojis ? 'Remover Emojis' : 'Com Emojis'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleResetMessage}
                  className="text-[10px] text-slate-500 hover:text-slate-800 flex items-center gap-1 cursor-pointer transition-colors"
                  title="Restaurar modelo original"
                >
                  <RotateCcw size={11} />
                  Restaurar Original
                </button>
                <span className="text-[10px] font-mono text-slate-400">
                  {messageText.length} caracteres
                </span>
              </div>
            </div>

            <textarea
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              rows={9}
              className="w-full p-3.5 text-xs font-mono leading-relaxed bg-slate-50 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-slate-800 resize-y shadow-inner"
            />

            {/* Aviso de Sigilo e Preservação Unicode */}
            <div className="mt-2 space-y-1.5">
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200/80 text-[11px] text-emerald-900 leading-snug">
                <ShieldCheck size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Privacidade e Sigilo Garantidos:</span> Anotações internas confidenciais, dados de faturamento e notas privadas do escritório não foram incluídos. O envio é assistido e fica sob seu controle final.
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-slate-400 px-1 font-medium">
                <Check size={12} className="text-emerald-600" />
                <span>Link direto com suporte a Unicode UTF-8 integral: emojis comuns (😊, 📌, ⚖️, ✅), compostos e caracteres acentuados preservados sem caracteres de substituição.</span>
              </div>
            </div>
          </div>

          {/* Erro de persistência antes da abertura */}
          {persistError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2 text-red-800 animate-fadeIn">
              <AlertCircle size={16} className="text-red-600 shrink-0 mt-0.5" />
              <div className="text-xs font-semibold leading-snug">{persistError}</div>
            </div>
          )}

          {/* Fallback manual quando o navegador bloqueia pop-up após confirmação remota */}
          {popupBlockedUrl && (
            <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl space-y-2.5 text-amber-950 animate-fadeIn">
              <div className="flex items-start gap-2">
                <AlertCircle size={16} className="text-amber-700 shrink-0 mt-0.5" />
                <div className="text-xs leading-snug">
                  <span className="font-bold block">Registro confirmado no LexFlow, mas o navegador bloqueou o pop-up automático.</span>
                  <span className="text-amber-900">
                    Clique no botão abaixo para continuar manualmente no {popupBlockedChannel === 'app' ? 'App WhatsApp' : 'WhatsApp Web'} sem perder a confirmação.
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={popupBlockedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    setPopupBlockedUrl(null);
                    setPopupBlockedChannel(null);
                    setHasOpenedWhatsApp(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors"
                >
                  <ExternalLink size={13} />
                  <span>Continuar Manualmente no {popupBlockedChannel === 'app' ? 'App WhatsApp' : 'WhatsApp Web'}</span>
                </a>
              </div>
            </div>
          )}

          {/* Feedback caso já tenha aberto o WhatsApp */}
          {hasOpenedWhatsApp && (
            <div className="p-3 bg-emerald-100/80 border border-emerald-300 rounded-xl flex items-center justify-between text-emerald-900 animate-fadeIn">
              <div className="flex items-center gap-2">
                <Check size={16} className="text-emerald-700" />
                <span className="font-semibold text-xs">
                  Conversa preparada no WhatsApp! Conclua o envio na janela aberta.
                </span>
              </div>
              <span className="text-[10px] text-emerald-700 font-mono">
                {new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
          )}
        </div>

        {/* Rodapé com Ações */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleCopyMessage}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 transition-colors shadow-sm cursor-pointer"
            >
              {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
              {copied ? 'Mensagem Copiada!' : 'Copiar Mensagem'}
            </button>
            <button
              type="button"
              disabled={isPersistingOpen}
              onClick={handleRequestClose}
              className="flex-1 sm:flex-initial px-3.5 py-2 text-xs font-semibold rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-200/50 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Fechar
            </button>
          </div>

          <div className="w-full sm:w-auto flex flex-wrap items-center justify-end gap-2">
            {phoneValidation.isValid ? (
              <>
                {/* Opção Secundária: Abrir no App / Desktop */}
                <a
                  href={whatsappAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={isPersistingOpen}
                  onClick={(e) => handleProceedWhatsApp(e, 'app', whatsappAppUrl)}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 transition-colors ${
                    isPersistingOpen ? 'opacity-60 pointer-events-none cursor-not-allowed' : 'cursor-pointer'
                  }`}
                  title="Abrir no aplicativo WhatsApp Desktop ou Celular"
                >
                  <Smartphone size={14} className="text-emerald-700" />
                  <span>{isPersistingOpen ? 'Confirmando...' : 'App WhatsApp'}</span>
                </a>

                {/* Opção Primária: Abrir diretamente no WhatsApp Web */}
                <a
                  href={whatsappWebUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={isPersistingOpen}
                  onClick={(e) => handleProceedWhatsApp(e, 'web', whatsappWebUrl)}
                  className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white shadow-md hover:shadow-lg transition-all ${
                    isPersistingOpen ? 'opacity-60 pointer-events-none cursor-not-allowed' : 'cursor-pointer'
                  }`}
                  title="Abrir diretamente no WhatsApp Web no navegador"
                >
                  <MessageCircle size={16} className="text-emerald-100" />
                  <span>{isPersistingOpen ? 'Confirmando registro...' : 'Abrir no WhatsApp Web'}</span>
                  <ExternalLink size={13} className="text-emerald-200" />
                </a>
              </>
            ) : (
              <button
                disabled
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold rounded-xl bg-slate-300 text-slate-500 cursor-not-allowed shadow-none"
                title="Corrija o número de telefone com DDD para habilitar o envio"
              >
                <AlertCircle size={15} />
                <span>Informe o Telefone para Enviar</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
