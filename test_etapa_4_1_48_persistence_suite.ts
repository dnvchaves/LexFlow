/**
 * LEXFLOW — SUÍTE DE TESTES ESTRUTURAIS DE PERSISTÊNCIA (ETAPA 4.1.48)
 *
 * Valida, por meio de driver em memória acoplado ao contrato real do SDK Firestore,
 * do FirestoreAdapter, PersistenceManager, LocalStorageAdapter e mutationController:
 *  1. Criação individual de documento (sem tocar demais docs e sanitizando `undefined`).
 *  2. Atualização individual de documento sem duplicação, preservando `createdAt`, atualizando `updatedAt` e suportando `deleteFields`.
 *  3. Exclusão individual e em lote atômico (`commitBatchAsync` / `deleteDocAsync` / `deleteManyDocsAsync`).
 *  4. Simulação de falha de rede (`unavailable` / offline) com preservação de estado e cache.
 *  5. Simulação de `permission-denied` com tradução clara em português e preservação de estado.
 *  6. Ausência absoluta de falso toast de sucesso em falhas de persistência.
 *  7. Compatibilidade estrita de `audit_logs` com regras append-only (sem sobrescrita, sem merge, bloqueio de update/delete).
 *  8. Tratamento de gravações simultâneas (mesmo documento serializado em fila; documentos distintos em paralelo).
 *  9. Reidratação integral após recarregamento simulado (nova instância com cache vazio).
 * 10. Preservação dos documentos existentes quando outro documento é alterado ou falha.
 * 11. Compatibilidade integral com `LocalStorageAdapter`.
 * 12. Verificação estática de ausência de regravações em massa via `useEffect` em `src/App.tsx`.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  FirestoreAdapter,
  FirestoreSdkDriver,
  formatPersistenceErrorMessage,
  isPartialBatchExecutionError,
  PartialBatchExecutionError
} from './src/services/persistence/FirestoreAdapter';
import { LocalStorageAdapter } from './src/services/persistence/LocalStorageAdapter';
import { PersistenceManager } from './src/services/persistence/PersistenceManager';
import {
  executeConfirmedMutation,
  appendAuditLogAsync
} from './src/services/persistence/mutationController';
import { BatchWriteOperation } from './src/services/persistence/types';
import { db } from './src/services/firebaseAuth';
import {
  INITIAL_SETTINGS,
  getLocalOnlyEntity,
  setLocalOnlyEntity,
  persistenceManager as globalPersistenceManager
} from './src/services/db';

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

function assert(condition: boolean, testName: string, details?: string) {
  if (condition) {
    console.log(`  ✓ ${testName}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${testName}${details ? ` (${details})` : ''}`);
    failed++;
  }
}

const DELETE_SENTINEL = Symbol('deleteField');

interface WriteTraceEntry {
  op: 'create' | 'set' | 'delete' | 'batch_set' | 'batch_delete';
  path: string;
  merge?: boolean;
  hadUndefined?: boolean;
}

function hasUndefinedDeep(val: any): boolean {
  if (val === undefined) return true;
  if (val === null || typeof val !== 'object' || val instanceof Date) return false;
  if (Array.isArray(val)) return val.some(hasUndefinedDeep);
  return Object.values(val).some(hasUndefinedDeep);
}

/**
 * Simulador fiel em memória do SDK Firestore, respeitando:
 * - Impossibilidade de campos `undefined` (lança erro idêntico ao SDK Firebase Web)
 * - Regras append-only de `audit_logs` (falha `permission-denied` em update/delete ou overwrite)
 * - Injeção determinística de falhas de rede (`unavailable`) e permissão (`permission-denied`)
 */
