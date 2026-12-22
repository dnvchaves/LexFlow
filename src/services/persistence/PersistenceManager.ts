import { IPersistenceAdapter, PersistenceMode, StorageMetadata, BatchWriteOperation, PortalLinkRevocationResult } from './types';
import { LocalStorageAdapter } from './LocalStorageAdapter';
import { FirestoreAdapter } from './FirestoreAdapter';
import { Firestore } from 'firebase/firestore';

/**
 * GERENCIADOR CENTRAL DE PERSISTÊNCIA (PersistenceManager)
 *
 * Atua como intermediário singleton entre o LexFlow e o mecanismo físico de armazenamento.
 * Suporta operação confirmada em nível de documento (createDocAsync, updateDocAsync,
 * deleteDocAsync, commitBatchAsync) tanto no FirestoreAdapter quanto no LocalStorageAdapter.
 */
export class PersistenceManager {
  private activeAdapter: IPersistenceAdapter;
  private currentMode: PersistenceMode = 'local';

  constructor(initialAdapter?: IPersistenceAdapter) {
    this.activeAdapter = initialAdapter || new LocalStorageAdapter();
    this.currentMode = this.activeAdapter.type === 'firestore' ? 'firestore' : 'local';
  }

  /**
   * Retorna o adaptador atualmente em operação.
   */
  getAdapter(): IPersistenceAdapter {
    return this.activeAdapter;
  }

  /**
   * Permite alternar o adaptador (ex: LocalStorageAdapter <-> FirestoreAdapter).
   */
  setAdapter(adapter: IPersistenceAdapter): void {
    this.activeAdapter = adapter;
    this.currentMode = adapter.type === 'firestore' ? 'firestore' : 'local';
  }

  /**
   * Ativa explicitamente o adaptador local (LocalStorage).
   * Modo ativo padrão da aplicação.
   */
  useLocalAdapter(): void {
    this.setAdapter(new LocalStorageAdapter());
  }

  /**
   * Ativa explicitamente o adaptador remoto Cloud Firestore.
   * Não altera os dados armazenados no LocalStorage.
   */
  useFirestoreAdapter(customFirestore?: Firestore): void {
    this.setAdapter(new FirestoreAdapter(customFirestore));
  }

  /**
   * Modo de persistência corrente ('local' | 'firestore').
   */
  getMode(): PersistenceMode {
    return this.currentMode;
  }

  /**
   * Leitura síncrona de uma entidade.
   */
  getEntity<T>(key: string, defaultValue: T): T {
    return this.activeAdapter.get<T>(key, defaultValue);
  }

  /**
   * Gravação síncrona de uma entidade.
   */
  setEntity<T>(key: string, value: T): void {
    this.activeAdapter.set<T>(key, value);
  }

  /**
   * Remoção síncrona de uma entidade.
   */
  removeEntity(key: string): void {
    this.activeAdapter.remove(key);
  }

  /**
   * Limpa todos os dados sob o prefixo 'lexflow_'.
   */
  clearAll(): void {
    this.activeAdapter.clear();
  }

  /**
   * Leitura assíncrona.
   */
  async getEntityAsync<T>(key: string, defaultValue: T): Promise<T> {
    return this.activeAdapter.getAsync<T>(key, defaultValue);
  }

  /**
   * Gravação assíncrona.
   */
  async setEntityAsync<T>(key: string, value: T): Promise<void> {
    return this.activeAdapter.setAsync<T>(key, value);
  }

  /**
   * Remoção assíncrona.
   */
  async removeEntityAsync(key: string): Promise<void> {
    return this.activeAdapter.removeAsync(key);
  }

  /**
   * Leitura assíncrona de documento individual por coleção e identificador.
   */
  async getDocAsync<T>(collection: string, docId: string, defaultValue: T | null = null): Promise<T | null> {
    if (this.activeAdapter.getDocAsync) {
      return this.activeAdapter.getDocAsync<T>(collection, docId, defaultValue);
    }
    return this.activeAdapter.getAsync<T | null>(`${collection}/${docId}`, defaultValue);
  }

