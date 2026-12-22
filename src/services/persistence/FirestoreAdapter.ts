import {
  IPersistenceAdapter,
  StorageMetadata,
  STORAGE_KEY_TO_COLLECTION,
  FirestoreCollectionName,
  BatchWriteOperation,
  PartialBatchFailureDetails,
  PortalLinkRevocationResult
} from './types';
import {
  Firestore,
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  deleteField,
  writeBatch,
  runTransaction,
  DocumentReference
} from 'firebase/firestore';
import { db as defaultFirestore } from '../firebaseAuth';

export enum FirestoreOperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write'
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: FirestoreOperationType;
  path: string | null;
  timestamp: string;
  code?: string;
}

export interface FirestoreHydrationData {
  settings: any;
  users: any[];
  clients: any[];
  cases: any[];
  processes: any[];
  movements: any[];
  portalLinks: any[];
  tasks: any[];
  events: any[];
  transactions: any[];
  honorariumContracts?: any[];
  logs: any[];
  notifications: any[];
  documents: any[];
}

const CANONICAL_TO_LEGACY_ALIASES: Partial<Record<FirestoreCollectionName, string[]>> = {
  office_settings: ['settings', 'office_settings'],
  calendar_events: ['events', 'calendar_events'],
  financial_transactions: ['transactions', 'financial_transactions'],
  audit_logs: ['logs', 'audit_logs']
};

/**
 * Remove recursivamente propriedades com valor `undefined`, impedindo falhas
 * `Unsupported field value: undefined` no SDK cliente do Cloud Firestore.
 */
export function sanitizeFirestoreData<T>(value: T): T {
  if (value === null || value === undefined) {
    return value;
  }

  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeFirestoreData(item)) as unknown as T;
  }

  if (value instanceof Date) {
    return value;
  }

  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (v === undefined) continue;
      out[k] = sanitizeFirestoreData(v);
    }
    return out as T;
  }

  return value;
}

/**
 * Trata e estrutura erros de I/O e permissões do Firestore para auditoria diagnóstica.
 */
export function formatFirestoreError(
  error: unknown,
  operationType: FirestoreOperationType,
  path: string | null
): Error {
  const rawCode =
    error && typeof error === 'object' && 'code' in error
      ? String((error as any).code)
      : undefined;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    timestamp: new Date().toISOString(),
    ...(rawCode ? { code: rawCode } : {})
  };
  const formatted = new Error(`[Firestore Error] ${JSON.stringify(errInfo)}`);
  if (rawCode) {
    (formatted as any).code = rawCode;
  }
  (formatted as any).operationType = operationType;
  (formatted as any).path = path;
  (formatted as any).originalError = error;
  return formatted;
}

export class PartialBatchExecutionError extends Error {
  readonly code?: string;
  readonly operationType: FirestoreOperationType;
  readonly path: string | null;
  readonly originalError: unknown;
  readonly details: PartialBatchFailureDetails;

  constructor(
    message: string,
    operationType: FirestoreOperationType,
    path: string | null,
    originalError: unknown,
    details: PartialBatchFailureDetails
  ) {
    super(message);
    this.name = 'PartialBatchExecutionError';
    this.operationType = operationType;
    this.path = path;
    this.originalError = originalError;
    this.details = details;
    if (originalError && typeof originalError === 'object' && 'code' in originalError) {
      this.code = String((originalError as any).code);
    }
  }
}

export function isPartialBatchExecutionError(error: unknown): error is PartialBatchExecutionError {
  return (
    error instanceof PartialBatchExecutionError ||
    Boolean(
      error &&
      typeof error === 'object' &&
      (error as any).name === 'PartialBatchExecutionError' &&
      (error as any).details
    )
  );
}

/**
 * Traduz erros técnicos ou estruturados do Firestore para feedback transparente em português.
 */
