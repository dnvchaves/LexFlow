/**
 * LEXFLOW — SUÍTE DE TESTES: AUDITORIA DE FALHAS PARCIAIS EM LOTE (> 450 OPS) (ETAPA 4.1.48.4)
 *
 * Valida:
 *  1. Falha parcial com gravação de auditoria confirmada (1 doc append-only em `audit_logs`, contagem confirmada/pendente, coleções e amostra de IDs, toast de erro).
 *  2. Falha parcial com múltiplos lotes confirmados (ex.: 900/1000 ops).
 *  3. Falha parcial onde a própria gravação de `audit_logs` também falha (`permission-denied`), notificando claramente ambas as situações.
 *  4. Falha total no 1º chunk (0 confirmados): nenhuma gravação de auditoria parcial é disparada.
 *  5. Ausência de duplicação/recursão no registro parcial e respeito integral ao modo append-only em `audit_logs`.
 *  6. Verificação estática garantindo que todas as mutações em lote de `src/App.tsx` informam `auditLog` e `onAuditPersisted`.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  FirestoreAdapter,
  FirestoreOperationType,
  FirestoreSdkDriver,
  PartialBatchExecutionError
} from './src/services/persistence/FirestoreAdapter';
import { PersistenceManager } from './src/services/persistence/PersistenceManager';
import { executeConfirmedMutation } from './src/services/persistence/mutationController';
import { BatchWriteOperation } from './src/services/persistence/types';
import { db } from './src/services/firebaseAuth';
import { INITIAL_SETTINGS } from './src/services/db';

class MockLocalStorage {
  private store: Record<string, string> = {};
  getItem(key: string): string | null {
    return Object.prototype.hasOwnProperty.call(this.store, key) ? this.store[key] : null;
  }
  setItem(key: string, value: string): void {
    this.store[key] = String(value);
  }
  removeItem(key: string): void {
    delete this.store[key];
  }
  clear(): void {
    this.store = {};
  }
  key(index: number): string | null {
    return Object.keys(this.store)[index] ?? null;
  }
  get length(): number {
    return Object.keys(this.store).length;
  }
}

if (typeof globalThis.localStorage === 'undefined') {
  (globalThis as any).localStorage = new MockLocalStorage();
}

let passed = 0;
let failed = 0;

function assert(condition: boolean, name: string, details?: string) {
  if (condition) {
    console.log(`  ✓ ${name}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${name}${details ? ` (${details})` : ''}`);
    failed++;
  }
}

const DELETE_SENTINEL = Symbol('deleteField');

function createHarness() {
  const store = new Map<string, Record<string, any>>();
  const writeTrace: Array<{ op: string; path: string; merge?: boolean }> = [];
  let nextFailure: { code: string; message: string; targetPathPrefix?: string } | null = null;
  let batchCommitFailure: { failOnCallNumber: number; code: string; message: string } | null = null;
  let batchCommitCallCount = 0;

  const maybeThrow = (targetPath: string) => {
    if (!nextFailure) return;
    if (nextFailure.targetPathPrefix && !targetPath.startsWith(nextFailure.targetPathPrefix)) return;
    const err = Object.assign(new Error(nextFailure.message), { code: nextFailure.code });
    nextFailure = null;
    throw err;
  };

  const applySet = (docPath: string, data: Record<string, any>, options?: { merge?: boolean }, op = 'set') => {
    if (docPath.startsWith('audit_logs/') && (options?.merge || store.has(docPath))) {
      throw Object.assign(new Error(`audit_logs append-only violation on ${docPath}`), { code: 'permission-denied' });
    }
    const base = options?.merge && store.has(docPath) ? { ...store.get(docPath)! } : {};
    for (const [k, v] of Object.entries(data)) {
      if (v === DELETE_SENTINEL) delete base[k];
      else base[k] = JSON.parse(JSON.stringify(v));
    }
    store.set(docPath, base);
    writeTrace.push({ op, path: docPath, merge: Boolean(options?.merge) });
  };

  const sdkDriver: FirestoreSdkDriver = {
    doc: ((_db: any, col: string, id: string) => ({ path: `${col}/${id}`, id, col })) as any,
    collection: ((_db: any, col: string) => ({ path: col })) as any,
    deleteField: (() => DELETE_SENTINEL) as any,
    getDoc: (async (ref: any) => {
      maybeThrow(ref.path);
      const val = store.get(ref.path);
      return { exists: () => val !== undefined, id: ref.id, data: () => (val ? JSON.parse(JSON.stringify(val)) : undefined) };
    }) as any,
    getDocs: (async (colRef: any) => {
      maybeThrow(colRef.path);
      const prefix = `${colRef.path}/`;
      const docs: any[] = [];
      for (const [p, val] of store.entries()) {
        if (p.startsWith(prefix)) docs.push({ id: p.slice(prefix.length), data: () => JSON.parse(JSON.stringify(val)) });
      }
      return { docs };
    }) as any,
    setDoc: (async (ref: any, data: any, options?: { merge?: boolean }) => {
      maybeThrow(ref.path);
      applySet(ref.path, data, options, options?.merge ? 'update' : 'create');
    }) as any,
    deleteDoc: (async (ref: any) => {
      if (ref.path.startsWith('audit_logs/')) {
        throw Object.assign(new Error('audit_logs delete forbidden'), { code: 'permission-denied' });
      }
      store.delete(ref.path);
      writeTrace.push({ op: 'delete', path: ref.path });
    }) as any,
    writeBatch: (() => {
      const queued: Array<() => void> = [];
      return {
        set: (ref: any, data: any, options?: { merge?: boolean }) => {
          queued.push(() => applySet(ref.path, data, options, 'batch_set'));
        },
        delete: (ref: any) => {
          queued.push(() => {
            if (ref.path.startsWith('audit_logs/')) {
              throw Object.assign(new Error('audit_logs delete forbidden'), { code: 'permission-denied' });
            }
            store.delete(ref.path);
            writeTrace.push({ op: 'batch_delete', path: ref.path });
          });
        },
        commit: async () => {
          batchCommitCallCount += 1;
          if (batchCommitFailure && batchCommitCallCount === batchCommitFailure.failOnCallNumber) {
            const err = Object.assign(new Error(batchCommitFailure.message), { code: batchCommitFailure.code });
            batchCommitFailure = null;
            throw err;
          }
          for (const fn of queued) fn();
        }
      } as any;
    }) as any
  };

  return {
    store,
    writeTrace,
    sdkDriver,
    injectNextFailure(code: string, message: string, targetPathPrefix?: string) {
      nextFailure = { code, message, targetPathPrefix };
    },
    injectBatchCommitFailure(failOnCallNumber: number, code: string, message: string) {
      batchCommitCallCount = 0;
      batchCommitFailure = { failOnCallNumber, code, message };
    }
  };
}

function buildBatchOps(count: number, prefix: string): BatchWriteOperation[] {
  return Array.from({ length: count }, (_, i) => ({
    type: 'create',
    collection: 'movements',
    docId: `${prefix}-${i}`,
    data: { id: `${prefix}-${i}`, processId: 'prc-batch', title: `Andamento ${i}`, date: '2026-04-01' }
  }));
}

async function runSuite() {
  console.log('===================================================================');
  console.log('LEXFLOW — SUÍTE DE TESTES: AUDITORIA DE EXECUÇÕES PARCIAIS (>450)');
  console.log('===================================================================\n');

  console.log('1. Falha Parcial (450/1000) com Auditoria Append-Only Confirmada');
  {
    const harness = createHarness();
    const adapter = new FirestoreAdapter(db, harness.sdkDriver);
    const manager = new PersistenceManager(adapter);
    await adapter.hydrateAll(INITIAL_SETTINGS);

    const ops = buildBatchOps(1000, 'paud1');
    harness.injectBatchCommitFailure(2, 'unavailable', 'Connection dropped on chunk 2');

    let uiMovsCount = 0;
    const logsState: any[] = [];
    const toasts: Array<{ msg: string; type?: string }> = [];

    const outcome = await executeConfirmedMutation({
      manager,
      isHydrated: true,
      executePersistence: () => manager.commitBatchAsync(ops),
      applyLocalState: () => {
        uiMovsCount = 1000;
      },
      applyPartialState: (details) => {
        uiMovsCount = details.confirmedCount;
      },
      auditLog: {
        userId: 'usr-1',
        userName: 'Dr. David',
        userRole: 'Administrador',
        action: 'IMPORT_PJE_MOVEMENTS',
        entity: 'Andamento PJe',
        entityId: 'prc-batch',
        details: 'Importação de 1000 andamentos PJe.'
      },
      onAuditPersisted: (persisted) => logsState.unshift(persisted),
      onToast: (msg, type) => toasts.push({ msg, type }),
      successToast: '1000 andamentos gravados!',
      failureContext: 'Erro ao importar andamentos.'
    });

    const auditDocs = Array.from(harness.store.entries()).filter(([k]) => k.startsWith('audit_logs/'));
    const auditTraces = harness.writeTrace.filter((t) => t.path.startsWith('audit_logs/'));

    assert(outcome.ok === false && outcome.partialSuccess === true && outcome.auditFailed === false, 'Retorna falha parcial com auditoria confirmada');
    assert(uiMovsCount === 450, 'Estado local reconciliado para apenas os 450 confirmados');
    assert(auditDocs.length === 1 && logsState.length === 1, 'Exatamente 1 log de auditoria parcial persistido e adicionado ao estado');
    assert(auditTraces.length === 1 && auditTraces[0].op === 'create' && auditTraces[0].merge === false, 'Audit log gravado exclusivamente em modo append-only (create sem merge)');
    assert(outcome.partialAuditLog !== undefined && outcome.partialAuditLog.action === 'IMPORT_PJE_MOVEMENTS (Execução Parcial)', 'Ação do log identifica claramente execução parcial');
    const logDetails = outcome.partialAuditLog?.details || '';
    assert(
      logDetails.includes('450 confirmada(s)') &&
        logDetails.includes('550 pendente(s)') &&
        logDetails.includes('2/3') &&
        logDetails.includes('movements') &&
        logDetails.includes('paud1-0'),
      'Log parcial registra contagem confirmada/pendente, lote, coleções afetadas e amostra de IDs'
    );
    assert(toasts.length === 1 && toasts[0].type === 'error', 'Apenas toast de erro exibido (jamais successToast)');
  }

  console.log('\n2. Falha Parcial Após Múltiplos Lotes Confirmados (900/1000)');
  {
    const harness = createHarness();
    const adapter = new FirestoreAdapter(db, harness.sdkDriver);
    const manager = new PersistenceManager(adapter);
    await adapter.hydrateAll(INITIAL_SETTINGS);

    const ops = buildBatchOps(1000, 'paud2');
    harness.injectBatchCommitFailure(3, 'unavailable', 'Connection dropped on chunk 3');

    const logsState: any[] = [];
    const outcome = await executeConfirmedMutation({
      manager,
      isHydrated: true,
      executePersistence: () => manager.commitBatchAsync(ops),
      applyLocalState: () => {},
      auditLog: {
        userId: 'usr-1',
        userName: 'Dr. David',
        userRole: 'Administrador',
        action: 'BULK_UPDATE',
        entity: 'Andamento PJe',
        entityId: 'prc-batch',
        details: 'Sincronização em 3 chunks'
      },
      onAuditPersisted: (l) => logsState.push(l),
      onToast: () => {},
      failureContext: 'Erro'
    });

    assert(outcome.partialDetails?.confirmedCount === 900 && outcome.partialDetails?.failedCount === 100, 'Contabiliza 900 confirmadas e 100 pendentes');
    assert((outcome.partialAuditLog?.details || '').includes('900 confirmada(s)') && (outcome.partialAuditLog?.details || '').includes('3/3'), 'Audit log registra 900 confirmadas e falha no chunk 3/3');
    assert(logsState.length === 1, '1 único log parcial registrado para toda a operação');
  }

  console.log('\n3. Falha Parcial Onde a Gravação do Próprio audit_log Também Falha');
  {
    const harness = createHarness();
    const adapter = new FirestoreAdapter(db, harness.sdkDriver);
    const manager = new PersistenceManager(adapter);
    await adapter.hydrateAll(INITIAL_SETTINGS);

    const ops = buildBatchOps(600, 'paud3');
    harness.injectBatchCommitFailure(2, 'unavailable', 'Chunk 2 failure');
    harness.injectNextFailure('permission-denied', 'audit_logs write rejected', 'audit_logs/');

    const logsState: any[] = [];
    const toasts: Array<{ msg: string; type?: string }> = [];

    const outcome = await executeConfirmedMutation({
      manager,
      isHydrated: true,
      executePersistence: () => manager.commitBatchAsync(ops),
      applyLocalState: () => {},
      auditLog: {
        userId: 'usr-1',
        userName: 'Dr. David',
        userRole: 'Administrador',
        action: 'IMPORT_PJE_MOVEMENTS',
        entity: 'Andamento PJe',
        entityId: 'prc-batch',
        details: 'Teste falha dupla'
      },
      onAuditPersisted: (l) => logsState.push(l),
      onToast: (msg, type) => toasts.push({ msg, type }),
      successToast: 'Tudo OK!',
      failureContext: 'Erro no lote'
    });

    const auditDocs = Array.from(harness.store.keys()).filter((k) => k.startsWith('audit_logs/'));
    assert(outcome.ok === false && outcome.partialSuccess === true && outcome.auditFailed === true, 'Sinaliza partialSuccess === true e auditFailed === true');
    assert(outcome.partialAuditLog === undefined && logsState.length === 0 && auditDocs.length === 0, 'Nenhum log fantasma adicionado quando gravação em audit_logs falha');
    assert(toasts.length === 1 && toasts[0].type === 'error', 'Toast de erro transparente exibido');
    assert(
      toasts[0].msg.includes('450') && toasts[0].msg.toLowerCase().includes('auditoria'),
      'Mensagem comunica separadamente as 450 operações preservadas E a falha no log de auditoria'
    );
  }

  console.log('\n4. Falha Total no 1º Chunk (0 Confirmados -> Sem Log Parcial)');
  {
    const harness = createHarness();
    const adapter = new FirestoreAdapter(db, harness.sdkDriver);
    const manager = new PersistenceManager(adapter);
    await adapter.hydrateAll(INITIAL_SETTINGS);

    const ops = buildBatchOps(600, 'pfail0');
    harness.injectBatchCommitFailure(1, 'unavailable', 'Chunk 1 offline');

    const logsState: any[] = [];
    const outcome = await executeConfirmedMutation({
      manager,
      isHydrated: true,
      executePersistence: () => manager.commitBatchAsync(ops),
      applyLocalState: () => {},
      auditLog: {
        userId: 'usr-1',
        userName: 'Dr. David',
        userRole: 'Administrador',
        action: 'IMPORT_PJE_MOVEMENTS',
        entity: 'Andamento PJe',
        entityId: 'prc-batch',
        details: 'Falha total chunk 1'
      },
      onAuditPersisted: (l) => logsState.push(l),
      onToast: () => {},
      failureContext: 'Erro'
    });

    const auditDocs = Array.from(harness.store.keys()).filter((k) => k.startsWith('audit_logs/'));
    assert(outcome.ok === false && !outcome.partialSuccess, 'Falha no chunk 1 não é tratada como execução parcial');
    assert(auditDocs.length === 0 && logsState.length === 0, 'Nenhuma auditoria parcial gravada quando 0 operações foram confirmadas');
  }

  console.log('\n5. Prevenção de Duplicidade/Recursão e Imutabilidade de audit_logs');
  {
    const harness = createHarness();
    const adapter = new FirestoreAdapter(db, harness.sdkDriver);
    const manager = new PersistenceManager(adapter);
    await adapter.hydrateAll(INITIAL_SETTINGS);

    const sharedErr = new PartialBatchExecutionError(
      'Falha simulada no lote 2/2',
      FirestoreOperationType.WRITE,
      'movements',
      Object.assign(new Error('chunk 2 fail'), { code: 'unavailable' }),
      {
        confirmedCount: 450,
        failedCount: 50,
        totalOperations: 500,
        confirmedChunks: 1,
        failedChunkIndex: 1,
        totalChunks: 2,
        confirmedOperations: [{ type: 'create', collection: 'movements', docId: 'mov-x', data: { id: 'mov-x' } }],
        failedOperations: [{ type: 'create', collection: 'movements', docId: 'mov-y', data: { id: 'mov-y' } }],
        affectedCollections: ['movements'],
        isPartialSuccess: true
      }
    );

    // Invoca executeConfirmedMutation duas vezes com o mesmo erro/details (simulando propagação acidental)
    await executeConfirmedMutation({
      manager,
      isHydrated: true,
      executePersistence: async () => {
        throw sharedErr;
      },
      applyLocalState: () => {},
      auditLog: {
        userId: 'usr-1',
        userName: 'Dr. David',
        userRole: 'Administrador',
        action: 'TEST_DEDUP',
        entity: 'Andamento PJe',
        entityId: 'prc-1',
        details: 'Chamada 1'
      },
      failureContext: 'Erro'
    });

    await executeConfirmedMutation({
      manager,
      isHydrated: true,
      executePersistence: async () => {
        throw sharedErr;
      },
      applyLocalState: () => {},
      auditLog: {
        userId: 'usr-1',
        userName: 'Dr. David',
        userRole: 'Administrador',
        action: 'TEST_DEDUP',
        entity: 'Andamento PJe',
        entityId: 'prc-1',
        details: 'Chamada 2 duplicada'
      },
      failureContext: 'Erro'
    });

    const auditDocs = Array.from(harness.store.keys()).filter((k) => k.startsWith('audit_logs/'));
    assert(auditDocs.length === 1, 'Mesmo objeto PartialBatchFailureDetails jamais gera dois registros de auditoria parcial');
  }

  console.log('\n6. Verificação Estática de Todos os Fluxos em Lote em src/App.tsx');
  {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
    const commitBatchMatches = appSrc.match(/commitBatchAsync\(/g) || [];
    const partialStateMatches = appSrc.match(/applyPartialState:/g) || [];
    const onAuditPersistedMatches = appSrc.match(/onAuditPersisted:/g) || [];
    // 7 fluxos passam por executeConfirmedMutation (com tratamento de falha parcial).
    // Outros 3 são lotes pequenos e atômicos de honorários (contrato + no máximo 60 parcelas = no máximo 61 operações,
    // abaixo do limite de lote do Firestore), por isso não podem falhar parcialmente.
    const wrappedBatchMatches = appSrc.match(/executePersistence: \(\) => persistenceManager\.commitBatchAsync\(/g) || [];
    assert(wrappedBatchMatches.length === 7, `Os 7 fluxos em lote com falha parcial usam executeConfirmedMutation (${wrappedBatchMatches.length})`);
    assert(commitBatchMatches.length === 10, `Total esperado de 10 pontos de commitBatchAsync em src/App.tsx: 7 protegidos + 3 lotes atômicos de honorários (${commitBatchMatches.length})`);
    const honorariumRules = fs.readFileSync(path.resolve(process.cwd(), 'src/services/honorariumRules.ts'), 'utf-8');
    assert(/count > 60/.test(honorariumRules), 'Parcelas limitadas a 60: lotes de honorários permanecem atômicos (<= 61 operações)');
    assert(partialStateMatches.length === 7, `Todos os 7 fluxos em lote possuem applyPartialState (${partialStateMatches.length})`);
    assert(onAuditPersistedMatches.length >= 9, `Todos os fluxos de lote em src/App.tsx possuem onAuditPersisted (${onAuditPersistedMatches.length})`);
  }

  console.log('\n===================================================================');
  console.log(`RESULTADO FINAL (AUDITORIA PARCIAL): ${passed} aprovados | ${failed} falharam`);
  console.log('===================================================================');
  if (failed > 0) process.exit(1);
}

runSuite().catch((err) => {
  console.error('Erro inesperado na suíte de auditoria parcial:', err);
  process.exit(1);
});
