import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { 
  Client, Process, ProcessMovement, Task, CalendarEvent, 
  FinancialTransaction, HonorariumContract, HonorariumPaymentRecord, User, AuditLog, Notification, 
  OfficeSettings, ClientPortalLink, CaseFolder 
} from './types';
import { 
  INITIAL_SETTINGS, INITIAL_USERS, INITIAL_CLIENTS, 
  INITIAL_PROCESSES, INITIAL_CASES, INITIAL_MOVEMENTS, 
  INITIAL_TASKS, INITIAL_EVENTS, INITIAL_TRANSACTIONS, 
  INITIAL_AUDIT_LOGS, INITIAL_NOTIFICATIONS, 
  getStoredEntity, persistenceManager, demoOnly 
} from './services/db';
import {
  BatchWriteOperation,
  executeConfirmedMutation,
  appendAuditLogAsync,
  formatPersistenceErrorMessage
} from './services/persistence';
import { 
  getActiveSession, saveSession, clearSession,  
} from './services/auth';
import { 
  canGeneratePortalLinkForProcess,
  createPortalLink,
  extractPortalTokenFromBrowserLocation,
  isConfidentialProcessUpdateInFlight,
  updateProcessWithConfidentialRevocationAsync
} from './services/portalService';
import { getClientLinkedRecordCounts, getProcessesLinkedToCase } from './services/relationshipIntegrity';
import {
  generateUniqueMovementId
} from './services/movementIdGenerator';
import { 
  DatabaseSnapshot, 
  createExportBackup, 
  downloadBackupPackage, 
  applyImportedSnapshotAsync, 
  restorePreImportSafetyBackup 
} from './services/dataBackupService';

import { 
  subscribeToAuthState, 
  evaluateUserClaims, 
  logoutUser, 
  auth,
  db,
  AuthAuthorizationState 
} from './services/firebaseAuth';

// Component Imports
import Login from './components/Login';
import Dashboard from './components/Dashboard';
import ConfirmModal from './components/ConfirmModal';
import { ScreenLoading, SidebarBtn } from './components/AppChrome';
import { resolveRecordRelations as resolveRelations, RecordRelationInput } from './services/recordRelations';

// Telas carregadas sob demanda: o primeiro carregamento (login + painel) fica bem menor.
const Clients = lazy(() => import('./components/Clients'));
const Processes = lazy(() => import('./components/Processes'));
const CaseFolderView = lazy(() => import('./components/CaseFolderView'));
const Tasks = lazy(() => import('./components/Tasks'));
const CalendarView = lazy(() => import('./components/CalendarView'));
const Financial = lazy(() => import('./components/Financial'));
const HonorariumContracts = lazy(() => import('./components/HonorariumContracts'));
const FinancialReports = lazy(() => import('./components/FinancialReports'));
const AuditLogs = lazy(() => import('./components/AuditLogs'));
const Configuracoes = lazy(() => import('./components/Configuracoes'));
const PortalPublicRoute = lazy(() => import('./components/PortalPublicRoute'));
const SeedDemoModal = lazy(() => import('./components/SeedDemoModal'));
import { SeedExecutionResult } from './services/seedService';

// Icons
import { getToday } from './services/clock';
import { taskStatusFromActionStatus, actionStatusFromTaskStatus, openTasksForMovement, completeTaskFields } from './services/movementActions';
import { 
  Scale, Users, Briefcase, CheckSquare, Calendar as CalendarIcon, 
  DollarSign, FileText, BarChart, Bell, Search, Menu, X, 
  LogOut, ShieldAlert, RefreshCw, CheckCircle, AlertCircle, Settings as SettingsIcon,
  UserCheck, Download, FolderKanban, Loader2
} from 'lucide-react';