export function formatPersistenceErrorMessage(
  error: unknown,
  fallbackContext: string = 'Não foi possível concluir a gravação no banco de dados.'
): string {
  if (isPartialBatchExecutionError(error) && error.details.isPartialSuccess) {
    const d = error.details;
    const underlyingMsg = formatPersistenceErrorMessage(
      error.originalError,
      'Falha ao confirmar a etapa subsequente.'
    );
    if (error.path === 'localStorage:batch') {
      return (
        `Confirmação parcial no armazenamento local (localStorage): ${d.confirmedCount} de ${d.totalOperations} operação(ões) permaneceram gravadas ` +
        `após falha na etapa ${d.failedChunkIndex + 1}/${d.totalChunks} e impossibilidade de reversão integral por snapshot. ${underlyingMsg}`
      );
    }
    return (
      `Confirmação parcial no Cloud Firestore: ${d.confirmedCount} de ${d.totalOperations} operação(ões) foram confirmadas ` +
      `(${d.confirmedChunks} de ${d.totalChunks} lote(s)), mas ${d.failedCount} falharam no lote ${d.failedChunkIndex + 1}/${d.totalChunks}. ` +
      `Os dados confirmados foram mantidos sem reversão automática. ${underlyingMsg}`
    );
  }

  const rawMsg = error instanceof Error ? error.message : String(error ?? '');
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as any).code).toLowerCase()
      : '';
  const lower = `${code} ${rawMsg}`.toLowerCase();

  if (
    lower.includes('permission-denied') ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission_denied')
  ) {
    return 'Permissão negada no Cloud Firestore. Verifique se sua conta possui autorização de proprietário (owner: true) e e-mail verificado.';
  }

  if (
    lower.includes('unavailable') ||
    lower.includes('network') ||
    lower.includes('offline') ||
    lower.includes('failed to fetch') ||
    lower.includes('deadline-exceeded') ||
    lower.includes('client is offline')
  ) {
    return 'Falha de conexão com o Cloud Firestore. Os dados não foram salvos remotamente. Verifique sua conexão e tente novamente.';
  }

  if (lower.includes('unauthenticated')) {
    return 'Sessão de autenticação expirada no Firebase. Faça login novamente antes de salvar.';
  }

  if (lower.includes('already-exists')) {
    return 'Já existe um registro com este identificador no Cloud Firestore.';
  }

  if (lower.includes('imutabilidade') || lower.includes('append-only')) {
    return 'Operação bloqueada: registros de auditoria (audit_logs) são imutáveis e apenas permitem inclusão.';
  }

  if (lower.includes('unsupported field value') || lower.includes('invalid-argument')) {
    return 'Os dados informados contêm valores incompatíveis com o Cloud Firestore e não foram gravados.';
  }

  if (rawMsg && !rawMsg.startsWith('[Firestore Error]')) {
    return `${fallbackContext} (${rawMsg})`;
  }

  if (rawMsg.startsWith('[Firestore Error]')) {
    try {
      const parsed = JSON.parse(rawMsg.replace('[Firestore Error] ', '')) as FirestoreErrorInfo;
      if (parsed.error) {
        return `${fallbackContext} (${parsed.error})`;
      }
    } catch {
      // ignore parse fallback
    }
  }

  return fallbackContext;
}

/**
 * ADAPTADOR DE PERSISTÊNCIA REMOTA CLOUD FIRESTORE (ETAPA 4.1.48)
 *
 * - Operações pontuais e confirmadas documento a documento (`/colecao/{id}`).
 * - Sanitização automática de campos `undefined` antes de enviar ao SDK.
 * - Integridade append-only estrita para `audit_logs` (apenas create, sem merge/update/delete).
 * - Preservação explícita de `createdAt` e registro de `updatedAt` em atualizações.
 * - Fila de serialização por caminho de documento para proteção contra condições de corrida.
 */
export interface FirestoreSdkDriver {
  doc: typeof doc;
  collection: typeof collection;
  getDoc: typeof getDoc;
  getDocs: typeof getDocs;
  setDoc: typeof setDoc;
  deleteDoc: typeof deleteDoc;
  deleteField: typeof deleteField;
  writeBatch: typeof writeBatch;
  runTransaction?: typeof runTransaction;
}

const DEFAULT_SDK_DRIVER: FirestoreSdkDriver = {
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  deleteField,
  writeBatch,
  runTransaction
};

export class FirestoreAdapter implements IPersistenceAdapter {
  readonly name = 'FirestoreAdapter';
  readonly type = 'firestore' as const;
  readonly prefix = 'firestore://';
  readonly version = '2.0.0';

  private firestore: Firestore;
  private sdk: FirestoreSdkDriver;
  private memoryCache: Map<string, any> = new Map();
  private docWriteQueue: Map<string, Promise<void>> = new Map();

  constructor(customFirestoreInstance?: Firestore, customSdkDriver?: FirestoreSdkDriver) {
    this.firestore = customFirestoreInstance || defaultFirestore;
    this.sdk = customSdkDriver || DEFAULT_SDK_DRIVER;
  }

  /**
   * Garante ordenação sequencial para gravações simultâneas no MESMO documento,
   * permitindo paralelismo total entre documentos distintos.
   */
  private enqueueDocWrite<T>(docPath: string, task: () => Promise<T>): Promise<T> {
    const previous = this.docWriteQueue.get(docPath) || Promise.resolve();
    const run = previous.then(
      () => task(),
      () => task()
    );
    const cleanup = run.then(
      () => undefined,
      () => undefined
    );
    this.docWriteQueue.set(docPath, cleanup);
    cleanup.finally(() => {
      if (this.docWriteQueue.get(docPath) === cleanup) {
        this.docWriteQueue.delete(docPath);
      }
    });
    return run;
  }

  /**
   * Atualiza todas as entradas de cache de lista (canônica e alias legado) caso existam.
   */
  private updateCachedCollectionLists(
    canonicalCol: FirestoreCollectionName,
    sourceName: string,
    updater: (items: any[]) => any[]
  ): void {
    const aliases = new Set<string>([
      canonicalCol,
      sourceName,
      ...(CANONICAL_TO_LEGACY_ALIASES[canonicalCol] || [])
    ]);

    for (const key of aliases) {
      const current = this.memoryCache.get(key);
      if (Array.isArray(current)) {
        this.memoryCache.set(key, updater([...current]));
      }
    }
  }

