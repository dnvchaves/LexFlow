import { ProcessMovement } from '../types';

export interface CryptoLike {
  randomUUID?: () => string;
  getRandomValues?: <T extends ArrayBufferView | null>(array: T) => T;
}

export interface GenerateMovementIdOptions {
  crypto?: CryptoLike;
  now?: () => number;
}

let monotonicMovementCounter = 0;

/**
 * Gera identificador único robusto para andamentos processuais.
 * 1. Usa `crypto.randomUUID()` sempre que disponível no ambiente.
 * 2. Fallback 1: UUID v4 criptográfico via `crypto.getRandomValues` + sequência monotônica.
 * 3. Fallback 2: Combinação de timestamp base36, contador monotônico e múltiplos blocos aleatórios.
 *
 * Garante unicidade absoluta inclusive para centenas ou milhares de chamadas
 * executadas no mesmo milissegundo em laços síncronos.
 */
export function generateUniqueMovementId(options?: GenerateMovementIdOptions): string {
  monotonicMovementCounter = (monotonicMovementCounter + 1) % Number.MAX_SAFE_INTEGER;
  const cryptoObj: CryptoLike | undefined =
    options?.crypto !== undefined
      ? options.crypto
      : typeof globalThis !== 'undefined'
        ? ((globalThis as any).crypto as CryptoLike | undefined)
        : undefined;

  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    const uuid = cryptoObj.randomUUID();
    if (uuid && typeof uuid === 'string') {
      return `mov-${uuid}`;
    }
  }

  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    // RFC 4122 versão 4
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const uuidV4 = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    const seqSuffix = monotonicMovementCounter.toString(36);
    return `mov-${uuidV4}-${seqSuffix}`;
  }

  const nowFn = options?.now || Date.now;
  const tsPart = Math.max(0, Number(nowFn()) || Date.now()).toString(36);
  const seqPart = monotonicMovementCounter.toString(36).padStart(4, '0');
  const randA = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  const randB = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  return `mov-${tsPart}-${seqPart}-${randA}${randB}`;
}

/**
 * Chave canônica estável para identificar logicamente um andamento durante importação/retentativa.
 */
export function buildMovementImportFingerprint(
  processKey: string,
  mov: Pick<ProcessMovement, 'date' | 'title'>
): string {
  const normProc = (processKey || '').trim().toLowerCase();
  const normDate = (mov.date || '').trim();
  const normTitle = (mov.title || '').trim().toLowerCase();
  return `${normProc}::${normDate}::${normTitle}`;
}

export interface PreparePJeMovementsParams {
  processId: string;
  processKey?: string;
  importedMovements: Array<
    Omit<ProcessMovement, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  >;
  existingMovements: Array<Pick<ProcessMovement, 'processId' | 'date' | 'title'>>;
  pendingIdCache: Map<string, string>;
  idGenerator?: () => string;
  createdAtIso?: string;
}

export interface PreparePJeMovementsResult {
  newMovements: ProcessMovement[];
  fingerprintsById: Map<string, string>;
}

/**
 * Prepara a lista de novos andamentos para persistência:
 * - Preserva a deduplicação por `(processId, date, title)` contra registros já existentes e duplicatas no próprio lote.
 * - Gera o ID uma única vez por andamento inédito e o preserva no `pendingIdCache` caso ocorra falha e retentativa.
 */
export function preparePJeMovementsForImport(
  params: PreparePJeMovementsParams
): PreparePJeMovementsResult {
  const {
    processId,
    processKey,
    importedMovements,
    existingMovements,
    pendingIdCache,
    idGenerator = generateUniqueMovementId,
    createdAtIso = new Date().toISOString()
  } = params;

  const existingKeys = new Set<string>();
  for (const existing of existingMovements) {
    if (existing.processId === processId) {
      existingKeys.add(
        `${(existing.date || '').trim()}::${(existing.title || '').trim().toLowerCase()}`
      );
    }
  }

  const seenInBatch = new Set<string>();
  const newMovements: ProcessMovement[] = [];
  const fingerprintsById = new Map<string, string>();
  const cacheProcessKey = processKey || processId;

  for (const mov of importedMovements) {
    const dedupKey = `${(mov.date || '').trim()}::${(mov.title || '').trim().toLowerCase()}`;
    if (existingKeys.has(dedupKey) || seenInBatch.has(dedupKey)) {
      continue;
    }
    seenInBatch.add(dedupKey);

    const fingerprint = buildMovementImportFingerprint(cacheProcessKey, mov);
    let assignedId = mov.id || pendingIdCache.get(fingerprint);
    if (!assignedId) {
      assignedId = idGenerator();
      pendingIdCache.set(fingerprint, assignedId);
    }

    const movObj: ProcessMovement = {
      ...mov,
      id: assignedId,
      processId,
      createdAt: mov.createdAt || createdAtIso
    };
    newMovements.push(movObj);
    fingerprintsById.set(assignedId, fingerprint);
  }

  return { newMovements, fingerprintsById };
}

/**
 * Remove do cache de pendentes os identificadores dos andamentos efetivamente confirmados no banco.
 * Os não confirmados permanecem em cache para reutilização idempotente na retentativa.
 */
export function releaseConfirmedMovementIds(
  pendingIdCache: Map<string, string>,
  fingerprintsById: Map<string, string>,
  confirmedIds?: Set<string>
): void {
  for (const [docId, fingerprint] of fingerprintsById.entries()) {
    if (!confirmedIds || confirmedIds.has(docId)) {
      pendingIdCache.delete(fingerprint);
    }
  }
}