  /**
   * Criação explícita assíncrona e confirmada de documento individual.
   */
  async createDocAsync<T>(collection: string, docId: string, data: T): Promise<void> {
    if (this.activeAdapter.createDocAsync) {
      return this.activeAdapter.createDocAsync<T>(collection, docId, data);
    }
    return this.setDocAsync<T>(collection, docId, data);
  }

  /**
   * Atualização pontual assíncrona e confirmada de documento individual.
   */
  async updateDocAsync<T>(
    collection: string,
    docId: string,
    data: Partial<T>,
    options?: { deleteFields?: string[] }
  ): Promise<void> {
    if (this.activeAdapter.updateDocAsync) {
      return this.activeAdapter.updateDocAsync<T>(collection, docId, data, options);
    }
    return this.setDocAsync<Partial<T>>(collection, docId, data);
  }

  /**
   * Revoga link do portal sem fallback para update/set não atômico.
   */
  async revokePortalLinkAsync(linkId: string, userId: string): Promise<PortalLinkRevocationResult> {
    const adapter = this.activeAdapter as IPersistenceAdapter & {
      revokePortalLinkAsync?: (id: string, actorId: string) => Promise<PortalLinkRevocationResult>;
    };
    if (!adapter.revokePortalLinkAsync) {
      throw new Error('O adaptador de persistência ativo não oferece revogação estrita de links do portal; operação bloqueada.');
    }
    return adapter.revokePortalLinkAsync(linkId, userId);
  }

  /**
   * Gravação assíncrona de documento individual por coleção e identificador.
   */
  async setDocAsync<T>(collection: string, docId: string, data: T): Promise<void> {
    if (this.activeAdapter.setDocAsync) {
      return this.activeAdapter.setDocAsync<T>(collection, docId, data);
    }
    return this.activeAdapter.setAsync<T>(`${collection}/${docId}`, data);
  }

  /**
   * Exclusão assíncrona de documento individual por coleção e identificador.
   */
  async deleteDocAsync(collection: string, docId: string): Promise<void> {
    if (this.activeAdapter.deleteDocAsync) {
      return this.activeAdapter.deleteDocAsync(collection, docId);
    }
    return this.activeAdapter.removeAsync(`${collection}/${docId}`);
  }

  /**
   * Exclusão assíncrona de múltiplos documentos de uma coleção.
   */
  async deleteManyDocsAsync(collection: string, docIds: string[]): Promise<void> {
    if (this.activeAdapter.deleteManyDocsAsync) {
      return this.activeAdapter.deleteManyDocsAsync(collection, docIds);
    }
    for (const id of docIds) {
      await this.deleteDocAsync(collection, id);
    }
  }

  /**
   * Commit atômico em lote de operações individuais (create / update / delete).
   */
  async commitBatchAsync(operations: BatchWriteOperation[]): Promise<void> {
    if (!operations || operations.length === 0) return;
    if (this.activeAdapter.commitBatchAsync) {
      return this.activeAdapter.commitBatchAsync(operations);
    }
    for (const op of operations) {
      if (op.type === 'create') {
        await this.createDocAsync(op.collection, op.docId, op.data);
      } else if (op.type === 'update') {
        await this.updateDocAsync(op.collection, op.docId, op.data || {}, {
          deleteFields: op.deleteFields
        });
      } else if (op.type === 'delete') {
        await this.deleteDocAsync(op.collection, op.docId);
      }
    }
  }

  /**
   * Leitura de todos os itens de uma coleção.
   */
  async getCollectionAsync<T>(collection: string): Promise<T[]> {
    if (this.activeAdapter.getCollectionAsync) {
      return this.activeAdapter.getCollectionAsync<T>(collection);
    }
    return this.activeAdapter.getAsync<T[]>(collection, []);
  }

  /**
   * Executa a hidratação completa dos dados remotos para a memória.
   */
  async hydrateAll(fallbackSettings?: any): Promise<any> {
    if (this.activeAdapter.hydrateAll) {
      return this.activeAdapter.hydrateAll(fallbackSettings);
    }
    return Promise.resolve(null);
  }

  /**
   * Retorna o relatório de status e diagnóstico do storage ativo.
   */
  getDiagnostics(): StorageMetadata {
    return this.activeAdapter.getMetadata();
  }
}

// Instância padrão compartilhada por todo o ciclo de vida da aplicação
export const persistenceManager = new PersistenceManager();