  /**
   * Resolve o nome canônico da coleção no Cloud Firestore, validando se pertence
   * às 17 coleções de primeiro nível autorizadas no blueprint e firestore.rules.
   */
  public resolveCollection(collectionOrAlias: string): FirestoreCollectionName {
    const canonical = STORAGE_KEY_TO_COLLECTION[collectionOrAlias];
    if (canonical) {
      return canonical;
    }

    const validCollections = Object.values(STORAGE_KEY_TO_COLLECTION);
    if (validCollections.includes(collectionOrAlias as FirestoreCollectionName)) {
      return collectionOrAlias as FirestoreCollectionName;
    }

    throw formatFirestoreError(
      new Error(`Coleção '${collectionOrAlias}' não é reconhecida no blueprint ou autorizada em firestore.rules.`),
      FirestoreOperationType.GET,
      collectionOrAlias
    );
  }

  /**
   * Mapeia uma chave lógica ou caminho para uma referência de documento individual do Firestore.
   */
  public resolveDocRef(key: string): DocumentReference {
    if (key === 'settings' || key === 'office_settings' || key === 'office_settings/default') {
      return this.sdk.doc(this.firestore, 'office_settings', 'default');
    }

    if (key.includes('/')) {
      const parts = key.split('/');
      const colAlias = parts[0];
      const docId = parts.slice(1).join('/');
      const canonicalCol = this.resolveCollection(colAlias);
      return this.sdk.doc(this.firestore, canonicalCol, docId);
    }

    const canonicalCol = this.resolveCollection(key);
    throw formatFirestoreError(
      new Error(`Chave '${key}' refere-se a uma coleção completa ('${canonicalCol}') e não a um documento individual. Especifique 'colecao/id' ou utilize getCollectionAsync.`),
      FirestoreOperationType.GET,
      key
    );
  }

  /**
   * Leitura de documento individual por coleção e ID.
   */
  async getDocAsync<T>(collectionName: string, docId: string, defaultValue: T | null = null): Promise<T | null> {
    const canonicalCol = this.resolveCollection(collectionName);
    const docPath = `${canonicalCol}/${docId}`;
    const docRef = this.sdk.doc(this.firestore, canonicalCol, docId);

    try {
      const snapshot = await this.sdk.getDoc(docRef);
      if (!snapshot.exists()) {
        return defaultValue;
      }
      const data = { ...snapshot.data(), id: snapshot.id } as T;
      this.memoryCache.set(docPath, data);
      return data;
    } catch (err: any) {
      throw formatFirestoreError(err, FirestoreOperationType.GET, docPath);
    }
  }

  /**
   * Criação explícita de novo documento individual (sem merge e sem tocar demais docs).
   * Para `audit_logs`, é o único método de escrita compatível com regras append-only.
   */
  async createDocAsync<T>(collectionName: string, docId: string, data: T): Promise<void> {
    const canonicalCol = this.resolveCollection(collectionName);
    if (!docId || !String(docId).trim() || String(docId).includes('/')) {
      throw formatFirestoreError(
        new Error(`Identificador de documento inválido: '${docId}'.`),
        FirestoreOperationType.CREATE,
        `${canonicalCol}/${docId}`
      );
    }

    const docPath = `${canonicalCol}/${docId}`;

    return this.enqueueDocWrite(docPath, async () => {
      const docRef = this.sdk.doc(this.firestore, canonicalCol, docId);
      const sanitized = sanitizeFirestoreData(data);
      const nowIso = new Date().toISOString();

      let payload: Record<string, any>;
      if (canonicalCol === 'audit_logs') {
        payload =
          typeof sanitized === 'object' && sanitized !== null
            ? { ...(sanitized as Record<string, any>), id: docId }
            : { payload: sanitized, id: docId };
      } else {
        payload =
          typeof sanitized === 'object' && sanitized !== null
            ? {
                ...(sanitized as Record<string, any>),
                id: docId,
                createdAt: (sanitized as any).createdAt || nowIso
              }
            : { payload: sanitized, id: docId, createdAt: nowIso };
      }

      try {
        await this.sdk.setDoc(docRef, payload);

        this.memoryCache.set(docPath, payload);
        if (canonicalCol === 'office_settings' && docId === 'default') {
          this.memoryCache.set('settings', payload);
          this.memoryCache.set('office_settings', payload);
        }

        this.updateCachedCollectionLists(canonicalCol, collectionName, (items) => {
          const exists = items.some((item: any) => item && item.id === docId);
          if (exists) {
            return items.map((item: any) => (item && item.id === docId ? payload : item));
          }
          if (canonicalCol === 'audit_logs') {
            return [payload, ...items];
          }
          return [payload, ...items];
        });
      } catch (err: any) {
        throw formatFirestoreError(err, FirestoreOperationType.CREATE, docPath);
      }
    });
  }

