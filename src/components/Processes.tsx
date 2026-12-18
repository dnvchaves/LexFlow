import React, { useState, useRef, useMemo } from 'react';
import { withEffectiveStatus, isValidCPF, isValidCNPJ } from '../services/businessRules';
import { normalizeDriveUrl } from '../services/driveLink';
import { normalizeExternalUrl } from '../services/externalLink';
import { Process, Client, ProcessMovement, User, FinancialTransaction, ClientPortalLink, CaseFolder, Task } from '../types';
import { canGeneratePortalLinkForProcess } from '../services/portalService';
import ConfirmModal from './ConfirmModal';
import { WhatsAppShareModal } from './WhatsAppShareModal';
import MovementAssistant, { INITIAL_MOVEMENT_ASSISTANT_STATE, MovementAssistantState, resolveActiveDeadline } from './MovementAssistant';
import MovementActionFields from './MovementActionFields';
import {
  MovementActionForm, EMPTY_MOVEMENT_ACTION_FORM, movementToActionForm, buildActionFields,
  validateActionForm, isActionOverdue, buildActionTaskPayload
} from '../services/movementActions';
import { getToday } from '../services/clock';
import { MovementTemplate, applyTemplateToForm, findDuplicateMovement } from '../services/movementTemplates';
import { 
  Plus, Search, ShieldAlert, FileText, Calendar, Clock, Scale, 
  MapPin, DollarSign, Eye, EyeOff, Link2, Copy, Check, ExternalLink, 
  Trash2, Edit, X, RefreshCw, Layers, Paperclip, AlertTriangle, ArrowRight, UserCheck, FolderKanban, MessageCircle, Lock
} from 'lucide-react';

interface ProcessesProps {
  processes: Process[];
  cases?: CaseFolder[];
  clients: Client[];
  movements: ProcessMovement[];
  transactions: FinancialTransaction[];
  portalLinks: ClientPortalLink[];
  currentUser: User;
  onAddProcess: (proc: Omit<Process, 'id' | 'createdAt'>) => Promise<boolean | void> | void;
  onUpdateProcess: (proc: Process) => Promise<boolean | void> | void;
  onDeleteProcess: (id: string) => Promise<boolean | void> | void;
  onAddMovement: (mov: Omit<ProcessMovement, 'id' | 'createdAt'>) => Promise<ProcessMovement | undefined | void> | ProcessMovement | void;
  onUpdateMovement: (mov: ProcessMovement) => Promise<boolean | void> | void;
  onAddTask?: (task: Omit<Task, 'id' | 'createdAt'>) => Promise<boolean | void> | void;
  onDeleteMovement: (id: string) => Promise<boolean | void> | void;
  onGeneratePortalLink: (processId: string, clientId: string) => Promise<boolean | void> | void;
  onRevokePortalLink: (linkId: string) => Promise<boolean | void> | void;
  onNavigateToPortal: (token: string) => void;
  onNavigateToCase?: (caseId: string) => void;
  onUpdateClient?: (client: Client) => Promise<boolean | void> | void;
  onRecordWhatsAppSent?: (movementId: string, phone: string) => Promise<boolean | void> | void;
}

