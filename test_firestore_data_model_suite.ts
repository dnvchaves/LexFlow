/**
 * LEXFLOW — SUÍTE DE TESTES DO MODELO DE DADOS FIRESTORE (ETAPA 4.1.31-A)
 * 
 * Valida o alinhamento estrito do FirestoreAdapter com o blueprint e firestore.rules:
 * 1. Mapeamento e resolução de caminhos individuais para todas as 16 entidades declaradas.
 * 2. Bloqueio absoluto de coleções não autorizadas (rejeição de app_data e injeções).
 * 3. Proteções em profundidade: bloqueio de pje_credentials no client e imutabilidade de audit_logs.
 * 4. Operações individuais por ID (getDocAsync, setDocAsync, deleteDocAsync) no FirestoreAdapter e LocalStorageAdapter.
 * 5. Preservação estrita do modo padrão 'local' e de relacionamentos de negócio.
 */

import { FirestoreAdapter, formatFirestoreError, FirestoreOperationType } from './src/services/persistence/FirestoreAdapter';
import { LocalStorageAdapter } from './src/services/persistence/LocalStorageAdapter';
import { PersistenceManager } from './src/services/persistence/PersistenceManager';
import { STORAGE_KEY_TO_COLLECTION } from './src/services/persistence/types';
import { db } from './src/services/firebaseAuth';

class MockLocalStorage {
  private store: Record<string, string> = {};
  getItem(key: string): string | null { return this.store[key] ?? null; }
  setItem(key: string, value: string): void { this.store[key] = String(value); }
  removeItem(key: string): void { delete this.store[key]; }
  clear(): void { this.store = {}; }
  key(index: number): string | null { return Object.keys(this.store)[index] ?? null; }
  get length(): number { return Object.keys(this.store).length; }
}

if (typeof globalThis.localStorage === 'undefined') {
  (globalThis as any).localStorage = new MockLocalStorage();
}

let testsPassed = 0;
let testsFailed = 0;

function assert(condition: boolean, testName: string, details?: string) {
  if (condition) {
    console.log(`  ✓ ${testName}`);
    testsPassed++;
  } else {
    console.error(`  ✗ FAIL: ${testName} ${details ? `(${details})` : ''}`);
    testsFailed++;
  }
}

