/**
 * LEXFLOW — TIPAGEM DA CAMADA DE ABSTRAÇÃO DA PERSISTÊNCIA
 * 
 * Define o contrato arquitetural para desacoplar a lógica de negócio e os componentes
 * de interface do mecanismo físico de armazenamento (localStorage, futuro Firestore, etc.).
 */

export type KnownStorageKey =
  | 'settings'
  | 'users'
  | 'clients'
  | 'cases'
  | 'processes'
  | 'movements'
  | 'portal_links'
  | 'tasks'
  | 'events'
  | 'transactions'
  | 'honorarium_contracts'
  | 'logs'
  | 'notifications'
  | 'documents';

/**
 * Nomes canônicos das 17 coleções de primeiro nível declaradas no blueprint e em firestore.rules.
 */
export type FirestoreCollectionName =
  | 'users'
  | 'clients'
  | 'cases'
  | 'processes'
  | 'movements'
  | 'portal_links'
  | 'tasks'
  | 'calendar_events'
  | 'financial_transactions'
  | 'honorarium_contracts'
  | 'audit_logs'
  | 'notifications'
  | 'office_settings';

/**
 * Mapeamento entre as chaves lógicas de storage do LexFlow e as coleções canônicas do Cloud Firestore.
 */
export const STORAGE_KEY_TO_COLLECTION: Record<string, FirestoreCollectionName> = {
  settings: 'office_settings',
  users: 'users',
  clients: 'clients',
  cases: 'cases',
  processes: 'processes',
  movements: 'movements',
  portal_links: 'portal_links',
  tasks: 'tasks',
  events: 'calendar_events',
  transactions: 'financial_transactions',
  honorarium_contracts: 'honorarium_contracts',
  logs: 'audit_logs',
  notifications: 'notifications',
  calendar_events: 'calendar_events',
  financial_transactions: 'financial_transactions',
  audit_logs: 'audit_logs',
  office_settings: 'office_settings'
};

export type PersistenceMode = 'local' | 'firestore';

export interface BatchWriteOperation {
  type: 'create' | 'update' | 'delete';
  collection: string;
  docId: string;
  data?: any;
  deleteFields?: string[];
}

export type PortalLinkRevocationResult =
  | { status: 'revoked'; link: import('../../types').ClientPortalLink }
  | { status: 'already_revoked'; link: import('../../types').ClientPortalLink }
  | { status: 'not_found' };

export interface PartialBatchFailureDetails {
  totalOperations: number;
  totalChunks: number;
  confirmedChunks: number;
  failedChunkIndex: number;
  confirmedOperations: BatchWriteOperation[];
  failedOperations: BatchWriteOperation[];
  confirmedCount: number;
  failedCount: number;
  isPartialSuccess: boolean;
  affectedCollections?: string[];
}

export interface StorageMetadata {
  adapterName: string;
  mode: PersistenceMode;
  storagePrefix: string;
  isAvailable: boolean;
  version: string;
}

/**
 * Contrato formal para qualquer adaptador de persistência do LexFlow.
 */
export interface IPersistenceAdapter {
  /** Nome identificador do adaptador (ex: 'LocalStorageAdapter', 'FirestoreAdapter') */
  readonly name: string;

  /** Tipo de armazenamento físico associado */
  readonly type: 'localStorage' | 'firestore' | 'memory';

  /** Prefixo de chaves utilizado para isolamento de namespace (ex: 'lexflow_') */
  readonly prefix: string;

  /**
   * Leitura síncrona de uma entidade tipada.
   * Preserva a compatibilidade imediata com os hooks useState e inicializadores do React.
   */
  get<T>(key: string, defaultValue: T): T;

  /**
   * Gravação síncrona de uma entidade tipada.
   */
  set<T>(key: string, value: T): void;

  /**
   * Remoção síncrona de uma entidade pelo identificador de chave.
   */
  remove(key: string): void;

  /**
   * Limpa todas as chaves associadas ao prefixo do LexFlow.
   */
  clear(): void;

  /**
   * Leitura assíncrona — provê a interface necessária para a futura migração
   * transparente para o Firestore sem necessidade de refatorar contratos.
   */
  getAsync<T>(key: string, defaultValue: T): Promise<T>;

  /**
   * Gravação assíncrona para compatibilidade com I/O remoto.
   */
  setAsync<T>(key: string, value: T): Promise<void>;

  /**
   * Remoção assíncrona.
   */
  removeAsync(key: string): Promise<void>;

  /**
   * Leitura assíncrona de documento individual por coleção e identificador.
   */
  getDocAsync?<T>(collection: string, docId: string, defaultValue?: T | null): Promise<T | null>;

  /**
   * Criação explícita assíncrona de novo documento individual (sem sobrescrever registros existentes em append-only).
   */
  createDocAsync?<T>(collection: string, docId: string, data: T): Promise<void>;

  /**
   * Revogação estrita/idempotente de link do portal. Não deve usar fallback de update/set.
   */
  revokePortalLinkAsync?(linkId: string, userId: string): Promise<PortalLinkRevocationResult>;

  /**
   * Atualização assíncrona pontual de documento individual preservando createdAt e registrando updatedAt.
   */
  updateDocAsync?<T>(
    collection: string,
    docId: string,
    data: Partial<T>,
    options?: { deleteFields?: string[] }
  ): Promise<void>;

  /**
   * Gravação assíncrona de documento individual por coleção e identificador.
   */
  setDocAsync?<T>(collection: string, docId: string, data: T): Promise<void>;

  /**
   * Exclusão assíncrona de documento individual por coleção e identificador.
   */
  deleteDocAsync?(collection: string, docId: string): Promise<void>;

  /**
   * Exclusão assíncrona de múltiplos documentos por identificadores.
   */
  deleteManyDocsAsync?(collection: string, docIds: string[]): Promise<void>;

  /**
   * Commit atômico em lote de operações individuais (create / update / delete).
   */
  commitBatchAsync?(operations: BatchWriteOperation[]): Promise<void>;

  /**
   * Leitura de todos os documentos individuais de uma coleção.
   */
  getCollectionAsync?<T>(collection: string): Promise<T[]>;

  /**
   * Hidratação assíncrona inicial de dados remotos para o cache em memória.
   */
  hydrateAll?(fallbackSettings?: any): Promise<any>;

  /**
   * Verifica se o backend de persistência está acessível e operacional.
   */
  isAvailable(): boolean;

  /**
   * Retorna os metadados de diagnóstico do adaptador ativo.
   */
  getMetadata(): StorageMetadata;
}
