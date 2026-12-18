export type UserRole = 'Administrador' | 'Advogado' | 'Assistente' | 'Estagiário';

export interface User {
  id: string;
  name: string;
  email: string;
  passwordHash?: string; // Hash opcional (utilizado apenas no modo legado/local)
  role: UserRole;
  oabNumber?: string;
  phone?: string;
  avatar?: string;
  status: 'Ativo' | 'Inativo';
  createdAt: string;
}

export interface UserSession {
  token: string;
  user: User;
  expiresAt: string;
}

export interface Address {
  cep: string;
  state: string;
  city: string;
  district: string;
  street: string;
  number: string;
  complement?: string;
}

export type ClientStatus = 'Ativo' | 'Inativo';

export interface Client {
  id: string;
  type: 'PF' | 'PJ';
  name: string; // Nome completo ou Razão Social
  tradeName?: string; // Nome Fantasia (PJ)
  document: string; // CPF ou CNPJ validado
  rg?: string; // RG (PF)
  dob?: string; // Data de nascimento (PF)
  email: string;
  phone: string;
  whatsapp: string;
  address: Address;
  representativeName?: string; // Representante legal (PJ)
  representativeCpf?: string; // CPF do representante (PJ)
  profession?: string; // Profissão (PF)
  status?: ClientStatus; // Situação do cliente; ausente em cadastros antigos = 'Ativo'
  observations?: string;
  driveUrl?: string; // Link da pasta do cliente no Google Drive (apenas o endereço; o LexFlow não guarda arquivos)
  createdAt: string;
  updatedAt?: string;
}

export type ProcessStatus = 
  | 'Em andamento' 
  | 'Aguardando decisão' 
  | 'Aguardando providência' 
  | 'Suspenso' 
  | 'Encerrado' 
  | 'Arquivado';

export type PriorityLevel = 'Baixa' | 'Média' | 'Alta' | 'Urgente';

export interface Process {
  id: string;
  caseId?: string; // FK opcional: CASO -> PROCESSO
  number: string; // Número CNJ único
  clientId: string; // FK obrigatória: Relacionamento CLIENTE -> PROCESSO
  area: string; // Ex: Direito Cível, Tributário, Trabalhista
  court: string; // Tribunal (Ex: TJMG, TRF1, TRT2)
  office: string; // Vara/Órgão
  comarca: string;
  instance: string; // 1ª Instância, 2ª Instância, Superior
  class: string; // Classe processual
  subject: string; // Assunto principal
  clientPolo: 'Ativo' | 'Passivo' | 'Terceiro';
  contraryParty: string; // Parte contrária
  contraryPartyDocument?: string; // CPF/CNPJ da parte contrária (quando pertinente; uso interno)
  phase?: string; // Fase processual (ex.: Conhecimento, Recursal, Execução)
  externalUrl?: string; // Link manual de consulta processual (o sistema não consulta tribunais)
  responsibleLawyerId: string; // FK: Advogado responsável
  responsibleLawyerName: string;
  distributionDate: string;
  value: number; // Valor da causa
  status: ProcessStatus;
  priority: PriorityLevel;
  confidential: boolean; // Segredo de justiça
  portalAuthorizationVersion?: number; // Época/versão monotônica de autorização de links (incrementada na revogação)
  portalRevocationPending?: boolean; // Indica revogação em lote ainda pendente de conclusão
  observations?: string;
  driveUrl?: string; // Link da pasta do processo no Google Drive (apenas o endereço; o LexFlow não guarda arquivos)
  createdAt: string;
  updatedAt?: string;
}

export interface ProcessMovement {
  id: string;
  processId: string; // FK obrigatória: Relacionamento PROCESSO -> ANDAMENTO
  date: string; // Data da movimentação
  title: string;
  description: string;
  type: string; // Petição, Decisão, Despacho, Sentença, Audiência, Intimação, etc.
  registeredByUserId: string; // FK: Usuário que registrou
  registeredByName: string;
  visibleToClient: boolean; // Flag de privacidade para Portal do Cliente
  observations?: string; // Notas internas (nunca enviadas ao cliente)
  whatsappSentAt?: string; // Data/hora em que a atualização foi preparada/enviada ao WhatsApp
  whatsappSentTo?: string; // Número de telefone de destino utilizado
  source?: 'manual' | 'comunicacao_whatsapp'; // Origem do registro (andamentos são sempre lançados manualmente)
  // Providência decorrente do andamento (uso interno; nunca exposta ao Portal do Cliente)
  actionRequired?: string; // O que precisa ser feito (ex.: "Manifestar-se sobre o laudo")
  actionDueDate?: string; // Data-limite informada/conferida pelo advogado (AAAA-MM-DD)
  actionStatus?: MovementActionStatus; // Situação da providência
  createdAt: string;
}

export type MovementActionStatus = 'Pendente' | 'Cumprida' | 'Dispensada';