export default function Processes({
  processes,
  clients,
  movements,
  transactions: rawTransactions,
  portalLinks,
  currentUser,
  onAddProcess,
  onUpdateProcess,
  onDeleteProcess,
  onAddMovement,
  onUpdateMovement,
  onAddTask,
  onDeleteMovement,
  onGeneratePortalLink,
  onRevokePortalLink,
  onNavigateToPortal,
  cases = [],
  onNavigateToCase,
  onUpdateClient,
  onRecordWhatsAppSent
}: ProcessesProps) {
  const transactions = useMemo(() => rawTransactions.map(withEffectiveStatus), [rawTransactions]);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [areaFilter, setAreaFilter] = useState<string>('todos');
  const [selectedProcessId, setSelectedProcessId] = useState<string | null>(null);
  
  // Tabs inside details
  const [activeTab, setActiveTab] = useState<'geral' | 'andamentos' | 'portal' | 'financeiro'>('geral');
  const [isCopied, setIsCopied] = useState(false);

  // Modals
  const [isNewProcModalOpen, setIsNewProcModalOpen] = useState(false);
  const [isNewMovModalOpen, setIsNewMovModalOpen] = useState(false);
  const [isEditProcModalOpen, setIsEditProcModalOpen] = useState(false);
  const [isEditMovModalOpen, setIsEditMovModalOpen] = useState(false);
  const [editingMovement, setEditingMovement] = useState<ProcessMovement | null>(null);
  
  // WhatsApp Share states
  const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState(false);
  const [whatsAppMovement, setWhatsAppMovement] = useState<ProcessMovement | null>(null);
  const [recentSavedMovement, setRecentSavedMovement] = useState<ProcessMovement | null>(null);
  const [showPostSavePrompt, setShowPostSavePrompt] = useState(false);

  // In-app deletion confirmations
  const [deletingProcessId, setDeletingProcessId] = useState<string | null>(null);
  const [deletingMovementId, setDeletingMovementId] = useState<string | null>(null);
  const [revokingLinkId, setRevokingLinkId] = useState<string | null>(null);
  const [isSubmittingProc, setIsSubmittingProc] = useState(false);
  const [isSubmittingMov, setIsSubmittingMov] = useState(false);
  const [isPortalActionSubmitting, setIsPortalActionSubmitting] = useState(false);
  const procSubmitLockRef = useRef(false);
  const movSubmitLockRef = useRef(false);
  const portalActionLockRef = useRef(false);

  // Form states - Process
  const [number, setNumber] = useState('');
  const [clientId, setClientId] = useState('');
  const [area, setArea] = useState('Direito Cível');
  const [court, setCourt] = useState('');
  const [office, setOffice] = useState('');
  const [comarca, setComarca] = useState('');
  const [instance, setInstance] = useState('1ª Instância');
  const [classProc, setClassProc] = useState('');
  const [subject, setSubject] = useState('');
  const [clientPolo, setClientPolo] = useState<'Ativo' | 'Passivo' | 'Terceiro'>('Ativo');
  const [contraryParty, setContraryParty] = useState('');
  const [contraryPartyDocument, setContraryPartyDocument] = useState('');
  const [phase, setPhase] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [responsibleLawyer, setResponsibleLawyer] = useState('');
  const [distributionDate, setDistributionDate] = useState('');
  const [value, setValue] = useState('');
  const [status, setStatus] = useState<'Em andamento' | 'Aguardando decisão' | 'Aguardando providência' | 'Suspenso' | 'Encerrado' | 'Arquivado'>('Em andamento');
  const [priority, setPriority] = useState<'Baixa' | 'Média' | 'Alta' | 'Urgente'>('Média');
  const [confidential, setConfidential] = useState(false);
  const [observations, setObservations] = useState('');
  const [driveUrl, setDriveUrl] = useState('');

  // Form states - Movement
  const [movDate, setMovDate] = useState(getToday());
  const [movTitle, setMovTitle] = useState('');
  const [movDescription, setMovDescription] = useState('');
  const [movType, setMovType] = useState('Petição');
  const [movVisibleToClient, setMovVisibleToClient] = useState(false);
  const [movObservations, setMovObservations] = useState('');
  const [movAssistant, setMovAssistant] = useState<MovementAssistantState>(INITIAL_MOVEMENT_ASSISTANT_STATE);
  const [movAction, setMovAction] = useState<MovementActionForm>(EMPTY_MOVEMENT_ACTION_FORM);
  const [actionTaskNotice, setActionTaskNotice] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);


  const [formError, setFormError] = useState('');

  const selectedProcess = processes.find(p => p.id === selectedProcessId) || null;
  const selectedClient = selectedProcess ? clients.find(c => c.id === selectedProcess.clientId) : null;

  // Reset process form
  const resetProcForm = () => {
    setNumber('');
    setClientId(clients[0]?.id || '');
    setArea('Direito Cível');
    setCourt('');
    setOffice('');
    setComarca('');
    setInstance('1ª Instância');
    setClassProc('');
    setSubject('');
    setClientPolo('Ativo');
    setContraryParty('');
    setContraryPartyDocument('');
    setPhase('');
    setExternalUrl('');
    setResponsibleLawyer(currentUser.name);
    setDistributionDate(getToday());
    setValue('');
    setStatus('Em andamento');
    setPriority('Média');
    setConfidential(false);
    setObservations('');
    setDriveUrl('');
    setFormError('');
  };

  // Open Edit process modal
  const handleOpenEditProcess = (p: Process) => {
    setNumber(p.number);
    setClientId(p.clientId);
    setArea(p.area);
    setCourt(p.court);
    setOffice(p.office);
    setComarca(p.comarca);
    setInstance(p.instance);
    setClassProc(p.class);
    setSubject(p.subject);
    setClientPolo(p.clientPolo);
    setContraryParty(p.contraryParty);
    setContraryPartyDocument(p.contraryPartyDocument || '');
    setPhase(p.phase || '');
    setExternalUrl(p.externalUrl || '');
    setResponsibleLawyer(p.responsibleLawyerName);
    setDistributionDate(p.distributionDate);
    setValue(p.value.toString());
    setStatus(p.status);
    setPriority(p.priority);
    setConfidential(p.confidential);
    setObservations(p.observations || '');
    setDriveUrl(p.driveUrl || '');
    setFormError('');
    setIsEditProcModalOpen(true);
  };

  // Create Process (Etapa 4.1.48: aguarda confirmação remota + trava síncrona anti-duplo clique)
  const handleCreateProcess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (procSubmitLockRef.current || isSubmittingProc) return;
    if (!number || !clientId || !court || !office) {
      setFormError('Por favor, preencha os campos obrigatórios (Nº Processo, Cliente, Tribunal e Vara).');
      return;
    }

    procSubmitLockRef.current = true;
    setFormError('');
    setIsSubmittingProc(true);
    try {
      const procValue = parseFloat(value) || 0;
      const respLawyerName = responsibleLawyer.trim() || currentUser.name;
      const drive = normalizeDriveUrl(driveUrl);
      if (!drive.ok) {
        setFormError(drive.error);
        return;
      }
      const external = normalizeExternalUrl(externalUrl);
      if (!external.ok) {
        setFormError(external.error);
        return;
      }
      const partyDoc = contraryPartyDocument.trim();
      if (partyDoc) {
        const digits = partyDoc.replace(/\D/g, '');
        const validDoc = (digits.length === 11 && isValidCPF(partyDoc)) || (digits.length === 14 && isValidCNPJ(partyDoc));
        if (!validDoc) {
          setFormError('CPF/CNPJ da parte contrária inválido. Confira os números ou deixe o campo em branco.');
          return;
        }
      }
      const ok = await onAddProcess({
        number,
        clientId,
        area,
        court,
        office,
        comarca,
        instance,
        class: classProc,
        subject,
        clientPolo,
        contraryParty,
        responsibleLawyerId: currentUser.id,
        responsibleLawyerName: respLawyerName,
        distributionDate,
        value: procValue,
        status,
        priority,
        confidential,
        observations,
        driveUrl: drive.value,
        contraryPartyDocument: partyDoc || undefined,
        phase: phase || undefined,
        externalUrl: external.value
      });

      if (ok === false) {
        setFormError('Não foi possível confirmar o cadastro do processo no Cloud Firestore. Seus dados foram preservados.');
        return;
      }

      setIsNewProcModalOpen(false);
      resetProcForm();
    } catch (err: any) {
      setFormError(err?.message || 'Erro ao cadastrar processo no banco de dados.');
    } finally {
      procSubmitLockRef.current = false;
      setIsSubmittingProc(false);
    }
  };

  // Save Edit Process (Etapa 4.1.48 + 4.1.50.6: trava síncrona contra corrida e duplo clique)
  const handleSaveEditProcess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (procSubmitLockRef.current || isSubmittingProc) return;
    if (!selectedProcess) return;

    procSubmitLockRef.current = true;
    setFormError('');
    setIsSubmittingProc(true);
    try {
      const procValue = parseFloat(value) || 0;
      const respLawyerName = responsibleLawyer.trim() || currentUser.name;
      const drive = normalizeDriveUrl(driveUrl);
      if (!drive.ok) {
        setFormError(drive.error);
        return;
      }
      const external = normalizeExternalUrl(externalUrl);
      if (!external.ok) {
        setFormError(external.error);
        return;
      }
      const partyDoc = contraryPartyDocument.trim();
      if (partyDoc) {
        const digits = partyDoc.replace(/\D/g, '');
        const validDoc = (digits.length === 11 && isValidCPF(partyDoc)) || (digits.length === 14 && isValidCNPJ(partyDoc));
        if (!validDoc) {
          setFormError('CPF/CNPJ da parte contrária inválido. Confira os números ou deixe o campo em branco.');
          return;
        }
      }
      const ok = await onUpdateProcess({
        ...selectedProcess,
        number,
        clientId,
        area,
        court,
        office,
        comarca,
        instance,
        class: classProc,
        subject,
        clientPolo,
        contraryParty,
        responsibleLawyerId: selectedProcess.responsibleLawyerId || currentUser.id,
        responsibleLawyerName: respLawyerName,
        distributionDate,
        value: procValue,
        status,
        priority,
        confidential,
        observations,
        driveUrl: drive.value,
        contraryPartyDocument: partyDoc || undefined,
        phase: phase || undefined,
        externalUrl: external.value
      });

      if (ok === false) {
        setFormError('Não foi possível confirmar a atualização do processo no Cloud Firestore. Tente novamente.');
        return;
      }

      setIsEditProcModalOpen(false);
    } catch (err: any) {
      setFormError(err?.message || 'Erro ao atualizar processo no banco de dados.');
    } finally {
      procSubmitLockRef.current = false;
      setIsSubmittingProc(false);
    }
  };

  // Open WhatsApp Modal
  const handleOpenWhatsAppModal = (mov: ProcessMovement) => {
    setWhatsAppMovement(mov);
    setIsWhatsAppModalOpen(true);
  };

  // Aplica um modelo de andamento aos campos do formulário (sem apagar descrição já digitada)
  const handleApplyMovementTemplate = (t: MovementTemplate) => {
    const applied = applyTemplateToForm(t, movDescription, movAssistant.templateId);
    setMovType(applied.type);
    setMovTitle(applied.title);
    setMovDescription(applied.description);
  };

  // Atalhos do modal de novo andamento: Ctrl/Cmd + Enter salva; Esc fecha
  const handleNewMovementKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!isSubmittingMov) e.currentTarget.requestSubmit();
    } else if (e.key === 'Escape' && !isSubmittingMov) {
      e.stopPropagation();
      setIsNewMovModalOpen(false);
    }
  };

  // Create Movement (Etapa 4.1.48: aguarda confirmação remota + trava síncrona)
  const handleCreateMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (movSubmitLockRef.current || isSubmittingMov) return;
    if (!selectedProcessId || !movTitle || !movDescription) {
      setFormError('Preencha os campos de título e descrição do andamento.');
      return;
    }
    const actionError = validateActionForm(movAction);
    if (actionError) {
      setFormError(actionError);
      return;
    }

    movSubmitLockRef.current = true;
    setFormError('');
    setIsSubmittingMov(true);
    try {
      const created = await onAddMovement({
        processId: selectedProcessId,
        date: movDate,
        title: movTitle,
        description: movDescription,
        type: movType,
        registeredByUserId: currentUser.id,
        registeredByName: currentUser.name,
        visibleToClient: movVisibleToClient,
        observations: movObservations,
        ...buildActionFields(movAction)
      });

      if (!created) {
        setFormError('Não foi possível confirmar o lançamento do andamento no Cloud Firestore. Seus dados foram preservados.');
        return;
      }

      // Providência com data-limite: gera a tarefa vinculada (o andamento já está salvo; falha aqui só avisa)
      setActionTaskNotice(null);
      if (movAction.actionRequired.trim() && movAction.createTask && movAction.actionDueDate) {
        if (!onAddTask) {
          setActionTaskNotice({ tone: 'warning', text: 'Andamento registrado, mas a tarefa da providência NÃO foi criada. Cadastre-a manualmente em Tarefas.' });
        } else {
          try {
            const taskOk = await onAddTask(buildActionTaskPayload({
              movement: created,
              actionRequired: movAction.actionRequired,
              actionDueDate: movAction.actionDueDate,
              processNumber: selectedProcess?.number,
              clientId: selectedProcess?.clientId,
              user: currentUser
            }));
            setActionTaskNotice(taskOk === false
              ? { tone: 'warning', text: 'Andamento registrado, mas a tarefa da providência NÃO foi criada. Cadastre-a manualmente em Tarefas.' }
              : { tone: 'success', text: `Tarefa "${movAction.actionRequired.trim()}" criada para ${movAction.actionDueDate.split('-').reverse().join('/')}.` });
          } catch {
            setActionTaskNotice({ tone: 'warning', text: 'Andamento registrado, mas a tarefa da providência NÃO foi criada. Cadastre-a manualmente em Tarefas.' });
          }
        }
      }
      setMovAction(EMPTY_MOVEMENT_ACTION_FORM);

      setIsNewMovModalOpen(false);
      setRecentSavedMovement(created);
      setShowPostSavePrompt(true);

      // Reset mov state
      setMovAssistant(INITIAL_MOVEMENT_ASSISTANT_STATE);
      setMovTitle('');
      setMovDescription('');
      setMovType('Petição');
      setMovVisibleToClient(false);
      setMovObservations('');
    } catch (err: any) {
      setFormError(err?.message || 'Erro ao salvar andamento no banco de dados.');
    } finally {
      movSubmitLockRef.current = false;
      setIsSubmittingMov(false);
    }
  };

  // Open Edit Movement
  const handleOpenEditMovement = (mov: ProcessMovement) => {
    setEditingMovement(mov);
    setMovDate(mov.date);
    setMovTitle(mov.title);
    setMovDescription(mov.description);
    setMovType(mov.type);
    setMovVisibleToClient(mov.visibleToClient);
    setMovObservations(mov.observations || '');
    setMovAction(movementToActionForm(mov));
    setFormError('');
    setIsEditMovModalOpen(true);
  };

  // Save Edit Movement (Etapa 4.1.48: aguarda confirmação remota + trava síncrona)
  const handleSaveEditMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (movSubmitLockRef.current || isSubmittingMov) return;
    if (!editingMovement || !movTitle || !movDescription) {
      setFormError('Preencha os campos de título e descrição do andamento.');
      return;
    }
    const editActionError = validateActionForm(movAction);
    if (editActionError) {
      setFormError(editActionError);
      return;
    }

    movSubmitLockRef.current = true;
    setFormError('');
    setIsSubmittingMov(true);
    try {
      // Campos de providência são reescritos a partir do formulário (vazio = removido)
      const { actionRequired: _r, actionDueDate: _d, actionStatus: _s, ...baseMovement } = editingMovement;
      const ok = await onUpdateMovement({
        ...baseMovement,
        date: movDate,
        title: movTitle,
        description: movDescription,
        type: movType,
        visibleToClient: movVisibleToClient,
        observations: movObservations,
        ...buildActionFields(movAction)
      });

      if (ok === false) {
        setFormError('Não foi possível confirmar a edição do andamento no Cloud Firestore. Tente novamente.');
        return;
      }

      setIsEditMovModalOpen(false);
      setEditingMovement(null);
      setMovVisibleToClient(false);
    } catch (err: any) {
      setFormError(err?.message || 'Erro ao editar andamento no banco de dados.');
    } finally {
      movSubmitLockRef.current = false;
      setIsSubmittingMov(false);
    }
  };

  const handlePortalGenerateLocked = async (processId: string, targetClientId: string) => {
    if (portalActionLockRef.current || isPortalActionSubmitting) return;
    portalActionLockRef.current = true;
    setIsPortalActionSubmitting(true);
    try {
      await onGeneratePortalLink(processId, targetClientId);
    } finally {
      portalActionLockRef.current = false;
      setIsPortalActionSubmitting(false);
    }
  };

  const handlePortalRevokeLocked = async (linkId: string) => {
    if (portalActionLockRef.current || isPortalActionSubmitting) return;
    portalActionLockRef.current = true;
    setIsPortalActionSubmitting(true);
    try {
      await onRevokePortalLink(linkId);
    } finally {
      portalActionLockRef.current = false;
      setIsPortalActionSubmitting(false);
    }
  };

  // Gera a URL pública e segura do portal para o cliente
  // Utiliza a origem real efetiva da aplicação (window.location.origin) sem inventar subdomínios,
  // com rota hash estável (/#/portal/:token) para máxima compatibilidade sem risco de 404 em GFE.
  const getPublicPortalUrl = (token: string): string => {
    return `${window.location.origin}/#/portal/${encodeURIComponent(token)}`;
  };

  // Copy portal link
  const copyToClipboard = (token: string) => {
    const link = getPublicPortalUrl(token);
    navigator.clipboard.writeText(link).then(() => {
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    });
  };

  // Filters
  const filteredProcesses = processes.filter(p => {
    const matchesSearch = p.number.includes(searchTerm) || p.contraryParty.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = statusFilter === 'todos' || p.status === statusFilter;
    const matchesArea = areaFilter === 'todos' || p.area === areaFilter;
    return matchesSearch && matchesStatus && matchesArea;
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Controle de Processos</h2>
          <p className="text-xs text-slate-500">Acompanhe distribuições, prazos, andamentos processuais e gere acessos para os clientes.</p>
        </div>
        <div className="flex items-center gap-2">
            <button
              onClick={() => {
                resetProcForm();
                setIsNewProcModalOpen(true);
              }}
              className="bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs px-4 py-2.5 rounded-lg flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Plus size={16} />
              Novo Processo
            </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
            <Search size={16} />
          </div>
          <input
            type="text"
            placeholder="Pesquisar por número do processo ou parte contrária..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
          />
        </div>
        <div className="grid grid-cols-2 sm:flex gap-2">
          <select 
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs cursor-pointer focus:ring-1 focus:ring-blue-500/20"
          >
            <option value="todos">Todos os Status</option>
            <option value="Em andamento">Em andamento</option>
            <option value="Aguardando decisão">Aguardando decisão</option>
            <option value="Aguardando providência">Aguardando providência</option>
            <option value="Suspenso">Suspenso</option>
            <option value="Encerrado">Encerrado</option>
          </select>
          <select
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            className="p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs cursor-pointer focus:ring-1 focus:ring-blue-500/20"
          >
            <option value="todos">Todas as Áreas</option>
            <option value="Direito Cível">Direito Cível</option>
            <option value="Direito Tributário">Direito Tributário</option>
            <option value="Direito do Trabalho">Direito do Trabalho</option>
            <option value="Direito de Família">Direito de Família</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Process List (5 cols) */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs flex flex-col h-[650px]">
          <div className="p-3 bg-slate-50 border-b border-slate-100 flex justify-between items-center text-xs font-bold text-slate-600">
            <span>Processos Localizados ({filteredProcesses.length})</span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-150">
            {filteredProcesses.length > 0 ? (
              filteredProcesses.map(proc => {
                const clientObj = clients.find(c => c.id === proc.clientId);
                return (
                  <div 
                    key={proc.id}
                    onClick={() => {
                      setSelectedProcessId(proc.id);
                      setActiveTab('geral');
                    }}
                    className={`p-4 cursor-pointer transition-colors hover:bg-slate-50/70 text-left ${selectedProcessId === proc.id ? 'bg-blue-50/30' : ''}`}
                  >
                    <div className="flex justify-between items-start gap-2">
                      <span className="font-mono text-sm font-bold text-slate-800 tracking-tight">{proc.number}</span>
                      <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase ${
                        proc.priority === 'Urgente' ? 'bg-red-50 text-red-700 border border-red-200' :
                        proc.priority === 'Alta' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                        'bg-slate-100 text-slate-600'
                      }`}>
                        {proc.priority}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-col text-xs text-slate-500 space-y-0.5">
                      <div className="font-semibold text-slate-700">Cliente: {clientObj?.name}</div>
                      <div>Contrário: {proc.contraryParty}</div>
                      <div className="text-[10px] text-slate-400 font-medium">{proc.area} • {proc.office}</div>
                    </div>

                    <div className="mt-3 flex justify-between items-center">
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                        proc.status === 'Em andamento' ? 'bg-blue-50 text-blue-700 border border-blue-100' :
                        proc.status === 'Encerrado' ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' :
                        proc.status === 'Aguardando decisão' ? 'bg-amber-50 text-amber-700 border border-amber-100' :
                        'bg-slate-100 text-slate-600'
                      }`}>
                        {proc.status}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {new Date(proc.distributionDate + 'T12:00:00').toLocaleDateString('pt-BR')}
                      </span>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="text-center py-20 px-4 text-slate-400">
                <Scale size={36} className="mx-auto text-slate-300 mb-2" />
                <p className="font-semibold text-slate-700">Você ainda não possui processos cadastrados.</p>
                <p className="text-xs text-slate-400 mt-1 mb-4">Cadastre a primeira ação judicial ou administrativa do escritório.</p>
                {(
                  <button
                    onClick={() => {
                      resetProcForm();
                      setIsNewProcModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Plus size={14} /> Novo Processo
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Process Detail File Panel (7 cols) */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs flex flex-col h-[650px]">
          {selectedProcess ? (
            <>
              {/* Header inside detailing */}
              <div className="bg-slate-900 text-white p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-mono text-lg font-bold tracking-tight">{selectedProcess.number}</h3>
                      {selectedProcess.confidential && (
                        <span className="bg-red-500 text-white px-1.5 py-0.5 rounded text-[8px] font-extrabold flex items-center gap-0.5 uppercase">
                          <ShieldAlert size={8} />
                          Segredo de Justiça
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 mt-1">Cliente: <span className="text-white font-semibold">{selectedClient?.name}</span></p>
                    {(() => {
                      const linkedCase = cases.find(c => c.processIds.includes(selectedProcess.id) || selectedProcess.caseId === c.id);
                      if (!linkedCase) return null;
                      return (
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <span className="text-[11px] text-blue-300 font-semibold flex items-center gap-1">
                            <FolderKanban size={13} className="text-blue-400" /> Pasta do Caso:
                          </span>
                          <button
                            type="button"
                            onClick={() => onNavigateToCase?.(linkedCase.id)}
                            className="text-[11px] font-bold text-blue-400 hover:text-white underline cursor-pointer"
                          >
                            [{linkedCase.code}] {linkedCase.title}
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                  <div className="flex items-center gap-2">
                    {(
                      <button 
                        onClick={() => handleOpenEditProcess(selectedProcess)}
                        className="bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 p-1.5 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1"
                      >
                        <Edit size={12} />
                        Editar
                      </button>
                    )}
                    {(
                      <button 
                        onClick={() => setDeletingProcessId(selectedProcess.id)}
                        className="bg-red-950/40 hover:bg-red-900/60 text-red-400 hover:text-red-300 border border-red-900/50 p-1.5 rounded-lg text-xs cursor-pointer flex items-center transition-colors"
                        title="Excluir Processo"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Detail Tabs selector */}
              <div className="flex bg-slate-50 border-b border-slate-200 text-xs overflow-x-auto">
                <button 
                  onClick={() => setActiveTab('geral')}
                  className={`py-3 px-4 font-bold border-b-2 transition-all cursor-pointer ${
                    activeTab === 'geral' ? 'border-blue-600 text-blue-600 bg-white' : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Visão Geral
                </button>
                <button 
                  onClick={() => setActiveTab('andamentos')}
                  className={`py-3 px-4 font-bold border-b-2 transition-all cursor-pointer ${
                    activeTab === 'andamentos' ? 'border-blue-600 text-blue-600 bg-white' : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Andamentos ({movements.filter(m => m.processId === selectedProcess.id).length})
                </button>
                <button 
                  onClick={() => setActiveTab('portal')}
                  className={`py-3 px-4 font-bold border-b-2 transition-all cursor-pointer ${
                    activeTab === 'portal' ? 'border-blue-600 text-blue-600 bg-white' : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Portal do Cliente
                </button>
                <button 
                  onClick={() => setActiveTab('financeiro')}
                  className={`py-3 px-4 font-bold border-b-2 transition-all cursor-pointer ${
                    activeTab === 'financeiro' ? 'border-blue-600 text-blue-600 bg-white' : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Lançamentos ({transactions.filter(t => t.processId === selectedProcess.id).length})
                </button>
              </div>

              {/* Scrollable contents per tab */}
              <div className="flex-1 overflow-y-auto p-6">
                
                {/* 1. Visão Geral */}
                {activeTab === 'geral' && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                      <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                        <span className="text-slate-400 block font-medium uppercase">Área do Direito</span>
                        <span className="text-sm font-bold text-slate-800">{selectedProcess.area}</span>
                      </div>
                      <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                        <span className="text-slate-400 block font-medium uppercase">Valor da Causa</span>
                        <span className="text-sm font-bold text-slate-800">
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(selectedProcess.value)}
                        </span>
                      </div>
                      <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                        <span className="text-slate-400 block font-medium uppercase">Tribunal / Órgão</span>
                        <span className="text-sm font-semibold text-slate-800">{selectedProcess.court}</span>
                      </div>
                      <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                        <span className="text-slate-400 block font-medium uppercase">Vara</span>
                        <span className="text-sm font-semibold text-slate-800">{selectedProcess.office}</span>
                      </div>
                      <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                        <span className="text-slate-400 block font-medium uppercase">Comarca / Estado</span>
                        <span className="text-sm font-semibold text-slate-800">{selectedProcess.comarca}</span>
                      </div>
                      <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                        <span className="text-slate-400 block font-medium uppercase">Instância</span>
                        <span className="text-sm font-semibold text-slate-800">{selectedProcess.instance}</span>
                      </div>
                      <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                        <span className="text-slate-400 block font-medium uppercase">Classe Processual</span>
                        <span className="text-sm font-semibold text-slate-800">{selectedProcess.class}</span>
                      </div>
                      <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                        <span className="text-slate-400 block font-medium uppercase">Assunto</span>
                        <span className="text-sm font-semibold text-slate-800">{selectedProcess.subject}</span>
                      </div>
                    </div>

                    <div className="border-t border-slate-100 pt-4 space-y-3 text-xs">
                      <h4 className="font-bold text-slate-800 uppercase text-[10px]">Partes Envolvidas</h4>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="bg-slate-50/50 p-2.5 rounded-lg border border-slate-100">
                          <span className="text-slate-400 block font-medium">Cliente ({selectedProcess.clientPolo})</span>
                          <span className="font-bold text-slate-800">{selectedClient?.name}</span>
                        </div>
                        <div className="bg-slate-50/50 p-2.5 rounded-lg border border-slate-100">
                          <span className="text-slate-400 block font-medium">Parte Contrária</span>
                          <span className="font-bold text-slate-800">{selectedProcess.contraryParty}</span>
                        </div>
                        {selectedProcess.contraryPartyDocument && (
                          <div className="bg-slate-50/50 p-2.5 rounded-lg border border-slate-100">
                            <span className="text-slate-400 block font-medium">CPF/CNPJ da Parte Contrária</span>
                            <span className="font-bold text-slate-800 font-mono">{selectedProcess.contraryPartyDocument}</span>
                          </div>
                        )}
                        {selectedProcess.phase && (
                          <div className="bg-slate-50/50 p-2.5 rounded-lg border border-slate-100">
                            <span className="text-slate-400 block font-medium">Fase Processual</span>
                            <span className="font-bold text-slate-800">{selectedProcess.phase}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="border-t border-slate-100 pt-4 grid grid-cols-2 gap-4 text-xs">
                      <div>
                        <span className="text-slate-400 block font-medium">Advogado Responsável</span>
                        <span className="font-bold text-slate-800 flex items-center gap-1 mt-0.5">
                          <UserCheck size={12} className="text-blue-600" />
                          {selectedProcess.responsibleLawyerName}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block font-medium">Distribuição</span>
                        <span className="font-bold text-slate-800">
                          {new Date(selectedProcess.distributionDate + 'T12:00:00').toLocaleDateString('pt-BR')}
                        </span>
                      </div>
                    </div>

                    {selectedProcess.externalUrl && (
                      <div className="border-t border-slate-100 pt-4">
                        <a
                          href={selectedProcess.externalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-800 underline"
                        >
                          Abrir consulta processual no site do tribunal
                        </a>
                      </div>
                    )}

                    {selectedProcess.driveUrl && (
                      <div className="border-t border-slate-100 pt-4">
                        <a
                          href={selectedProcess.driveUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-800 underline"
                        >
                          Abrir pasta no Google Drive
                        </a>
                      </div>
                    )}

                    {selectedProcess.observations && (
                      <div className="border-t border-slate-100 pt-4">
                        <span className="text-slate-400 text-xs block font-medium">Observações Gerais</span>
                        <p className="text-xs text-slate-700 mt-1 bg-slate-50 p-3 rounded-lg border border-slate-100 leading-relaxed">
                          {selectedProcess.observations}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* 2. Andamentos Timeline */}
                {activeTab === 'andamentos' && (
                  <div className="space-y-6">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-bold text-slate-500 uppercase">Linha do Tempo Processual</span>
                      <button 
                        onClick={() => {
                          setMovTitle('');
                          setMovDescription('');
                          setMovType('Petição');
                          setMovVisibleToClient(false);
                          setMovObservations('');
                          setMovAssistant(INITIAL_MOVEMENT_ASSISTANT_STATE);
                          setMovAction(EMPTY_MOVEMENT_ACTION_FORM);
                          setActionTaskNotice(null);
                          setFormError('');
                          setIsNewMovModalOpen(true);
                        }}
                        className="bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs px-3 py-1.5 rounded-lg flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Plus size={13} />
                        Novo Andamento
                      </button>
                    </div>

                    {actionTaskNotice && (
                      <div
                        role="status"
                        className={`p-2.5 rounded-lg border text-xs font-semibold flex items-start justify-between gap-2 ${actionTaskNotice.tone === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-300 text-amber-900'}`}
                      >
                        <span>{actionTaskNotice.text}</span>
                        <button type="button" onClick={() => setActionTaskNotice(null)} className="underline font-medium cursor-pointer shrink-0">Fechar</button>
                      </div>
                    )}

                    {/* Banner de Ação Pós-Salvamento: Enviar Atualização ao Cliente */}
                    {showPostSavePrompt && recentSavedMovement && (
                      <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                            <MessageCircle size={16} />
                          </div>
                          <div>
                            <p className="text-xs font-bold text-emerald-950">
                              Andamento registrado com sucesso!
                            </p>
                            <p className="text-[11px] text-emerald-800">
                              Deseja enviar atualização ao cliente ({selectedClient?.name || 'Cliente'}) via WhatsApp agora?
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                          <button
                            type="button"
                            onClick={() => setShowPostSavePrompt(false)}
                            className="px-2.5 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer"
                          >
                            Agora não
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowPostSavePrompt(false);
                              handleOpenWhatsAppModal(recentSavedMovement);
                            }}
                            className="px-3.5 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                          >
                            <MessageCircle size={13} />
                            Enviar atualização ao cliente
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="relative border-l border-slate-150 ml-3 pl-5 space-y-5">
                      {movements.filter(m => m.processId === selectedProcess.id)
                        .sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                        .map(mov => (
                          <div key={mov.id} className="relative group">
                            {/* Point */}
                            <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full bg-blue-600 ring-4 ring-white" />
                            
                            <div className="bg-slate-50/50 p-4 rounded-xl border border-slate-200/60 hover:bg-slate-50 transition-colors">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                                <h5 className="font-bold text-sm text-slate-800">{mov.title}</h5>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    {new Date(mov.date + 'T12:00:00').toLocaleDateString('pt-BR')}
                                  </span>
                                  <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[8px] font-bold uppercase ${
                                    mov.visibleToClient 
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' 
                                      : 'bg-slate-100 text-slate-500 border border-slate-200'
                                  }`}>
                                    {mov.visibleToClient ? <Eye size={10} /> : <EyeOff size={10} />}
                                    {mov.visibleToClient ? 'Público' : 'Privado'}
                                  </span>
                                  {/* Botão de Envio WhatsApp */}
                                  <button
                                    onClick={() => handleOpenWhatsAppModal(mov)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition-colors cursor-pointer"
                                    title="Enviar atualização ao cliente via WhatsApp"
                                  >
                                    <MessageCircle size={11} className="text-emerald-600" />
                                    <span>WhatsApp</span>
                                  </button>
                                  {mov.whatsappSentAt && (
                                    <span 
                                      className="inline-flex items-center gap-1 text-[9px] text-emerald-700 bg-emerald-100/70 px-1.5 py-0.5 rounded border border-emerald-200 font-mono"
                                      title={`WhatsApp enviado em ${new Date(mov.whatsappSentAt).toLocaleString('pt-BR')} para ${mov.whatsappSentTo || 'cliente'}`}
                                    >
                                      <Check size={9} />
                                      Enviado
                                    </span>
                                  )}
                                  <button
                                    onClick={() => handleOpenEditMovement(mov)}
                                    className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded cursor-pointer transition-colors"
                                    title="Editar Andamento"
                                  >
                                    <Edit size={11} />
                                  </button>
                                  {(
                                    <button
                                      onClick={() => setDeletingMovementId(mov.id)}
                                      className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded cursor-pointer transition-colors"
                                      title="Excluir Andamento"
                                    >
                                      <Trash2 size={11} />
                                    </button>
                                  )}
                                </div>
                              </div>
                              <span className="text-[10px] font-medium bg-slate-200 px-1.5 py-0.2 rounded text-slate-600 mt-1 inline-block">
                                {mov.type}
                              </span>
                              <p className="text-xs text-slate-600 mt-2 leading-relaxed">{mov.description}</p>
                              {mov.actionRequired && (
                                <p
                                  className={`text-[11px] mt-2 px-2 py-1 rounded border font-semibold inline-flex flex-wrap items-center gap-x-1.5 ${
                                    isActionOverdue(mov)
                                      ? 'bg-red-50 border-red-200 text-red-800'
                                      : (mov.actionStatus ?? 'Pendente') === 'Pendente'
                                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                                        : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  }`}
                                >
                                  Providência: {mov.actionRequired}
                                  {mov.actionDueDate && <span>· até {mov.actionDueDate.split('-').reverse().join('/')}</span>}
                                  <span>· {isActionOverdue(mov) ? 'Atrasada' : (mov.actionStatus ?? 'Pendente')}</span>
                                </p>
                              )}
                              {mov.observations && (
                                <p className="text-[10px] text-slate-400 mt-2 bg-white p-2 rounded border border-slate-100 italic">
                                  Nota interna: {mov.observations}
                                </p>
                              )}
                            </div>
                          </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 3. Portal do Cliente Link Generator */}
                {activeTab === 'portal' && (() => {
                  const activeLink = portalLinks.find(l => l.processId === selectedProcess.id && l.isActive);
                  const portalAllowed = canGeneratePortalLinkForProcess(selectedProcess);
                  return (
                    <div className="space-y-6">
                      <div className="bg-slate-50 p-5 rounded-xl border border-slate-200 space-y-4">
                        <div className="flex gap-3 items-start">
                          <div className="p-2.5 bg-blue-100 text-blue-800 rounded-lg">
                            <Link2 size={18} />
                          </div>
                          <div>
                            <h4 className="font-bold text-slate-900 text-sm">Portal de Acompanhamento do Cliente</h4>
                            <p className="text-xs text-slate-500 mt-0.5">
                              Gere um link seguro e exclusivo para compartilhar com seu cliente. O cliente poderá visualizar as movimentações marcadas como "Público", sem precisar de senha ou expor finanças do escritório.
                            </p>
                          </div>
                        </div>

                        {!portalAllowed ? (
                          <div className="border-t border-slate-200 pt-4 space-y-3">
                            <div className="bg-red-50 border border-red-200 rounded-lg p-3.5 text-xs text-red-900 flex items-start gap-2.5">
                              <Lock size={15} className="text-red-600 shrink-0 mt-0.5" />
                              <div className="space-y-1">
                                <p className="font-bold">Portal Público Bloqueado — Processo em Segredo de Justiça</p>
                                <p className="text-red-800">
                                  Para proteger informações sigilosas, processos marcados em Segredo de Justiça não permitem a geração de link público nem a exibição de dados no Portal do Cliente.
                                </p>
                              </div>
                            </div>
                            {activeLink && (
                              <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg p-3">
                                <span className="text-xs text-slate-600">
                                  Existe um vínculo anterior ativo nos registros (acesso público suspenso pelo servidor).
                                </span>
                                <button
                                  onClick={() => setRevokingLinkId(activeLink.id)}
                                  disabled={isPortalActionSubmitting}
                                  className="bg-red-50 hover:bg-red-100 disabled:opacity-60 text-red-700 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1 border border-red-200 shrink-0"
                                >
                                  Revogar Link Anterior
                                </button>
                              </div>
                            )}
                          </div>
                        ) : activeLink ? (
                          <div className="border-t border-slate-200 pt-4 space-y-3">
                            <div className="flex justify-between items-center">
                              <label className="text-xs font-bold text-slate-500 uppercase block">Link Seguro Ativo</label>
                              <div className="flex items-center gap-2 text-[10px]">
                                <span className="bg-emerald-50 text-emerald-700 font-bold px-2 py-0.5 rounded border border-emerald-200">
                                  Ativo
                                </span>
                                <span className="text-slate-400">
                                  Expira em: {new Date(activeLink.expiresAt).toLocaleDateString('pt-BR')}
                                </span>
                                <span className="text-slate-400 font-medium">
                                  • {activeLink.accessCount} acessos
                                </span>
                              </div>
                            </div>
                            
                            <div className="flex gap-2">
                              <input 
                                type="text"
                                readOnly
                                value={getPublicPortalUrl(activeLink.token)}
                                className="bg-white border border-slate-200 p-2 text-xs font-mono rounded-lg flex-1 text-slate-700"
                              />
                              <button
                                onClick={() => copyToClipboard(activeLink.token)}
                                className="bg-slate-950 hover:bg-slate-800 text-white text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1 cursor-pointer"
                              >
                                {isCopied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                                {isCopied ? 'Copiado!' : 'Copiar'}
                              </button>
                            </div>

                            <div className="flex flex-wrap gap-2 pt-2">
                              <button
                                onClick={() => onNavigateToPortal(activeLink.token)}
                                className="bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs px-3.5 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer"
                              >
                                <ExternalLink size={12} />
                                Visualizar Como Cliente
                              </button>
                              {(
                                <>
                                  <button
                                    onClick={() => handlePortalGenerateLocked(selectedProcess.id, selectedProcess.clientId)}
                                    disabled={isPortalActionSubmitting}
                                    className="bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-700 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1 border border-slate-200"
                                  >
                                    <RefreshCw size={11} />
                                    Renovar Link (Novo Token)
                                  </button>
                                  <button
                                    onClick={() => setRevokingLinkId(activeLink.id)}
                                    disabled={isPortalActionSubmitting}
                                    className="bg-red-50 hover:bg-red-100 disabled:opacity-60 text-red-700 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1 border border-red-200"
                                  >
                                    Revogar Acesso Imediatamente
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="border-t border-slate-200 pt-4 space-y-3">
                            <p className="text-xs text-slate-500 italic">Nenhum link ativo para este processo no momento.</p>
                            {(
                              <button
                                onClick={() => handlePortalGenerateLocked(selectedProcess.id, selectedProcess.clientId)}
                                disabled={isPortalActionSubmitting}
                                className="bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-xs px-4 py-2 rounded-lg flex items-center gap-1.5 cursor-pointer"
                              >
                                <Link2 size={13} />
                                Gerar Link para o Cliente
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="bg-amber-50/50 border border-amber-200 rounded-xl p-4 text-xs space-y-2">
                        <h5 className="font-bold text-amber-900 flex items-center gap-1">
                          <ShieldAlert size={14} />
                          Diretrizes de Segurança & LGPD:
                        </h5>
                        <ul className="list-disc pl-4 text-slate-700 space-y-1">
                          <li>Este link expõe apenas dados básicos e andamentos marcados como <span className="font-bold">públicos</span>.</li>
                          <li>Os dados financeiros e as notas internas estão 100% protegidos.</li>
                          <li>Caso o cliente mude de contato ou deseje bloquear o acesso, clique em <span className="font-semibold">Revogar Acesso</span> para invalidar o endereço anterior instantaneamente.</li>
                        </ul>
                      </div>
                    </div>
                  );
                })()}

                {/* 4. Lançamentos Financeiros do Processo */}
                {activeTab === 'financeiro' && (
                  <div className="space-y-4">
                    <span className="text-xs font-bold text-slate-500 uppercase block mb-2">Custas Processuais e Honorários Contratados</span>
                    
                    {transactions.filter(t => t.processId === selectedProcess.id).length > 0 ? (
                      <div className="space-y-2 text-xs">
                        {transactions.filter(t => t.processId === selectedProcess.id).map(trn => (
                          <div 
                            key={trn.id}
                            className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 flex justify-between items-center"
                          >
                            <div>
                              <p className="font-bold text-slate-800">{trn.description}</p>
                              <p className="text-[10px] text-slate-400 mt-0.5">{trn.category} • Vencimento: {new Date(trn.dueDate + 'T12:00:00').toLocaleDateString('pt-BR')}</p>
                            </div>
                            <div className="text-right">
                              <p className="font-extrabold text-slate-800">
                                {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(trn.value)}
                              </p>
                              <span className={`inline-block text-[9px] font-bold px-1.5 py-0.2 rounded-full mt-1 ${
                                trn.status === 'Pago' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                                trn.status === 'Vencido' ? 'bg-red-50 text-red-700 border border-red-200' :
                                'bg-amber-50 text-amber-700 border border-amber-200'
                              }`}>
                                {trn.status}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 italic bg-slate-50 p-4 rounded-xl border border-dashed border-slate-200 text-center">
                        Nenhum lançamento financeiro vinculado a este processo.
                      </p>
                    )}
                  </div>
                )}

              </div>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-slate-400 bg-slate-50/20 p-6">
              <Scale size={48} className="text-slate-200 mb-2" />
              <p className="text-sm font-semibold text-slate-600">Nenhum processo selecionado.</p>
              <p className="text-xs text-slate-400 mt-0.5 text-center max-w-xs">Selecione um processo na lista lateral para visualizar as abas de dossiê completo, andamentos e portal.</p>
            </div>
          )}
        </div>

      </div>

      {/* CREATE PROCESS MODAL */}
      {isNewProcModalOpen && (
        <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-3xl w-full max-h-[90vh] overflow-y-auto">
            <div className="bg-slate-50 px-6 py-4 border-b border-slate-100 flex justify-between items-center">
              <h3 className="font-bold text-slate-900 text-base">Registrar Novo Processo Judicial/Administrativo</h3>
              <button 
                onClick={() => setIsNewProcModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-150 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateProcess} className="p-6 space-y-6">
              {formError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg text-xs font-semibold">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Número do Processo *</label>
                  <input 
                    type="text"
                    required
                    placeholder="0001234-56.2026.8.08.0001"
                    value={number}
                    onChange={(e) => setNumber(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Cliente Vinculado *</label>
                  <select
                    required
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                  >
                    {clients.map(c => (
                      <option key={c.id} value={c.id}>{c.name} ({c.document})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Área do Direito</label>
                  <select
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                  >
                    <option value="Direito Cível">Direito Cível</option>
                    <option value="Direito Tributário">Direito Tributário</option>
                    <option value="Direito do Trabalho">Direito do Trabalho</option>
                    <option value="Direito de Família">Direito de Família</option>
                    <option value="Direito Penal">Direito Penal</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Tribunal Competente *</label>
                  <input 
                    type="text"
                    required
                    placeholder="TJMG, TRF1, TRT2, STJ"
                    value={court}
                    onChange={(e) => setCourt(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Vara / Órgão Julgador *</label>
                  <input 
                    type="text"
                    required
                    placeholder="2ª Vara Cível, 10ª Vara Federal"
                    value={office}
                    onChange={(e) => setOffice(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Comarca / Cidade</label>
                  <input 
                    type="text"
                    placeholder="Belo Horizonte - MG"
                    value={comarca}
                    onChange={(e) => setComarca(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Instância Julgadora</label>
                  <select
                    value={instance}
                    onChange={(e) => setInstance(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                  >
                    <option value="1ª Instância">1ª Instância</option>
                    <option value="2ª Instância">2ª Instância (TJ/TRF)</option>
                    <option value="Instância Superior">Instância Superior (STJ/STF)</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Classe Processual</label>
                  <input 
                    type="text"
                    placeholder="Procedimento Comum Cível"
                    value={classProc}
                    onChange={(e) => setClassProc(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Assunto Principal</label>
                  <input 
                    type="text"
                    placeholder="Indenização por danos morais"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Polo do Cliente</label>
                  <select
                    value={clientPolo}
                    onChange={(e) => setClientPolo(e.target.value as any)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                  >
                    <option value="Ativo">Ativo (Autor / Requerente)</option>
                    <option value="Passivo">Passivo (Réu / Requerido)</option>
                    <option value="Terceiro">Terceiro Interessado</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Parte Contrária</label>
                  <input 
                    type="text"
                    placeholder="Supermercado TodoDia S/A"
                    value={contraryParty}
                    onChange={(e) => setContraryParty(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">CPF/CNPJ da Parte Contrária</label>
                  <input
                    type="text"
                    value={contraryPartyDocument}
                    onChange={(e) => setContraryPartyDocument(e.target.value)}
                    maxLength={18}
                    placeholder="Opcional"
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Advogado Responsável</label>
                  <input
                    type="text"
                    value={responsibleLawyer}
                    onChange={(e) => setResponsibleLawyer(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Data de Distribuição</label>
                  <input 
                    type="date"
                    value={distributionDate}
                    onChange={(e) => setDistributionDate(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Valor da Causa (R$)</label>
                  <input 
                    type="number"
                    step="0.01"
                    placeholder="50000.00"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Status Inicial</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as any)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                  >
                    <option value="Em andamento">Em andamento</option>
                    <option value="Aguardando decisão">Aguardando decisão</option>
                    <option value="Aguardando providência">Aguardando providência</option>
                    <option value="Suspenso">Suspenso</option>
                    <option value="Encerrado">Encerrado</option>
                    <option value="Arquivado">Arquivado</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Prioridade</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as any)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                  >
                    <option value="Baixa">Baixa</option>
                    <option value="Média">Média</option>
                    <option value="Alta">Alta</option>
                    <option value="Urgente">Urgente</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 flex items-center gap-2 mb-2">
                  <input 
                    type="checkbox"
                    checked={confidential}
                    onChange={(e) => setConfidential(e.target.checked)}
                    className="rounded text-blue-600 focus:ring-0 w-4 h-4 cursor-pointer"
                  />
                  Segredo de Justiça (Confidencialidade máxima no sistema)
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Fase Processual</label>
                  <select
                    value={phase}
                    onChange={(e) => setPhase(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  >
                    <option value="">Não informada</option>
                    <option value="Conhecimento">Conhecimento</option>
                    <option value="Instrução">Instrução</option>
                    <option value="Sentença">Sentença</option>
                    <option value="Recursal">Recursal</option>
                    <option value="Cumprimento de sentença">Cumprimento de sentença</option>
                    <option value="Execução">Execução</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Link de consulta processual</label>
                  <input
                    type="url"
                    value={externalUrl}
                    onChange={(e) => setExternalUrl(e.target.value)}
                    placeholder="https://... (informado manualmente)"
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Link da pasta no Google Drive</label>
                <input
                  type="url"
                  value={driveUrl}
                  onChange={(e) => setDriveUrl(e.target.value)}
                  placeholder="https://drive.google.com/drive/folders/..."
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Observações Iniciais</label>
                <textarea 
                  value={observations}
                  onChange={(e) => setObservations(e.target.value)}
                  placeholder="Relatório circunstanciado ou particularidades do caso..."
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  rows={3}
                />
              </div>

              <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setIsNewProcModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingProc}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-lg text-xs font-bold cursor-pointer"
                >
                  {isSubmittingProc ? 'Salvando...' : 'Salvar e Registrar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT PROCESS MODAL */}
      {isEditProcModalOpen && (
        <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-3xl w-full max-h-[90vh] overflow-y-auto">
            <div className="bg-slate-50 px-6 py-4 border-b border-slate-100 flex justify-between items-center">
              <h3 className="font-bold text-slate-900 text-base">Editar Informações Processuais</h3>
              <button 
                onClick={() => setIsEditProcModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-150 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveEditProcess} className="p-6 space-y-6">
              {formError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg text-xs font-semibold">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Número do Processo</label>
                  <input 
                    type="text"
                    required
                    value={number}
                    onChange={(e) => setNumber(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-mono text-slate-600"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Cliente Vinculado</label>
                  <select
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-600"
                  >
                    {clients.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Área do Direito</label>
                  <select
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                  >
                    <option value="Direito Cível">Direito Cível</option>
                    <option value="Direito Tributário">Direito Tributário</option>
                    <option value="Direito do Trabalho">Direito do Trabalho</option>
                    <option value="Direito de Família">Direito de Família</option>
                    <option value="Direito Penal">Direito Penal</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Tribunal Competente</label>
                  <input 
                    type="text"
                    required
                    value={court}
                    onChange={(e) => setCourt(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Vara / Órgão Julgador</label>
                  <input 
                    type="text"
                    required
                    value={office}
                    onChange={(e) => setOffice(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Comarca / Cidade</label>
                  <input 
                    type="text"
                    value={comarca}
                    onChange={(e) => setComarca(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Instância</label>
                  <select
                    value={instance}
                    onChange={(e) => setInstance(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  >
                    <option value="1ª Instância">1ª Instância</option>
                    <option value="2ª Instância">2ª Instância</option>
                    <option value="Instância Superior">Instância Superior</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Classe Processual</label>
                  <input 
                    type="text"
                    value={classProc}
                    onChange={(e) => setClassProc(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Assunto</label>
                  <input 
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Polo do Cliente</label>
                  <select
                    value={clientPolo}
                    onChange={(e) => setClientPolo(e.target.value as any)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  >
                    <option value="Ativo">Ativo</option>
                    <option value="Passivo">Passivo</option>
                    <option value="Terceiro">Terceiro</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Parte Contrária</label>
                  <input 
                    type="text"
                    value={contraryParty}
                    onChange={(e) => setContraryParty(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">CPF/CNPJ da Parte Contrária</label>
                  <input
                    type="text"
                    value={contraryPartyDocument}
                    onChange={(e) => setContraryPartyDocument(e.target.value)}
                    maxLength={18}
                    placeholder="Opcional"
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Advogado Responsável</label>
                  <input
                    type="text"
                    value={responsibleLawyer}
                    onChange={(e) => setResponsibleLawyer(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Distribuição</label>
                  <input 
                    type="date"
                    value={distributionDate}
                    onChange={(e) => setDistributionDate(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Valor da Causa (R$)</label>
                  <input 
                    type="number"
                    step="0.01"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as any)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  >
                    <option value="Em andamento">Em andamento</option>
                    <option value="Aguardando decisão">Aguardando decisão</option>
                    <option value="Aguardando providência">Aguardando providência</option>
                    <option value="Suspenso">Suspenso</option>
                    <option value="Encerrado">Encerrado</option>
                    <option value="Arquivado">Arquivado</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Prioridade</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as any)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  >
                    <option value="Baixa">Baixa</option>
                    <option value="Média">Média</option>
                    <option value="Alta">Alta</option>
                    <option value="Urgente">Urgente</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 flex items-center gap-2 mb-2">
                  <input 
                    type="checkbox"
                    checked={confidential}
                    onChange={(e) => setConfidential(e.target.checked)}
                    className="rounded text-blue-600 focus:ring-0 w-4 h-4 cursor-pointer"
                  />
                  Segredo de Justiça (Confidencialidade máxima no sistema)
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Fase Processual</label>
                  <select
                    value={phase}
                    onChange={(e) => setPhase(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  >
                    <option value="">Não informada</option>
                    <option value="Conhecimento">Conhecimento</option>
                    <option value="Instrução">Instrução</option>
                    <option value="Sentença">Sentença</option>
                    <option value="Recursal">Recursal</option>
                    <option value="Cumprimento de sentença">Cumprimento de sentença</option>
                    <option value="Execução">Execução</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Link de consulta processual</label>
                  <input
                    type="url"
                    value={externalUrl}
                    onChange={(e) => setExternalUrl(e.target.value)}
                    placeholder="https://... (informado manualmente)"
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Link da pasta no Google Drive</label>
                <input
                  type="url"
                  value={driveUrl}
                  onChange={(e) => setDriveUrl(e.target.value)}
                  placeholder="https://drive.google.com/drive/folders/..."
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Observações Gerais</label>
                <textarea 
                  value={observations}
                  onChange={(e) => setObservations(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  rows={3}
                />
              </div>

              <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setIsEditProcModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingProc}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-lg text-xs font-bold cursor-pointer"
                >
                  {isSubmittingProc ? 'Salvando...' : 'Salvar Alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* NEW MOVEMENT MODAL */}
      {isNewMovModalOpen && (
        <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-lg w-full max-h-[92vh] overflow-y-auto">
            <div className="bg-slate-50 px-6 py-4 border-b border-slate-100 flex justify-between items-center">
              <h3 className="font-bold text-slate-900 text-base">Inserir Lançamento de Andamento</h3>
              <button 
                onClick={() => setIsNewMovModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateMovement} onKeyDown={handleNewMovementKeyDown} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg text-xs font-semibold">
                  {formError}
                </div>
              )}

              <div className="text-xs">
                <MovementAssistant
                  state={movAssistant}
                  onChange={setMovAssistant}
                  onApplyTemplate={handleApplyMovementTemplate}
                  processNumber={selectedProcess?.number}
                  processCourt={selectedProcess?.court}
                  movementDate={movDate}
                  duplicateOf={findDuplicateMovement(movements, {
                    processId: selectedProcessId || undefined,
                    date: movDate,
                    title: movTitle
                  })}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Data da Ocorrência *</label>
                <input 
                  type="date"
                  required
                  value={movDate}
                  onChange={(e) => setMovDate(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Título do Andamento *</label>
                <input 
                  type="text"
                  required
                  placeholder="Ex: Petição inicial protocolizada, Decisão interlocutória proferida"
                  value={movTitle}
                  onChange={(e) => setMovTitle(e.target.value)}
                  autoFocus
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Tipo de Evento</label>
                <select
                  value={movType}
                  onChange={(e) => setMovType(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                >
                  <option value="Petição">Petição</option>
                  <option value="Decisão">Decisão</option>
                  <option value="Despacho">Despacho</option>
                  <option value="Sentença">Sentença</option>
                  <option value="Audiência">Audiência</option>
                  <option value="Intimação">Intimação</option>
                  <option value="Protocolo">Protocolo</option>
                  <option value="Prazo">Prazo</option>
                  <option value="Movimentação">Movimentação</option>
                  <option value="Outros">Outros</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Descrição Explicativa *</label>
                <textarea 
                  required
                  rows={3}
                  placeholder="Detalhe o teor da publicação ou andamento processual de forma que as partes compreendam..."
                  value={movDescription}
                  onChange={(e) => setMovDescription(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Observações Internas (Não visível ao cliente)</label>
                <textarea 
                  rows={2}
                  placeholder="Estratégias ou providências internas..."
                  value={movObservations}
                  onChange={(e) => setMovObservations(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                />
              </div>

              <MovementActionFields
                value={movAction}
                onChange={setMovAction}
                suggestedDueDate={resolveActiveDeadline(movAssistant, movDate, selectedProcess?.number, selectedProcess?.court)?.dueISO ?? null}
              />

              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
                <label className="text-xs font-bold text-slate-600 flex items-center gap-2 cursor-pointer">
                  <input 
                    type="checkbox"
                    checked={movVisibleToClient}
                    onChange={(e) => setMovVisibleToClient(e.target.checked)}
                    className="rounded text-blue-600 focus:ring-0 w-4 h-4"
                  />
                  Tornar este andamento visível ao cliente no Portal Público
                </label>
                <p className="text-[11px] text-slate-500 mt-1.5 pl-6">
                  Andamentos marcados como públicos ficam visíveis a quem possuir o link ativo do portal (exceto processos em Segredo de Justiça).
                </p>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
                <span className="hidden sm:inline mr-auto text-[10px] text-slate-400">
                  <kbd className="px-1 py-0.5 border border-slate-300 rounded bg-slate-50 font-mono">Ctrl</kbd>+
                  <kbd className="px-1 py-0.5 border border-slate-300 rounded bg-slate-50 font-mono">Enter</kbd> salva ·{' '}
                  <kbd className="px-1 py-0.5 border border-slate-300 rounded bg-slate-50 font-mono">Esc</kbd> fecha
                </span>
                <button
                  type="button"
                  onClick={() => setIsNewMovModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingMov}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-lg text-xs font-bold cursor-pointer transition-colors"
                >
                  {isSubmittingMov ? 'Salvando...' : 'Salvar Andamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Editar Andamento Processual */}
      {isEditMovModalOpen && editingMovement && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs text-left animate-fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Edit size={16} className="text-blue-600" />
                Editar Andamento Processual
              </h3>
              <button 
                onClick={() => {
                  setIsEditMovModalOpen(false);
                  setEditingMovement(null);
                }}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {formError && (
              <div className="p-3 bg-red-50 text-red-700 rounded-lg text-xs font-semibold border border-red-200 flex items-center gap-2">
                <AlertTriangle size={14} />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveEditMovement} className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Data da Movimentação *</label>
                  <input 
                    type="date"
                    required
                    value={movDate}
                    onChange={(e) => setMovDate(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-500 block mb-1">Tipo de Andamento *</label>
                  <select
                    value={movType}
                    onChange={(e) => setMovType(e.target.value)}
                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm cursor-pointer"
                  >
                    <option value="Petição">Petição</option>
                    <option value="Decisão">Decisão / Julgamento</option>
                    <option value="Despacho">Despacho</option>
                    <option value="Sentença">Sentença</option>
                    <option value="Intimação">Intimação / Citação</option>
                    <option value="Audiência">Audiência</option>
                    <option value="Prazo">Prazo Processual</option>
                    <option value="Outro">Outro</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Título do Andamento *</label>
                <input 
                  type="text"
                  required
                  placeholder="Ex: Petição de Réplica Protocolada"
                  value={movTitle}
                  onChange={(e) => setMovTitle(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-semibold"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Descrição Explicativa *</label>
                <textarea 
                  required
                  rows={3}
                  value={movDescription}
                  onChange={(e) => setMovDescription(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm leading-relaxed"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Observações Internas (Não visível ao cliente)</label>
                <textarea 
                  rows={2}
                  placeholder="Anotações internas estratégicas confidenciais..."
                  value={movObservations}
                  onChange={(e) => setMovObservations(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                />
              </div>

              <MovementActionFields
                value={movAction}
                onChange={setMovAction}
                allowCreateTask={false}
                showStatus
              />

              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
                <label className="text-xs font-bold text-slate-600 flex items-center gap-2 cursor-pointer">
                  <input 
                    type="checkbox"
                    checked={movVisibleToClient}
                    onChange={(e) => setMovVisibleToClient(e.target.checked)}
                    className="rounded text-blue-600 focus:ring-0 w-4 h-4"
                  />
                  Tornar este andamento visível ao cliente no Portal Público
                </label>
                <p className="text-[11px] text-slate-500 mt-1.5 pl-6">
                  Andamentos marcados como públicos ficam visíveis a quem possuir o link ativo do portal (exceto processos em Segredo de Justiça).
                </p>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    if (editingMovement) {
                      setIsEditMovModalOpen(false);
                      handleOpenWhatsAppModal({
                        ...editingMovement,
                        date: movDate,
                        title: movTitle,
                        description: movDescription,
                        type: movType,
                        visibleToClient: movVisibleToClient,
                        observations: movObservations
                      });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 cursor-pointer transition-colors"
                  title="Enviar atualização ao cliente via WhatsApp"
                >
                  <MessageCircle size={13} className="text-emerald-600" />
                  <span>Enviar ao Cliente (WhatsApp)</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditMovModalOpen(false);
                      setEditingMovement(null);
                    }}
                    className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingMov}
                    className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-lg text-xs font-bold cursor-pointer"
                  >
                    {isSubmittingMov ? 'Salvando...' : 'Salvar Alterações'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmação de Exclusão de Processo */}
      <ConfirmModal
        isOpen={!!deletingProcessId}
        title="Excluir Processo Judicial"
        message="Tem certeza que deseja remover este processo definitivamente?"
        details="Atenção: Todos os andamentos, tarefas vinculadas, agendamentos e links do portal deste processo também serão removidos."
        confirmLabel="Sim, Excluir Processo"
        onConfirm={async () => {
          if (deletingProcessId) {
            const ok = await onDeleteProcess(deletingProcessId);
            if (ok !== false) {
              setSelectedProcessId(null);
            }
            setDeletingProcessId(null);
          }
        }}
        onCancel={() => setDeletingProcessId(null)}
      />

      {/* Confirmação de Exclusão de Andamento */}
      <ConfirmModal
        isOpen={!!deletingMovementId}
        title="Excluir Andamento Processual"
        message="Tem certeza que deseja excluir esta movimentação processual?"
        details="Este andamento deixará de ser exibido na timeline dos autos e no Portal do Cliente (caso estivesse visível)."
        confirmLabel="Sim, Excluir Andamento"
        onConfirm={async () => {
          if (deletingMovementId) {
            await onDeleteMovement(deletingMovementId);
            setDeletingMovementId(null);
          }
        }}
        onCancel={() => setDeletingMovementId(null)}
      />

      <ConfirmModal
        isOpen={!!revokingLinkId}
        title="Revogar Link do Portal do Cliente"
        message="Tem certeza que deseja revogar o link de acesso deste cliente?"
        details="O cliente perderá o acesso imediatamente e o link atual deixará de funcionar. Você poderá gerar um novo link depois."
        confirmLabel="Sim, Revogar Link"
        onConfirm={async () => {
          if (revokingLinkId) {
            const linkId = revokingLinkId;
            setRevokingLinkId(null);
            await handlePortalRevokeLocked(linkId);
          }
        }}
        onCancel={() => setRevokingLinkId(null)}
      />

      {/* Modal de Compartilhamento via WhatsApp */}
      <WhatsAppShareModal
        isOpen={isWhatsAppModalOpen}
        onClose={() => {
          setIsWhatsAppModalOpen(false);
          setWhatsAppMovement(null);
        }}
        movement={whatsAppMovement}
        client={selectedClient || null}
        process={selectedProcess}
        caseFolder={cases.find(c => c.id === selectedProcess?.caseId || c.processIds.includes(selectedProcess?.id || '')) || null}
        lawyerName={selectedProcess?.responsibleLawyerName || currentUser.name}
        onUpdateClient={onUpdateClient}
        onRecordSent={onRecordWhatsAppSent}
      />
    </div>
  );
}
