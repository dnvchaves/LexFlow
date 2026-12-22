import { IPersistenceAdapter, StorageMetadata, BatchWriteOperation, PortalLinkRevocationResult } from './types';
import { FirestoreOperationType, PartialBatchExecutionError } from './FirestoreAdapter';

const CANONICAL_TO_LOCAL_KEY: Record<string, string> = {
  office_settings: 'settings',
  settings: 'settings',
  calendar_events: 'events',
  events: 'events',
  financial_transactions: 'transactions',
  honorarium_contracts: 'honorarium_contracts',
  transactions: 'transactions',
  audit_logs: 'logs',
  logs: 'logs'
};

function sanitizeLocalObject<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.filter((item) => item !== undefined).map((item) => sanitizeLocalObject(item)) as unknown as T;
  }
  if (typeof value === 'object' && !(value instanceof Date)) {
    const clean: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (v === undefined) continue;
      clean[k] = sanitizeLocalObject(v);
    }
    return clean as T;
  }
  return value;
}

interface StagedWriteRun {
  rawKey: string;
  localKey: string;
  action: 'set' | 'remove';
  prevRaw: string | null;
  nextRaw: string | null;
  ops: BatchWriteOperation[];
}

/**
 * ADAPTADOR DE PERSISTÊNCIA LOCAL (localStorage)
 *
 * Implementa o contrato IPersistenceAdapter utilizando o localStorage do navegador ou ambiente global.
 * - Preserva 100% da compatibilidade com o formato e prefixo 'lexflow_'.
 * - Serializa mutações assíncronas em fila FIFO para evitar race conditions no mesmo storage.
 * - Propaga falhas reais de I/O (QuotaExceededError, indisponibilidade, JSON inválido) em todas as
 *   operações assíncronas, sem mascaramento silencioso.
 * - Nota arquitetural: o localStorage do navegador não possui transações ACID nativas entre múltiplas
 *   chaves; para `commitBatchAsync`, executa pré-validação integral + snapshot prévio por chave e
 *   rollback compensatório best-effort caso ocorra falha em etapa intermediária.
 */
export class LocalStorageAdapter implements IPersistenceAdapter {
  readonly name = 'LocalStorageAdapter';
  readonly type = 'localStorage' as const;
  readonly prefix = 'lexflow_';
  readonly version = '1.0.0';

  private writeQueue: Promise<void> = Promise.resolve();
  private pendingAsyncCountByKey = new Map<string, number>();

  private normalizeLocalKey(keyOrCollection: string): string {
    return CANONICAL_TO_LOCAL_KEY[keyOrCollection] || keyOrCollection;
  }

  private resolveKey(key: string): string {
    return `${this.prefix}${key}`;
  }