  /**
   * Revogação estrita de link do portal. A leitura e a alteração são atômicas no Firestore.
   */
  async revokePortalLinkAsync(linkId: string, userId: string): Promise<PortalLinkRevocationResult> {
    const canonicalCol = this.resolveCollection('portal_links');
    if (!linkId || !linkId.trim() || linkId.includes('/') || !userId || !userId.trim()) {
      throw formatFirestoreError(new Error('Identificador do link ou usuário inválido.'), FirestoreOperationType.UPDATE, `portal_links/${linkId}`);
    }
    if (!this.sdk.runTransaction) {
      throw formatFirestoreError(new Error('O adaptador Firestore não oferece suporte a transações; revogação bloqueada.'), FirestoreOperationType.UPDATE, `portal_links/${linkId}`);
    }
    const docPath = `${canonicalCol}/${linkId}`;
    return this.enqueueDocWrite(docPath, async () => {
      const docRef = this.sdk.doc(this.firestore, canonicalCol, linkId);
      try {
        const result = await this.sdk.runTransaction!(this.firestore, async (transaction) => {
          const snapshot = await transaction.get(docRef);
          if (!snapshot.exists()) return { status: 'not_found' } as const;
          const current = { ...snapshot.data(), id: snapshot.id } as import('../../types').ClientPortalLink;
          if (current.isActive !== true) return { status: 'already_revoked', link: current } as const;
          const revokedAt = new Date().toISOString();
          const updated = { ...current, isActive: false, revokedAt, revokedByUserId: userId };
          transaction.update(docRef, { isActive: false, revokedAt, revokedByUserId: userId, updatedAt: revokedAt });
          return { status: 'revoked', link: updated } as const;
        });
        if (result.status !== 'not_found') {
          const cached = { ...result.link };
          this.memoryCache.set(docPath, cached);
          this.updateCachedCollectionLists(canonicalCol, 'portal_links', items =>
            items.map(item => item && item.id === linkId ? cached : item)
          );
        } else {
          this.memoryCache.delete(docPath);
          this.updateCachedCollectionLists(canonicalCol, 'portal_links', items =>
            items.filter(item => item && item.id !== linkId)
          );
        }
        return result;
      } catch (err: any) {
        throw formatFirestoreError(err, FirestoreOperationType.UPDATE, docPath);
      }
    });
  }

  /**
   * Atualização explícita de documento individual preservando `createdAt` e atualizando `updatedAt`.
   * Bloqueia qualquer tentativa de alteração em `audit_logs` (imutabilidade append-only).
   */
  async updateDocAsync<T>(
    collectionName: string,
    docId: string,
    data: Partial<T>,
    options?: { deleteFields?: string[] }
  ): Promise<void> {
    const canonicalCol = this.resolveCollection(collectionName);
    if (!docId || !String(docId).trim() || String(docId).includes('/')) {
      throw formatFirestoreError(
        new Error(`Identificador de documento inválido: '${docId}'.`),
        FirestoreOperationType.UPDATE,
        `${canonicalCol}/${docId}`
      );
    }

    const docPath = `${canonicalCol}/${docId}`;

    if (canonicalCol === 'audit_logs') {
      throw formatFirestoreError(
        new Error('Violação de imutabilidade: registros de auditoria (audit_logs) são append-only e não podem ser atualizados.'),
        FirestoreOperationType.UPDATE,
        docPath
      );
    }

    return this.enqueueDocWrite(docPath, async () => {
      const docRef = this.sdk.doc(this.firestore, canonicalCol, docId);
      const cached = this.memoryCache.get(docPath);
      const sanitized = sanitizeFirestoreData(data || {});
      const updatedAt = new Date().toISOString();

      const basePayload: Record<string, any> =
        typeof sanitized === 'object' && sanitized !== null
          ? { ...(sanitized as Record<string, any>), id: docId, updatedAt }
          : { payload: sanitized, id: docId, updatedAt };

      if (!basePayload.createdAt && cached && typeof cached === 'object' && cached.createdAt) {
        basePayload.createdAt = cached.createdAt;
      }

      const firestorePayload: Record<string, any> = { ...basePayload };
      if (options?.deleteFields && options.deleteFields.length > 0) {
        for (const field of options.deleteFields) {
          if (field && field !== 'id') {
            firestorePayload[field] = this.sdk.deleteField();
            delete basePayload[field];
          }
        }
      }

      try {
        await this.sdk.setDoc(docRef, firestorePayload, { merge: true });

        const nextCached: Record<string, any> = {
          ...(cached && typeof cached === 'object' ? cached : {}),
          ...basePayload,
          id: docId
        };
        if (options?.deleteFields) {
          for (const field of options.deleteFields) {
            delete nextCached[field];
          }
        }

        this.memoryCache.set(docPath, nextCached);
        if (canonicalCol === 'office_settings' && docId === 'default') {
          this.memoryCache.set('settings', nextCached);
          this.memoryCache.set('office_settings', nextCached);
        }

        this.updateCachedCollectionLists(canonicalCol, collectionName, (items) => {
          const idx = items.findIndex((item: any) => item && item.id === docId);
          if (idx >= 0) {
            items[idx] = nextCached;
          } else {
            items.push(nextCached);
          }
          return items;
        });
      } catch (err: any) {
        throw formatFirestoreError(err, FirestoreOperationType.UPDATE, docPath);
      }
    });
  }