export interface ClientPortalLink {
  id: string;
  processId: string; // FK: PROCESSO -> LINK_PORTAL
  clientId: string; // FK: CLIENTE -> LINK_PORTAL
  token: string; // Token aleatório criptográfico e não previsível
  authorizationVersion?: number; // Versão de autorização do processo sob a qual o link foi emitido
  isActive: boolean;
  createdAt: string;
  expiresAt: string; // Data de validade configurável
  revokedAt?: string; // Data de revogação
  revokedByUserId?: string;
  revokedByAuthorizationVersion?: number; // Versão da revogação que invalidou o link
  accessCount: number;
  lastAccessedAt?: string;
}

// DTO Público sanitizado: O que o cliente tem permissão para visualizar
export interface PublicPortalOfficeInfo {
  officeName: string;
  oabRegistration?: string;
  email?: string;
  phone?: string;
  whatsapp?: string;
  formattedAddress?: string;
  welcomeMessage?: string;
  privacyPolicyUrl?: string;
}

export interface PublicPortalData {
  processNumber: string;
  area: string;
  court: string;
  office: string;
  comarca: string;
  instance?: string;
  subject?: string;
  status: ProcessStatus;
  distributionDate: string;
  clientName: string;
  lastUpdatedDate: string;
  responsibleLawyer: {
    name: string;
    email: string;
    phone: string;
    oab?: string;
  };
  officeInfo?: PublicPortalOfficeInfo;
  movements: Array<{
    id: string;
    date: string;
    title: string;
    description: string;
    type: string;
  }>;
}

export type TaskStatus = 'A fazer' | 'Em andamento' | 'Concluída' | 'Cancelada';

export interface Task {
  id: string;
  caseId?: string; // FK opcional: CASO -> TAREFA
  title: string;
  description: string;
  processId?: string; // FK opcional: PROCESSO -> TAREFA
  clientId?: string; // FK opcional: CLIENTE -> TAREFA
  movementId?: string; // FK opcional: ANDAMENTO -> TAREFA (tarefa gerada a partir de uma providência)
  responsibleId: string; // FK obrigatória: USUÁRIO -> TAREFA
  responsibleName: string;
  priority: PriorityLevel;
  dueDate: string;
  dueTime?: string;
  status: TaskStatus;
  category: string;
  createdAt: string;
  completedAt?: string;
}

export type EventType = 
  | 'audiência' 
  | 'reunião' 
  | 'prazo' 
  | 'compromisso' 
  | 'diligência' 
  | 'atendimento' 
  | 'outro';

export interface CalendarEvent {
  id: string;
  caseId?: string; // FK opcional: CASO -> EVENTO
  title: string;
  type: EventType;
  date: string;
  time: string;
  duration: number; // minutos
  location?: string;
  description?: string;
  processId?: string; // FK opcional: PROCESSO -> EVENTO
  clientId?: string; // FK opcional: CLIENTE -> EVENTO
  responsibleId: string; // FK obrigatória: USUÁRIO -> EVENTO
  responsibleName: string;
  createdAt: string;
}

export type FinancialType = 'receita' | 'despesa';
export type FinancialStatus = 'Pendente' | 'Pago' | 'Vencido' | 'Cancelado';

export type HonorariumContractType = 'Fixo' | 'Êxito';
export type HonorariumContractStatus = 'Ativo' | 'Encerrado' | 'Cancelado';

export interface HonorariumPaymentRecord {
  id: string;
  amount: number;
  date: string;
  method: string;
  registeredByUserId: string;
  createdAt: string;
}

export interface HonorariumContractInstallment {
  id: string;
  transactionId: string;
  number: number;
  amount: number;
  dueDate: string;
  paymentHistory?: HonorariumPaymentRecord[];
}

export interface HonorariumContract {
  id: string;
  clientId: string;
  caseId?: string;
  title: string;
  feeType: HonorariumContractType;
  totalAmount: number;
  successFeePercentage?: number;
  successFeeConfirmedAt?: string;
  signedDate: string;
  paymentMethod: string;
  status: HonorariumContractStatus;
  installments: HonorariumContractInstallment[];
  observations?: string;
  registeredByUserId: string;
  createdAt: string;
  updatedAt?: string;
}

export interface FinancialTransaction {
  id: string;
  caseId?: string; // FK opcional: CASO -> LANÇAMENTO FINANCEIRO
  type: FinancialType;
  description: string;
  clientId?: string; // FK opcional: CLIENTE -> LANÇAMENTO FINANCEIRO
  processId?: string; // FK opcional: PROCESSO -> LANÇAMENTO FINANCEIRO
  category: string;
  value: number;
  paidAmount?: number; // Total efetivamente recebido/pago; permite quitação parcial
  contractId?: string; // FK opcional: CONTRATO DE HONORÁRIOS -> PARCELA FINANCEIRA
  installmentNumber?: number;
  installmentCount?: number;
  competenceDate?: string; // Mês de competência (AAAA-MM-DD); ausente em lançamentos antigos = data de vencimento
  dueDate: string;
  paymentDate?: string;
  status: FinancialStatus;
  paymentMethod?: string;
  supplier?: string;
  observations?: string;
  registeredByUserId: string;
  createdAt: string;
}

/**
 * @deprecated O módulo Documentos foi removido do LexFlow (documentos ficam no Google Drive).
 * O tipo permanece apenas para ler/restaurar backups antigos e dados legados no Firestore.
 */