export default function App() {
  // Database States
  const [settings, setSettings] = useState<OfficeSettings>(() => getStoredEntity('settings', INITIAL_SETTINGS));
  const [users, setUsers] = useState<User[]>(() => getStoredEntity('users', demoOnly(INITIAL_USERS)));
  const [clients, setClients] = useState<Client[]>(() => getStoredEntity('clients', demoOnly(INITIAL_CLIENTS)));
  const [cases, setCases] = useState<CaseFolder[]>(() => getStoredEntity('cases', demoOnly(INITIAL_CASES)));
  const [processes, setProcesses] = useState<Process[]>(() => getStoredEntity('processes', demoOnly(INITIAL_PROCESSES)));
  const [movements, setMovements] = useState<ProcessMovement[]>(() => getStoredEntity('movements', demoOnly(INITIAL_MOVEMENTS)));
  const [portalLinks, setPortalLinks] = useState<ClientPortalLink[]>(() => getStoredEntity('portal_links', []));
  const [tasks, setTasks] = useState<Task[]>(() => getStoredEntity('tasks', demoOnly(INITIAL_TASKS)));
  const [events, setEvents] = useState<CalendarEvent[]>(() => getStoredEntity('events', demoOnly(INITIAL_EVENTS)));
  const [transactions, setTransactions] = useState<FinancialTransaction[]>(() => getStoredEntity('transactions', demoOnly(INITIAL_TRANSACTIONS)));
  const [honorariumContracts, setHonorariumContracts] = useState<HonorariumContract[]>(() => getStoredEntity('honorarium_contracts', []));
  const [logs, setLogs] = useState<AuditLog[]>(() => getStoredEntity('logs', demoOnly(INITIAL_AUDIT_LOGS)));
  const [notifications, setNotifications] = useState<Notification[]>(() => getStoredEntity('notifications', demoOnly(INITIAL_NOTIFICATIONS)));

  // Resolve e valida os vínculos entre cliente, caso e processo antes de persistir
  // tarefas, eventos e lançamentos. Também completa vínculos inferíveis sem
  // alterar registros históricos já existentes.
  const resolveRecordRelations = <T extends RecordRelationInput>(input: T) =>
    resolveRelations(input, { cases, processes, clients });

  // Selection states
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);

  // Estados oficiais do Firebase Authentication & Autorização Zero-Trust
  const [isAuthChecking, setIsAuthChecking] = useState<boolean>(true);
  const [firebaseAuthState, setFirebaseAuthState] = useState<AuthAuthorizationState | null>(null);
  const [isRefreshingClaims, setIsRefreshingClaims] = useState<boolean>(false);

  // Estados de Hidratação do Cloud Firestore (Etapa 4.1.34)
  const [isDataHydrating, setIsDataHydrating] = useState<boolean>(false);
  const [isDataHydrated, setIsDataHydrated] = useState<boolean>(false);
  const [hydrationError, setHydrationError] = useState<string | null>(null);
  const hasHydratedRef = useRef<boolean>(false);

  // Usuário ativo no sistema (somente populado se o Firebase confirmar a claim 'owner: true')
  const [currentUser, setCurrentUser] = useState<User | null>(null);

  // Navigation & Tab state
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [activePortalToken, setActivePortalToken] = useState<string | null>(null);

  // Global Search states
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    clients: Client[];
    cases: CaseFolder[];
    processes: Process[];
    tasks: Task[];
  }>({ clients: [], cases: [], processes: [], tasks: [] });
  const [searchFocused, setSearchFocused] = useState(false);

  // Notification Drawer state
  const [notifOpen, setNotifOpen] = useState(false);

  // Toast Feedback Alert
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(null);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [isSeedModalOpen, setIsSeedModalOpen] = useState(false);

  const handleSeedSuccess = async (seedResult: SeedExecutionResult) => {
    showToast(`Carga de dados de demonstração concluída (${seedResult.insertedCount} inseridos, ${seedResult.updatedCount} preservados).`, 'success');
    if (currentUser) {
      await runFirestoreHydration(currentUser);
    }
  };

  // Extrator robusto de token de acompanhamento a partir de Hash, Path ou Query String
  // Permite acesso público direto ao Portal do Cliente sem acionar o guardião de login administrativo
  useEffect(() => {
    const detectPortalRoute = () => {
      setActivePortalToken(extractPortalTokenFromBrowserLocation(window.location));
    };

    window.addEventListener('hashchange', detectPortalRoute);
    window.addEventListener('popstate', detectPortalRoute);
    detectPortalRoute();

    return () => {
      window.removeEventListener('hashchange', detectPortalRoute);
      window.removeEventListener('popstate', detectPortalRoute);
    };
  }, []);

  // Nota arquitetural (Etapa 4.1.48 + 4.1.50):
  // Toda criação, atualização e exclusão persiste diretamente no Cloud Firestore
  // via createDocAsync / updateDocAsync / deleteDocAsync / commitBatchAsync.
  // O Portal do Cliente consulta diretamente o Cloud Firestore via Netlify Function (/api/portal/:token),
  // eliminando sincronização secundária e stores locais em JSON.

  const showToast = (message: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  // Helper de registro de auditoria pontual e append-only (Etapa 4.1.48)
  const logAudit = async (
    action: string,
    entity: string,
    details: string,
    entityId?: string,
    changes?: string
  ): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const persistedLog = await appendAuditLogAsync(
        persistenceManager,
        persistenceManager.getMode() !== 'firestore' || hasHydratedRef.current,
        {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action,
          entity,
          entityId,
          details,
          changes
        }
      );
      setLogs(prev => [persistedLog, ...prev]);
      return true;
    } catch (err: any) {
      console.error('[LexFlow Audit Persistence Error]:', err);
      showToast(
        formatPersistenceErrorMessage(err, 'Falha ao gravar registro de auditoria no Cloud Firestore.'),
        'error'
      );
      return false;
    }
  };

  // Hidratação segura dos dados do Cloud Firestore para o proprietário autenticado
  const runFirestoreHydration = useCallback(async (ownerUser: User) => {
    setIsDataHydrating(true);
    setHydrationError(null);
    try {
      // Ativa explicitamente o adaptador Firestore no gerenciador singleton
      persistenceManager.useFirestoreAdapter(db);

      // Executa a hidratação remota de todas as coleções autorizadas
      const data = await persistenceManager.hydrateAll(INITIAL_SETTINGS);
      if (data) {
        if (data.settings) setSettings(data.settings);
        if (Array.isArray(data.users) && data.users.length > 0) {
          setUsers(data.users);
        } else {
          setUsers([ownerUser]);
        }
        setClients(data.clients || []);
        setCases(data.cases || []);
        setProcesses(data.processes || []);
        setMovements(data.movements || []);
        setPortalLinks(data.portalLinks || []);
        setTasks(data.tasks || []);
        setEvents(data.events || []);
        setTransactions(data.transactions || []);
        setHonorariumContracts(data.honorariumContracts || []);
        setLogs(data.logs || []);
        setNotifications(data.notifications || []);
      }

      hasHydratedRef.current = true;
      setIsDataHydrated(true);
      console.log('[LexFlow Persistence] Hidratação remota do Cloud Firestore concluída com sucesso.');
    } catch (err: any) {
      console.error('[LexFlow Persistence Error] Falha na hidratação remota do Firestore:', err);
      hasHydratedRef.current = false;
      setIsDataHydrated(false);
      setHydrationError(
        formatPersistenceErrorMessage(
          err,
          'Falha ao sincronizar dados com o Cloud Firestore. Verifique a conexão e permissões do projeto.'
        )
      );
    } finally {
      setIsDataHydrating(false);
    }
  }, []);

  // Monitoramento oficial do ciclo de vida da sessão via Firebase Authentication
  useEffect(() => {
    const unsubscribe = subscribeToAuthState(async (fbUser) => {
      if (!fbUser) {
        setFirebaseAuthState(null);
        setCurrentUser(null);
        hasHydratedRef.current = false;
        setIsDataHydrated(false);
        setIsAuthChecking(false);
        persistenceManager.useLocalAdapter();
        return;
      }

      try {
        const authState = await evaluateUserClaims(fbUser);
        setFirebaseAuthState(authState);

        if (authState.isOwner) {
          // Usuário autenticado com credencial criptográfica de Proprietário (owner: true e email_verified: true)
          const ownerUser: User = {
            id: fbUser.uid,
            name: fbUser.displayName || 'Advogado Proprietário',
            email: fbUser.email || '',
            role: 'Administrador',
            status: 'Ativo',
            createdAt: new Date().toISOString()
          };
          saveSession(ownerUser);
          setCurrentUser(ownerUser);

          // Dispara hidratação remota do Firestore com fail-closed
          await runFirestoreHydration(ownerUser);
        } else {
          // Autenticado no Google, porém sem a custom claim 'owner: true'
          // Bloqueia acesso ao painel do escritório conforme princípio Zero-Trust
          clearSession();
          setCurrentUser(null);
          hasHydratedRef.current = false;
          setIsDataHydrated(false);
          persistenceManager.useLocalAdapter();
        }
      } catch (err) {
        console.error('[LexFlow Firebase Auth] Erro ao avaliar credenciais do usuário:', err);
        setFirebaseAuthState(null);
        setCurrentUser(null);
        hasHydratedRef.current = false;
        setIsDataHydrated(false);
        persistenceManager.useLocalAdapter();
      } finally {
        setIsAuthChecking(false);
      }
    });

    return () => unsubscribe();
  }, [runFirestoreHydration]);

  // Revalidação manual de Custom Claims pelo usuário
  const handleRefreshClaims = async () => {
    if (!auth.currentUser) return;
    setIsRefreshingClaims(true);
    try {
      const state = await evaluateUserClaims(auth.currentUser);
      setFirebaseAuthState(state);
      if (state.isOwner) {
        const ownerUser: User = {
          id: auth.currentUser.uid,
          name: auth.currentUser.displayName || 'Advogado Proprietário',
          email: auth.currentUser.email || '',
          role: 'Administrador',
          status: 'Ativo',
          createdAt: new Date().toISOString()
        };
        saveSession(ownerUser);
        setCurrentUser(ownerUser);
        showToast('Permissão de Proprietário confirmada com sucesso!', 'success');
        await runFirestoreHydration(ownerUser);
      } else {
        showToast('A conta ainda não possui a claim "owner: true" atribuída pelo backend.', 'info');
      }
    } catch (err: any) {
      showToast(err.message || 'Erro ao consultar permissões.', 'error');
    } finally {
      setIsRefreshingClaims(false);
    }
  };

  // Autenticação: Logout Real no Firebase Auth
  const handleLogout = async () => {
    try {
      await logoutUser();
    } catch (err) {
      console.error('[LexFlow Auth] Erro ao deslogar do Firebase:', err);
    }
    clearSession();
    persistenceManager.useLocalAdapter();
    hasHydratedRef.current = false;
    setIsDataHydrated(false);
    setHydrationError(null);
    setFirebaseAuthState(null);
    setCurrentUser(null);
    showToast('Sessão encerrada com segurança.', 'info');
  };

  // Busca global multientidade
  useEffect(() => {
    if (!globalQuery.trim()) {
      setSearchResults({ clients: [], cases: [], processes: [], tasks: [] });
      return;
    }
    const q = globalQuery.toLowerCase();
    const matchedClients = clients.filter(c => c.name.toLowerCase().includes(q) || c.document.includes(q));
    const matchedCases = cases.filter(c => c.code.toLowerCase().includes(q) || c.title.toLowerCase().includes(q) || c.description.toLowerCase().includes(q));
    const matchedProcesses = processes.filter(p => p.number.includes(q) || p.contraryParty.toLowerCase().includes(q));
    const matchedTasks = tasks.filter(t => t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q));

    setSearchResults({
      clients: matchedClients,
      cases: matchedCases,
      processes: matchedProcesses,
      tasks: matchedTasks
    });
  }, [globalQuery, clients, cases, processes, tasks]);

  // MUTATIONS COM INTEGRIDADE RELACIONAL, RBAC E PERSISTÊNCIA CONFIRMADA (ETAPA 4.1.48)
  const isReadyToPersist = () =>
    persistenceManager.getMode() !== 'firestore' || hasHydratedRef.current;

  // 1. Clientes
  const handleAddClient = async (clientInput: Omit<Client, 'id' | 'createdAt'>): Promise<boolean> => {
    try {
      if (!currentUser) return false;

      // Verificação de Duplicidade: CPF/CNPJ
      const cleanDoc = clientInput.document.replace(/\D/g, '');
      const docExists = clients.some(c => c.document.replace(/\D/g, '') === cleanDoc);
      if (docExists) {
        showToast('Aviso de Duplicidade: Já existe um cliente cadastrado com este documento (CPF/CNPJ).', 'error');
        return false;
      }

      const newClient: Client = {
        ...clientInput,
        id: `cli-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        createdAt: new Date().toISOString()
      };

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.createDocAsync('clients', newClient.id, newClient),
        applyLocalState: () => {
          setClients(prev => [newClient, ...prev]);
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Criação de Cliente',
          entity: 'Cliente',
          entityId: newClient.id,
          details: `Cadastrou o cliente: ${newClient.name} (${newClient.type})`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Cliente cadastrado com sucesso!',
        failureContext: 'Não foi possível salvar o cliente no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleAddClientFromCase = async (clientInput: Omit<Client, 'id' | 'createdAt'>): Promise<Client | undefined> => {
    try {
      if (!currentUser) return undefined;
      const cleanDoc = clientInput.document.replace(/\D/g, '');
      if (clients.some(c => c.document.replace(/\D/g, '') === cleanDoc)) {
        showToast('Já existe um cliente cadastrado com este CPF/CNPJ. Selecione o cadastro existente.', 'error');
        return undefined;
      }
      const newClient: Client = {
        ...clientInput,
        id: `cli-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        createdAt: new Date().toISOString()
      };
      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.createDocAsync('clients', newClient.id, newClient),
        applyLocalState: () => setClients(prev => [newClient, ...prev]),
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Criação de Cliente',
          entity: 'Cliente',
          entityId: newClient.id,
          details: `Cadastrou o cliente ${newClient.name} diretamente pelo módulo Casos.`
        },
        onAuditPersisted: persistedLog => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Cliente cadastrado e disponível para o Caso.',
        failureContext: 'Não foi possível salvar o cliente no Cloud Firestore.'
      });
      return outcome.ok ? newClient : undefined;
    } catch (err: any) {
      showToast(err.message, 'error');
      return undefined;
    }
  };

  const handleUpdateClient = async (updatedClient: Client): Promise<boolean> => {
    try {
      if (!currentUser) return false;

      const existing = clients.find(c => c.id === updatedClient.id);
      const clientWithMeta: Client = {
        ...updatedClient,
        createdAt: existing?.createdAt || updatedClient.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      const deleteFields: string[] = [];
      if (clientWithMeta.type === 'PF') {
        if (clientWithMeta.tradeName === undefined) deleteFields.push('tradeName');
        if (clientWithMeta.representativeName === undefined) deleteFields.push('representativeName');
        if (clientWithMeta.representativeCpf === undefined) deleteFields.push('representativeCpf');
      } else {
        if (clientWithMeta.rg === undefined) deleteFields.push('rg');
        if (clientWithMeta.dob === undefined) deleteFields.push('dob');
      }

      // Campos opcionais limpos no formulário também precisam ser removidos do banco.
      if (clientWithMeta.driveUrl === undefined) deleteFields.push('driveUrl');
      if (clientWithMeta.profession === undefined) deleteFields.push('profession');

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () =>
          persistenceManager.updateDocAsync('clients', clientWithMeta.id, clientWithMeta, {
            deleteFields
          }),
        applyLocalState: () => {
          setClients(prev => prev.map(c => c.id === clientWithMeta.id ? clientWithMeta : c));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Alteração de Cliente',
          entity: 'Cliente',
          entityId: clientWithMeta.id,
          details: `Atualizou dados cadastrais de: ${clientWithMeta.name}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Dados do cliente atualizados.',
        failureContext: 'Não foi possível atualizar os dados do cliente no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleDeleteClient = async (id: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;

      // Integridade relacional: não excluir cliente enquanto houver qualquer registro
      // dependente, inclusive casos arquivados, tarefas sem processo e links do portal.
      const linkedRecords = getClientLinkedRecordCounts({
        clientId: id,
        cases,
        processes,
        tasks,
        events,
        transactions,
        honorariumContracts,
        portalLinks
      });
      const linkedRecordTotal = Object.values(linkedRecords).reduce((sum, count) => sum + count, 0);
      if (linkedRecordTotal > 0) {
        const details = [
          linkedRecords.cases ? `${linkedRecords.cases} caso(s)` : '',
          linkedRecords.processes ? `${linkedRecords.processes} processo(s)` : '',
          linkedRecords.tasks ? `${linkedRecords.tasks} tarefa(s)` : '',
          linkedRecords.events ? `${linkedRecords.events} compromisso(s)` : '',
          linkedRecords.transactions ? `${linkedRecords.transactions} lançamento(s) financeiro(s)` : '',
          linkedRecords.honorariumContracts ? `${linkedRecords.honorariumContracts} contrato(s) de honorários` : '',
          linkedRecords.portalLinks ? `${linkedRecords.portalLinks} link(s) de portal` : ''
        ].filter(Boolean).join(', ');
        showToast(
          `Não é possível excluir este cliente porque existem registros vinculados: ${details}. Preserve esses registros ou desvincule-os antes de excluir o cadastro.`,
          'error'
        );
        return false;
      }

      const clientName = clients.find(c => c.id === id)?.name || 'Cliente';

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.deleteDocAsync('clients', id),
        applyLocalState: () => {
          setClients(prev => prev.filter(c => c.id !== id));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Exclusão de Cliente',
          entity: 'Cliente',
          entityId: id,
          details: `Removeu o cadastro de: ${clientName}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Cliente excluído com sucesso.',
        successToastType: 'info',
        failureContext: 'Não foi possível excluir o cliente do Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 1.1 Casos
  const handleAddCase = async (caseInput: Omit<CaseFolder, 'id' | 'createdAt'>): Promise<boolean> => {
    try {
      if (!currentUser) return false;

      const newCase: CaseFolder = {
        ...caseInput,
        id: `case-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        createdAt: new Date().toISOString()
      };

      const ops: BatchWriteOperation[] = [
        { type: 'create', collection: 'cases', docId: newCase.id, data: newCase }
      ];
      if (newCase.processIds && newCase.processIds.length > 0) {
        for (const procId of newCase.processIds) {
          ops.push({
            type: 'update',
            collection: 'processes',
            docId: procId,
            data: { caseId: newCase.id }
          });
        }
      }

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.commitBatchAsync(ops),
        applyLocalState: () => {
          setCases(prev => [newCase, ...prev]);
          if (newCase.processIds && newCase.processIds.length > 0) {
            setProcesses(prev => prev.map(p =>
              newCase.processIds.includes(p.id) ? { ...p, caseId: newCase.id } : p
            ));
          }
        },
        applyPartialState: (details) => {
          const caseConfirmed = details.confirmedOperations.some(
            op => op.collection === 'cases' && op.docId === newCase.id
          );
          if (caseConfirmed) {
            setCases(prev => [newCase, ...prev]);
          }
          const confirmedProcIds = new Set(
            details.confirmedOperations
              .filter(op => op.collection === 'processes')
              .map(op => op.docId)
          );
          if (confirmedProcIds.size > 0) {
            setProcesses(prev => prev.map(p =>
              confirmedProcIds.has(p.id) ? { ...p, caseId: newCase.id } : p
            ));
          }
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Criação de Caso',
          entity: 'Caso',
          entityId: newCase.id,
          details: `Criou o caso [${newCase.code}] "${newCase.title}"`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Caso cadastrado com sucesso!',
        failureContext: 'Não foi possível salvar o Caso no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleUpdateCase = async (updatedCase: CaseFolder): Promise<boolean> => {
    try {
      if (!currentUser) return false;

      const existing = cases.find(c => c.id === updatedCase.id);
      const caseWithMeta: CaseFolder = {
        ...updatedCase,
        createdAt: existing?.createdAt || updatedCase.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      const ops: BatchWriteOperation[] = [
        {
          type: 'update',
          collection: 'cases',
          docId: caseWithMeta.id,
          data: caseWithMeta,
          deleteFields: caseWithMeta.estimatedValue === undefined ? ['estimatedValue'] : undefined
        }
      ];

      if (caseWithMeta.processIds) {
        for (const p of processes) {
          if (caseWithMeta.processIds.includes(p.id)) {
            if (p.caseId !== caseWithMeta.id) {
              ops.push({
                type: 'update',
                collection: 'processes',
                docId: p.id,
                data: { caseId: caseWithMeta.id }
              });
            }
          } else if (p.caseId === caseWithMeta.id) {
            ops.push({
              type: 'update',
              collection: 'processes',
              docId: p.id,
              data: {},
              deleteFields: ['caseId']
            });
          }
        }
      }

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.commitBatchAsync(ops),
        applyLocalState: () => {
          setCases(prev => prev.map(c => c.id === caseWithMeta.id ? caseWithMeta : c));
          if (caseWithMeta.processIds) {
            setProcesses(prev => prev.map(p => {
              if (caseWithMeta.processIds.includes(p.id)) {
                return { ...p, caseId: caseWithMeta.id };
              } else if (p.caseId === caseWithMeta.id) {
                return { ...p, caseId: undefined };
              }
              return p;
            }));
          }
        },
        applyPartialState: (details) => {
          if (details.confirmedOperations.some(op => op.collection === 'cases' && op.docId === caseWithMeta.id)) {
            setCases(prev => prev.map(c => c.id === caseWithMeta.id ? caseWithMeta : c));
          }
          const confirmedProcIds = new Set(
            details.confirmedOperations
              .filter(op => op.collection === 'processes')
              .map(op => op.docId)
          );
          if (confirmedProcIds.size > 0 && caseWithMeta.processIds) {
            setProcesses(prev => prev.map(p => {
              if (!confirmedProcIds.has(p.id)) return p;
              if (caseWithMeta.processIds.includes(p.id)) {
                return { ...p, caseId: caseWithMeta.id };
              }
              if (p.caseId === caseWithMeta.id) {
                return { ...p, caseId: undefined };
              }
              return p;
            }));
          }
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: existing?.isArchived !== caseWithMeta.isArchived
            ? (caseWithMeta.isArchived ? 'Arquivamento de Caso' : 'Desarquivamento de Caso')
            : 'Alteração de Caso',
          entity: 'Caso',
          entityId: caseWithMeta.id,
          details: existing?.isArchived !== caseWithMeta.isArchived
            ? `${caseWithMeta.isArchived ? 'Arquivou' : 'Desarquivou'} o caso [${caseWithMeta.code}] "${caseWithMeta.title}"`
            : `Atualizou os dados do caso [${caseWithMeta.code}] "${caseWithMeta.title}"`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: existing?.isArchived !== caseWithMeta.isArchived
          ? (caseWithMeta.isArchived ? 'Caso arquivado com sucesso.' : 'Caso desarquivado com sucesso.')
          : 'Caso atualizado com sucesso!',
        failureContext: 'Não foi possível atualizar o Caso no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleDeleteCase = async (id: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;

      const caseCode = cases.find(c => c.id === id)?.code || 'Caso';
      // Considera tanto o vínculo armazenado no processo quanto a lista histórica
      // processIds do caso, evitando referências órfãs ao excluir casos legados.
      const linkedProcesses = getProcessesLinkedToCase(id, cases, processes);
      const linkedProcessIds = new Set(linkedProcesses.map(process => process.id));
      const ops: BatchWriteOperation[] = [
        { type: 'delete', collection: 'cases', docId: id }
      ];
      linkedProcesses.forEach(p =>
        ops.push({ type: 'update', collection: 'processes', docId: p.id, data: {}, deleteFields: ['caseId'] })
      );
      tasks.filter(t => t.caseId === id).forEach(t =>
        ops.push({ type: 'update', collection: 'tasks', docId: t.id, data: {}, deleteFields: ['caseId'] })
      );
      events.filter(e => e.caseId === id).forEach(e =>
        ops.push({ type: 'update', collection: 'calendar_events', docId: e.id, data: {}, deleteFields: ['caseId'] })
      );
      transactions.filter(tr => tr.caseId === id).forEach(tr =>
        ops.push({ type: 'update', collection: 'financial_transactions', docId: tr.id, data: {}, deleteFields: ['caseId'] })
      );
      const linkedHonorariumContracts = honorariumContracts.filter(contract => contract.caseId === id);
      linkedHonorariumContracts.forEach(contract =>
        ops.push({ type: 'update', collection: 'honorarium_contracts', docId: contract.id, data: {}, deleteFields: ['caseId'] })
      );

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.commitBatchAsync(ops),
        applyLocalState: () => {
          setCases(prev => prev.filter(c => c.id !== id));
          setProcesses(prev => prev.map(p => linkedProcessIds.has(p.id) ? { ...p, caseId: undefined } : p));
          setTasks(prev => prev.map(t => t.caseId === id ? { ...t, caseId: undefined } : t));
          setEvents(prev => prev.map(e => e.caseId === id ? { ...e, caseId: undefined } : e));
          setTransactions(prev => prev.map(tr => tr.caseId === id ? { ...tr, caseId: undefined } : tr));
          setHonorariumContracts(prev => prev.map(contract => contract.caseId === id ? { ...contract, caseId: undefined } : contract));
        },
        applyPartialState: (details) => {
          const confirmedByCol = (col: string) =>
            new Set(details.confirmedOperations.filter(op => op.collection === col).map(op => op.docId));
          const caseRemoved = confirmedByCol('cases').has(id);
          const procIds = confirmedByCol('processes');
          const taskIds = confirmedByCol('tasks');
          const eventIds = confirmedByCol('calendar_events');
          const trxIds = confirmedByCol('financial_transactions');
          const honorariumIds = confirmedByCol('honorarium_contracts');

          if (caseRemoved) setCases(prev => prev.filter(c => c.id !== id));
          if (procIds.size > 0) setProcesses(prev => prev.map(p => procIds.has(p.id) ? { ...p, caseId: undefined } : p));
          if (taskIds.size > 0) setTasks(prev => prev.map(t => taskIds.has(t.id) ? { ...t, caseId: undefined } : t));
          if (eventIds.size > 0) setEvents(prev => prev.map(e => eventIds.has(e.id) ? { ...e, caseId: undefined } : e));
          if (trxIds.size > 0) setTransactions(prev => prev.map(tr => trxIds.has(tr.id) ? { ...tr, caseId: undefined } : tr));
          if (honorariumIds.size > 0) setHonorariumContracts(prev => prev.map(contract => honorariumIds.has(contract.id) ? { ...contract, caseId: undefined } : contract));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Exclusão de Caso',
          entity: 'Caso',
          entityId: id,
          details: `Excluiu o caso [${caseCode}]`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Caso excluído com sucesso.',
        successToastType: 'info',
        failureContext: 'Não foi possível excluir o Caso no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 2. Processos
  const handleAddProcess = async (procInput: Omit<Process, 'id' | 'createdAt'>): Promise<boolean> => {
    try {
      if (!currentUser) return false;

      // Verificação de Integridade Relacional: Cliente deve existir
      const clientExists = clients.some(c => c.id === procInput.clientId);
      if (!clientExists) {
        showToast('Erro: O cliente selecionado não existe na base de dados.', 'error');
        return false;
      }

      // Verificação de Duplicidade: Número do Processo (CNJ)
      const cleanNum = procInput.number.trim().toLowerCase();
      const numExists = processes.some(p => p.number.trim().toLowerCase() === cleanNum);
      if (numExists) {
        showToast('Aviso de Duplicidade: Já existe um processo cadastrado com este número CNJ.', 'error');
        return false;
      }

      const linkedCase = procInput.caseId ? cases.find(c => c.id === procInput.caseId) : undefined;
      if (procInput.caseId && (!linkedCase || linkedCase.clientId !== procInput.clientId)) {
        showToast('O caso informado não existe ou não pertence ao cliente selecionado.', 'error');
        return false;
      }

      const nowIso = new Date().toISOString();
      const newProc: Process = {
        ...procInput,
        id: `prc-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        responsibleLawyerId: currentUser.id,
        responsibleLawyerName: currentUser.name,
        createdAt: nowIso
      };

      const portalLink = canGeneratePortalLinkForProcess(newProc)
        ? createPortalLink(newProc.id, newProc.clientId, settings.portalLinkExpirationDays)
        : null;
      const defaultMov: ProcessMovement = {
        id: generateUniqueMovementId(),
        processId: newProc.id,
        date: newProc.distributionDate,
        title: 'Ação Distribuída Eletronicamente',
        description: `Processo distribuído perante o tribunal ${newProc.court} - ${newProc.office}.`,
        type: 'Petição',
        registeredByUserId: currentUser.id,
        registeredByName: currentUser.name,
        visibleToClient: false,
        createdAt: nowIso
      };

      const updatedLinkedCase = linkedCase ? {
        ...linkedCase,
        processIds: Array.from(new Set([...(linkedCase.processIds || []), newProc.id])),
        updatedAt: nowIso
      } : undefined;

      const ops: BatchWriteOperation[] = [
        { type: 'create', collection: 'processes', docId: newProc.id, data: newProc },
        ...(updatedLinkedCase ? [{ type: 'update' as const, collection: 'cases', docId: updatedLinkedCase.id, data: updatedLinkedCase }] : []),
        ...(portalLink
          ? [{ type: 'create' as const, collection: 'portal_links', docId: portalLink.id, data: portalLink }]
          : []),
        { type: 'create', collection: 'movements', docId: defaultMov.id, data: defaultMov }
      ];

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.commitBatchAsync(ops),
        applyLocalState: () => {
          setProcesses(prev => [newProc, ...prev]);
          if (updatedLinkedCase) setCases(prev => prev.map(c => c.id === updatedLinkedCase.id ? updatedLinkedCase : c));
          if (portalLink) {
            setPortalLinks(prev => [portalLink, ...prev]);
          }
          setMovements(prev => [defaultMov, ...prev]);
        },
        applyPartialState: (details) => {
          if (details.confirmedOperations.some(op => op.collection === 'processes' && op.docId === newProc.id)) {
            setProcesses(prev => [newProc, ...prev]);
          }
          if (updatedLinkedCase && details.confirmedOperations.some(op => op.collection === 'cases' && op.docId === updatedLinkedCase.id)) {
            setCases(prev => prev.map(c => c.id === updatedLinkedCase.id ? updatedLinkedCase : c));
          }
          if (portalLink && details.confirmedOperations.some(op => op.collection === 'portal_links' && op.docId === portalLink.id)) {
            setPortalLinks(prev => [portalLink, ...prev]);
          }
          if (details.confirmedOperations.some(op => op.collection === 'movements' && op.docId === defaultMov.id)) {
            setMovements(prev => [defaultMov, ...prev]);
          }
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Criação de Processo',
          entity: 'Processo',
          entityId: newProc.id,
          details: `Registrou a ação nº ${newProc.number} (Foro: ${newProc.court})${newProc.confidential ? ' [Segredo de Justiça — sem portal público]' : ''}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: portalLink
          ? 'Processo cadastrado e link do portal gerado!'
          : 'Processo sigiloso cadastrado sem link público do portal (Segredo de Justiça).',
        failureContext: 'Não foi possível salvar o processo no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleUpdateProcess = async (updatedProc: Process): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      if (!clients.some(c => c.id === updatedProc.clientId)) {
        showToast('O cliente selecionado para o processo não existe.', 'error');
        return false;
      }
      if (updatedProc.caseId) {
        const linkedCase = cases.find(c => c.id === updatedProc.caseId);
        if (!linkedCase || linkedCase.clientId !== updatedProc.clientId) {
          showToast('O caso selecionado não existe ou pertence a outro cliente.', 'error');
          return false;
        }
      }

      const existing = processes.find(p => p.id === updatedProc.id);
      const procWithMeta: Process = {
        ...updatedProc,
        createdAt: existing?.createdAt || updatedProc.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      const outcome = await updateProcessWithConfidentialRevocationAsync({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        procWithMeta,
        existingProcess: existing,
        portalLinks,
        currentUser,
        onProcessPersisted: (persistedProc) => {
          setProcesses(prev => prev.map(p => p.id === persistedProc.id ? persistedProc : p));
        },
        onLinksRevoked: (revokedLinkIds, revokedAt, revokedByUserId, revokedByAuthorizationVersion) => {
          setPortalLinks(prev =>
            prev.map(l =>
              revokedLinkIds.has(l.id)
                ? {
                    ...l,
                    isActive: false,
                    revokedAt,
                    revokedByUserId,
                    ...(typeof revokedByAuthorizationVersion === 'number'
                      ? { revokedByAuthorizationVersion }
                      : {})
                  }
                : l
            )
          );
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleDeleteProcess = async (id: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;

      const procNumber = processes.find(p => p.id === id)?.number || 'Processo';
      const linkedMovementIds = movements.filter(m => m.processId === id).map(m => m.id);
      const linkedTaskIds = tasks.filter(t => t.processId === id).map(t => t.id);
      const linkedEventIds = events.filter(e => e.processId === id).map(e => e.id);
      const linkedLinkIds = portalLinks.filter(l => l.processId === id).map(l => l.id);
      const linkedCases = cases.filter(c => c.processIds?.includes(id) || processes.find(p => p.id === id)?.caseId === c.id);
      const updatedCases = linkedCases.map(c => ({ ...c, processIds: (c.processIds || []).filter(procId => procId !== id), updatedAt: new Date().toISOString() }));

      // A exclusão do processo não apaga tarefas nem compromissos: apenas remove
      // o vínculo processual, preservando o histórico e o vínculo com o caso/cliente.
      const ops: BatchWriteOperation[] = [
        { type: 'delete', collection: 'processes', docId: id },
        ...updatedCases.map(c => ({ type: 'update' as const, collection: 'cases', docId: c.id, data: c })),
        ...linkedTaskIds.map(tId => ({ type: 'update' as const, collection: 'tasks', docId: tId, data: {}, deleteFields: ['processId'] })),
        ...linkedEventIds.map(eId => ({ type: 'update' as const, collection: 'calendar_events', docId: eId, data: {}, deleteFields: ['processId'] })),
        ...linkedMovementIds.map(mId => ({ type: 'delete' as const, collection: 'movements', docId: mId })),
        ...linkedLinkIds.map(lId => ({ type: 'delete' as const, collection: 'portal_links', docId: lId }))
      ];

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.commitBatchAsync(ops),
        applyLocalState: () => {
          setProcesses(prev => prev.filter(p => p.id !== id));
          setCases(prev => prev.map(c => updatedCases.find(updated => updated.id === c.id) || c));
          setMovements(prev => prev.filter(m => m.processId !== id));
          setTasks(prev => prev.map(t => t.processId === id ? { ...t, processId: undefined } : t));
          setEvents(prev => prev.map(e => e.processId === id ? { ...e, processId: undefined } : e));
          setPortalLinks(prev => prev.filter(l => l.processId !== id));
        },
        applyPartialState: (details) => {
          const confirmedByCol = (col: string) => new Set(details.confirmedOperations.filter(op => op.collection === col).map(op => op.docId));
          const deletedProcs = confirmedByCol('processes');
          const updatedCaseIds = confirmedByCol('cases');
          const updatedTaskIds = confirmedByCol('tasks');
          const updatedEventIds = confirmedByCol('calendar_events');
          const deletedMovs = confirmedByCol('movements');
          const deletedLinks = confirmedByCol('portal_links');
          if (deletedProcs.has(id)) setProcesses(prev => prev.filter(p => p.id !== id));
          if (updatedCaseIds.size) setCases(prev => prev.map(c => updatedCases.find(updated => updated.id === c.id && updatedCaseIds.has(c.id)) || c));
          if (updatedTaskIds.size) setTasks(prev => prev.map(t => updatedTaskIds.has(t.id) ? { ...t, processId: undefined } : t));
          if (updatedEventIds.size) setEvents(prev => prev.map(e => updatedEventIds.has(e.id) ? { ...e, processId: undefined } : e));
          if (deletedMovs.size) setMovements(prev => prev.filter(m => !deletedMovs.has(m.id)));
          if (deletedLinks.size) setPortalLinks(prev => prev.filter(l => !deletedLinks.has(l.id)));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Exclusão de Processo',
          entity: 'Processo',
          entityId: id,
          details: `Removeu o processo nº ${procNumber}; tarefas e compromissos foram preservados sem o vínculo processual`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Processo excluído. Tarefas e compromissos vinculados foram preservados.',
        successToastType: 'info',
        failureContext: 'Não foi possível excluir o processo no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 3. Andamentos
  const handleAddMovement = async (movInput: Omit<ProcessMovement, 'id' | 'createdAt'>): Promise<ProcessMovement | undefined> => {
    try {
      if (!currentUser) return undefined;
      if (!processes.some(p => p.id === movInput.processId)) {
        showToast('Não é possível registrar o andamento: o processo informado não existe.', 'error');
        return undefined;
      }

      const newMov: ProcessMovement = {
        ...movInput,
        id: generateUniqueMovementId(),
        registeredByUserId: currentUser.id,
        registeredByName: currentUser.name,
        createdAt: new Date().toISOString()
      };
      const procNum = processes.find(p => p.id === newMov.processId)?.number || '';

      const outcome = await executeConfirmedMutation<ProcessMovement>({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: async () => {
          await persistenceManager.createDocAsync('movements', newMov.id, newMov);
          return newMov;
        },
        applyLocalState: (savedMov) => {
          setMovements(prev => [savedMov, ...prev]);
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Inclusão de Andamento',
          entity: 'Andamento',
          entityId: newMov.id,
          details: `Lançou "${newMov.title}" no processo ${procNum} (${newMov.visibleToClient ? 'Público' : 'Privado'})`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Andamento registrado na timeline!',
        failureContext: 'Não foi possível salvar o andamento no Cloud Firestore.'
      });

      return outcome.ok ? outcome.result : undefined;
    } catch (err: any) {
      showToast(err.message, 'error');
      return undefined;
    }
  };

  const handleRecordWhatsAppSent = async (movementId: string, phone: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      const now = new Date().toISOString();
      const mov = movements.find(m => m.id === movementId);

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () =>
          persistenceManager.updateDocAsync('movements', movementId, {
            whatsappSentAt: now,
            whatsappSentTo: phone
          }),
        applyLocalState: () => {
          setMovements(prev => prev.map(m => m.id === movementId ? { ...m, whatsappSentAt: now, whatsappSentTo: phone } : m));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Envio de WhatsApp',
          entity: 'Comunicação',
          entityId: movementId,
          details: `Disparou envio assistido da movimentação "${mov?.title || movementId}" via WhatsApp para ${phone}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Atualização preparada no WhatsApp e registrada no histórico!',
        failureContext: 'Não foi possível registrar o envio no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleDeleteMovement = async (id: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.deleteDocAsync('movements', id),
        applyLocalState: () => {
          setMovements(prev => prev.filter(m => m.id !== id));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Exclusão de Andamento',
          entity: 'Andamento',
          entityId: id,
          details: `Removeu andamento processual ID ${id}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Andamento excluído.',
        successToastType: 'info',
        failureContext: 'Não foi possível excluir o andamento no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleUpdateMovement = async (updatedMov: ProcessMovement): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      if (!processes.some(p => p.id === updatedMov.processId)) {
        showToast('Não é possível atualizar o andamento: o processo informado não existe.', 'error');
        return false;
      }

      const existing = movements.find(m => m.id === updatedMov.id);
      const movWithMeta: ProcessMovement = {
        ...updatedMov,
        createdAt: existing?.createdAt || updatedMov.createdAt || new Date().toISOString()
      };
      const procNum = processes.find(p => p.id === movWithMeta.processId)?.number || '';
      // Campos de providência removidos no formulário precisam ser apagados do documento (sem gravar undefined)
      const actionKeys = ['actionRequired', 'actionDueDate', 'actionStatus'] as const;
      const movDeleteFields = actionKeys.filter(k => existing?.[k] !== undefined && movWithMeta[k] === undefined);

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.updateDocAsync('movements', movWithMeta.id, movWithMeta, { deleteFields: [...movDeleteFields] }),
        applyLocalState: () => {
          setMovements(prev => prev.map(m => m.id === movWithMeta.id ? movWithMeta : m));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Alteração de Andamento',
          entity: 'Andamento',
          entityId: movWithMeta.id,
          details: `Editou o andamento "${movWithMeta.title}" no processo ${procNum}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Andamento atualizado com sucesso.',
        failureContext: 'Não foi possível atualizar o andamento no Cloud Firestore.'
      });

      // Providência cumprida/dispensada → encerra as tarefas vinculadas que ainda estão abertas
      if (outcome.ok && movWithMeta.actionStatus && movWithMeta.actionStatus !== existing?.actionStatus) {
        const targetStatus = taskStatusFromActionStatus(movWithMeta.actionStatus);
        if (targetStatus) {
          for (const linked of openTasksForMovement(tasks, movWithMeta.id)) {
            const closed: Task = { ...linked, ...completeTaskFields(targetStatus) };
            try {
              await persistenceManager.updateDocAsync('tasks', closed.id, closed);
              setTasks(prev => prev.map(t => t.id === closed.id ? closed : t));
            } catch {
              showToast('Providência atualizada, mas a tarefa vinculada não pôde ser encerrada. Atualize-a em Tarefas.', 'error');
            }
          }
        }
      }
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // Portal do Cliente
  const portalLinkGenerationInFlightRef = useRef<Set<string>>(new Set());

  const handleGeneratePortalLink = async (processId: string, clientId: string): Promise<boolean> => {
    if (portalLinkGenerationInFlightRef.current.has(processId)) {
      showToast('Já existe geração de link em andamento para este processo. Aguarde a conclusão.', 'error');
      return false;
    }

    if (isConfidentialProcessUpdateInFlight(processId)) {
      showToast('O processo está em atualização de sigilo. Aguarde a conclusão antes de gerar um link.', 'error');
      return false;
    }

    portalLinkGenerationInFlightRef.current.add(processId);
    try {
      if (!currentUser) return false;
      if (!isReadyToPersist()) {
        showToast('A camada de persistência ainda está sincronizando. Tente novamente em instantes.', 'error');
        return false;
      }

      // Consulta autoritativa na camada de persistência antes de emitir link (fail-closed)
      let persistedProcess: Process | null = null;
      let persistedLinks: ClientPortalLink[] = [];
      try {
        const [fetchedProc, fetchedLinks] = await Promise.all([
          persistenceManager.getDocAsync<Process>('processes', processId, null as any),
          persistenceManager.getCollectionAsync<ClientPortalLink>('portal_links')
        ]);
        if (!Array.isArray(fetchedLinks)) {
          throw new Error('Coleção portal_links indisponível na persistência.');
        }
        persistedProcess = fetchedProc ?? null;
        persistedLinks = fetchedLinks;
      } catch {
        showToast('Falha ao validar estado autoritativo do processo na persistência. Link não gerado.', 'error');
        return false;
      }

      const reactProcess = processes.find(p => p.id === processId) || null;
      if (!persistedProcess && !reactProcess) {
        showToast('Processo não encontrado na camada de persistência.', 'error');
        return false;
      }

      if (
        (persistedProcess && !canGeneratePortalLinkForProcess(persistedProcess)) ||
        (reactProcess && !canGeneratePortalLinkForProcess(reactProcess))
      ) {
        showToast('Processos marcados em Segredo de Justiça ou com revogação pendente não podem gerar link público para o Portal do Cliente.', 'error');
        return false;
      }

      if (isConfidentialProcessUpdateInFlight(processId)) {
        showToast('Atualização de sigilo iniciada concorrentemente. Operação abortada por segurança.', 'error');
        return false;
      }

      const rawPersistedVer = persistedProcess?.portalAuthorizationVersion;
      const rawReactVer = reactProcess?.portalAuthorizationVersion;
      const persistedVer = rawPersistedVer === undefined ? 0 : rawPersistedVer;
      const reactVer = rawReactVer === undefined ? 0 : rawReactVer;

      if (
        typeof persistedVer !== 'number' ||
        !Number.isInteger(persistedVer) ||
        persistedVer < 0 ||
        typeof reactVer !== 'number' ||
        !Number.isInteger(reactVer) ||
        reactVer < 0
      ) {
        showToast('Versão de autorização do portal inválida ou corrompida.', 'error');
        return false;
      }

      if (persistedProcess && reactProcess && persistedVer !== reactVer) {
        showToast('O estado do processo foi atualizado concorrentemente. Recarregue os dados antes de gerar novo link.', 'error');
        return false;
      }

      const effectiveAuthVersion = persistedProcess ? persistedVer : reactVer;
      const mergedExistingActiveLinks = new Map<string, ClientPortalLink>();
      for (const l of [...persistedLinks, ...portalLinks]) {
        if (l && l.processId === processId && (l.isActive === true || !l.revokedAt)) {
          if (
            typeof l.authorizationVersion === 'number' &&
            Number.isInteger(l.authorizationVersion) &&
            l.authorizationVersion > effectiveAuthVersion
          ) {
            showToast('Divergência de versão detectada nos links persistidos deste processo.', 'error');
            return false;
          }
          mergedExistingActiveLinks.set(l.id, l);
        }
      }

      const nowIso = new Date().toISOString();
      const newLink = createPortalLink(
        processId,
        clientId,
        settings.portalLinkExpirationDays || 30,
        effectiveAuthVersion
      );
      const existingLinksToRevoke = Array.from(mergedExistingActiveLinks.values());

      const ops: BatchWriteOperation[] = [
        { type: 'create', collection: 'portal_links', docId: newLink.id, data: newLink },
        ...existingLinksToRevoke.map(l => ({
          type: 'update' as const,
          collection: 'portal_links',
          docId: l.id,
          data: {
            isActive: false,
            revokedAt: nowIso,
            revokedByUserId: currentUser.id,
            revokedByAuthorizationVersion: effectiveAuthVersion
          }
        }))
      ];

      const procNum = persistedProcess?.number || reactProcess?.number || 'Processo';

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.commitBatchAsync(ops),
        applyLocalState: () => {
          setPortalLinks(prev => [
            newLink,
            ...prev.map(l => l.processId === processId ? { ...l, isActive: false, revokedAt: nowIso, revokedByUserId: currentUser.id } : l)
          ]);
        },
        applyPartialState: (details) => {
          const newLinkConfirmed = details.confirmedOperations.some(
            op => op.type === 'create' && op.collection === 'portal_links' && op.docId === newLink.id
          );
          const revokedIds = new Set(
            details.confirmedOperations
              .filter(op => op.type === 'update' && op.collection === 'portal_links')
              .map(op => op.docId)
          );
          if (newLinkConfirmed || revokedIds.size > 0) {
            setPortalLinks(prev => {
              const updated = prev.map(l =>
                revokedIds.has(l.id) ? { ...l, isActive: false, revokedAt: nowIso, revokedByUserId: currentUser.id } : l
              );
              return newLinkConfirmed ? [newLink, ...updated] : updated;
            });
          }
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Geração de Link Portal',
          entity: 'PortalToken',
          entityId: newLink.id,
          details: `Gerou novo link seguro de acompanhamento para processo ${procNum}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Novo link exclusivo do portal gerado com sucesso!',
        failureContext: 'Não foi possível gravar o novo link do portal no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    } finally {
      portalLinkGenerationInFlightRef.current.delete(processId);
    }
  };

  const handleRevokePortalLink = async (linkId: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () =>
          persistenceManager.revokePortalLinkAsync(linkId, currentUser.id),
        applyLocalState: (result) => {
          if (result.status === 'not_found') {
            setPortalLinks(prev => prev.filter(link => link.id !== linkId));
            return;
          }
          setPortalLinks(prev => prev.map(link => link.id === linkId ? result.link : link));
        },
        isSuccessfulResult: (result) => result.status === 'revoked',
        shouldAuditResult: (result) => result.status === 'revoked',
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Revogação de Link Portal',
          entity: 'PortalToken',
          entityId: linkId,
          details: `Revogou o link de acesso ID ${linkId}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Link de acesso revogado com sucesso.',
        successToastType: 'info',
        failureContext: 'Não foi possível revogar o link do portal no armazenamento ativo.'
      });
      if (outcome.result?.status === 'already_revoked') {
        showToast('Este link já estava revogado. A lista foi sincronizada.', 'info');
      } else if (outcome.result?.status === 'not_found') {
        showToast('O link não foi encontrado no armazenamento. A lista foi sincronizada.', 'info');
      }
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 4. Tarefas
  const handleAddTask = async (taskInput: Omit<Task, 'id' | 'createdAt'>): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      const taskMovement = taskInput.movementId ? movements.find(m => m.id === taskInput.movementId) : undefined;
      if (taskInput.movementId && !taskMovement) { showToast('A providência selecionada não existe.', 'error'); return false; }
      if (taskMovement && taskInput.processId && taskMovement.processId !== taskInput.processId) {
        showToast('A providência selecionada não pertence ao processo informado.', 'error');
        return false;
      }
      const relation = resolveRecordRelations({ ...taskInput, processId: taskInput.processId || taskMovement?.processId });
      if ('error' in relation) { showToast(relation.error, 'error'); return false; }

      const newTask: Task = {
        ...taskInput,
        ...relation.value,
        id: `tsk-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        createdAt: new Date().toISOString()
      };

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.createDocAsync('tasks', newTask.id, newTask),
        applyLocalState: () => {
          setTasks(prev => [newTask, ...prev]);
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Criação de Tarefa',
          entity: 'Tarefa',
          entityId: newTask.id,
          details: `Criou a tarefa: "${newTask.title}" (Prazo: ${newTask.dueDate})`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Tarefa criada com sucesso!',
        failureContext: 'Não foi possível salvar a tarefa no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleUpdateTask = async (updatedTask: Task): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      const taskMovement = updatedTask.movementId ? movements.find(m => m.id === updatedTask.movementId) : undefined;
      if (updatedTask.movementId && !taskMovement) { showToast('A providência selecionada não existe.', 'error'); return false; }
      if (taskMovement && updatedTask.processId && taskMovement.processId !== updatedTask.processId) {
        showToast('A providência selecionada não pertence ao processo informado.', 'error');
        return false;
      }
      const relation = resolveRecordRelations({ ...updatedTask, processId: updatedTask.processId || taskMovement?.processId });
      if ('error' in relation) { showToast(relation.error, 'error'); return false; }

      const existing = tasks.find(t => t.id === updatedTask.id);
      const taskWithMeta: Task = {
        ...updatedTask,
        ...relation.value,
        createdAt: existing?.createdAt || updatedTask.createdAt || new Date().toISOString()
      };
      const deleteFields: string[] = [];
      if (taskWithMeta.processId === undefined) deleteFields.push('processId');
      if (taskWithMeta.clientId === undefined) deleteFields.push('clientId');
      if (taskWithMeta.dueTime === undefined) deleteFields.push('dueTime');

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () =>
          persistenceManager.updateDocAsync('tasks', taskWithMeta.id, taskWithMeta, {
            deleteFields
          }),
        applyLocalState: () => {
          setTasks(prev => prev.map(t => t.id === taskWithMeta.id ? taskWithMeta : t));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Alteração de Tarefa',
          entity: 'Tarefa',
          entityId: taskWithMeta.id,
          details: `Modificou a tarefa "${taskWithMeta.title}" para status '${taskWithMeta.status}'`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Tarefa atualizada.',
        failureContext: 'Não foi possível atualizar a tarefa no Cloud Firestore.'
      });

      // Tarefa gerada por uma providência → mantém a situação da providência no andamento
      if (outcome.ok && taskWithMeta.movementId) {
        const linkedMov = movements.find(m => m.id === taskWithMeta.movementId);
        if (linkedMov?.actionRequired) {
          const isOpen = taskWithMeta.status === 'A fazer' || taskWithMeta.status === 'Em andamento';
          const nextStatus = actionStatusFromTaskStatus(taskWithMeta.status) ?? (isOpen ? 'Pendente' : null);
          if (nextStatus && (linkedMov.actionStatus ?? 'Pendente') !== nextStatus) {
            const syncedMov: ProcessMovement = { ...linkedMov, actionStatus: nextStatus };
            try {
              await persistenceManager.updateDocAsync('movements', syncedMov.id, syncedMov);
              setMovements(prev => prev.map(m => m.id === syncedMov.id ? syncedMov : m));
            } catch {
              showToast('Tarefa atualizada, mas a situação da providência no andamento não pôde ser sincronizada.', 'error');
            }
          }
        }
      }
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleDeleteTask = async (id: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.deleteDocAsync('tasks', id),
        applyLocalState: () => {
          setTasks(prev => prev.filter(t => t.id !== id));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Exclusão de Tarefa',
          entity: 'Tarefa',
          entityId: id,
          details: `Excluiu a tarefa ID ${id}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Tarefa excluída.',
        successToastType: 'info',
        failureContext: 'Não foi possível excluir a tarefa no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 5. Calendário
  const handleAddEvent = async (eventInput: Omit<CalendarEvent, 'id' | 'createdAt'>): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      const relation = resolveRecordRelations(eventInput);
      if ('error' in relation) { showToast(relation.error, 'error'); return false; }

      const eventConflict = events.some(
        e => e.date === eventInput.date && e.time === eventInput.time && e.title.trim().toLowerCase() === eventInput.title.trim().toLowerCase()
      );
      if (eventConflict) {
        showToast('Aviso de Conflito: Já existe um compromisso com o mesmo título cadastrado neste horário.', 'error');
        return false;
      }

      const newEv: CalendarEvent = {
        ...eventInput,
        ...relation.value,
        id: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        createdAt: new Date().toISOString()
      };

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.createDocAsync('calendar_events', newEv.id, newEv),
        applyLocalState: () => {
          setEvents(prev => [newEv, ...prev]);
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Agendamento',
          entity: 'Evento',
          entityId: newEv.id,
          details: `Agendou "${newEv.title}" para ${newEv.date} às ${newEv.time}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Compromisso agendado no calendário!',
        failureContext: 'Não foi possível salvar o compromisso no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleDeleteEvent = async (id: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.deleteDocAsync('calendar_events', id),
        applyLocalState: () => {
          setEvents(prev => prev.filter(e => e.id !== id));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Cancelamento de Evento',
          entity: 'Evento',
          entityId: id,
          details: `Cancelou o evento ID ${id}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Compromisso cancelado.',
        successToastType: 'info',
        failureContext: 'Não foi possível cancelar o compromisso no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 6. Contratos de honorários — contrato + parcelas financeiras em lote
  const handleCreateHonorariumContract = async (input: Omit<HonorariumContract, 'id' | 'createdAt' | 'registeredByUserId' | 'installments'> & { installments: Array<{ amount: number; dueDate: string }> }): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      if (!isReadyToPersist()) { showToast('Aguarde a sincronização dos dados antes de criar o contrato.', 'info'); return false; }
      const client = clients.find(item => item.id === input.clientId);
      if (!client) { showToast('Selecione um cliente válido para o contrato.', 'error'); return false; }
      const linkedCase = input.caseId ? cases.find(item => item.id === input.caseId) : undefined;
      if (input.caseId && !linkedCase) { showToast('O caso selecionado não existe.', 'error'); return false; }
      if (linkedCase && linkedCase.clientId !== input.clientId) { showToast('O cliente selecionado não corresponde ao titular do caso.', 'error'); return false; }
      if (!['Fixo', 'Êxito'].includes(input.feeType) || !input.title.trim() || !input.signedDate || !input.paymentMethod || !Number.isFinite(input.totalAmount) || input.totalAmount <= 0 || (input.feeType === 'Fixo' && !input.installments.length)) {
        showToast('Informe título, valor válido e as parcelas do contrato fixo.', 'error'); return false;
      }
      const normalizedContractAmount = Number(input.totalAmount.toFixed(2));
      if (normalizedContractAmount <= 0) { showToast('O valor total deve ser de pelo menos R$ 0,01.', 'error'); return false; }
      const installmentsTotal = input.installments.reduce((sum, item) => sum + item.amount, 0);
      if (input.feeType === 'Fixo' && (input.installments.length === 0 || Math.abs(installmentsTotal - normalizedContractAmount) > 0.01 || input.installments.some(item => !Number.isFinite(item.amount) || item.amount <= 0 || !item.dueDate))) {
        showToast('A soma das parcelas deve corresponder ao valor total do contrato, e todas devem ter valor e vencimento válidos.', 'error'); return false;
      }
      if (input.feeType === 'Êxito' && input.installments.length > 0) {
        showToast('Honorários de êxito somente podem gerar parcelas após a confirmação do resultado.', 'error'); return false;
      }
      if (input.feeType === 'Êxito' && input.successFeePercentage !== undefined && (input.successFeePercentage <= 0 || input.successFeePercentage > 100)) {
        showToast('O percentual de êxito deve estar entre 0 e 100%.', 'error'); return false;
      }
      const now = new Date().toISOString();
      const contractId = `hon-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const installmentRecords = input.installments.map((item, index) => {
        const transactionId = `trn-${Date.now()}-${Math.random().toString(36).slice(2, 9)}-${index}`;
        return {
          installment: { id: `inst-${index + 1}`, transactionId, number: index + 1, amount: Number(item.amount.toFixed(2)), dueDate: item.dueDate },
          transaction: {
            id: transactionId, type: 'receita' as const,
            description: `${input.title.trim()} — Parcela ${index + 1}/${input.installments.length}`,
            caseId: input.caseId || undefined, clientId: input.clientId, category: 'Honorários Contratuais',
            value: Number(item.amount.toFixed(2)), paidAmount: 0, contractId,
            installmentNumber: index + 1, installmentCount: input.installments.length,
            dueDate: item.dueDate, status: 'Pendente' as const, paymentMethod: input.paymentMethod,
            observations: input.observations || undefined, registeredByUserId: currentUser.id, createdAt: now
          } as FinancialTransaction
        };
      });
      const contract: HonorariumContract = {
        ...input, totalAmount: normalizedContractAmount, id: contractId, installments: installmentRecords.map(item => item.installment),
        registeredByUserId: currentUser.id, createdAt: now
      };
      const operations: BatchWriteOperation[] = [
        { type: 'create', collection: 'honorarium_contracts', docId: contract.id, data: contract },
        ...installmentRecords.map(item => ({ type: 'create' as const, collection: 'financial_transactions', docId: item.transaction.id, data: item.transaction }))
      ];
      await persistenceManager.commitBatchAsync(operations);
      setHonorariumContracts(prev => [contract, ...prev]);
      setTransactions(prev => [...installmentRecords.map(item => item.transaction), ...prev]);
      await logAudit('Criação de contrato de honorários', 'Honorários', `Criou o contrato "${contract.title}" no valor de R$ ${contract.totalAmount.toFixed(2)} com ${contract.installments.length} parcela(s).`, contract.id);
      showToast(input.feeType === 'Êxito' ? 'Contrato de êxito registrado. As cobranças serão geradas após a confirmação do resultado.' : 'Contrato e parcelas financeiras registrados com sucesso.');
      return true;
    } catch (err: any) {
      showToast(err?.message || 'Não foi possível registrar o contrato de honorários.', 'error');
      return false;
    }
  };

  const handleGenerateSuccessFeeInstallments = async (contractId: string, installments: Array<{ amount: number; dueDate: string }>): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      if (!isReadyToPersist()) { showToast('Aguarde a sincronização dos dados antes de gerar as parcelas.', 'info'); return false; }
      const contract = honorariumContracts.find(item => item.id === contractId);
      if (!contract || contract.feeType !== 'Êxito' || contract.installments.length > 0) { showToast('Contrato de êxito não encontrado ou já convertido em parcelas.', 'error'); return false; }
      const total = installments.reduce((sum, item) => sum + item.amount, 0);
      if (!installments.length || Math.abs(total - contract.totalAmount) > 0.01 || installments.some(item => !Number.isFinite(item.amount) || item.amount <= 0 || !item.dueDate)) {
        showToast('A soma das parcelas deve corresponder ao valor de honorários informado no contrato.', 'error'); return false;
      }
      const now = new Date().toISOString();
      const created = installments.map((item, index) => {
        const transactionId = `trn-${Date.now()}-${Math.random().toString(36).slice(2, 9)}-${index}`;
        return {
          installment: { id: `inst-${index + 1}`, transactionId, number: index + 1, amount: Number(item.amount.toFixed(2)), dueDate: item.dueDate },
          transaction: {
            id: transactionId, type: 'receita' as const,
            description: `${contract.title} — Parcela ${index + 1}/${installments.length}`,
            caseId: contract.caseId, clientId: contract.clientId, category: 'Honorários de Êxito',
            value: Number(item.amount.toFixed(2)), paidAmount: 0, contractId: contract.id,
            installmentNumber: index + 1, installmentCount: installments.length,
            dueDate: item.dueDate, status: 'Pendente' as const, paymentMethod: contract.paymentMethod,
            observations: contract.observations, registeredByUserId: currentUser.id, createdAt: now
          } as FinancialTransaction
        };
      });
      const updatedContract: HonorariumContract = { ...contract, installments: created.map(item => item.installment), successFeeConfirmedAt: now, updatedAt: now };
      const operations: BatchWriteOperation[] = [
        { type: 'update', collection: 'honorarium_contracts', docId: contract.id, data: updatedContract },
        ...created.map(item => ({ type: 'create' as const, collection: 'financial_transactions', docId: item.transaction.id, data: item.transaction }))
      ];
      await persistenceManager.commitBatchAsync(operations);
      setHonorariumContracts(prev => prev.map(item => item.id === contract.id ? updatedContract : item));
      setTransactions(prev => [...created.map(item => item.transaction), ...prev]);
      await logAudit('Confirmação de honorários de êxito', 'Honorários', `Confirmou o êxito e gerou ${created.length} parcela(s) para o contrato "${contract.title}".`, contract.id);
      showToast('Êxito confirmado e parcelas incluídas no Financeiro.');
      return true;
    } catch (err: any) { showToast(err?.message || 'Não foi possível gerar as parcelas de êxito.', 'error'); return false; }
  };

  const handleRecordHonorariumPayment = async (contractId: string, installmentId: string, payment: Omit<HonorariumPaymentRecord, 'id' | 'registeredByUserId' | 'createdAt'>): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      if (!isReadyToPersist()) { showToast('Aguarde a sincronização dos dados antes de registrar o recebimento.', 'info'); return false; }
      const contract = honorariumContracts.find(item => item.id === contractId);
      const installment = contract?.installments.find(item => item.id === installmentId);
      const transaction = installment ? transactions.find(item => item.id === installment.transactionId) : undefined;
      if (!contract || !installment || !transaction || contract.status !== 'Ativo') { showToast('Contrato ou parcela não disponível para recebimento.', 'error'); return false; }
      const alreadyPaid = transaction.paidAmount ?? (transaction.status === 'Pago' ? transaction.value : 0);
      const amount = Number((Number(payment.amount) || 0).toFixed(2));
      if (!Number.isFinite(amount) || amount <= 0 || amount > transaction.value - alreadyPaid || !payment.date || !payment.method) {
        showToast('Valor, data ou forma de recebimento inválidos para o saldo desta parcela.', 'error'); return false;
      }
      const nextPaid = Number((alreadyPaid + amount).toFixed(2));
      const now = new Date().toISOString();
      const paymentRecord: HonorariumPaymentRecord = { ...payment, amount: Number(amount.toFixed(2)), id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, registeredByUserId: currentUser.id, createdAt: now };
      const updatedTransaction: FinancialTransaction = { ...transaction, paidAmount: nextPaid, paymentDate: payment.date, paymentMethod: payment.method, status: nextPaid >= transaction.value ? 'Pago' : 'Pendente' };
      const updatedContract: HonorariumContract = {
        ...contract,
        installments: contract.installments.map(item => item.id === installmentId ? { ...item, paymentHistory: [...(item.paymentHistory || []), paymentRecord] } : item),
        updatedAt: now
      };
      await persistenceManager.commitBatchAsync([
        { type: 'update', collection: 'financial_transactions', docId: transaction.id, data: updatedTransaction },
        { type: 'update', collection: 'honorarium_contracts', docId: contract.id, data: updatedContract }
      ]);
      setTransactions(prev => prev.map(item => item.id === transaction.id ? updatedTransaction : item));
      setHonorariumContracts(prev => prev.map(item => item.id === contract.id ? updatedContract : item));
      await logAudit('Recebimento de honorários', 'Honorários', `Registrou recebimento parcial/total de R$ ${amount.toFixed(2)} na parcela ${installment.number} do contrato "${contract.title}".`, contract.id);
      showToast('Recebimento registrado e histórico atualizado.');
      return true;
    } catch (err: any) { showToast(err?.message || 'Não foi possível registrar o recebimento.', 'error'); return false; }
  };

  const handleUpdateHonorariumContract = async (contract: HonorariumContract): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      if (!isReadyToPersist()) { showToast('Aguarde a sincronização dos dados antes de atualizar o contrato.', 'info'); return false; }
      const existing = honorariumContracts.find(item => item.id === contract.id);
      if (!existing) { showToast('Contrato de honorários não encontrado.', 'error'); return false; }
      if (contract.status === 'Encerrado') {
        const allSettled = existing.installments.length > 0 && existing.installments.every(installment => {
          const transaction = transactions.find(item => item.id === installment.transactionId);
          const paid = transaction?.paidAmount ?? (transaction?.status === 'Pago' ? transaction.value : 0);
          return !!transaction && paid >= transaction.value;
        });
        if (!allSettled) { showToast('O contrato somente pode ser encerrado depois da quitação integral de todas as parcelas.', 'error'); return false; }
      }
      const updated = { ...existing, status: contract.status, observations: contract.observations, updatedAt: new Date().toISOString() };
      await persistenceManager.updateDocAsync('honorarium_contracts', updated.id, updated);
      setHonorariumContracts(prev => prev.map(item => item.id === updated.id ? updated : item));
      await logAudit('Alteração de contrato de honorários', 'Honorários', `Atualizou a situação do contrato "${updated.title}" para ${updated.status}.`, updated.id);
      showToast('Contrato atualizado.');
      return true;
    } catch (err: any) { showToast(err?.message || 'Falha ao atualizar contrato.', 'error'); return false; }
  };

  // 6. Financeiro
  const handleAddTransaction = async (trnInput: Omit<FinancialTransaction, 'id' | 'createdAt'>): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      if (!Number.isFinite(trnInput.value) || trnInput.value <= 0) { showToast('O valor do lançamento deve ser maior que zero.', 'error'); return false; }
      if (trnInput.status === 'Pago' && !trnInput.paymentDate) { showToast('Informe a data do pagamento ou recebimento.', 'error'); return false; }
      const relation = resolveRecordRelations(trnInput);
      if ('error' in relation) { showToast(relation.error, 'error'); return false; }

      const newTrn: FinancialTransaction = {
        ...trnInput,
        ...relation.value,
        id: `trn-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        registeredByUserId: currentUser.id,
        createdAt: new Date().toISOString()
      };

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.createDocAsync('financial_transactions', newTrn.id, newTrn),
        applyLocalState: () => {
          setTransactions(prev => [newTrn, ...prev]);
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Lançamento Financeiro',
          entity: 'Financeiro',
          entityId: newTrn.id,
          details: `Registrou ${newTrn.type} de R$ ${newTrn.value} (${newTrn.description})`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Lançamento financeiro gravado!',
        failureContext: 'Não foi possível salvar o lançamento financeiro no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleUpdateTransaction = async (updatedInput: FinancialTransaction): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      if (!Number.isFinite(updatedInput.value) || updatedInput.value <= 0) {
        showToast('O valor do lançamento deve ser maior que zero.', 'error');
        return false;
      }
      if (updatedInput.paidAmount !== undefined && (!Number.isFinite(updatedInput.paidAmount) || updatedInput.paidAmount < 0 || updatedInput.paidAmount > updatedInput.value)) {
        showToast('O valor já recebido/pago deve estar entre zero e o valor total do lançamento.', 'error');
        return false;
      }
      if (updatedInput.status === 'Pago' && !updatedInput.paymentDate) {
        showToast('Informe a data do pagamento ou recebimento.', 'error');
        return false;
      }
      const relation = resolveRecordRelations(updatedInput);
      if ('error' in relation) { showToast(relation.error, 'error'); return false; }
      const existing = transactions.find(t => t.id === updatedInput.id);
      if (!existing) { showToast('O lançamento financeiro não foi encontrado.', 'error'); return false; }
      if (existing.contractId) { showToast('Esta parcela é gerenciada pelo contrato de honorários. Utilize o módulo Honorários para registrar recebimentos.', 'error'); return false; }
      const normalizedPaidAmount = updatedInput.paidAmount ?? (updatedInput.status === 'Pago' ? updatedInput.value : 0);
      const normalizedStatus = normalizedPaidAmount >= updatedInput.value ? 'Pago' : (updatedInput.status === 'Pago' ? 'Pendente' : updatedInput.status);
      const updatedTransaction: FinancialTransaction = {
        ...updatedInput,
        ...relation.value,
        paidAmount: normalizedPaidAmount,
        status: normalizedStatus,
        id: existing.id,
        createdAt: existing.createdAt,
        registeredByUserId: existing.registeredByUserId
      };
      const deleteFields: string[] = [];
      if (!updatedTransaction.caseId) deleteFields.push('caseId');
      if (!updatedTransaction.clientId) deleteFields.push('clientId');
      if (!updatedTransaction.processId) deleteFields.push('processId');
      if (!updatedTransaction.paymentDate) deleteFields.push('paymentDate');
      if (!updatedTransaction.paymentMethod) deleteFields.push('paymentMethod');
      if (!updatedTransaction.supplier) deleteFields.push('supplier');
      if (!updatedTransaction.observations) deleteFields.push('observations');

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.updateDocAsync('financial_transactions', updatedTransaction.id, updatedTransaction, { deleteFields }),
        applyLocalState: () => setTransactions(prev => prev.map(t => t.id === updatedTransaction.id ? updatedTransaction : t)),
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Alteração Financeira',
          entity: 'Financeiro',
          entityId: updatedTransaction.id,
          details: `Atualizou ${updatedTransaction.type} de R$ ${updatedTransaction.value} (${updatedTransaction.description})`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Lançamento financeiro atualizado.',
        failureContext: 'Não foi possível atualizar o lançamento financeiro no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  const handleDeleteTransaction = async (id: string): Promise<boolean> => {
    try {
      if (!currentUser) return false;
      const existingTransaction = transactions.find(item => item.id === id);
      if (existingTransaction?.contractId) { showToast('Esta parcela pertence a um contrato de honorários. Gerencie-a pelo módulo Honorários.', 'error'); return false; }

      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.deleteDocAsync('financial_transactions', id),
        applyLocalState: () => {
          setTransactions(prev => prev.filter(t => t.id !== id));
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Exclusão Financeira',
          entity: 'Financeiro',
          entityId: id,
          details: `Excluiu lançamento financeiro ID ${id}`
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Lançamento removido.',
        successToastType: 'info',
        failureContext: 'Não foi possível excluir o lançamento financeiro no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 9. Configurações
  const handleSaveSettings = async (newSettings: OfficeSettings): Promise<boolean> => {
    try {
      if (!currentUser) return false;

      const settingsPayload = { ...newSettings, id: 'default' };
      const outcome = await executeConfirmedMutation({
        manager: persistenceManager,
        isHydrated: isReadyToPersist(),
        executePersistence: () => persistenceManager.updateDocAsync('office_settings', 'default', settingsPayload),
        applyLocalState: () => {
          setSettings(newSettings);
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Configurações',
          entity: 'Configurações',
          details: 'Atualizou os parâmetros institucionais do escritório'
        },
        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
        onToast: showToast,
        successToast: 'Configurações do escritório salvas com sucesso!',
        failureContext: 'Não foi possível salvar as configurações no Cloud Firestore.'
      });
      return outcome.ok;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    }
  };

  // 10. Backup Completo JSON com Checksum e Metadados
  const handleExportFullBackup = async (): Promise<boolean> => {
    const snapshot: DatabaseSnapshot = {
      settings,
      users,
      clients,
      cases,
      processes,
      movements,
      portalLinks,
      tasks,
      events,
      transactions,
      documents: [], // módulo removido; campo mantido só para compatibilidade do formato de backup
      logs,
      notifications
    };
    const backupPkg = createExportBackup(snapshot, currentUser);
    downloadBackupPackage(backupPkg);
    const auditOk = await logAudit(
      'Exportação de Dados',
      'Sistema',
      `Exportou snapshot local v${backupPkg.metadata.schemaVersion} para JSON (Checksum SHA-256: ${backupPkg.metadata.checksum.slice(0, 10)}...)`
    );
    if (auditOk) {
      showToast(
        `Snapshot atual exportado para JSON local (v${backupPkg.metadata.schemaVersion}) com checksum SHA-256!`,
        'success'
      );
    }
    return auditOk;
  };

  const handleApplyImport = async (snapshot: DatabaseSnapshot): Promise<boolean> => {
    if (persistenceManager.getMode() === 'firestore') {
      showToast(
        'Restauração em lote no Cloud Firestore não está habilitada nesta versão (a rotina de importação grava apenas em armazenamento local). Nenhum dado remoto ou local foi sobrescrito.',
        'error'
      );
      return false;
    }
    try {
      await applyImportedSnapshotAsync(snapshot, true);
      await logAudit(
        'Importação de Dados',
        'Sistema',
        `Restaurou backup local com sucesso: ${snapshot.clients.length} clientes, ${snapshot.cases.length} casos, ${snapshot.processes.length} processos.`
      );
      showToast('Backup local validado e restaurado! Recarregando sistema...', 'success');
      window.location.reload();
      return true;
    } catch (err: any) {
      await logAudit('Falha de Importação', 'Sistema', `Erro ao aplicar backup local: ${err.message}. Dados anteriores preservados.`);
      showToast(`Falha na restauração: ${err.message}`, 'error');
      return false;
    }
  };

  const handleRestoreSafetyBackup = async (): Promise<boolean> => {
    if (persistenceManager.getMode() === 'firestore') {
      showToast(
        'O backup automático pré-importação refere-se apenas ao armazenamento local e não pode reverter documentos do Cloud Firestore. Nenhum dado foi alterado.',
        'error'
      );
      return false;
    }
    const restored = restorePreImportSafetyBackup();
    if (restored) {
      await logAudit('Restauração de Segurança', 'Sistema', 'Reverteu armazenamento local para o backup de segurança automático anterior à importação.');
      showToast('Backup local de segurança restaurado! Recarregando...', 'success');
      window.location.reload();
      return true;
    }
    showToast('Nenhum backup de segurança anterior foi encontrado no navegador.', 'error');
    return false;
  };


  // 11. Restauração de Fábrica (Demo)
  const handleResetDatabase = () => {
    setIsResetConfirmOpen(true);
  };

  const handleQuickNavigate = (tab: string) => {
    setActiveTab(tab);
    setSearchFocused(false);
    setGlobalQuery('');
    setMobileMenuOpen(false);
  };

  // ROTA DO PORTAL DO CLIENTE (Acesso Público Sanitizado via Endpoint do Servidor)
  if (activePortalToken) {
    const handleExitPortal = () => {
      window.location.hash = '';
      if (window.location.pathname.startsWith('/acompanhar') || window.location.pathname.startsWith('/portal')) {
        window.history.replaceState(null, '', '/');
      }
      setActivePortalToken(null);
    };

    return (
      <Suspense fallback={<ScreenLoading />}>
        <PortalPublicRoute
          token={activePortalToken}
          isAuthenticatedUser={Boolean(currentUser)}
          onExitPortal={handleExitPortal}
        />
      </Suspense>
    );
  }

  // 1. CARREGAMENTO INICIAL DA SESSÃO SEGURA
  if (isAuthChecking) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md bg-slate-900 border border-slate-800 p-8 rounded-2xl shadow-2xl space-y-4">
          <div className="w-12 h-12 bg-blue-950 text-blue-400 border border-blue-800 rounded-xl flex items-center justify-center mx-auto">
            <Scale size={24} className="animate-pulse" />
          </div>
          <h2 className="text-lg font-bold text-white">LexFlow</h2>
          <p className="text-xs text-slate-400">Verificando sessão segura com Firebase Authentication...</p>
        </div>
      </div>
    );
  }

  // 2. TELA DE LOGIN REAL (Caso o usuário não esteja autenticado no Firebase)
  if (!firebaseAuthState?.isAuthenticated) {
    return <Login onLoginSuccess={() => {}} />;
  }

  // 3. TELA DE AUTORIZAÇÃO PENDENTE (Autenticado no Google, aguardando claim de Proprietário)
  if (!firebaseAuthState.isOwner || !currentUser) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md bg-slate-900 border border-slate-800 p-8 rounded-2xl shadow-2xl space-y-5 text-left">
          <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
            <div className="w-10 h-10 bg-amber-950/80 text-amber-400 border border-amber-800/80 rounded-xl flex items-center justify-center shrink-0">
              <ShieldAlert size={22} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Identidade Autenticada</h2>
              <p className="text-[11px] text-slate-400">Aguardando autorização de Proprietário</p>
            </div>
          </div>

          <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
            <p>
              Sua conta Google <span className="font-bold text-white font-mono bg-slate-950 px-1.5 py-0.5 rounded border border-slate-800">{firebaseAuthState.email}</span> foi autenticada com sucesso pelo Firebase Authentication.
            </p>
            <div className="bg-slate-950/70 p-3.5 rounded-xl border border-slate-800 text-[11px] text-slate-400 space-y-1.5">
              <span className="font-semibold text-amber-400 uppercase tracking-wider text-[10px] block">Política Zero-Trust LexFlow:</span>
              <p>
                O acesso às informações confidenciais do escritório exige a Custom Claim criptográfica <code className="text-blue-400">owner: true</code> e e-mail verificado.
              </p>
              <p>
                Esta trava garante que contas não autorizadas não visualizem clientes, processos ou finanças.
              </p>
            </div>
            <p className="text-[11px] text-slate-400">
              Se você é o advogado titular, solicite a atribuição da claim no backend seguro ou clique abaixo para revalidar seu token.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-2 pt-2">
            <button
              onClick={handleRefreshClaims}
              disabled={isRefreshingClaims}
              className="w-full sm:flex-1 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
            >
              <RefreshCw size={14} className={isRefreshingClaims ? 'animate-spin' : ''} />
              {isRefreshingClaims ? 'Verificando...' : 'Revalidar Acesso'}
            </button>
            <button
              onClick={handleLogout}
              className="w-full sm:w-auto py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-semibold text-xs rounded-xl flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <LogOut size={14} />
              Sair
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 4. TELA DE CARREGAMENTO E HIDRATAÇÃO DO FIRESTORE
  if (isDataHydrating) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md bg-slate-900 border border-slate-800 p-8 rounded-2xl shadow-2xl space-y-4">
          <div className="w-12 h-12 bg-blue-950 text-blue-400 border border-blue-800 rounded-xl flex items-center justify-center mx-auto">
            <Scale size={24} className="animate-pulse" />
          </div>
          <h2 className="text-lg font-bold text-white">LexFlow</h2>
          <p className="text-xs text-slate-400">Sincronizando base de dados segura com Cloud Firestore...</p>
        </div>
      </div>
    );
  }

  // 5. TELA DE ERRO CONTROLADO DE SINCRONIZAÇÃO REMOTA (Fail-Closed)
  if (hydrationError) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md bg-slate-900 border border-slate-800 p-8 rounded-2xl shadow-2xl space-y-5 text-left">
          <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
            <div className="w-10 h-10 bg-red-950/80 text-red-400 border border-red-800/80 rounded-xl flex items-center justify-center shrink-0">
              <ShieldAlert size={22} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Falha na Conexão com Firestore</h2>
              <p className="text-[11px] text-slate-400">Proteção de dados ativada (Fail-Closed)</p>
            </div>
          </div>

          <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
            <p>
              Não foi possível sincronizar os registros remotos do Cloud Firestore com segurança:
            </p>
            <div className="bg-slate-950/70 p-3.5 rounded-xl border border-red-900/40 text-[11px] text-red-300 font-mono break-words">
              {hydrationError}
            </div>
            <p className="text-[11px] text-slate-400">
              Nenhuma alteração foi gravada automaticamente. Verifique sua conexão de rede e se as permissões de acesso ao banco de dados estão ativas.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-2 pt-2">
            <button
              onClick={() => currentUser && runFirestoreHydration(currentUser)}
              className="w-full sm:flex-1 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <RefreshCw size={14} />
              Tentar Novamente
            </button>
            <button
              onClick={handleLogout}
              className="w-full sm:w-auto py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-semibold text-xs rounded-xl flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <LogOut size={14} />
              Sair
            </button>
          </div>
        </div>
      </div>
    );
  }

  const unreadCount = notifications.filter(n => !n.read).length;

  return (
    <div className="h-screen h-[100dvh] bg-slate-50 text-slate-900 font-sans flex flex-col overflow-hidden">
      
      {/* Toast Alert Flutuante */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-60 flex items-center gap-2.5 bg-slate-900 border border-slate-800 text-white px-4 py-3 rounded-xl shadow-2xl animate-fade-in text-xs font-semibold">
          {toast.type === 'success' ? <CheckCircle size={15} className="text-emerald-400" /> : 
           toast.type === 'error' ? <AlertCircle size={15} className="text-red-400" /> : 
           <AlertCircle size={15} className="text-blue-400" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Cabeçalho Corporativo */}
      <header className="bg-slate-900 text-white h-16 shrink-0 border-b border-slate-800 flex items-center justify-between px-4 z-40 shadow-sm">
        
        {/* Esquerda: Logo e Toggle */}
        <div className="flex items-center gap-3">
          <button 
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="hidden sm:block p-1.5 hover:bg-slate-800 rounded-lg text-slate-300 hover:text-white cursor-pointer"
            title="Recolher / Expandir Menu"
          >
            <Menu size={20} />
          </button>
          <button 
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="sm:hidden p-1.5 hover:bg-slate-800 rounded-lg text-slate-300 hover:text-white cursor-pointer"
            title="Menu Mobile"
          >
            <Menu size={20} />
          </button>
          
          <div className="flex items-center gap-2">
            <div className="p-1.5 bg-blue-600 rounded-lg text-white shadow-xs">
              <Scale size={18} />
            </div>
            <div>
              <span className="font-extrabold text-sm tracking-tight block leading-tight">LexFlow</span>
              <span className="text-[10px] text-slate-400 hidden md:block">Gestão Jurídica</span>
            </div>
          </div>
        </div>

        {/* Centro: Busca Global */}
        <div className="relative max-w-md w-full mx-4 hidden md:block">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500">
            <Search size={15} />
          </div>
          <input
            type="text"
            placeholder="Pesquisar em clientes, processos ou tarefas..."
            value={globalQuery}
            onChange={(e) => setGlobalQuery(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 250)}
            className="w-full pl-9 pr-4 py-1.5 bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-hidden transition-all"
          />

          {/* Resultados da Busca Global */}
          {searchFocused && globalQuery && (
            <div className="absolute left-0 right-0 mt-2 bg-white rounded-xl shadow-2xl border border-slate-200 text-slate-800 text-xs overflow-hidden z-50 p-2 space-y-2">
              {searchResults.clients.length > 0 && (
                <div>
                  <span className="text-[9px] font-bold text-slate-400 uppercase px-2 py-0.5 block">Clientes</span>
                  {searchResults.clients.map(c => (
                    <div 
                      key={c.id} 
                      onClick={() => handleQuickNavigate('clientes')}
                      className="p-2 hover:bg-slate-50 rounded-lg cursor-pointer flex justify-between items-center"
                    >
                      <span className="font-bold text-slate-800">{c.name}</span>
                      <span className="text-[10px] text-slate-400 font-mono">{c.document}</span>
                    </div>
                  ))}
                </div>
              )}

              {searchResults.cases.length > 0 && (
                <div>
                  <span className="text-[9px] font-bold text-slate-400 uppercase px-2 py-0.5 block">Casos</span>
                  {searchResults.cases.map(cs => (
                    <div 
                      key={cs.id} 
                      onClick={() => {
                        setSelectedCaseId(cs.id);
                        handleQuickNavigate('casos');
                      }}
                      className="p-2 hover:bg-slate-50 rounded-lg cursor-pointer flex justify-between items-center"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-slate-800">{cs.title}</span>
                        <span className="text-[10px] font-mono font-bold px-1 rounded bg-slate-100 text-slate-700">{cs.code}</span>
                      </div>
                      <span className="text-[10px] text-emerald-600 font-semibold">{cs.status}</span>
                    </div>
                  ))}
                </div>
              )}

              {searchResults.processes.length > 0 && (
                <div>
                  <span className="text-[9px] font-bold text-slate-400 uppercase px-2 py-0.5 block">Processos</span>
                  {searchResults.processes.map(p => (
                    <div 
                      key={p.id} 
                      onClick={() => handleQuickNavigate('processos')}
                      className="p-2 hover:bg-slate-50 rounded-lg cursor-pointer flex justify-between items-center"
                    >
                      <span className="font-bold font-mono text-slate-800">{p.number}</span>
                      <span className="text-[10px] text-blue-600 font-semibold">{p.area}</span>
                    </div>
                  ))}
                </div>
              )}

              {searchResults.tasks.length > 0 && (
                <div>
                  <span className="text-[9px] font-bold text-slate-400 uppercase px-2 py-0.5 block">Tarefas</span>
                  {searchResults.tasks.map(t => (
                    <div 
                      key={t.id} 
                      onClick={() => handleQuickNavigate('tarefas')}
                      className="p-2 hover:bg-slate-50 rounded-lg cursor-pointer flex justify-between items-center"
                    >
                      <span className="font-bold text-slate-800">{t.title}</span>
                      <span className="text-[10px] text-slate-400">Prazo: {t.dueDate}</span>
                    </div>
                  ))}
                </div>
              )}

              {searchResults.clients.length === 0 && searchResults.cases.length === 0 && searchResults.processes.length === 0 && searchResults.tasks.length === 0 && (
                <div className="p-3 text-center text-slate-400 italic">
                  Nenhum registro encontrado para "{globalQuery}".
                </div>
              )}
            </div>
          )}
        </div>

        {/* Direita: Perfil, Seletor RBAC, Notificações e Logout */}
        <div className="flex items-center gap-3">


          {/* Sino de Notificações */}
          <div className="relative">
            <button 
              onClick={() => setNotifOpen(!notifOpen)}
              className="p-1.5 hover:bg-slate-800 rounded-lg text-slate-300 hover:text-white cursor-pointer relative"
              title="Notificações"
            >
              <Bell size={18} />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-red-500 ring-2 ring-slate-900 animate-pulse"></span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-3 bg-white text-slate-900 rounded-xl shadow-2xl border border-slate-200 w-80 z-50 text-left overflow-hidden">
                <div className="p-3.5 bg-slate-50 border-b border-slate-100 flex justify-between items-center text-xs font-bold text-slate-700">
                  <span>Notificações ({unreadCount})</span>
                  <button 
                    onClick={async () => {
                      const unreadList = notifications.filter(n => !n.read);
                      if (unreadList.length === 0) return;
                      const ops: BatchWriteOperation[] = unreadList.map(n => ({
                        type: 'update',
                        collection: 'notifications',
                        docId: n.id,
                        data: { read: true }
                      }));
                      await executeConfirmedMutation({
                        manager: persistenceManager,
                        isHydrated: isReadyToPersist(),
                        executePersistence: () => persistenceManager.commitBatchAsync(ops),
                        applyLocalState: () => {
                          setNotifications(prev => prev.map(n => ({ ...n, read: true })));
                        },
                        applyPartialState: (details) => {
                          const confirmedNotifIds = new Set(
                            details.confirmedOperations
                              .filter(op => op.collection === 'notifications')
                              .map(op => op.docId)
                          );
                          if (confirmedNotifIds.size > 0) {
                            setNotifications(prev =>
                              prev.map(n => (confirmedNotifIds.has(n.id) ? { ...n, read: true } : n))
                            );
                          }
                        },
                        auditLog: {
                          userId: currentUser.id,
                          userName: currentUser.name,
                          userRole: currentUser.role,
                          action: 'Leitura de Notificações',
                          entity: 'Notificação',
                          details: `Marcou ${unreadList.length} notificação(ões) como lida(s)`
                        },
                        onAuditPersisted: (persistedLog) => setLogs(prev => [persistedLog, ...prev]),
                        onToast: showToast,
                        successToast: 'Notificações marcadas como lidas.',
                        failureContext: 'Não foi possível atualizar as notificações no Cloud Firestore.'
                      });
                    }}
                    className="text-[10px] text-blue-600 hover:underline cursor-pointer"
                  >
                    Marcar lidas
                  </button>
                </div>
                <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                  {notifications.map(n => (
                    <div key={n.id} className={`p-3 text-xs ${n.read ? 'bg-white text-slate-500' : 'bg-blue-50/20 text-slate-800 font-semibold'}`}>
                      <h5 className="font-bold">{n.title}</h5>
                      <p className="mt-0.5 text-[11px] text-slate-500">{n.description}</p>
                    </div>
                  ))}
                  {notifications.length === 0 && (
                    <p className="p-4 text-center italic text-slate-400">Nenhuma notificação no momento.</p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Informações do Usuário & Logout */}
          <div className="flex items-center gap-2 pl-2 border-l border-slate-800">
            <div className="text-right hidden sm:block">
              <span className="text-xs font-bold text-slate-200 block leading-tight">{currentUser.name}</span>
              <span className="text-[10px] font-semibold text-blue-400">Advogado titular</span>
            </div>
            <button
              onClick={handleLogout}
              className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-slate-800 rounded-lg cursor-pointer transition-colors"
              title="Sair da Sessão"
            >
              <LogOut size={16} />
            </button>
          </div>

        </div>

      </header>

      {/* Layout Principal com Sidebar e Viewport */}
      <div className="flex-1 flex overflow-hidden min-h-0 relative">
        
        {/* SIDEBAR DESKTOP */}
        <aside 
          aria-label="Menu Lateral Principal"
          className={`bg-slate-900 border-r border-slate-800 text-slate-400 flex flex-col justify-between transition-all shrink-0 z-30 hidden sm:flex h-full min-h-0 select-none ${
            sidebarOpen ? 'w-60' : 'w-16'
          }`}
        >
          <div className="py-3 flex-1 overflow-y-auto min-h-0 space-y-1">
            <SidebarBtn active={activeTab === 'dashboard'} icon={<BarChart size={16} />} label="Dashboard" collapsed={!sidebarOpen} onClick={() => setActiveTab('dashboard')} />
            <SidebarBtn active={activeTab === 'casos'} icon={<FolderKanban size={16} />} label="Casos" collapsed={!sidebarOpen} onClick={() => { setSelectedCaseId(null); setActiveTab('casos'); }} />
            <SidebarBtn active={activeTab === 'clientes'} icon={<Users size={16} />} label="Clientes" collapsed={!sidebarOpen} onClick={() => setActiveTab('clientes')} />
            <SidebarBtn active={activeTab === 'processos'} icon={<Briefcase size={16} />} label="Processos" collapsed={!sidebarOpen} onClick={() => setActiveTab('processos')} />
            <SidebarBtn active={activeTab === 'tarefas'} icon={<CheckSquare size={16} />} label="Tarefas & Prazos" collapsed={!sidebarOpen} onClick={() => setActiveTab('tarefas')} />
            <SidebarBtn active={activeTab === 'calendario'} icon={<CalendarIcon size={16} />} label="Calendário" collapsed={!sidebarOpen} onClick={() => setActiveTab('calendario')} />
              <SidebarBtn active={activeTab === 'financeiro'} icon={<DollarSign size={16} />} label="Financeiro" collapsed={!sidebarOpen} onClick={() => setActiveTab('financeiro')} />
              <SidebarBtn active={activeTab === 'honorarios'} icon={<FileText size={16} />} label="Honorários" collapsed={!sidebarOpen} onClick={() => setActiveTab('honorarios')} />
              <SidebarBtn active={activeTab === 'relatorios-financeiros'} icon={<BarChart size={16} />} label="Relatórios Financeiros" collapsed={!sidebarOpen} onClick={() => setActiveTab('relatorios-financeiros')} />
            <SidebarBtn active={activeTab === 'relatorios'} icon={<BarChart size={16} />} label="Relatórios & Auditoria" collapsed={!sidebarOpen} onClick={() => setActiveTab('relatorios')} />
            <SidebarBtn active={activeTab === 'configuracoes'} icon={<SettingsIcon size={16} />} label="Configurações" collapsed={!sidebarOpen} onClick={() => setActiveTab('configuracoes')} />
          </div>

          {sidebarOpen && (
            <div className="p-3.5 bg-slate-950/60 border-t border-slate-800 text-[10px] text-slate-500 text-center font-medium shrink-0">
              <span>{settings.tradeName}</span>
              <span className="block text-[9px] text-slate-600 mt-0.5">Versão 2.0 (Produção)</span>
            </div>
          )}
        </aside>

        {/* SIDEBAR MOBILE OVERLAY */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 bg-slate-950/60 z-50 sm:hidden flex" onClick={() => setMobileMenuOpen(false)}>
            <div 
              className="w-64 bg-slate-900 h-full p-4 flex flex-col justify-between text-slate-400 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-col flex-1 min-h-0 space-y-3">
                <div className="flex justify-between items-center pb-2 border-b border-slate-800 shrink-0">
                  <span className="font-extrabold text-white text-sm">Menu de Navegação</span>
                  <button onClick={() => setMobileMenuOpen(false)} className="text-slate-400 p-1 hover:text-white cursor-pointer">
                    <X size={18} />
                  </button>
                </div>
                <div className="space-y-1 overflow-y-auto flex-1 min-h-0 pr-1">
                  <SidebarBtn active={activeTab === 'dashboard'} icon={<BarChart size={16} />} label="Dashboard" collapsed={false} onClick={() => { handleQuickNavigate('dashboard'); setMobileMenuOpen(false); }} />
                  <SidebarBtn active={activeTab === 'casos'} icon={<FolderKanban size={16} />} label="Casos" collapsed={false} onClick={() => { setSelectedCaseId(null); handleQuickNavigate('casos'); setMobileMenuOpen(false); }} />
                  <SidebarBtn active={activeTab === 'clientes'} icon={<Users size={16} />} label="Clientes" collapsed={false} onClick={() => { handleQuickNavigate('clientes'); setMobileMenuOpen(false); }} />
                  <SidebarBtn active={activeTab === 'processos'} icon={<Briefcase size={16} />} label="Processos" collapsed={false} onClick={() => { handleQuickNavigate('processos'); setMobileMenuOpen(false); }} />
                  <SidebarBtn active={activeTab === 'tarefas'} icon={<CheckSquare size={16} />} label="Tarefas & Prazos" collapsed={false} onClick={() => { handleQuickNavigate('tarefas'); setMobileMenuOpen(false); }} />
                  <SidebarBtn active={activeTab === 'calendario'} icon={<CalendarIcon size={16} />} label="Calendário" collapsed={false} onClick={() => { handleQuickNavigate('calendario'); setMobileMenuOpen(false); }} />
                    <SidebarBtn active={activeTab === 'financeiro'} icon={<DollarSign size={16} />} label="Financeiro" collapsed={false} onClick={() => { handleQuickNavigate('financeiro'); setMobileMenuOpen(false); }} />
                    <SidebarBtn active={activeTab === 'honorarios'} icon={<FileText size={16} />} label="Honorários" collapsed={false} onClick={() => { handleQuickNavigate('honorarios'); setMobileMenuOpen(false); }} />
                    <SidebarBtn active={activeTab === 'relatorios-financeiros'} icon={<BarChart size={16} />} label="Relatórios Financeiros" collapsed={false} onClick={() => { handleQuickNavigate('relatorios-financeiros'); setMobileMenuOpen(false); }} />
                  <SidebarBtn active={activeTab === 'relatorios'} icon={<BarChart size={16} />} label="Relatórios & Auditoria" collapsed={false} onClick={() => { handleQuickNavigate('relatorios'); setMobileMenuOpen(false); }} />
                  <SidebarBtn active={activeTab === 'configuracoes'} icon={<SettingsIcon size={16} />} label="Configurações" collapsed={false} onClick={() => { handleQuickNavigate('configuracoes'); setMobileMenuOpen(false); }} />
                </div>
              </div>
              <button 
                onClick={handleLogout}
                className="w-full py-2 bg-red-950/40 text-red-400 hover:bg-red-900/50 hover:text-red-300 border border-red-900/50 rounded-lg text-xs font-bold flex items-center justify-center gap-2 mt-3 shrink-0 cursor-pointer transition-colors"
              >
                <LogOut size={14} /> Sair
              </button>
            </div>
          </div>
        )}

        {/* VIEWPORT PRINCIPAL */}
        <main className="flex-1 overflow-y-auto min-h-0 min-w-0 p-4 sm:p-6 lg:p-8">
          <div className="max-w-7xl mx-auto space-y-6">
            <Suspense fallback={<ScreenLoading />}>
            
            {activeTab === 'dashboard' && (
              <Dashboard 
                clients={clients}
                cases={cases}
                processes={processes}
                tasks={tasks}
                events={events}
                transactions={transactions}
                honorariumContracts={honorariumContracts}
                logs={logs}
                onNavigate={handleQuickNavigate}
                onResetData={handleResetDatabase}
                onOpenQuickEvent={() => setActiveTab('calendario')}
                onOpenQuickTask={() => setActiveTab('tarefas')}
                currentUser={currentUser}
                onOpenSeedDemo={() => setIsSeedModalOpen(true)}
              />
            )}

            {activeTab === 'casos' && (
              <CaseFolderView 
                cases={cases}
                clients={clients}
                processes={processes}
                movements={movements}
                tasks={tasks}
                events={events}
                transactions={transactions}
                currentUser={currentUser}
                selectedCaseId={selectedCaseId}
                onSelectCase={setSelectedCaseId}
                onAddCase={handleAddCase}
                onUpdateCase={handleUpdateCase}
                onAddClientQuick={handleAddClientFromCase}
                onAddProcess={handleAddProcess}
                onDeleteCase={handleDeleteCase}
                onAddMovement={handleAddMovement}
                onAddTask={handleAddTask}
                onUpdateTask={handleUpdateTask}
                onAddEvent={handleAddEvent}
                onAddTransaction={handleAddTransaction}
                onUpdateClient={handleUpdateClient}
                onRecordWhatsAppSent={handleRecordWhatsAppSent}
                onNavigate={(tab, targetId) => {
                  setActiveTab(tab);
                  if (tab === 'casos' && targetId) {
                    setSelectedCaseId(targetId);
                  }
                }}
              />
            )}

            {activeTab === 'clientes' && (
              <Clients 
                clients={clients}
                cases={cases}
                processes={processes}
                tasks={tasks}
                transactions={transactions}
                currentUser={currentUser}
                onAddClient={handleAddClient}
                onUpdateClient={handleUpdateClient}
                onDeleteClient={handleDeleteClient}
                onNavigateToProcess={(procId) => setActiveTab('processos')}
                onNavigateToCase={(caseId) => {
                  setSelectedCaseId(caseId);
                  setActiveTab('casos');
                }}
              />
            )}

            {activeTab === 'processos' && (
              <Processes 
                processes={processes}
                cases={cases}
                clients={clients}
                movements={movements}
                transactions={transactions}
                portalLinks={portalLinks}
                currentUser={currentUser}
                onAddProcess={handleAddProcess}
                onUpdateProcess={handleUpdateProcess}
                onDeleteProcess={handleDeleteProcess}
                onAddMovement={handleAddMovement}
                onUpdateMovement={handleUpdateMovement}
                onAddTask={handleAddTask}
                onDeleteMovement={handleDeleteMovement}
                onGeneratePortalLink={handleGeneratePortalLink}
                onRevokePortalLink={handleRevokePortalLink}
                onNavigateToPortal={(token) => {
                  setActivePortalToken(token);
                  window.location.hash = `/portal/${token}`;
                }}
                onNavigateToCase={(caseId) => {
                  setSelectedCaseId(caseId);
                  setActiveTab('casos');
                }}
                onUpdateClient={handleUpdateClient}
                onRecordWhatsAppSent={handleRecordWhatsAppSent}
              />
            )}

            {activeTab === 'tarefas' && (
              <Tasks 
                tasks={tasks}
                cases={cases}
                processes={processes}
                clients={clients}
                currentUser={currentUser}
                onAddTask={handleAddTask}
                onUpdateTask={handleUpdateTask}
                onDeleteTask={handleDeleteTask}
              />
            )}

            {activeTab === 'calendario' && (
              <CalendarView 
                currentUser={currentUser}
                events={events}
                tasks={tasks}
                movements={movements}
                cases={cases}
                clients={clients}
                processes={processes}
                onAddEvent={handleAddEvent}
                onDeleteEvent={handleDeleteEvent}
              />
            )}

            {activeTab === 'honorarios' && (
              <HonorariumContracts
                contracts={honorariumContracts}
                transactions={transactions}
                clients={clients}
                cases={cases}
                currentUser={currentUser}
                onCreate={handleCreateHonorariumContract}
                onUpdate={handleUpdateHonorariumContract}
                onGenerateInstallments={handleGenerateSuccessFeeInstallments}
                onRecordPayment={handleRecordHonorariumPayment}
              />
            )}

            {activeTab === 'financeiro' && (
              <Financial 
                transactions={transactions}
                cases={cases}
                clients={clients}
                processes={processes}
                currentUser={currentUser}
                onAddTransaction={handleAddTransaction}
                onUpdateTransaction={handleUpdateTransaction}
                onDeleteTransaction={handleDeleteTransaction}
              />
            )}

            {activeTab === 'relatorios-financeiros' && (
              <FinancialReports
                transactions={transactions}
                contracts={honorariumContracts}
                clients={clients}
                cases={cases}
                currentUser={currentUser}
              />
            )}

            {activeTab === 'relatorios' && (
              <AuditLogs 
                logs={logs}
                clients={clients}
                processes={processes}
                tasks={tasks}
                transactions={transactions}
              />
            )}


            {activeTab === 'configuracoes' && (
              <Configuracoes 
                settings={settings}
                currentUser={currentUser!}
                onSaveSettings={handleSaveSettings}
                onResetDatabase={handleResetDatabase}
                onExportFullBackup={handleExportFullBackup}
                onApplyImport={handleApplyImport}
                onRestoreSafetyBackup={handleRestoreSafetyBackup}
                onShowToast={showToast}
              />
            )}

            </Suspense>
          </div>
        </main>

      </div>

      {/* Confirmação de Redefinição da Base */}
      <ConfirmModal
        isOpen={isResetConfirmOpen}
        title="Restaurar Dados Originais de Fábrica"
        message={
          persistenceManager.getMode() === 'firestore'
            ? 'A restauração de fábrica via navegador não está habilitada com Cloud Firestore ativo.'
            : 'Atenção: Deseja redefinir todas as tabelas e dados para os registros originais de demonstração?'
        }
        details={
          persistenceManager.getMode() === 'firestore'
            ? 'No modo Cloud Firestore, esta ação não executa limpeza nem recriação de coleções remotas. Os dados existentes serão mantidos sem alteração.'
            : 'Todas as alterações da sessão local atual serão limpas para o estado inicial.'
        }
        confirmLabel={persistenceManager.getMode() === 'firestore' ? 'Entendi' : 'Sim, Restaurar Dados'}
        onConfirm={async () => {
          if (persistenceManager.getMode() === 'firestore') {
            setIsResetConfirmOpen(false);
            showToast(
              'Restauração de fábrica remota desativada no modo Cloud Firestore. Nenhum dado remoto ou local foi alterado.',
              'error'
            );
            return;
          }
          await logAudit('Redefinição Local', 'Sistema', 'Restaurou armazenamento local para os dados originais de fábrica.');
          persistenceManager.clearAll();
          window.location.reload();
        }}
        onCancel={() => setIsResetConfirmOpen(false)}
      />

      {/* Modal de Carga Controlada de Demonstração (Etapa 4.1.43) */}
      {isSeedModalOpen && (
        <Suspense fallback={null}>
          <SeedDemoModal
            isOpen={isSeedModalOpen}
            currentUser={currentUser}
            onClose={() => setIsSeedModalOpen(false)}
            onSuccess={handleSeedSuccess}
          />
        </Suspense>
      )}
    </div>
  );
}