  /**
   * Gravação de documento individual por coleção e ID (compatibilidade com contrato IPersistenceAdapter).
   */
  async setDocAsync<T>(collectionName: string, docId: string, data: T): Promise<void> {
    const canonicalCol = this.resolveCollection(collectionName);
    if (canonicalCol === 'audit_logs') {
      return this.createDocAsync(collectionName, docId, data);
    }

    const docPath = `${canonicalCol}/${docId}`;

    return this.enqueueDocWrite(docPath, async () => {
      const docRef = this.sdk.doc(this.firestore, canonicalCol, docId);
      const cached = this.memoryCache.get(docPath);
      const sanitized = sanitizeFirestoreData(data);

      try {
        const payload =
          typeof sanitized === 'object' && sanitized !== null
            ? {
                ...(sanitized as Record<string, any>),
                id: docId,
                ...(cached?.createdAt && !(sanitized as any).createdAt
                  ? { createdAt: cached.createdAt }
                  : {}),
                updatedAt: new Date().toISOString()
              }
            : { payload: sanitized, id: docId, updatedAt: new Date().toISOString() };

        await this.sdk.setDoc(docRef, payload, { merge: true });

        const merged =
          typeof sanitized === 'object' && sanitized !== null
            ? { ...(cached || {}), ...payload }
            : payload;
        this.memoryCache.set(docPath, merged);
        if (canonicalCol === 'office_settings' && docId === 'default') {
          this.memoryCache.set('settings', merged);
          this.memoryCache.set('office_settings', merged);
        }

        this.updateCachedCollectionLists(canonicalCol, collectionName, (items) => {
          const index = items.findIndex((item: any) => item && item.id === docId);
          if (index >= 0) {
            items[index] = { ...items[index], ...merged, id: docId };
          } else {
            items.push(merged);
          }
          return items;
        });
      } catch (err: any) {
        throw formatFirestoreError(err, FirestoreOperationType.WRITE, docPath);
      }
    });
  }

  /**
   * Exclusão de documento individual por coleção e ID.
   */
  async deleteDocAsync(collectionName: string, docId: string): Promise<void> {
    const canonicalCol = this.resolveCollection(collectionName);
    const docPath = `${canonicalCol}/${docId}`;

    if (canonicalCol === 'audit_logs') {
      throw formatFirestoreError(
        new Error('Violação de imutabilidade: registros de auditoria não podem ser excluídos.'),
        FirestoreOperationType.DELETE,
        docPath
      );
    }

    return this.enqueueDocWrite(docPath, async () => {
      const docRef = this.sdk.doc(this.firestore, canonicalCol, docId);

      try {
        await this.sdk.deleteDoc(docRef);
        this.memoryCache.delete(docPath);

        this.updateCachedCollectionLists(canonicalCol, collectionName, (items) =>
          items.filter((item: any) => item && item.id !== docId)
        );
      } catch (err: any) {
        throw formatFirestoreError(err, FirestoreOperationType.DELETE, docPath);
      }
    });
  }