export interface LegalDocument {
  id: string;
  caseId?: string; // FK opcional: CASO -> DOCUMENTO
  name: string;
  size: string;
  type: string;
  processId?: string; // FK opcional: PROCESSO -> DOCUMENTO
  clientId?: string; // FK opcional: CLIENTE -> DOCUMENTO
  uploadDate: string;
  fileUrl: string;
  uploadedByUserId: string;
}

export interface Notification {
  id: string;
  userId?: string;
  title: string;
  description: string;
  type: 'tarefa' | 'audiência' | 'prazo' | 'financeiro' | 'sistema';
  date: string;
  read: boolean;
  link?: string;
}

export interface AuditLog {
  id: string;
  userId: string; // FK: USUÁRIO -> AUDITORIA
  userName: string;
  userRole: UserRole;
  action: string;
  entity: string; // Ex: 'Cliente', 'Processo', 'Andamento', 'Financeiro', 'PortalToken'
  entityId?: string; // ID do registro afetado
  details: string; // Descrição legível da ação
  changes?: string; // Alteração realizada quando aplicável
  timestamp: string;
}

export interface OfficeSettings {
  officeName: string;
  tradeName: string;
  cnpj: string;
  oabRegistration: string;
  email: string;
  phone: string;
  whatsapp: string;
  address: Address;
  portalLinkExpirationDays: number;
  portalWelcomeMessage: string;
  lgpdPrivacyPolicyUrl: string;
}

// Matriz de Capacidades de Autorização

// ==========================================
// MÓDULO CENTRAL: PASTA DO CASO (CASE FOLDER)
// ==========================================

export type CaseStatus = 
  | 'Ativo' 
  | 'Em negociação' 
  | 'Em andamento' 
  | 'Aguardando decisão' 
  | 'Fase recursal' 
  | 'Cumprimento de sentença' 
  | 'Encerrado' 
  | 'Arquivado';

export interface CaseNote {
  id: string;
  caseId: string;
  authorId: string;
  authorName: string;
  title: string;
  content: string;
  category: 'Estratégia' | 'Reunião' | 'Tese Jurídica' | 'Parecer' | 'Geral';
  createdAt: string;
  updatedAt?: string;
}

export type NextActionStatus = 'Pendente' | 'Em andamento' | 'Concluída' | 'Cancelada';

export interface CaseNextAction {
  id?: string;
  description: string; // Descrição da providência
  responsibleId: string; // FK: Advogado ou colaborador responsável
  responsibleName: string;
  status: NextActionStatus;
  targetDate?: string; // Data prevista (operacional interna - NÃO é prazo processual oficial)
  notes?: string;
  updatedAt?: string;
}

export interface CaseFolder {
  id: string;
  code: string; // Identificador/código único (ex: CAS-2026-001)
  title: string; // Título/Identificação do caso
  clientId: string; // FK obrigatória: Cliente titular vinculado
  processIds: string[]; // Suporte a múltiplos processos judiciais vinculados (1:N)
  responsibleLawyerId: string; // FK: Advogado titular responsável
  responsibleLawyerName: string;
  area: string; // Área do direito (ex: Direito Cível, Trabalhista, Tributário, etc.)
  status: CaseStatus;
  priority: PriorityLevel;
  description: string; // Objeto da lide, fatos essenciais e estratégia geral
  startDate: string; // Data de abertura da pasta
  estimatedEndDate?: string;
  estimatedValue?: number; // Valor econômico envolvido ou estimado da causa
  tags?: string[];
  notes?: CaseNote[];
  nextAction?: CaseNextAction; // Próxima providência registrada
  isArchived?: boolean; // Arquivamento administrativo, independente da situação jurídica
  archivedAt?: string; // Data/hora do arquivamento
  createdAt: string;
  updatedAt?: string;
}

// ==========================================
// CATÁLOGO NACIONAL DE TRIBUNAIS (referência para cadastro manual)
// ==========================================

export type CourtBranch = 
  | 'estadual' 
  | 'federal' 
  | 'trabalho' 
  | 'eleitoral' 
  | 'militar' 
  | 'superior';

export type ProceduralSystem = 
  | 'PJe 2.x' 
  | 'PJe 1.x' 
  | 'e-SAJ' 
  | 'Eproc' 
  | 'Projudi' 
  | 'Creta' 
  | 'PDPJ-Br' 
  | 'Tucujuris'
  | 'Sistemas Próprios';

/** Sigla do tribunal (ex.: 'TJES', 'TRF2', 'TRT17'). */
export type CourtCode = string;

export interface CourtOption {
  code: CourtCode;
  name: string;
  branch: CourtBranch;
  state?: string; // UF ou 'BR'
  system: ProceduralSystem;
  instance: '1ª Instância' | '2ª Instância' | '1ª e 2ª Instâncias' | 'Tribunal Superior' | 'Órgão de Controle';
  publicSearchUrl?: string; // Link do portal oficial para consulta manual
  isPriority?: boolean; // Flag de destaque, ex: TJES
  notes?: string;
}