function createInMemoryFirestoreHarness() {
  const store = new Map<string, Record<string, any>>();
  const writeTrace: WriteTraceEntry[] = [];
  let nextFailure: { code: string; message: string; targetPathPrefix?: string } | null = null;
  let batchCommitFailure: { failOnCallNumber: number; code: string; message: string } | null = null;
  let batchCommitCallCount = 0;
  let artificialLatencyMs = 0;

  const delayIfNeeded = async () => {
    if (artificialLatencyMs > 0) {
      await new Promise((r) => setTimeout(r, artificialLatencyMs));
    }
  };

  const maybeThrowFailure = (targetPath: string) => {
    if (!nextFailure) return;
    if (nextFailure.targetPathPrefix && !targetPath.startsWith(nextFailure.targetPathPrefix)) {
      return;
    }
    const err = Object.assign(new Error(nextFailure.message), { code: nextFailure.code });
    nextFailure = null;
    throw err;
  };

  const applyWriteToStore = (
    docPath: string,
    data: Record<string, any>,
    options?: { merge?: boolean },
    traceOp: 'set' | 'batch_set' = 'set'
  ) => {
    if (hasUndefinedDeep(data)) {
      throw Object.assign(
        new Error(`Function setDoc() called with invalid data. Unsupported field value: undefined (found in document ${docPath})`),
        { code: 'invalid-argument' }
      );
    }

    // Regra Firestore real: audit_logs é estritamente append-only (allow create; allow update, delete: if false)
    if (docPath.startsWith('audit_logs/')) {
      if (options?.merge || store.has(docPath)) {
        throw Object.assign(
          new Error(`Missing or insufficient permissions on ${docPath} (audit_logs append-only rule)`),
          { code: 'permission-denied' }
        );
      }
    }

    const base = options?.merge && store.has(docPath) ? { ...store.get(docPath)! } : {};
    for (const [k, v] of Object.entries(data)) {
      if (v === DELETE_SENTINEL) {
        delete base[k];
      } else {
        base[k] = JSON.parse(JSON.stringify(v));
      }
    }
    store.set(docPath, base);
    writeTrace.push({
      op: options?.merge ? traceOp : traceOp === 'batch_set' ? 'batch_set' : 'create',
      path: docPath,
      merge: Boolean(options?.merge),
      hadUndefined: false
    });
  };

  const applyDeleteToStore = (docPath: string, traceOp: 'delete' | 'batch_delete' = 'delete') => {
    if (docPath.startsWith('audit_logs/')) {
      throw Object.assign(
        new Error(`Missing or insufficient permissions on ${docPath} (audit_logs delete forbidden)`),
        { code: 'permission-denied' }
      );
    }
    store.delete(docPath);
    writeTrace.push({ op: traceOp, path: docPath });
  };

  const sdkDriver: FirestoreSdkDriver = {
    doc: ((_db: any, col: string, id: string) => ({ path: `${col}/${id}`, id, col })) as any,
    collection: ((_db: any, col: string) => ({ path: col })) as any,
    deleteField: (() => DELETE_SENTINEL) as any,
    getDoc: (async (ref: any) => {
      await delayIfNeeded();
      maybeThrowFailure(ref.path);
      const val = store.get(ref.path);
      return {
        exists: () => val !== undefined,
        id: ref.id,
        data: () => (val ? JSON.parse(JSON.stringify(val)) : undefined)
      };
    }) as any,
    getDocs: (async (colRef: any) => {
      await delayIfNeeded();
      maybeThrowFailure(colRef.path);
      const prefix = `${colRef.path}/`;
      const docs: any[] = [];
      for (const [p, val] of store.entries()) {
        if (p.startsWith(prefix)) {
          const id = p.slice(prefix.length);
          docs.push({
            id,
            data: () => JSON.parse(JSON.stringify(val))
          });
        }
      }
      return { docs };
    }) as any,
    setDoc: (async (ref: any, data: any, options?: { merge?: boolean }) => {
      await delayIfNeeded();
      maybeThrowFailure(ref.path);
      applyWriteToStore(ref.path, data, options, 'set');
    }) as any,
    deleteDoc: (async (ref: any) => {
      await delayIfNeeded();
      maybeThrowFailure(ref.path);
      applyDeleteToStore(ref.path, 'delete');
    }) as any,
    writeBatch: (() => {
      const queued: Array<() => void> = [];
      const paths: string[] = [];
      return {
        set: (ref: any, data: any, options?: { merge?: boolean }) => {
          paths.push(ref.path);
          queued.push(() => applyWriteToStore(ref.path, data, options, 'batch_set'));
        },
        delete: (ref: any) => {
          paths.push(ref.path);
          queued.push(() => applyDeleteToStore(ref.path, 'batch_delete'));
        },
        commit: async () => {
          await delayIfNeeded();
          batchCommitCallCount += 1;
          if (batchCommitFailure && batchCommitCallCount === batchCommitFailure.failOnCallNumber) {
            const err = Object.assign(new Error(batchCommitFailure.message), { code: batchCommitFailure.code });
            batchCommitFailure = null;
            throw err;
          }
          for (const p of paths) {
            maybeThrowFailure(p);
          }
          // Valida primeiro para garantir atomicidade do lote
          for (const fn of queued) {
            fn();
          }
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
    },
    setLatency(ms: number) {
      artificialLatencyMs = ms;
    }
  };
}

async function runSuite() {
  console.log('===================================================================');
  console.log('LEXFLOW — SUÍTE DE TESTES: ETAPA 4.1.48 (PERSISTÊNCIA CONFIRMADA)');
  console.log('===================================================================\n');

  // -----------------------------------------------------------------
  // 1. Criação individual de documento + sanitização de `undefined`
  // -----------------------------------------------------------------
  console.log('1. Criação Individual de Documento & Sanitização de Campos');
  {
    const harness = createInMemoryFirestoreHarness();
    const adapter = new FirestoreAdapter(db, harness.sdkDriver);
    const manager = new PersistenceManager(adapter);

    // Pré-popula outro documento para garantir que não será tocado
    harness.store.set('clients/cli-existing', {
      id: 'cli-existing',
      name: 'Cliente Pré-Existente',
      createdAt: '2026-01-01T00:00:00.000Z'
    });

    const newClient = {
      id: 'cli-001',
      type: 'PF' as const,
      name: 'Mariana Souza',
      tradeName: undefined,
      rg: undefined,
      email: 'mariana@exemplo.com',
      phone: '(11) 98888-7777',
      address: {
        cep: '01310-000',
        street: 'Av. Paulista',
        complement: undefined
      }
    };

    await manager.createDocAsync('clients', 'cli-001', newClient);

    assert(harness.store.has('clients/cli-001'), 'Documento clients/cli-001 foi efetivamente gravado no store');
    assert(harness.writeTrace.length === 1 && harness.writeTrace[0].path === 'clients/cli-001', 'Apenas 1 escrita pontual executada (nenhuma coleção reescrita)');
    const stored = harness.store.get('clients/cli-001')!;
    assert(!('tradeName' in stored) && !('rg' in stored) && !('complement' in stored.address), 'Campos undefined removidos recursivamente antes do envio ao Firestore');
    assert(typeof stored.createdAt === 'string' && stored.createdAt.length > 0, 'Timestamp createdAt atribuído na criação');
    assert(harness.store.get('clients/cli-existing')?.name === 'Cliente Pré-Existente', 'Documento existente não foi afetado');
  }

  // -----------------------------------------------------------------
  // 2. Atualização individual sem duplicação e remoção de campo opcional
  // -----------------------------------------------------------------
  console.log('\n2. Atualização Individual Sem Duplicação & deleteFields');
  {
    const harness = createInMemoryFirestoreHarness();
    const adapter = new FirestoreAdapter(db, harness.sdkDriver);
    const manager = new PersistenceManager(adapter);

    await manager.createDocAsync('tasks', 'tsk-10', {
      id: 'tsk-10',
      title: 'Protocolar Réplica',
      processId: 'prc-1',
      dueTime: '14:00',
      status: 'A fazer'
    });
    const createdSnapshot = harness.store.get('tasks/tsk-10')!;
    const originalCreatedAt = createdSnapshot.createdAt;

    harness.writeTrace.length = 0;

    await manager.updateDocAsync(
      'tasks',
      'tsk-10',
      { status: 'Concluída', title: 'Protocolar Réplica (Revisada)' },
      { deleteFields: ['dueTime'] }
    );

    assert(harness.writeTrace.length === 1 && harness.writeTrace[0].path === 'tasks/tsk-10', 'Apenas o documento alterado foi gravado');
    const updated = harness.store.get('tasks/tsk-10')!;
    assert(updated.id === 'tsk-10' && updated.status === 'Concluída', 'Status atualizado no mesmo ID sem duplicação');
    assert(updated.createdAt === originalCreatedAt, 'createdAt original preservado');
    assert(typeof updated.updatedAt === 'string', 'updatedAt preenchido na atualização');
    assert(!('dueTime' in updated), 'Campo opcional limpo foi removido do documento via deleteField');
    assert(updated.processId === 'prc-1', 'Demais propriedades preservadas via merge');
  }

  // -----------------------------------------------------------------
  // 3. Exclusão individual e em lote atômico
  // -----------------------------------------------------------------
  console.log('\n3. Exclusão Individual & Lote Atômico (commitBatchAsync)');
  {
    const harness = createInMemoryFirestoreHarness();
    const adapter = new FirestoreAdapter(db, harness.sdkDriver);
    const manager = new PersistenceManager(adapter);

    await manager.createDocAsync('processes', 'prc-50', { id: 'prc-50', number: '00050-00', clientId: 'cli-1' });
    await manager.createDocAsync('movements', 'mov-50', { id: 'mov-50', processId: 'prc-50', title: 'Inicial' });
    await manager.createDocAsync('portal_links', 'lnk-50', { id: 'lnk-50', processId: 'prc-50', token: 'tok_50', active: true });
    await manager.createDocAsync('processes', 'prc-keep', { id: 'prc-keep', number: '00099-00', clientId: 'cli-1' });

    await manager.commitBatchAsync([
      { type: 'delete', collection: 'movements', docId: 'mov-50' },
      { type: 'delete', collection: 'portal_links', docId: 'lnk-50' },
      { type: 'delete', collection: 'processes', docId: 'prc-50' }
    ]);

    assert(!harness.store.has('processes/prc-50'), 'Processo excluído no Firestore');
    assert(!harness.store.has('movements/mov-50'), 'Andamento vinculado excluído atomicamente');
    assert(!harness.store.has('portal_links/lnk-50'), 'Link do portal vinculado excluído atomicamente');
    assert(harness.store.has('processes/prc-keep'), 'Processo não relacionado preservado intacto');

    // Exclusão individual direta
    await manager.deleteDocAsync('processes', 'prc-keep');
    assert(!harness.store.has('processes/prc-keep'), 'deleteDocAsync removeu documento individual');
  }

  // -----------------------------------------------------------------
  // 4, 5 e 6. Falha de rede, PERMISSION_DENIED e ausência de falso toast de sucesso
  // -----------------------------------------------------------------
  console.log('\n4/5/6. Falha de Rede, PERMISSION_DENIED & Ausência de Falso Toast de Sucesso');
  {
    const harness = createInMemoryFirestoreHarness();
    const adapter = new FirestoreAdapter(db, harness.sdkDriver);
    const manager = new PersistenceManager(adapter);

    let uiClients: any[] = [{ id: 'cli-base', name: 'Cliente Base' }];
    const toastHistory: Array<{ msg: string; type?: string }> = [];

    // Simula falha de rede (unavailable / offline)
    harness.injectNextFailure('unavailable', 'Failed to get document because the client is offline');
    const netOutcome = await executeConfirmedMutation({
      manager,
      isHydrated: true,
      executePersistence: () =>
        manager.createDocAsync('clients', 'cli-net-fail', { id: 'cli-net-fail', name: 'Não Deve Salvar' }),
      applyLocalState: () => {
        uiClients = [{ id: 'cli-net-fail', name: 'Não Deve Salvar' }, ...uiClients];
      },
      auditLog: {
        userId: 'usr-1',
        userName: 'Dr. David',
        userRole: 'Administrador',
        action: 'CREATE_CLIENT',
        entity: 'Cliente',
        entityId: 'cli-net-fail',
        details: 'Teste rede'
      },
      onToast: (msg, type) => toastHistory.push({ msg, type }),
      successToast: 'Cliente cadastrado com sucesso!',
      failureContext: 'Erro ao cadastrar cliente.'
    });

    assert(netOutcome.ok === false, 'Mutação retorna ok === false diante de falha de rede');
    assert(!harness.store.has('clients/cli-net-fail'), 'Documento não gravado no store remoto');
    assert(uiClients.length === 1 && uiClients[0].id === 'cli-base', 'Estado React preservado sem item fantasma');
    assert(adapter.get<any[]>('clients', []).length === 0, 'Cache do adaptador não foi poluído');
    assert(toastHistory.filter((t) => t.type === 'success' || t.type === 'info').length === 0, 'Nenhum toast de sucesso ou info foi exibido em falha de rede');
    assert(toastHistory.length === 1 && toastHistory[0].type === 'error', 'Toast transparente de erro exibido');
    assert(toastHistory[0].msg.toLowerCase().includes('conex'), 'Mensagem traduzida claramente para falha de conexão');

    // Simula PERMISSION_DENIED
    toastHistory.length = 0;
    harness.injectNextFailure('permission-denied', 'Missing or insufficient permissions');
    const permOutcome = await executeConfirmedMutation({
      manager,
      isHydrated: true,
      executePersistence: () =>
        manager.updateDocAsync('clients', 'cli-base', { name: 'Alteração Proibida' }),
      applyLocalState: () => {
        uiClients = [{ id: 'cli-base', name: 'Alteração Proibida' }];
      },
      onToast: (msg, type) => toastHistory.push({ msg, type }),
      successToast: 'Cliente atualizado com sucesso!',
      failureContext: 'Erro ao atualizar cliente.'
    });

    assert(permOutcome.ok === false, 'Mutação retorna ok === false diante de permission-denied');
    assert(uiClients[0].name === 'Cliente Base', 'Estado React não foi adulterado após permission-denied');
    assert(toastHistory.filter((t) => t.type === 'success').length === 0, 'Nenhum toast de sucesso exibido após permission-denied');
    assert(toastHistory.length === 1 && toastHistory[0].type === 'error', 'Toast de erro exibido após permission-denied');
    assert(toastHistory[0].msg.includes('owner: true'), 'Mensagem orienta sobre verificação de permissão/claim owner: true');

    // Simula tentativa antes da hidratação inicial (sync guard fail-closed)
    toastHistory.length = 0;
    const unhydratedOutcome = await executeConfirmedMutation({
      manager,
      isHydrated: false,
      executePersistence: () => manager.createDocAsync('tasks', 'tsk-early', { id: 'tsk-early' }),
      applyLocalState: () => {},
      onToast: (msg, type) => toastHistory.push({ msg, type }),
      successToast: 'Tarefa criada!',
      failureContext: 'Erro'
    });
    assert(unhydratedOutcome.ok === false && !harness.store.has('tasks/tsk-early'), 'Gravação bloqueada antes de hidratação concluir');
    assert(toastHistory.every((t) => t.type === 'error'), 'Apenas erro emitido antes da hidratação');
  }

  // -----------------------------------------------------------------
  // 7. Compatibilidade estrita de `audit_logs` com regras append-only
  // -----------------------------------------------------------------
  console.log('\n7. Compatibilidade de audit_logs com Regras Append-Only');
  {
    const harness = createInMemoryFirestoreHarness();
    const adapter = new FirestoreAdapter(db, harness.sdkDriver);
    const manager = new PersistenceManager(adapter);

    // Grava log 1 via appendAuditLogAsync
    const log1 = await appendAuditLogAsync(manager, true, {
      userId: 'usr-1',
      userName: 'Dr. David',
      userRole: 'Administrador',
      action: 'CREATE_CLIENT',
      entity: 'Cliente',
      entityId: 'cli-1',
      details: 'Log 1'
    });
    assert(harness.store.has(`audit_logs/${log1.id}`), 'Primeiro log de auditoria gravado individualmente');
    assert(harness.writeTrace[0].merge === false, 'Log gravado sem { merge: true }');

    // Grava log 2 e confirma que log 1 não foi reescrito
    harness.writeTrace.length = 0;
    const log2 = await appendAuditLogAsync(manager, true, {
      userId: 'usr-1',
      userName: 'Dr. David',
      userRole: 'Administrador',
      action: 'UPDATE_CLIENT',
      entity: 'Cliente',
      entityId: 'cli-1',
      details: 'Log 2'
    });
    assert(harness.writeTrace.length === 1 && harness.writeTrace[0].path === `audit_logs/${log2.id}`, 'Segundo log gravado sem reescrever o primeiro');

    // Tentativa de update ou delete em audit_logs deve falhar no cliente
    let updateBlocked = false;
    try {
      await manager.updateDocAsync('audit_logs', log1.id, { details: 'Adulterado' });
    } catch (err: any) {
      updateBlocked = formatPersistenceErrorMessage(err).includes('imutáveis');
    }
    assert(updateBlocked, 'updateDocAsync em audit_logs bloqueado por política append-only');

    let deleteBlocked = false;
    try {
      await manager.deleteDocAsync('audit_logs', log1.id);
    } catch (err: any) {
      deleteBlocked = formatPersistenceErrorMessage(err).includes('imutabilidade') || err.message.includes('imutabilidade');
    }
    assert(deleteBlocked, 'deleteDocAsync em audit_logs bloqueado por política append-only');

    // Falha apenas no audit_log após sucesso do registro principal: informa erro de auditoria sem corromper lista de logs
    const logsState: any[] = [log2, log1];
    const auditFailToasts: Array<{ msg: string; type?: string }> = [];
    harness.injectNextFailure('permission-denied', 'audit deny', 'audit_logs/');
    const outcome = await executeConfirmedMutation({
      manager,
      isHydrated: true,
      executePersistence: () => manager.createDocAsync('tasks', 'tsk-audit-test', { id: 'tsk-audit-test', title: 'Teste' }),
      applyLocalState: () => {},
      auditLog: {
        userId: 'usr-1',
        userName: 'Dr. David',
        userRole: 'Administrador',
        action: 'CREATE_TASK',
        entity: 'Tarefa',
        entityId: 'tsk-audit-test',
        details: 'Teste falha auditoria'
      },
      onAuditPersisted: (persisted) => logsState.unshift(persisted),
      onToast: (msg, type) => auditFailToasts.push({ msg, type }),
      successToast: 'Tarefa criada com sucesso!',
      failureContext: 'Erro ao criar tarefa'
    });
    assert(outcome.ok === true && outcome.auditFailed === true, 'Operação principal mantida quando apenas audit_log falha, sinalizando auditFailed');
    assert(logsState.length === 2, 'Log não confirmado não foi adicionado ao estado local');
    assert(auditFailToasts.length === 1 && auditFailToasts[0].type === 'error', 'Usuário notificado com toast de erro caso o log de auditoria falhe');
  }

  // -----------------------------------------------------------------
  // 8. Gravações simultâneas (concorrência no mesmo doc vs docs distintos)
  // -----------------------------------------------------------------
  console.log('\n8. Concorrência e Serialização por Documento');
  {
    const harness = createInMemoryFirestoreHarness();
    harness.setLatency(15);
    const adapter = new FirestoreAdapter(db, harness.sdkDriver);
    const manager = new PersistenceManager(adapter);

    // Dispara 2 atualizações simultâneas no MESMO documento e 1 criação paralela em OUTRO documento
    await manager.createDocAsync('cases', 'cas-race', { id: 'cas-race', title: 'Inicial', seq: 0 });
    await Promise.all([
      manager.updateDocAsync('cases', 'cas-race', { title: 'Versão 1', seq: 1 }),
      manager.updateDocAsync('cases', 'cas-race', { title: 'Versão 2 Final', seq: 2 }),
      manager.createDocAsync('cases', 'cas-parallel', { id: 'cas-parallel', title: 'Paralelo', seq: 10 })
    ]);

    const raceFinal = harness.store.get('cases/cas-race')!;
    const parallelFinal = harness.store.get('cases/cas-parallel')!;
    assert(raceFinal.seq === 2 && raceFinal.title === 'Versão 2 Final', 'Escritas simultâneas no mesmo documento serializadas na ordem correta');
    assert(parallelFinal.title === 'Paralelo', 'Escrita paralela em documento distinto confirmada sem interferência');
  }

  // -----------------------------------------------------------------
  // 9 e 10. Reidratação após recarregamento simulado e preservação de dados existentes
  // -----------------------------------------------------------------
  console.log('\n9/10. Reidratação Após Recarregamento Simulado & Preservação de Existentes');
  {
    const harness = createInMemoryFirestoreHarness();
    const adapterSession1 = new FirestoreAdapter(db, harness.sdkDriver);
    const manager1 = new PersistenceManager(adapterSession1);

    // Documento pré-existente antes da sessão
    harness.store.set('office_settings/default', { id: 'default', officeName: 'Escritório Demonstrativo' });
    harness.store.set('clients/cli-old', { id: 'cli-old', name: 'Cliente Antigo Intacto' });

    await manager1.createDocAsync('clients', 'cli-new', { id: 'cli-new', name: 'Cliente Novo Sessão 1' });
    await manager1.createDocAsync('processes', 'prc-new', { id: 'prc-new', clientId: 'cli-new', number: '001-2026' });
    await manager1.createDocAsync('portal_links', 'lnk-new', { id: 'lnk-new', processId: 'prc-new', clientId: 'cli-new', token: 'tok_reload_1', active: true });
    await manager1.updateDocAsync('clients', 'cli-new', { phone: '(31) 99999-0000' });

    // Simula reload total da página: nova instância do FirestoreAdapter sem nenhum cache
    const adapterSession2 = new FirestoreAdapter(db, harness.sdkDriver);
    const rehydrated = await adapterSession2.hydrateAll(INITIAL_SETTINGS);

    assert(rehydrated.settings.officeName === 'Escritório Demonstrativo', 'Configuração reidratada sem sobrescrever por padrão');
    assert(rehydrated.clients.some((c: any) => c.id === 'cli-old' && c.name === 'Cliente Antigo Intacto'), 'Documento pré-existente preservado após reload');
    assert(rehydrated.clients.some((c: any) => c.id === 'cli-new' && c.phone === '(31) 99999-0000'), 'Documento criado e atualizado na sessão 1 reidratado na sessão 2');
    assert(rehydrated.processes.some((p: any) => p.id === 'prc-new' && p.number === '001-2026'), 'Processo reidratado após reload');
    assert(rehydrated.portalLinks.some((l: any) => l.id === 'lnk-new' && l.token === 'tok_reload_1'), 'Link do portal reidratado após reload');
  }

  // -----------------------------------------------------------------
  // 11. Compatibilidade integral com LocalStorageAdapter
  // -----------------------------------------------------------------
  console.log('\n11. Compatibilidade Integral com LocalStorageAdapter');
  {
    globalThis.localStorage.clear();
    const localAdapter = new LocalStorageAdapter();
    const localManager = new PersistenceManager(localAdapter);

    await localManager.createDocAsync('calendar_events', 'evt-local-1', { id: 'evt-local-1', title: 'Audiência Local' });
    const loadedEvents = await localAdapter.getCollectionAsync<any>('events');
    assert(loadedEvents.length === 1 && loadedEvents[0].title === 'Audiência Local', 'LocalStorageAdapter normaliza alias calendar_events <-> events');

    await localManager.updateDocAsync('events', 'evt-local-1', { location: 'Sala 4', title: 'Audiência Editada' }, { deleteFields: ['location'] });
    const afterUpdate = await localAdapter.getDocAsync<any>('calendar_events', 'evt-local-1');
    assert(afterUpdate?.title === 'Audiência Editada' && !('location' in afterUpdate), 'LocalStorageAdapter suporta updateDocAsync + deleteFields');

    await localManager.commitBatchAsync([
      { type: 'create', collection: 'financial_transactions', docId: 'trn-1', data: { id: 'trn-1', value: 500 } },
      { type: 'create', collection: 'audit_logs', docId: 'log-local-1', data: { id: 'log-local-1', details: 'Log Local' } }
    ]);
    assert(localAdapter.get<any[]>('transactions', []).length === 1, 'Batch local gravou financial_transactions sob alias transactions');
    assert(localAdapter.get<any[]>('logs', []).length === 1, 'Batch local gravou audit_logs sob alias logs');

    let localAuditBlocked = false;
    try {
      await localManager.updateDocAsync('audit_logs', 'log-local-1', { details: 'Tentativa' });
    } catch {
      localAuditBlocked = true;
    }
    assert(localAuditBlocked, 'LocalStorageAdapter preserva paridade de imutabilidade em audit_logs');

    await localManager.deleteDocAsync('events', 'evt-local-1');
    assert((await localAdapter.getCollectionAsync('events')).length === 0, 'LocalStorageAdapter deleteDocAsync remove registro');
  }

  // -----------------------------------------------------------------
  // 12. Verificação estática contra regravações em massa no App.tsx
  // -----------------------------------------------------------------
  console.log('\n12. Verificação Estática de Eliminação de Regravações em Massa em App.tsx');
  {
    const appPath = path.resolve(process.cwd(), 'src/App.tsx');
    const appSource = fs.readFileSync(appPath, 'utf-8');
    const bulkEffectRegex = /useEffect\s*\([^)]*setStoredEntity\s*\(/gs;
    const bulkMatches = appSource.match(bulkEffectRegex) || [];
    assert(bulkMatches.length === 0, 'Nenhum useEffect chamando setStoredEntity encontrado em src/App.tsx');
    assert(!appSource.includes("setStoredEntity('logs',"), 'src/App.tsx não reescreve a coleção logs inteira');
    assert(!appSource.includes("setStoredEntity('clients',"), 'src/App.tsx não reescreve a coleção clients inteira');
    assert(!appSource.includes("setStoredEntity('processes',"), 'src/App.tsx não reescreve a coleção processes inteira');
    assert(appSource.includes('executeConfirmedMutation') && appSource.includes('appendAuditLogAsync'), 'src/App.tsx utiliza executeConfirmedMutation e appendAuditLogAsync');
  }

  // -----------------------------------------------------------------
  // 13. Falhas Parciais Entre Lotes Superiores a 450 Operações
  // -----------------------------------------------------------------
  console.log('\n13. Falhas Parciais Entre Lotes (> 450 Operações)');
  {
    const buildOps = (count: number, prefix: string): BatchWriteOperation[] =>
      Array.from({ length: count }, (_, i) => ({
        type: 'create' as const,
        collection: 'movements',
        docId: `${prefix}-${i}`,
        data: { id: `${prefix}-${i}`, processId: 'prc-batch', title: `Andamento ${i}`, date: '2026-04-01' }
      }));

    // 13a. Falha logo no 1º chunk (chunk 0): 0 confirmados, erro padrão (não é PartialBatchExecutionError)
    {
      const harness = createInMemoryFirestoreHarness();
      const adapter = new FirestoreAdapter(db, harness.sdkDriver);
      const manager = new PersistenceManager(adapter);
      const ops = buildOps(1000, 'mfail1');
      harness.injectBatchCommitFailure(1, 'unavailable', 'Client is offline on chunk 1');

      let caught: any = null;
      try {
        await manager.commitBatchAsync(ops);
      } catch (err) {
        caught = err;
      }
      assert(caught !== null && !isPartialBatchExecutionError(caught), 'Falha no 1º chunk lança erro comum sem PartialBatchExecutionError');
      assert(harness.store.size === 0, 'Nenhum documento persistido quando 1º chunk falha');
      assert(adapter.get<any[]>('movements', []).length === 0, 'Cache não modificado quando 1º chunk falha');
    }

    // 13b. Falha no 2º chunk (após 450 ops confirmadas de 1000 em 3 chunks)
    {
      const harness = createInMemoryFirestoreHarness();
      const adapter = new FirestoreAdapter(db, harness.sdkDriver);
      const manager = new PersistenceManager(adapter);
      await adapter.hydrateAll(INITIAL_SETTINGS);
      const ops = buildOps(1000, 'mpart2');
      harness.injectBatchCommitFailure(2, 'unavailable', 'Connection dropped during chunk 2');

      let uiMovs: any[] = [];
      let fullApplyCalled = false;
      let partialApplyDetails: any = null;
      const toasts: Array<{ msg: string; type?: string }> = [];

      const outcome = await executeConfirmedMutation({
        manager,
        isHydrated: true,
        executePersistence: () => manager.commitBatchAsync(ops),
        applyLocalState: () => {
          fullApplyCalled = true;
          uiMovs = ops.map(o => o.data);
        },
        applyPartialState: (details) => {
          partialApplyDetails = details;
          const ids = new Set(details.confirmedOperations.map(o => o.docId));
          uiMovs = ops.filter(o => ids.has(o.docId)).map(o => o.data);
        },
        onToast: (msg, type) => toasts.push({ msg, type }),
        successToast: 'Tudo gravado!',
        failureContext: 'Erro ao sincronizar lote'
      });

      const persistedMovsCount = Array.from(harness.store.keys()).filter(k => k.startsWith('movements/')).length;
      assert(outcome.ok === false && outcome.partialSuccess === true, 'Falha no 2º chunk retorna ok: false e partialSuccess: true');
      assert(!fullApplyCalled, 'applyLocalState integral NÃO é invocado em falha parcial');
      assert(partialApplyDetails !== null && partialApplyDetails.confirmedCount === 450 && partialApplyDetails.failedCount === 550, 'applyPartialState recebeu exatamente 450 confirmados e 550 pendentes');
      assert(partialApplyDetails.confirmedChunks === 1 && partialApplyDetails.totalChunks === 3 && partialApplyDetails.failedChunkIndex === 1, 'Metadados de chunks (1/3 confirmado, falha no índice 1) corretos');
      assert(persistedMovsCount === 450 && uiMovs.length === 450, 'Store remoto e estado UI contêm exatamente os 450 registros confirmados do 1º chunk');
      assert(!harness.store.has('movements/mpart2-450'), 'Chunks 2 e 3 não foram persistidos');
      assert(adapter.get<any[]>('movements', []).length === 450, 'Cache do FirestoreAdapter reconciliado para os 450 registros confirmados');
      assert(toasts.length === 1 && toasts[0].type === 'error', 'Toast transparente de erro emitido (sem toast de sucesso)');
      assert(toasts[0].msg.includes('450') && toasts[0].msg.includes('550') && toasts[0].msg.includes('reversão automática'), 'Mensagem de falha parcial detalha quantidades e ausência de reversão automática');
    }

    // 13c. Falha no 3º chunk (após 900 ops confirmadas de 1000)
    {
      const harness = createInMemoryFirestoreHarness();
      const adapter = new FirestoreAdapter(db, harness.sdkDriver);
      const manager = new PersistenceManager(adapter);
      const ops = buildOps(1000, 'mpart3');
      harness.injectBatchCommitFailure(3, 'permission-denied', 'Timeout or rule rejection at chunk 3');

      let errCaught: any = null;
      try {
        await manager.commitBatchAsync(ops);
      } catch (err) {
        errCaught = err;
      }
      assert(errCaught instanceof PartialBatchExecutionError, 'Falha no 3º chunk lança PartialBatchExecutionError');
      assert(errCaught.details.confirmedCount === 900 && errCaught.details.failedCount === 100, '900 operações confirmadas e 100 falharam');
      assert(harness.store.size === 900, 'Exatamente 900 documentos gravados antes da falha no 3º chunk');
    }

    // 13d. Sucesso completo acima de 450 operações (1000 ops = 3 chunks)
    {
      const harness = createInMemoryFirestoreHarness();
      const adapter = new FirestoreAdapter(db, harness.sdkDriver);
      const manager = new PersistenceManager(adapter);
      await adapter.hydrateAll(INITIAL_SETTINGS);
      const ops = buildOps(1000, 'mok');
      await manager.commitBatchAsync(ops);
      const persistedMovsCount = Array.from(harness.store.keys()).filter(k => k.startsWith('movements/')).length;
      assert(persistedMovsCount === 1000, 'Sucesso integral em 3 chunks grava todas as 1000 operações');
      assert(adapter.get<any[]>('movements', []).length === 1000, 'Cache contém todos os 1000 itens');
    }

    // 13e. deleteManyDocsAsync com falha parcial no 2º chunk (500 exclusões)
    {
      const harness = createInMemoryFirestoreHarness();
      const adapter = new FirestoreAdapter(db, harness.sdkDriver);
      const manager = new PersistenceManager(adapter);
      const docIds = Array.from({ length: 500 }, (_, i) => `del-${i}`);
      const initialList = docIds.map(id => ({ id, title: id }));
      for (const item of initialList) {
        harness.store.set(`tasks/${item.id}`, item);
      }
      await adapter.hydrateAll(INITIAL_SETTINGS);
      assert(adapter.get<any[]>('tasks', []).length === 500, 'Pré-condição: 500 tarefas hidratadas');

      harness.injectBatchCommitFailure(2, 'unavailable', 'Network lost on delete chunk 2');
      let deleteErr: any = null;
      try {
        await adapter.deleteManyDocsAsync('tasks', docIds);
      } catch (err) {
        deleteErr = err;
      }
      const remainingTasksInStore = Array.from(harness.store.keys()).filter(k => k.startsWith('tasks/')).length;
      assert(isPartialBatchExecutionError(deleteErr), 'deleteManyDocsAsync lança PartialBatchExecutionError na falha do 2º chunk');
      assert(deleteErr.details.confirmedCount === 450 && deleteErr.details.failedCount === 50, '450 exclusões confirmadas e 50 pendentes');
      assert(remainingTasksInStore === 50, '50 documentos restantes preservados no store remoto');
      assert(adapter.get<any[]>('tasks', []).length === 50, 'Cache em memória reconciliado para os 50 documentos restantes');
    }
  }

  // -----------------------------------------------------------------
  // 14. Verificações Estáticas Gerais (Etapas 4.1.48.2 / 4.1.50.8) e Remoção do Módulo DataJud
  // -----------------------------------------------------------------
  console.log('\n14. Verificações Estáticas Gerais & Remoção do Módulo DataJud');
  {
    const readSrc = (relPath: string) => fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf-8');
    const caseFolderSrc = readSrc('src/components/CaseFolderView.tsx');
    const appSrc = readSrc('src/App.tsx');

    assert(!fs.existsSync(path.resolve(process.cwd(), 'src/services/pjeService.ts')), 'src/services/pjeService.ts removido conforme Etapa 4.1.50.8');
    assert(!fs.existsSync(path.resolve(process.cwd(), 'src/services/datajudService.ts')), 'src/services/datajudService.ts removido (andamentos 100% manuais)');
    assert(!fs.existsSync(path.resolve(process.cwd(), 'src/components/PJeIntegration.tsx')), 'src/components/PJeIntegration.tsx removido (andamentos 100% manuais)');
    assert(!fs.existsSync(path.resolve(process.cwd(), 'src/services/connectors')), 'src/services/connectors removido (sem integração automática com tribunais)');
    assert(!caseFolderSrc.includes('setStoredEntity('), 'CaseFolderView.tsx não possui chamadas setStoredEntity');
    assert(!appSrc.includes('setStoredEntity('), 'App.tsx não possui chamadas setStoredEntity');
    assert(!appSrc.includes('localStorage.clear()'), 'App.tsx não executa localStorage.clear() destrutivo no modo Firestore');
    assert(!appSrc.includes('setTimeout(() => {\n        window.location.reload()'), 'App.tsx não agenda reload assíncrono via setTimeout em import/restore');
    assert((caseFolderSrc.match(/if \(isSubmittingModal/g) || []).length >= 6, 'CaseFolderView.tsx bloqueia reenvio em handleSubmitCaseForm e nos 5 submodais rápidos');
    assert((appSrc.match(/applyPartialState:/g) || []).length >= 7, 'Todos os 7 fluxos de commitBatchAsync em App.tsx tratam applyPartialState');
  }

  console.log('\n===================================================================');
  console.log(`RESULTADO FINAL (ETAPA 4.1.48): ${passed} aprovados | ${failed} falharam`);
  console.log('===================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch((err) => {
  console.error('Erro inesperado na execução da suíte:', err);
  process.exit(1);
});