  /**
   * Exclusão assíncrona de múltiplos documentos com particionamento em lotes (<= 450)
   * e reconciliação transparente em caso de falha parcial entre chunks.
   */
  async deleteManyDocsAsync(collectionName: string, docIds: string[]): Promise<void> {
    if (!docIds || docIds.length === 0) return;
    const canonicalCol = this.resolveCollection(collectionName);

    if (canonicalCol === 'audit_logs') {
      throw formatFirestoreError(
        new Error('Violação de imutabilidade: registros de auditoria não podem ser excluídos.'),
        FirestoreOperationType.DELETE,
        canonicalCol
      );
    }

    const validIds = docIds.map((id) => String(id)).filter((id) => Boolean(id && id.trim()));
    if (validIds.length === 0) return;

    const BATCH_SIZE = 450;
    const totalChunks = Math.ceil(validIds.length / BATCH_SIZE);
    const confirmedOps: BatchWriteOperation[] = [];
    let confirmedChunks = 0;

    for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
      const start = chunkIndex * BATCH_SIZE;
      const chunk = validIds.slice(start, start + BATCH_SIZE);
      const batch = this.sdk.writeBatch(this.firestore);

      for (const id of chunk) {
        const docRef = this.sdk.doc(this.firestore, canonicalCol, id);
        batch.delete(docRef);
      }

      try {
        await batch.commit();
      } catch (err: any) {
        const formatted = formatFirestoreError(err, FirestoreOperationType.DELETE, canonicalCol);
        if (confirmedChunks === 0) {
          throw formatted;
        }
        const remainingIds = validIds.slice(start);
        const failedOps: BatchWriteOperation[] = remainingIds.map((docId) => ({
          type: 'delete',
          collection: canonicalCol,
          docId
        }));
        const details: PartialBatchFailureDetails = {
          totalOperations: validIds.length,
          totalChunks,
          confirmedChunks,
          failedChunkIndex: chunkIndex,
          confirmedOperations: confirmedOps,
          failedOperations: failedOps,
          confirmedCount: confirmedOps.length,
          failedCount: failedOps.length,
          isPartialSuccess: true,
          affectedCollections: [canonicalCol]
        };
        throw new PartialBatchExecutionError(
          `Exclusão em lote parcialmente concluída (${confirmedOps.length}/${validIds.length}) antes de falha no lote ${chunkIndex + 1}/${totalChunks}.`,
          FirestoreOperationType.DELETE,
          canonicalCol,
          formatted,
          details
        );
      }

      // Atualiza cache individual e listas em cache imediatamente para cada lote confirmado
      const chunkIdSet = new Set(chunk);
      for (const id of chunk) {
        this.memoryCache.delete(`${canonicalCol}/${id}`);
        confirmedOps.push({ type: 'delete', collection: canonicalCol, docId: id });
      }
      this.updateCachedCollectionLists(canonicalCol, collectionName, (items) =>
        items.filter((item: any) => item && !chunkIdSet.has(String(item.id)))
      );
      confirmedChunks++;
    }
  }

  /**
   * Executa operações multi-documento de criação/atualização/exclusão em lote atômico (chunks <= 450).
   */
  async commitBatchAsync(operations: BatchWriteOperation[]): Promise<void> {
    if (!operations || operations.length === 0) return;

    const prepared: Array<{
      op: BatchWriteOperation;
      canonicalCol: FirestoreCollectionName;
      docPath: string;
      firestorePayload?: Record<string, any>;
      cachePayload?: Record<string, any>;
    }> = [];

    const nowIso = new Date().toISOString();

    for (const op of operations) {
      const canonicalCol = this.resolveCollection(op.collection);
      if (!op.docId || !String(op.docId).trim() || String(op.docId).includes('/')) {
        throw formatFirestoreError(
          new Error(`Identificador de documento inválido no lote: '${op.docId}'.`),
          FirestoreOperationType.WRITE,
          `${canonicalCol}/${op.docId}`
        );
      }
      const docPath = `${canonicalCol}/${op.docId}`;


      if (canonicalCol === 'audit_logs' && op.type !== 'create') {
        throw formatFirestoreError(
          new Error('Violação de imutabilidade: registros de auditoria (audit_logs) permitem apenas criação.'),
          op.type === 'delete' ? FirestoreOperationType.DELETE : FirestoreOperationType.UPDATE,
          docPath
        );
      }

      if (op.type === 'delete') {
        prepared.push({ op, canonicalCol, docPath });
        continue;
      }

      const sanitized = sanitizeFirestoreData(op.data || {});
      const cached = this.memoryCache.get(docPath);

      if (op.type === 'create') {
        const cachePayload: Record<string, any> =
          canonicalCol === 'audit_logs'
            ? { ...(sanitized as Record<string, any>), id: op.docId }
            : {
                ...(sanitized as Record<string, any>),
                id: op.docId,
                createdAt: (sanitized as any).createdAt || nowIso
              };
        prepared.push({
          op,
          canonicalCol,
          docPath,
          firestorePayload: cachePayload,
          cachePayload
        });
      } else {
        const cachePayload: Record<string, any> = {
          ...(cached && typeof cached === 'object' ? cached : {}),
          ...(sanitized as Record<string, any>),
          id: op.docId,
          updatedAt: nowIso
        };
        const firestorePayload: Record<string, any> = {
          ...(sanitized as Record<string, any>),
          id: op.docId,
          updatedAt: nowIso
        };
        if (op.deleteFields && op.deleteFields.length > 0) {
          for (const field of op.deleteFields) {
            if (field && field !== 'id') {
              firestorePayload[field] = this.sdk.deleteField();
              delete cachePayload[field];
            }
          }
        }
        prepared.push({
          op,
          canonicalCol,
          docPath,
          firestorePayload,
          cachePayload
        });
      }
    }

    const BATCH_SIZE = 450;
    const totalChunks = Math.ceil(prepared.length / BATCH_SIZE);
    const confirmedOps: BatchWriteOperation[] = [];
    let confirmedChunks = 0;

    for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
      const start = chunkIndex * BATCH_SIZE;
      const chunk = prepared.slice(start, start + BATCH_SIZE);
      const batch = this.sdk.writeBatch(this.firestore);

      for (const item of chunk) {
        const docRef = this.sdk.doc(this.firestore, item.canonicalCol, item.op.docId);
        if (item.op.type === 'delete') {
          batch.delete(docRef);
        } else if (item.op.type === 'create') {
          batch.set(docRef, item.firestorePayload!);
        } else {
          batch.set(docRef, item.firestorePayload!, { merge: true });
        }
      }

      try {
        await batch.commit();
      } catch (err: any) {
        const target = chunk.length === 1 ? chunk[0].docPath : chunk[0].canonicalCol;
        const formatted = formatFirestoreError(err, FirestoreOperationType.WRITE, target);
        if (confirmedChunks === 0) {
          throw formatted;
        }
        const failedOps = prepared.slice(start).map((item) => item.op);
        const affectedCollections = Array.from(
          new Set([
            ...confirmedOps.map((op) => this.resolveCollection(op.collection)),
            ...failedOps.map((op) => this.resolveCollection(op.collection))
          ])
        );
        const details: PartialBatchFailureDetails = {
          totalOperations: prepared.length,
          totalChunks,
          confirmedChunks,
          failedChunkIndex: chunkIndex,
          confirmedOperations: confirmedOps,
          failedOperations: failedOps,
          confirmedCount: confirmedOps.length,
          failedCount: failedOps.length,
          isPartialSuccess: true,
          affectedCollections
        };
        throw new PartialBatchExecutionError(
          `Lote parcialmente gravado (${confirmedOps.length}/${prepared.length} operações confirmadas) antes de falha no lote ${chunkIndex + 1}/${totalChunks}.`,
          FirestoreOperationType.WRITE,
          target,
          formatted,
          details
        );
      }

      // Atualiza o cache apenas após confirmação do batch.commit()
      for (const item of chunk) {
        confirmedOps.push(item.op);
        if (item.op.type === 'delete') {
          this.memoryCache.delete(item.docPath);
          this.updateCachedCollectionLists(item.canonicalCol, item.op.collection, (list) =>
            list.filter((entry: any) => entry && entry.id !== item.op.docId)
          );
        } else {
          this.memoryCache.set(item.docPath, item.cachePayload);
          this.updateCachedCollectionLists(item.canonicalCol, item.op.collection, (list) => {
            const idx = list.findIndex((entry: any) => entry && entry.id === item.op.docId);
            if (idx >= 0) {
              list[idx] = item.cachePayload;
            } else {
              list.unshift(item.cachePayload);
            }
            return list;
          });
        }
      }
      confirmedChunks++;
    }
  }

  /**
   * Leitura de todos os documentos individuais de uma coleção.
   */
  async getCollectionAsync<T>(collectionName: string): Promise<T[]> {
    const canonicalCol = this.resolveCollection(collectionName);
    const colRef = this.sdk.collection(this.firestore, canonicalCol);

    try {
      const snapshot = await this.sdk.getDocs(colRef);
      const items = snapshot.docs.map((d) => ({
        ...d.data(),
        id: d.id
      } as T));

      this.memoryCache.set(collectionName, items);
      if (canonicalCol !== collectionName) {
        this.memoryCache.set(canonicalCol, items);
      }
      for (const item of items) {
        if (item && (item as any).id) {
          this.memoryCache.set(`${canonicalCol}/${(item as any).id}`, item);
        }
      }

      return items;
    } catch (err: any) {
      throw formatFirestoreError(err, FirestoreOperationType.LIST, canonicalCol);
    }
  }

  /**
   * Leitura síncrona a partir do cache em memória (ou defaultValue caso ainda não carregado).
   */
  get<T>(key: string, defaultValue: T): T {
    if (this.memoryCache.has(key)) {
      return this.memoryCache.get(key) as T;
    }
    return defaultValue;
  }

  /**
   * Gravação síncrona em cache (mantida apenas por compatibilidade contratual com IPersistenceAdapter).
   * Fluxos operacionais devem utilizar explicitamente createDocAsync/updateDocAsync/deleteDocAsync/commitBatchAsync.
   */
  set<T>(key: string, value: T): void {
    this.memoryCache.set(key, value);
    this.setAsync(key, value).catch((err) => {
      console.warn(`[FirestoreAdapter] Falha na sincronização assíncrona em background para '${key}':`, err.message);
    });
  }

  /**
   * Remoção síncrona do cache com agendamento de exclusão remota.
   */
  remove(key: string): void {
    this.memoryCache.delete(key);
    this.removeAsync(key).catch((err) => {
      console.warn(`[FirestoreAdapter] Falha na exclusão remota em background para '${key}':`, err.message);
    });
  }

  /**
   * Limpa o cache em memória.
   */
  clear(): void {
    this.memoryCache.clear();
  }

  /**
   * Leitura remota assíncrona (polimórfica para documentos ou coleções).
   */
  async getAsync<T>(key: string, defaultValue: T): Promise<T> {
    if (key === 'settings' || key === 'office_settings' || key === 'office_settings/default') {
      const loadedDoc = await this.getDocAsync<T>('office_settings', 'default', defaultValue);
      return loadedDoc ?? defaultValue;
    }

    if (key.includes('/')) {
      const parts = key.split('/');
      const loadedDoc = await this.getDocAsync<T>(parts[0], parts.slice(1).join('/'), defaultValue);
      return loadedDoc ?? defaultValue;
    }

    const items = await this.getCollectionAsync<any>(key);
    if (!items || items.length === 0) {
      return defaultValue;
    }
    return items as T;
  }

  /**
   * Gravação remota assíncrona (mantida por compatibilidade; respeita imutabilidade append-only de audit_logs).
   */
  async setAsync<T>(key: string, value: T): Promise<void> {
    if (key === 'settings' || key === 'office_settings' || key === 'office_settings/default') {
      return this.setDocAsync('office_settings', 'default', value as any);
    }

    if (key.includes('/')) {
      const parts = key.split('/');
      return this.setDocAsync(parts[0], parts.slice(1).join('/'), value as any);
    }

    if (Array.isArray(value)) {
      if (value.length === 0) {
        this.memoryCache.set(key, value);
        return;
      }

      const canonicalCol = this.resolveCollection(key);

      const BATCH_SIZE = 450;
      for (let i = 0; i < value.length; i += BATCH_SIZE) {
        const chunk = value.slice(i, i + BATCH_SIZE);
        const batch = this.sdk.writeBatch(this.firestore);
        let count = 0;

        for (const item of chunk) {
          if (!item || typeof item !== 'object' || !item.id) {
            continue;
          }
          const sanitizedItem = sanitizeFirestoreData(item);
          const docId = String(item.id);
          const docPath = `${canonicalCol}/${docId}`;

          // Em audit_logs (append-only), jamais sobrescreve registros já existentes em cache e nunca usa merge
          if (canonicalCol === 'audit_logs') {
            if (this.memoryCache.has(docPath)) {
              continue;
            }
            const docRef = this.sdk.doc(this.firestore, canonicalCol, docId);
            batch.set(docRef, { ...sanitizedItem, id: docId });
            count++;
          } else {
            const docRef = this.sdk.doc(this.firestore, canonicalCol, docId);
            const itemData = {
              ...sanitizedItem,
              id: docId,
              updatedAt: (sanitizedItem as any).updatedAt || new Date().toISOString()
            };
            batch.set(docRef, itemData, { merge: true });
            count++;
          }
        }

        if (count > 0) {
          try {
            await batch.commit();
          } catch (err: any) {
            throw formatFirestoreError(err, FirestoreOperationType.WRITE, canonicalCol);
          }
        }
      }

      this.memoryCache.set(key, value);
      return;
    }

    throw formatFirestoreError(
      new Error(`Operação inválida: gravações na chave '${key}' devem ser um array de entidades com ID ou especificar o caminho 'colecao/id'.`),
      FirestoreOperationType.WRITE,
      key
    );
  }

  /**
   * Hidratação completa assíncrona de todas as coleções operacionais e configurações.
   */
  async hydrateAll(fallbackSettings?: any): Promise<FirestoreHydrationData> {
    let resolvedSettings: any = null;

    try {
      const existing = await this.getDocAsync<any>('office_settings', 'default');
      if (existing) {
        resolvedSettings = existing;
      } else if (fallbackSettings) {
        resolvedSettings = {
          ...sanitizeFirestoreData(fallbackSettings),
          id: 'default',
          updatedAt: new Date().toISOString()
        };
        await this.setDocAsync('office_settings', 'default', resolvedSettings);
      }
    } catch (err: any) {
      throw formatFirestoreError(err, FirestoreOperationType.GET, 'office_settings/default');
    }

    if (resolvedSettings) {
      this.memoryCache.set('settings', resolvedSettings);
      this.memoryCache.set('office_settings', resolvedSettings);
      this.memoryCache.set('office_settings/default', resolvedSettings);
    }

    const [
      users,
      clients,
      cases,
      processes,
      movements,
      portalLinks,
      tasks,
      events,
      transactions,
      honorariumContracts,
      logs,
      notifications
    ] = await Promise.all([
      this.getCollectionAsync<any>('users'),
      this.getCollectionAsync<any>('clients'),
      this.getCollectionAsync<any>('cases'),
      this.getCollectionAsync<any>('processes'),
      this.getCollectionAsync<any>('movements'),
      this.getCollectionAsync<any>('portal_links'),
      this.getCollectionAsync<any>('tasks'),
      this.getCollectionAsync<any>('events'),
      this.getCollectionAsync<any>('transactions'),
      this.getCollectionAsync<any>('honorarium_contracts'),
      this.getCollectionAsync<any>('logs'),
      this.getCollectionAsync<any>('notifications')
    ]);

    this.memoryCache.set('users', users || []);
    this.memoryCache.set('clients', clients || []);
    this.memoryCache.set('cases', cases || []);
    this.memoryCache.set('processes', processes || []);
    this.memoryCache.set('movements', movements || []);
    this.memoryCache.set('portal_links', portalLinks || []);
    this.memoryCache.set('tasks', tasks || []);
    this.memoryCache.set('events', events || []);
    this.memoryCache.set('calendar_events', events || []);
    this.memoryCache.set('transactions', transactions || []);
    this.memoryCache.set('financial_transactions', transactions || []);
    this.memoryCache.set('honorarium_contracts', honorariumContracts || []);
    this.memoryCache.set('logs', logs || []);
    this.memoryCache.set('audit_logs', logs || []);
    this.memoryCache.set('notifications', notifications || []);

    return {
      settings: resolvedSettings || fallbackSettings,
      users: users || [],
      clients: clients || [],
      cases: cases || [],
      processes: processes || [],
      movements: movements || [],
      portalLinks: portalLinks || [],
      tasks: tasks || [],
      events: events || [],
      transactions: transactions || [],
      honorariumContracts: honorariumContracts || [],
      logs: logs || [],
      notifications: notifications || [],
      // Módulo de documentos removido: campo mantido vazio apenas por compatibilidade de formato.
      documents: []
    };
  }

  /**
   * Remoção remota assíncrona.
   */
  async removeAsync(key: string): Promise<void> {
    if (key === 'settings' || key === 'office_settings' || key === 'office_settings/default') {
      return this.deleteDocAsync('office_settings', 'default');
    }

    if (key.includes('/')) {
      const parts = key.split('/');
      return this.deleteDocAsync(parts[0], parts.slice(1).join('/'));
    }

    this.memoryCache.delete(key);
    console.warn(`[FirestoreAdapter] Remoção em massa da coleção '${key}' rejeitada por segurança.`);
  }

  /**
   * Verifica se a instância do Firestore está disponível.
   */
  isAvailable(): boolean {
    return Boolean(this.firestore && this.firestore.app);
  }

  /**
   * Retorna metadados de diagnóstico do adaptador Firestore.
   */
  getMetadata(): StorageMetadata {
    return {
      adapterName: this.name,
      mode: 'firestore',
      storagePrefix: this.prefix,
      isAvailable: this.isAvailable(),
      version: this.version
    };
  }
}