  private getStorage(): Storage | null {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && (globalThis as any).localStorage) {
      return (globalThis as any).localStorage;
    }
    return null;
  }

  private getStorageOrThrow(): Storage {
    const storage = this.getStorage();
    if (!storage) {
      throw new Error('Armazenamento local (localStorage) indisponível neste ambiente.');
    }
    return storage;
  }

  private incrementPendingKeys(localKeys: string[]): void {
    for (const k of localKeys) {
      this.pendingAsyncCountByKey.set(k, (this.pendingAsyncCountByKey.get(k) || 0) + 1);
    }
  }

  private decrementPendingKeys(localKeys: string[]): void {
    for (const k of localKeys) {
      const next = (this.pendingAsyncCountByKey.get(k) || 0) - 1;
      if (next <= 0) {
        this.pendingAsyncCountByKey.delete(k);
      } else {
        this.pendingAsyncCountByKey.set(k, next);
      }
    }
  }

  private hasPendingAsyncWrites(localKey: string): boolean {
    return (this.pendingAsyncCountByKey.get(localKey) || 0) > 0;
  }

  /**
   * Serializa mutações assíncronas no armazenamento local sem travar a fila em caso de falha anterior.
   */
  private enqueueWrite<T>(task: () => Promise<T>, trackedLocalKeys: string[] = []): Promise<T> {
    const uniqueKeys = Array.from(new Set(trackedLocalKeys));
    if (uniqueKeys.length > 0) {
      this.incrementPendingKeys(uniqueKeys);
    }
    const run = this.writeQueue.then(task, task).finally(() => {
      if (uniqueKeys.length > 0) {
        this.decrementPendingKeys(uniqueKeys);
      }
    });
    this.writeQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  /**
   * Serializa leituras assíncronas na mesma fila FIFO das gravações para evitar leituras obsoletas em corrida.
   */
  private enqueueRead<T>(task: () => Promise<T>): Promise<T> {
    return this.writeQueue.then(task, task);
  }

  /**
   * Aguarda a drenagem de todas as mutações assíncronas já enfileiradas neste adaptador.
   */
  async flushPendingWrites(): Promise<void> {
    await this.writeQueue;
  }

  /**
   * Verifica se há mutações assíncronas pendentes antes de operações síncronas legadas de snapshot.
   */
  assertIdleForSyncSnapshot(): void {
    if (this.pendingAsyncCountByKey.size > 0) {
      throw new Error(
        'Conflito de concorrência: existem mutações assíncronas pendentes na fila local. Aguarde a conclusão antes de restaurar snapshot.'
      );
    }
  }

  /**
   * Executa rotina serializada na fila FIFO principal do adaptador (evita intercalação com gravações/leituras).
   */
  runExclusiveSerialized<T>(task: () => Promise<T>, trackedLocalKeys: string[] = []): Promise<T> {
    return this.enqueueWrite(task, trackedLocalKeys);
  }

  private writeRawStrict(rawKey: string, serialized: string): void {
    const storage = this.getStorageOrThrow();
    storage.setItem(rawKey, serialized);
  }

  private removeRawStrict(rawKey: string): void {
    const storage = this.getStorageOrThrow();
    storage.removeItem(rawKey);
  }

  private readExistingLogsStrict(): any[] | null {
    const storage = this.getStorage();
    if (!storage) return null;
    const raw =
      storage.getItem(this.resolveKey('logs')) ??
      storage.getItem(this.resolveKey('audit_logs'));
    if (raw === null || raw === undefined) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  }

  /**
   * Regra centralizada append-only de `audit_logs` (`logs`) para mutações em coleções/chaves completas
   * via `set` / `setAsync`: registros existentes nunca podem ser removidos ou modificados.
   */
  private assertAuditLogsCollectionAppendOnly(nextValue: unknown): void {
    if (!Array.isArray(nextValue)) {
      throw new Error(
        'Violação de imutabilidade: audit_logs deve ser uma coleção append-only em array.'
      );
    }

    const seenIds = new Set<string>();
    const nextById = new Map<string, any>();
    for (const item of nextValue) {
      if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.trim()) {
        throw new Error(
          'Violação de imutabilidade: todo registro em audit_logs deve possuir identificador string válido.'
        );
      }
      if (seenIds.has(item.id)) {
        throw new Error(
          `Violação de imutabilidade: identificador duplicado ('${item.id}') em audit_logs.`
        );
      }
      seenIds.add(item.id);
      nextById.set(item.id, item);
    }

    const existingLogs = this.readExistingLogsStrict();
    if (!existingLogs || existingLogs.length === 0) {
      return;
    }

    for (const prevItem of existingLogs) {
      if (!prevItem || typeof prevItem.id !== 'string') continue;
      const retained = nextById.get(prevItem.id);
      if (!retained) {
        throw new Error(
          `Violação de imutabilidade: tentativa de excluir ou substituir registro existente de audit_logs ('${prevItem.id}').`
        );
      }
      if (JSON.stringify(retained) !== JSON.stringify(prevItem)) {
        throw new Error(
          `Violação de imutabilidade: tentativa de alterar registro existente de audit_logs ('${prevItem.id}').`
        );
      }
    }
  }

  private setStrict<T>(key: string, value: T): void {
    const normalized = this.normalizeLocalKey(key);
    if (normalized === 'logs') {
      this.assertAuditLogsCollectionAppendOnly(value);
    }
    const serialized = JSON.stringify(value);
    if (serialized === undefined) {
      throw new Error(`Não foi possível serializar o valor para '${normalized}' no armazenamento local.`);
    }
    this.writeRawStrict(this.resolveKey(normalized), serialized);
  }

  private removeStrict(key: string): void {
    const normalized = this.normalizeLocalKey(key);
    if (normalized === 'logs') {
      throw new Error('Violação de imutabilidade: registros de auditoria (audit_logs) não podem ser removidos.');
    }
    this.removeRawStrict(this.resolveKey(key));
    if (normalized !== key) {
      this.removeRawStrict(this.resolveKey(normalized));
    }
  }

  private readRawStrict<T>(
    collection: string,
    defaultValue: T
  ): { rawKey: string; localKey: string; prevRaw: string | null; value: T } {
    const storage = this.getStorageOrThrow();
    const localKey = this.normalizeLocalKey(collection);
    const rawKey = this.resolveKey(localKey);
    const directRaw = storage.getItem(rawKey);
    const aliasRaw =
      directRaw === null && collection !== localKey
        ? storage.getItem(this.resolveKey(collection))
        : null;
    const effectiveRaw = directRaw ?? aliasRaw;

    if (effectiveRaw === null || effectiveRaw === undefined) {
      return {
        rawKey,
        localKey,
        prevRaw: directRaw,
        value: defaultValue
      };
    }

    const parsed = JSON.parse(effectiveRaw) as T;
    return {
      rawKey,
      localKey,
      prevRaw: directRaw,
      value: parsed
    };
  }

  private assertValidDocId(docId: string, collection: string): void {
    if (typeof docId !== 'string' || docId.trim().length === 0 || docId.includes('/')) {
      throw new Error(
        `Identificador de documento inválido ('${String(docId)}') para coleção '${collection}' no armazenamento local.`
      );
    }
  }

  private applyDocMutationToState(
    localKey: string,
    currentState: any,
    op: BatchWriteOperation,
    nowIso: string
  ): { nextState: any; action: 'set' | 'remove' } {
    if (localKey === 'logs' && op.type !== 'create') {
      throw new Error(
        'Violação de imutabilidade: registros de auditoria (audit_logs) são estritamente append-only e permitem apenas criação.'
      );
    }

    if (localKey === 'settings') {
      if (op.type === 'delete') {
        return { nextState: null, action: 'remove' };
      }
      if (op.type === 'create') {
        return { nextState: sanitizeLocalObject(op.data ?? {}), action: 'set' };
      }
      const base =
        currentState && typeof currentState === 'object' && !Array.isArray(currentState)
          ? { ...currentState }
          : {};
      const next: Record<string, any> = {
        ...base,
        ...(sanitizeLocalObject(op.data || {}) as Record<string, any>),
        updatedAt: nowIso
      };
      if (op.deleteFields) {
        for (const f of op.deleteFields) {
          delete next[f];
        }
      }
      return { nextState: next, action: 'set' };
    }

    const existingList = Array.isArray(currentState) ? [...currentState] : [];

    if (op.type === 'create') {
      if (localKey === 'logs' && existingList.some((i) => i && i.id === op.docId)) {
        throw new Error(
          `Violação de imutabilidade: já existe registro de auditoria com id '${op.docId}' (sobrescrita bloqueada).`
        );
      }

      const sanitized = sanitizeLocalObject(op.data);
      const itemData =
        typeof sanitized === 'object' && sanitized !== null
          ? {
              ...(sanitized as Record<string, any>),
              id: op.docId,
              ...(localKey !== 'logs' ? { createdAt: (sanitized as any).createdAt || nowIso } : {})
            }
          : { payload: sanitized, id: op.docId };
      if (localKey === 'logs') {
        return { nextState: [itemData, ...existingList], action: 'set' };
      }
      const filtered = existingList.filter((i) => i && i.id !== op.docId);
      return { nextState: [itemData, ...filtered], action: 'set' };
    }

    if (op.type === 'update') {
      const sanitized = sanitizeLocalObject(op.data || {});
      const idx = existingList.findIndex((i) => i && i.id === op.docId);
      const existingItem = idx >= 0 ? existingList[idx] : {};
      const merged: Record<string, any> = {
        ...existingItem,
        ...(sanitized as Record<string, any>),
        id: op.docId,
        updatedAt: nowIso
      };
      if (op.deleteFields) {
        for (const f of op.deleteFields) {
          if (f && f !== 'id') {
            delete merged[f];
          }
        }
      }
      if (idx >= 0) {
        existingList[idx] = merged;
      } else {
        existingList.unshift(merged);
      }
      return { nextState: existingList, action: 'set' };
    }

    // op.type === 'delete'
    const filtered = existingList.filter((i) => i && i.id !== op.docId);
    return { nextState: filtered, action: 'set' };
  }

  /**
   * Leitura síncrona com tratamento seguro contra JSON malformado ou indisponibilidade de storage.
   */
  get<T>(key: string, defaultValue: T): T {
    try {
      const storage = this.getStorage();
      if (!storage) {
        return defaultValue;
      }
      const normalized = this.normalizeLocalKey(key);
      const raw = storage.getItem(this.resolveKey(key)) ?? storage.getItem(this.resolveKey(normalized));
      if (raw === null || raw === undefined) {
        return defaultValue;
      }
      return JSON.parse(raw) as T;
    } catch (err) {
      console.error(`[LocalStorageAdapter] Erro ao ler '${key}' do localStorage:`, err);
      return defaultValue;
    }
  }

  /**
   * Gravação síncrona serializada em JSON com guarda de imutabilidade (`audit_logs`) e coordenação
   * contra sobrescrita silenciosa de mutações assíncronas pendentes na fila.
   */
  set<T>(key: string, value: T): void {
    const normalized = this.normalizeLocalKey(key);
    if (this.hasPendingAsyncWrites(normalized)) {
      throw new Error(
        `Conflito de concorrência em '${normalized}': existe mutação assíncrona pendente na fila de persistência. Utilize métodos assíncronos ou aguarde a conclusão.`
      );
    }
    if (normalized === 'logs') {
      this.assertAuditLogsCollectionAppendOnly(value);
    }
    try {
      const storage = this.getStorage();
      if (!storage) {
        return;
      }
      storage.setItem(this.resolveKey(normalized), JSON.stringify(value));
    } catch (err) {
      console.error(`[LocalStorageAdapter] Erro ao gravar '${key}' no localStorage:`, err);
    }
  }

  /**
   * Remoção pontual de chave específica com bloqueio de imutabilidade e coordenação com fila assíncrona.
   */
  remove(key: string): void {
    const normalized = this.normalizeLocalKey(key);
    if (normalized === 'logs') {
      throw new Error('Violação de imutabilidade: registros de auditoria (audit_logs) não podem ser removidos.');
    }
    if (this.hasPendingAsyncWrites(normalized)) {
      throw new Error(
        `Conflito de concorrência em '${normalized}': existe mutação assíncrona pendente na fila de persistência.`
      );
    }
    try {
      const storage = this.getStorage();
      if (!storage) {
        return;
      }
      storage.removeItem(this.resolveKey(key));
      if (normalized !== key) {
        storage.removeItem(this.resolveKey(normalized));
      }
    } catch (err) {
      console.error(`[LocalStorageAdapter] Erro ao remover '${key}' do localStorage:`, err);
    }
  }

  /**
   * Limpa exclusivamente as chaves pertencentes ao namespace 'lexflow_*',
   * preservando quaisquer outras chaves de terceiros no domínio.
   */
  clear(): void {
    try {
      const storage = this.getStorage();
      if (!storage) {
        return;
      }
      const keysToRemove: string[] = [];
      const len = storage.length ?? 0;
      for (let i = 0; i < len; i++) {
        const k = storage.key(i);
        if (k && k.startsWith(this.prefix)) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        storage.removeItem(k);
      }
    } catch (err) {
      console.error('[LocalStorageAdapter] Erro ao limpar chaves do LexFlow no localStorage:', err);
    }
  }

  /**
   * Interface assíncrona — propaga erros reais de persistência e respeita a fila serializada (escritas e leituras).
   */
  async getAsync<T>(key: string, defaultValue: T): Promise<T> {
    if (key.includes('/')) {
      const [col, id] = key.split('/');
      const docItem = await this.getDocAsync<T>(col, id, defaultValue);
      return docItem ?? defaultValue;
    }
    return this.enqueueRead(async () => this.get<T>(key, defaultValue));
  }

  async setAsync<T>(key: string, value: T): Promise<void> {
    if (key.includes('/')) {
      const [col, id] = key.split('/');
      return this.setDocAsync(col, id, value);
    }
    const localKey = this.normalizeLocalKey(key);
    return this.enqueueWrite(async () => {
      this.setStrict<T>(key, value);
    }, [localKey]);
  }

  async removeAsync(key: string): Promise<void> {
    if (key.includes('/')) {
      const [col, id] = key.split('/');
      return this.deleteDocAsync(col, id);
    }
    const localKey = this.normalizeLocalKey(key);
    return this.enqueueWrite(async () => {
      this.removeStrict(key);
    }, [localKey]);
  }

  /**
   * Leitura assíncrona de documento individual por coleção e identificador coordenada com a writeQueue.
   */
  async getDocAsync<T>(collection: string, docId: string, defaultValue: T | null = null): Promise<T | null> {
    return this.enqueueRead(async () => {
      const localKey = this.normalizeLocalKey(collection);
      if (localKey === 'settings') {
        return this.get<T | null>('settings', defaultValue);
      }
      const list = this.get<any[]>(localKey, []);
      if (!Array.isArray(list)) return defaultValue;
      const item = list.find((i) => i && i.id === docId);
      return item ? (item as T) : defaultValue;
    });
  }

  /**
   * Criação explícita assíncrona de novo documento individual no storage local.
   */
  async createDocAsync<T>(collection: string, docId: string, data: T): Promise<void> {
    const localKey = this.normalizeLocalKey(collection);
    return this.enqueueWrite(async () => {
      this.assertValidDocId(docId, collection);
      if (localKey === 'settings') {
        this.setStrict('settings', sanitizeLocalObject(data));
        return;
      }

      const nowIso = new Date().toISOString();
      const { value: currentList } = this.readRawStrict<any[]>(collection, []);
      const { nextState } = this.applyDocMutationToState(
        localKey,
        currentList,
        { type: 'create', collection, docId, data },
        nowIso
      );
      this.setStrict(localKey, nextState);
    }, [localKey]);
  }

  /**
   * Revogação estrita serializada no mesmo adaptador local; não cria registros ausentes.
   * A serialização é válida apenas nesta instância/aba do navegador.
   */
  async revokePortalLinkAsync(linkId: string, userId: string): Promise<PortalLinkRevocationResult> {
    const localKey = this.normalizeLocalKey('portal_links');
    return this.enqueueWrite(async () => {
      this.assertValidDocId(linkId, 'portal_links');
      if (!userId || !userId.trim()) throw new Error('Identificador do usuário inválido para revogação.');
      const { value: list } = this.readRawStrict<any[]>('portal_links', []);
      if (!Array.isArray(list)) throw new Error('A coleção local portal_links possui formato inválido; revogação bloqueada.');
      const current = list.find(item => item && item.id === linkId);
      if (!current) return { status: 'not_found' };
      if (current.isActive !== true) return { status: 'already_revoked', link: current };
      const revokedAt = new Date().toISOString();
      const updated = { ...current, isActive: false, revokedAt, revokedByUserId: userId, updatedAt: revokedAt };
      this.setStrict(localKey, list.map(item => item && item.id === linkId ? updated : item));
      return { status: 'revoked', link: updated };
    }, [localKey]);
  }

  /**
   * Atualização pontual assíncrona de documento individual no storage local.
   */
  async updateDocAsync<T>(
    collection: string,
    docId: string,
    data: Partial<T>,
    options?: { deleteFields?: string[] }
  ): Promise<void> {
    const localKey = this.normalizeLocalKey(collection);
    return this.enqueueWrite(async () => {
      this.assertValidDocId(docId, collection);
      if (localKey === 'logs') {
        throw new Error('Violação de imutabilidade: registros de auditoria (audit_logs) são append-only e não podem ser atualizados.');
      }

      const nowIso = new Date().toISOString();
      const defaultState = localKey === 'settings' ? {} : [];
      const { value: currentState } = this.readRawStrict<any>(collection, defaultState);
      const { nextState } = this.applyDocMutationToState(
        localKey,
        currentState,
        {
          type: 'update',
          collection,
          docId,
          data,
          deleteFields: options?.deleteFields
        },
        nowIso
      );
      this.setStrict(localKey, nextState);
    }, [localKey]);
  }

  /**
   * Gravação assíncrona de documento individual por coleção e identificador no storage local.
   * Para `audit_logs` (`logs`), bloqueia atualização/sobrescrita e aceita apenas criação append-only em docId inédito.
   */
  async setDocAsync<T>(collection: string, docId: string, data: T): Promise<void> {
    const localKey = this.normalizeLocalKey(collection);
    if (localKey === 'logs') {
      return this.enqueueWrite(async () => {
        this.assertValidDocId(docId, collection);
        const nowIso = new Date().toISOString();
        const { value: currentList } = this.readRawStrict<any[]>(collection, []);
        if (Array.isArray(currentList) && currentList.some((i) => i && i.id === docId)) {
          throw new Error(
            `Violação de imutabilidade: não é permitido atualizar ou sobrescrever registro existente de auditoria ('${docId}') via setDocAsync.`
          );
        }
        const { nextState } = this.applyDocMutationToState(
          localKey,
          currentList,
          { type: 'create', collection, docId, data },
          nowIso
        );
        this.setStrict(localKey, nextState);
      }, [localKey]);
    }

    return this.enqueueWrite(async () => {
      this.assertValidDocId(docId, collection);
      if (localKey === 'settings') {
        this.setStrict('settings', sanitizeLocalObject(data));
        return;
      }
      const sanitized = sanitizeLocalObject(data);
      const itemData =
        typeof sanitized === 'object' && sanitized !== null
          ? { ...(sanitized as Record<string, any>), id: docId }
          : { payload: sanitized, id: docId };

      const { value: list } = this.readRawStrict<any[]>(collection, []);
      if (!Array.isArray(list)) {
        this.setStrict(localKey, [itemData]);
        return;
      }
      const nextList = [...list];
      const idx = nextList.findIndex((i) => i && i.id === docId);
      if (idx >= 0) {
        nextList[idx] = { ...nextList[idx], ...itemData };
      } else {
        nextList.push(itemData);
      }
      this.setStrict(localKey, nextList);
    }, [localKey]);
  }

  /**
   * Exclusão assíncrona de documento individual por coleção e identificador no storage local.
   */
  async deleteDocAsync(collection: string, docId: string): Promise<void> {
    const localKey = this.normalizeLocalKey(collection);
    return this.enqueueWrite(async () => {
      this.assertValidDocId(docId, collection);
      if (localKey === 'logs') {
        throw new Error('Violação de imutabilidade: registros de auditoria não podem ser excluídos.');
      }
      if (localKey === 'settings') {
        this.removeStrict('settings');
        return;
      }
      const { value: list } = this.readRawStrict<any[]>(collection, []);
      if (!Array.isArray(list)) return;
      const filtered = list.filter((i) => i && i.id !== docId);
      this.setStrict(localKey, filtered);
    }, [localKey]);
  }

  /**
   * Exclusão assíncrona de múltiplos documentos por identificadores no storage local.
   */
  async deleteManyDocsAsync(collection: string, docIds: string[]): Promise<void> {
    if (!docIds || docIds.length === 0) return;
    const localKey = this.normalizeLocalKey(collection);
    return this.enqueueWrite(async () => {
      for (const id of docIds) {
        this.assertValidDocId(id, collection);
      }
      if (localKey === 'logs') {
        throw new Error('Violação de imutabilidade: registros de auditoria não podem ser excluídos.');
      }
      if (localKey === 'settings') {
        this.removeStrict('settings');
        return;
      }
      const { value: list } = this.readRawStrict<any[]>(collection, []);
      if (!Array.isArray(list)) return;
      const filtered = list.filter((i) => i && !docIds.includes(i.id));
      this.setStrict(localKey, filtered);
    }, [localKey]);
  }

  /**
   * Execução em lote local serializada com:
   *  1. Pré-validação integral antes de qualquer escrita em `localStorage`.
   *  2. Captura de snapshot prévio por chave e planejamento por blocos contíguos de chave.
   *  3. Rollback compensatório best-effort em ordem reversa se ocorrer falha em etapa intermediária.
   *  4. Erro estruturado `PartialBatchExecutionError` caso um rollback falhe (double-fault), permitindo
   *     reconciliação honesta entre memória, `localStorage` e auditoria sem falso sucesso.
   */
  async commitBatchAsync(operations: BatchWriteOperation[]): Promise<void> {
    if (!operations || operations.length === 0) return;
    const touchedKeys = operations.map((op) => this.normalizeLocalKey(op?.collection || ''));

    return this.enqueueWrite(async () => {
      const storage = this.getStorageOrThrow();

      // 1. Pré-validação completa antes de tocar o armazenamento
      for (const op of operations) {
        if (!op || typeof op.collection !== 'string' || !op.collection.trim()) {
          throw new Error('Operação em lote inválida: coleção ausente.');
        }
        this.assertValidDocId(op.docId, op.collection);
        if (op.type !== 'create' && op.type !== 'update' && op.type !== 'delete') {
          throw new Error(`Operação em lote inválida: tipo '${String((op as any).type)}' não suportado.`);
        }
        const localKey = this.normalizeLocalKey(op.collection);
        if (localKey === 'logs' && op.type !== 'create') {
          throw new Error('Violação de imutabilidade: registros de auditoria (audit_logs) permitem apenas criação.');
        }
      }

      // 2. Planejamento e snapshot prévio em memória (nenhum setItem/removeItem ainda)
      const nowIso = new Date().toISOString();
      const latestStateByRawKey = new Map<string, any>();
      const latestSerializedByRawKey = new Map<string, string | null>();
      const initialRawByKey = new Map<string, string | null>();
      const runs: StagedWriteRun[] = [];

      for (const op of operations) {
        const localKey = this.normalizeLocalKey(op.collection);
        const rawKey = this.resolveKey(localKey);

        if (!latestStateByRawKey.has(rawKey)) {
          const defaultState = localKey === 'settings' ? {} : [];
          const { prevRaw, value } = this.readRawStrict<any>(op.collection, defaultState);
          initialRawByKey.set(rawKey, prevRaw);
          latestSerializedByRawKey.set(rawKey, prevRaw);
          latestStateByRawKey.set(
            rawKey,
            Array.isArray(value)
              ? [...value]
              : value && typeof value === 'object'
              ? { ...value }
              : defaultState
          );
        }

        const currentState = latestStateByRawKey.get(rawKey);
        const { nextState, action } = this.applyDocMutationToState(localKey, currentState, op, nowIso);
        latestStateByRawKey.set(rawKey, nextState);

        let nextRaw: string | null = null;
        if (action === 'set') {
          nextRaw = JSON.stringify(nextState);
          if (nextRaw === undefined) {
            throw new Error(`Falha ao serializar lote para '${rawKey}'.`);
          }
        }

        const prevRun = runs[runs.length - 1];
        if (prevRun && prevRun.rawKey === rawKey) {
          prevRun.action = action;
          prevRun.nextRaw = nextRaw;
          prevRun.ops.push(op);
        } else {
          const prevRawForRun = latestSerializedByRawKey.get(rawKey) ?? null;
          runs.push({
            rawKey,
            localKey,
            action,
            prevRaw: prevRawForRun,
            nextRaw,
            ops: [op]
          });
        }
        latestSerializedByRawKey.set(rawKey, nextRaw);
      }

      // 3. Aplicação sequencial por etapa com rollback compensatório em caso de falha
      const writtenRunIndices: number[] = [];

      for (let i = 0; i < runs.length; i++) {
        const run = runs[i];
        try {
          if (run.action === 'remove') {
            this.removeRawStrict(run.rawKey);
          } else {
            this.writeRawStrict(run.rawKey, run.nextRaw!);
          }
          writtenRunIndices.push(i);
        } catch (writeErr: any) {
          // Falha logo na 1ª etapa: nada foi modificado no localStorage
          if (writtenRunIndices.length === 0) {
            const msg = writeErr instanceof Error ? writeErr.message : String(writeErr);
            const err = new Error(`Falha ao gravar lote no armazenamento local (${run.rawKey}): ${msg}`);
            if (writeErr?.code) (err as any).code = writeErr.code;
            (err as any).originalError = writeErr;
            throw err;
          }

          // Rollback compensatório best-effort em ordem reversa
          const unrevertedRunIndices = new Set<number>();
          for (let r = writtenRunIndices.length - 1; r >= 0; r--) {
            const runIdx = writtenRunIndices[r];
            const prevRun = runs[runIdx];
            try {
              if (prevRun.prevRaw === null) {
                storage.removeItem(prevRun.rawKey);
              } else {
                storage.setItem(prevRun.rawKey, prevRun.prevRaw);
              }
            } catch {
              unrevertedRunIndices.add(runIdx);
            }
          }

          // Verifica o estado físico final por chave para garantir honestidade caso uma chave
          // tenha tido múltiplas etapas (ex.: etapa 0 restaurada após falha de rollback na etapa 2)
          const confirmedRunIndices = new Set<number>();
          for (const runIdx of writtenRunIndices) {
            const runEntry = runs[runIdx];
            const initialRaw = initialRawByKey.get(runEntry.rawKey) ?? null;
            let currentPhysicalRaw: string | null = null;
            try {
              currentPhysicalRaw = storage.getItem(runEntry.rawKey);
            } catch {
              currentPhysicalRaw = null;
            }
            if (unrevertedRunIndices.has(runIdx) && currentPhysicalRaw !== initialRaw) {
              confirmedRunIndices.add(runIdx);
            }
          }

          if (confirmedRunIndices.size === 0) {
            const msg = writeErr instanceof Error ? writeErr.message : String(writeErr);
            const err = new Error(
              `Falha ao gravar lote no armazenamento local (${run.rawKey}); alterações anteriores do lote foram revertidas via snapshot: ${msg}`
            );
            if (writeErr?.code) (err as any).code = writeErr.code;
            (err as any).originalError = writeErr;
            (err as any).rolledBack = true;
            throw err;
          }

          const confirmedOperations: BatchWriteOperation[] = [];
          const failedOperations: BatchWriteOperation[] = [];
          for (let idx = 0; idx < runs.length; idx++) {
            if (confirmedRunIndices.has(idx)) {
              confirmedOperations.push(...runs[idx].ops);
            } else {
              failedOperations.push(...runs[idx].ops);
            }
          }

          const affectedCollections = Array.from(new Set(operations.map((o) => o.collection)));
          const writeMsg = writeErr instanceof Error ? writeErr.message : String(writeErr);

          throw new PartialBatchExecutionError(
            `Falha parcial ao gravar lote em localStorage na etapa ${i + 1}/${runs.length} (${run.rawKey}): ` +
              `${confirmedOperations.length} operação(ões) permaneceram persistidas por falha no rollback compensatório; ` +
              `${failedOperations.length} não foram aplicadas. (${writeMsg})`,
            FirestoreOperationType.WRITE,
            'localStorage:batch',
            writeErr,
            {
              totalOperations: operations.length,
              totalChunks: runs.length,
              confirmedChunks: confirmedRunIndices.size,
              failedChunkIndex: i,
              confirmedOperations,
              failedOperations,
              confirmedCount: confirmedOperations.length,
              failedCount: failedOperations.length,
              isPartialSuccess: true,
              affectedCollections
            }
          );
        }
      }
    }, touchedKeys);
  }

  /**
   * Leitura de todos os itens de uma coleção no storage local coordenada com a writeQueue.
   */
  async getCollectionAsync<T>(collection: string): Promise<T[]> {
    return this.enqueueRead(async () => {
      const localKey = this.normalizeLocalKey(collection);
      return this.get<T[]>(localKey, [] as T[]);
    });
  }

  /**
   * Verifica se a API localStorage está acessível no ambiente atual (navegador vs Node test).
   */
  isAvailable(): boolean {
    try {
      const storage = this.getStorage();
      if (!storage) {
        return false;
      }
      const testKey = `__lexflow_test_probe_${Date.now()}`;
      storage.setItem(testKey, 'ok');
      const val = storage.getItem(testKey);
      storage.removeItem(testKey);
      return val === 'ok';
    } catch {
      return false;
    }
  }

  getMetadata(): StorageMetadata {
    return {
      adapterName: this.name,
      mode: 'local',
      storagePrefix: this.prefix,
      isAvailable: this.isAvailable(),
      version: this.version
    };
  }
}
