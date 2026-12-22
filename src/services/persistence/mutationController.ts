import { PersistenceManager } from './PersistenceManager';
import {
  formatPersistenceErrorMessage,
  isPartialBatchExecutionError
} from './FirestoreAdapter';
import { PartialBatchFailureDetails } from './types';
import { AuditLog } from '../../types';

export interface AuditedMutationInput<TResult = void> {
  manager: PersistenceManager;
  isHydrated: boolean;
  executePersistence: () => Promise<TResult>;
  applyLocalState: (result: TResult) => void;
  /** Permite resultados de domínio confirmados que não representam sucesso da ação solicitada. */
  isSuccessfulResult?: (result: TResult) => boolean;
  /** Controla auditoria por resultado; útil para idempotência sem duplicar eventos. */
  shouldAuditResult?: (result: TResult) => boolean;
  applyPartialState?: (details: PartialBatchFailureDetails) => void;
  auditLog?: Omit<AuditLog, 'id' | 'timestamp'> & { id?: string; timestamp?: string };
  onAuditPersisted?: (log: AuditLog) => void;
  onToast?: (message: string, type?: 'success' | 'info' | 'error') => void;
  successToast?: string;
  successToastType?: 'success' | 'info' | 'error';
  failureContext: string;
}

export interface AuditedMutationOutcome<TResult = void> {
  ok: boolean;
  result?: TResult;
  errorMessage?: string;
  auditFailed?: boolean;
  partialSuccess?: boolean;
  partialDetails?: PartialBatchFailureDetails;
  partialAuditLog?: AuditLog;
}

const recordedPartialEvents = new WeakSet<object>();

function buildPartialAuditSummary(
  details: PartialBatchFailureDetails,
  baseAudit: NonNullable<AuditedMutationInput['auditLog']>
): Omit<AuditLog, 'id' | 'timestamp'> & { id?: string; timestamp?: string } {
  const confirmedCols = Array.from(
    new Set(details.confirmedOperations.map((op) => op.collection))
  );
  const allCols =
    details.affectedCollections && details.affectedCollections.length > 0
      ? details.affectedCollections
      : Array.from(
          new Set([
            ...confirmedCols,
            ...details.failedOperations.map((op) => op.collection)
          ])
        );

  // Limita amostra de IDs para evitar exceder limites do Firestore e omitir payloads sensíveis
  const sampleConfirmedIds = details.confirmedOperations
    .slice(0, 10)
    .map((op) => `${op.collection}/${op.docId}`);
  const extraCount = Math.max(0, details.confirmedOperations.length - sampleConfirmedIds.length);
  const sampleText =
    sampleConfirmedIds.length > 0
      ? `${sampleConfirmedIds.join(', ')}${extraCount > 0 ? ` (+${extraCount})` : ''}`
      : 'nenhum';

  const partialHeader =
    `[EXECUÇÃO PARCIAL: ${details.confirmedCount} confirmada(s), ${details.failedCount} pendente(s) | ` +
    `Lote com falha: ${details.failedChunkIndex + 1}/${details.totalChunks} | ` +
    `Coleções afetadas: ${allCols.join(', ') || baseAudit.entity} | ` +
    `Amostra confirmada: ${sampleText}]`;

  return {
    userId: baseAudit.userId,
    userName: baseAudit.userName,
    userRole: baseAudit.userRole,
    action: baseAudit.action.includes('(Execução Parcial)')
      ? baseAudit.action
      : `${baseAudit.action} (Execução Parcial)`,
    entity: baseAudit.entity,
    entityId: baseAudit.entityId,
    details: `${partialHeader} ${baseAudit.details}`,
    changes: baseAudit.changes
  };
}

/**
 * Valida se o adaptador está apto para receber gravações (fail-closed antes da hidratação remota).
 */
export function assertHydratedForWrite(manager: PersistenceManager, isHydrated: boolean): void {
  if (manager.getMode() === 'firestore' && !isHydrated) {
    throw new Error(
      'A sincronização inicial com o Cloud Firestore ainda não foi concluída. Aguarde ou recarregue antes de gravar alterações.'
    );
  }
}

/**
 * Grava um registro individual e imutável na coleção `audit_logs` (append-only).
 * Jamais reescreve ou atualiza logs anteriores.
 */