async function runDataModelSuite() {
  console.log('===============================================================');
  console.log('LEXFLOW — SUÍTE: ALINHAMENTO DO MODELO DE DADOS FIRESTORE');
  console.log('Foco: 16 Coleções Individuais, Resolução Canônica e Regras');
  console.log('===============================================================\n');

  const adapter = new FirestoreAdapter(db);

  // -------------------------------------------------------------
  // 1. Resolução Canônica das 16 Coleções e Entidades
  // -------------------------------------------------------------
  console.log('1. Resolução de Caminhos para as 16 Coleções Oficiais');
  {
    // 1. users
    const refUsers = adapter.resolveDocRef('users/usr-1');
    assert(refUsers.path === 'users/usr-1', 'users/usr-1 -> /users/usr-1');

    // 2. clients
    const refClients = adapter.resolveDocRef('clients/cli-1');
    assert(refClients.path === 'clients/cli-1', 'clients/cli-1 -> /clients/cli-1');

    // 3. cases
    const refCases = adapter.resolveDocRef('cases/case-1');
    assert(refCases.path === 'cases/case-1', 'cases/case-1 -> /cases/case-1');

    // 4. processes
    const refProcesses = adapter.resolveDocRef('processes/prc-1');
    assert(refProcesses.path === 'processes/prc-1', 'processes/prc-1 -> /processes/prc-1');

    // 5. movements
    const refMovements = adapter.resolveDocRef('movements/mov-1');
    assert(refMovements.path === 'movements/mov-1', 'movements/mov-1 -> /movements/mov-1');

    // 6. portal_links
    const refLinks = adapter.resolveDocRef('portal_links/lnk-1');
    assert(refLinks.path === 'portal_links/lnk-1', 'portal_links/lnk-1 -> /portal_links/lnk-1');

    // 7. tasks
    const refTasks = adapter.resolveDocRef('tasks/tsk-1');
    assert(refTasks.path === 'tasks/tsk-1', 'tasks/tsk-1 -> /tasks/tsk-1');

    // 8. calendar_events (alias 'events')
    const refEventsAlias = adapter.resolveDocRef('events/evt-1');
    assert(refEventsAlias.path === 'calendar_events/evt-1', 'events/evt-1 mapeia para /calendar_events/evt-1');
    const refEventsCanonical = adapter.resolveDocRef('calendar_events/evt-1');
    assert(refEventsCanonical.path === 'calendar_events/evt-1', 'calendar_events/evt-1 canônico preservado');

    // 9. financial_transactions (alias 'transactions')
    const refTransAlias = adapter.resolveDocRef('transactions/trn-1');
    assert(refTransAlias.path === 'financial_transactions/trn-1', 'transactions/trn-1 mapeia para /financial_transactions/trn-1');
    const refTransCanonical = adapter.resolveDocRef('financial_transactions/trn-1');
    assert(refTransCanonical.path === 'financial_transactions/trn-1', 'financial_transactions/trn-1 canônico preservado');


    // 11. audit_logs (alias 'logs')
    const refLogsAlias = adapter.resolveDocRef('logs/log-1');
    assert(refLogsAlias.path === 'audit_logs/log-1', 'logs/log-1 mapeia para /audit_logs/log-1');
    const refLogsCanonical = adapter.resolveDocRef('audit_logs/log-1');
    assert(refLogsCanonical.path === 'audit_logs/log-1', 'audit_logs/log-1 canônico preservado');

    // 12. notifications
    const refNotifs = adapter.resolveDocRef('notifications/not-1');
    assert(refNotifs.path === 'notifications/not-1', 'notifications/not-1 -> /notifications/not-1');

    // 13. office_settings (alias 'settings')
    const refSettings = adapter.resolveDocRef('settings');
    assert(refSettings.path === 'office_settings/default', 'settings -> /office_settings/default');
    const refOfficeSettings = adapter.resolveDocRef('office_settings');
    assert(refOfficeSettings.path === 'office_settings/default', 'office_settings -> /office_settings/default');

    // 14. Coleções de funcionalidades excluídas (PJe, DataJud, documentos) não são reconhecidas
    for (const excluded of ['pje_credentials', 'pje_tracking_rules', 'datajud_sync_records', 'documents']) {
      let rejected = false;
      try { adapter.resolveDocRef(`${excluded}/x-1`); } catch { rejected = true; }
      assert(rejected, `Coleção excluída '${excluded}' não é resolvida pelo adaptador`);
    }

  }

  // -------------------------------------------------------------
  // 2. Proteção Contra Caminhos Não Autorizados e Eliminação de app_data
  // -------------------------------------------------------------
  console.log('\n2. Rejeição Segura de Coleções Arbitrárias e Bloqueio de app_data');
  {
    let rejectedArbitrary = false;
    try {
      adapter.resolveDocRef('arbitrary_collection/item-1');
    } catch (err: any) {
      rejectedArbitrary = err.message.includes('não é reconhecida no blueprint');
    }
    assert(rejectedArbitrary, 'Coleções arbitrárias fora das 16 oficiais são rejeitadas');

    let rejectedAppData = false;
    try {
      adapter.resolveDocRef('app_data/something');
    } catch (err: any) {
      rejectedAppData = err.message.includes('não é reconhecida no blueprint');
    }
    assert(rejectedAppData, 'Coleção genérica "app_data" foi terminantemente eliminada e é bloqueada');
  }

  // -------------------------------------------------------------
  // 3. Salvaguardas Específicas: Credenciais PJe e AuditLogs
  // -------------------------------------------------------------
  console.log('\n3. Proteções em Profundidade (coleções excluídas & Imutabilidade de AuditLogs)');
  {
    let excludedWriteBlocked = false;
    try {
      await adapter.setDocAsync('pje_credentials', 'cred-1', { id: 'cred-1' });
    } catch {
      excludedWriteBlocked = true;
    }
    assert(excludedWriteBlocked, 'Gravação em coleção excluída (pje_credentials) é recusada pelo adaptador');

    let auditDeleteBlocked = false;
    try {
      await adapter.deleteDocAsync('audit_logs', 'log-1');
    } catch (err: any) {
      auditDeleteBlocked = err.message.includes('Violação de imutabilidade');
    }
    assert(auditDeleteBlocked, 'Exclusão de registros de auditoria é categoricamente bloqueada');
  }

  // -------------------------------------------------------------
  // 4. Paridade Granular no LocalStorageAdapter
  // -------------------------------------------------------------
  console.log('\n4. Verificação de Operações Granulares no LocalStorageAdapter');
  {
    const localAdapter = new LocalStorageAdapter();
    localAdapter.clear();

    // 1. Gravação individual de cliente
    const client1 = { id: 'cli-test-1', name: 'Cliente Teste Local', type: 'PF' as const };
    await localAdapter.setDocAsync('clients', 'cli-test-1', client1);

    // 2. Leitura individual
    const fetched = await localAdapter.getDocAsync<any>('clients', 'cli-test-1');
    assert(fetched?.name === 'Cliente Teste Local', 'Leitura individual no LocalStorageAdapter recupera o registro correto');

    // 3. Documento inexistente retorna fallback
    const fallback = await localAdapter.getDocAsync('clients', 'non-existent', null);
    assert(fallback === null, 'Documento inexistente retorna defaultValue (null)');

    // 4. Inserção de segundo cliente e preservação do primeiro
    const client2 = { id: 'cli-test-2', name: 'Segundo Cliente', type: 'PJ' as const };
    await localAdapter.setDocAsync('clients', 'cli-test-2', client2);

    const allClients = await localAdapter.getCollectionAsync<any>('clients');
    assert(allClients.length === 2, 'Coleção local armazena múltiplos documentos individuais');

    // 5. Exclusão pontual (remove apenas cli-test-1)
    await localAdapter.deleteDocAsync('clients', 'cli-test-1');
    const remainingClients = await localAdapter.getCollectionAsync<any>('clients');
    assert(remainingClients.length === 1 && remainingClients[0].id === 'cli-test-2', 'deleteDocAsync exclui estritamente o documento pretendido');

    localAdapter.clear();
  }

  // -------------------------------------------------------------
  // 5. Gerenciador de Persistência (PersistenceManager)
  // -------------------------------------------------------------
  console.log('\n5. Preservação do Modo Padrão e Delegação no PersistenceManager');
  {
    const manager = new PersistenceManager();
    assert(manager.getMode() === 'local', 'Modo padrão do PersistenceManager permanece rigorosamente "local"');
    assert(manager.getAdapter().type === 'localStorage', 'Adaptador ativo no boot continua sendo LocalStorageAdapter');

    // Delegação granular
    await manager.setDocAsync('tasks', 'tsk-100', { id: 'tsk-100', title: 'Tarefa Granular' });
    const taskFetched = await manager.getDocAsync<any>('tasks', 'tsk-100');
    assert(taskFetched?.title === 'Tarefa Granular', 'PersistenceManager delega getDocAsync com sucesso');

    await manager.deleteDocAsync('tasks', 'tsk-100');
    const afterDelete = await manager.getDocAsync('tasks', 'tsk-100', null);
    assert(afterDelete === null, 'PersistenceManager delega deleteDocAsync com sucesso');
  }

  // -------------------------------------------------------------
  // Resumo Final
  // -------------------------------------------------------------
  console.log('\n===============================================================');
  console.log(`TESTES CONCLUÍDOS: ${testsPassed} PASSOU / ${testsFailed} FALHOU`);
  console.log('===============================================================');

  if (testsFailed > 0) {
    process.exit(1);
  }
}

runDataModelSuite().catch(err => {
  console.error('Erro fatal na suíte de testes:', err);
  process.exit(1);
});