export async function appendAuditLogAsync(
  manager: PersistenceManager,
  isHydrated: boolean,
  logInput: Omit<AuditLog, 'id' | 'timestamp'> & { id?: string; timestamp?: string }
): Promise<AuditLog> {
  assertHydratedForWrite(manager, isHydrated);

  const newLog: AuditLog = {
    ...logInput,
    id:
      logInput.id ||
      `log-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    timestamp: logInput.timestamp || new Date().toISOString()
  };

  await manager.createDocAsync('audit_logs', newLog.id, newLog);
  return newLog;
}

/**
 * Executa uma operação de escrita com confirmação explícita do backend de persistência:
 * - Nunca muta o estado local antes da confirmação remota.
 * - Reconcilia estado local quando há confirmação parcial entre lotes (> 450 ops) e sinaliza falha parcial com clareza.
 * - Registra ocorrência parcial em `audit_logs` (append-only) com contagem confirmada/pendente e coleções afetadas.
 * - Nunca exibe toast de sucesso quando ocorre erro ou confirmação apenas parcial.
 */
export async function executeConfirmedMutation<TResult = void>(
  input: AuditedMutationInput<TResult>
): Promise<AuditedMutationOutcome<TResult>> {
  const {
    manager,
    isHydrated,
    executePersistence,
    applyLocalState,
    applyPartialState,
    auditLog,
    onAuditPersisted,
    onToast,
    successToast,
    successToastType = 'success',
    failureContext,
    isSuccessfulResult,
    shouldAuditResult
  } = input;

  try {
    assertHydratedForWrite(manager, isHydrated);
    const result = await executePersistence();
    applyLocalState(result);
    const isSuccessful = isSuccessfulResult ? isSuccessfulResult(result) : true;

    let auditFailed = false;
    let auditErrorMsg = '';
    if (auditLog && (shouldAuditResult ? shouldAuditResult(result) : isSuccessful)) {
      try {
        const persistedLog = await appendAuditLogAsync(manager, isHydrated, auditLog);
        onAuditPersisted?.(persistedLog);
      } catch (auditErr: any) {
        auditFailed = true;
        auditErrorMsg = formatPersistenceErrorMessage(
          auditErr,
          'Falha ao gravar registro de auditoria no Cloud Firestore.'
        );
        console.error('[LexFlow Audit Persistence Error]:', auditErr);
      }
    }

    if (auditFailed) {
      onToast?.(
        `Operação principal confirmada, porém o log de auditoria não pôde ser salvo: ${auditErrorMsg}`,
        'error'
      );
    } else if (isSuccessful && successToast) {
      onToast?.(successToast, successToastType);
    }

    return { ok: isSuccessful, result, auditFailed };
  } catch (err: any) {
    console.error(`[LexFlow Persistence Error] ${failureContext}:`, err);
    const errorMessage = formatPersistenceErrorMessage(err, failureContext);

    if (isPartialBatchExecutionError(err) && err.details.isPartialSuccess) {
      try {
        applyPartialState?.(err.details);
      } catch (reconcileErr) {
        console.error('[LexFlow Partial State Reconciliation Error]:', reconcileErr);
      }

      let auditFailed = false;
      let partialAuditLog: AuditLog | undefined;
      let auditErrorMsg = '';

      if (
        auditLog &&
        err.details.confirmedCount > 0 &&
        !recordedPartialEvents.has(err.details)
      ) {
        recordedPartialEvents.add(err.details);
        const partialLogPayload = buildPartialAuditSummary(err.details, auditLog);
        try {
          partialAuditLog = await appendAuditLogAsync(manager, isHydrated, partialLogPayload);
          onAuditPersisted?.(partialAuditLog);
        } catch (auditErr: any) {
          auditFailed = true;
          auditErrorMsg = formatPersistenceErrorMessage(
            auditErr,
            'Falha ao gravar registro de auditoria parcial no Cloud Firestore.'
          );
          console.error('[LexFlow Partial Audit Persistence Error]:', auditErr);
        }
      }

      if (auditFailed) {
        onToast?.(
          `${errorMessage} As operações já confirmadas (${err.details.confirmedCount}) foram mantidas, porém o log de auditoria não pôde ser registrado: ${auditErrorMsg}`,
          'error'
        );
      } else {
        onToast?.(errorMessage, 'error');
      }

      return {
        ok: false,
        partialSuccess: true,
        partialDetails: err.details,
        auditFailed,
        partialAuditLog,
        errorMessage
      };
    }

    onToast?.(errorMessage, 'error');
    return { ok: false, errorMessage };
  }
}
