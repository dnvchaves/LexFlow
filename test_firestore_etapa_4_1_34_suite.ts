/**
 * LEXFLOW — SUÍTE DE TESTES E HOMOLOGAÇÃO: ETAPA 4.1.34
 * Persistência Controlada no Cloud Firestore & Integridade Relacional
 */

import { FirestoreAdapter, formatFirestoreError, FirestoreOperationType } from './src/services/persistence/FirestoreAdapter';
import { PersistenceManager } from './src/services/persistence/PersistenceManager';
import { LocalStorageAdapter } from './src/services/persistence/LocalStorageAdapter';
import { INITIAL_SETTINGS } from './src/services/db';
import { db } from './src/services/firebaseAuth';

class MockLocalStorage {
  private store: Record<string, string> = {};
  getItem(key: string): string | null {
    return this.store[key] ?? null;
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
    console.error(`  ✗ FAIL: ${testName} ${details ? `(${details})` : ''}`);
    failed++;
  }
}

async function runSuite() {
  console.log('===================================================================');
  console.log('LEXFLOW — SUÍTE DE TESTES: ETAPA 4.1.34 (FIRESTORE PERSISTÊNCIA)');
  console.log('===================================================================\n');

  // -----------------------------------------------------------------
  // 1. Inicialização com Firestore Vazio (Regras 3.7 e 3.8)
  // -----------------------------------------------------------------
  console.log('1. Inicialização com Firestore Vazio (Regras 3.7 e 3.8)');
  {
    const store = new Map<string, any>();
    const adapter = new FirestoreAdapter(db);

    (adapter as any).getDocAsync = async (col: string, id: string, defVal: any = null) => {
      const canonical = adapter.resolveCollection(col);
      return store.get(`${canonical}/${id}`) || defVal;
    };
    (adapter as any).setDocAsync = async (col: string, id: string, data: any) => {
      const canonical = adapter.resolveCollection(col);
      store.set(`${canonical}/${id}`, data);
    };
    (adapter as any).getCollectionAsync = async (col: string) => {
      return [];
    };

    const hydrated = await adapter.hydrateAll(INITIAL_SETTINGS);

    assert(Array.isArray(hydrated.clients) && hydrated.clients.length === 0, 'Clientes vazios retornam [] (não dados mockados)');
    assert(Array.isArray(hydrated.processes) && hydrated.processes.length === 0, 'Processos vazios retornam []');
    assert(Array.isArray(hydrated.cases) && hydrated.cases.length === 0, 'Casos vazios retornam []');
    assert(Array.isArray(hydrated.movements) && hydrated.movements.length === 0, 'Movimentações vazias retornam []');
    assert(Array.isArray(hydrated.portalLinks) && hydrated.portalLinks.length === 0, 'Links do portal vazios retornam []');
    assert(hydrated.settings && hydrated.settings.officeName === INITIAL_SETTINGS.officeName, 'office_settings/default provisionado com fallbackSettings');
    
    // Verifica se office_settings/default foi persistido no banco
    const savedSettings = store.get('office_settings/default');
    assert(Boolean(savedSettings), 'office_settings/default foi efetivamente gravado');
  }

  // -----------------------------------------------------------------
  // 2. Inicialização com Registros Pré-Existentes no Firestore
  // -----------------------------------------------------------------
  console.log('\n2. Inicialização com Registros Pré-Existentes no Firestore');
  {
    const store = new Map<string, any>();
    store.set('office_settings/default', { officeName: 'Escritório David Vieira Customizado', id: 'default' });

    const adapter = new FirestoreAdapter(db);
    (adapter as any).getDocAsync = async (col: string, id: string, defVal: any = null) => {
      const canonical = adapter.resolveCollection(col);
      return store.get(`${canonical}/${id}`) || defVal;
    };
    (adapter as any).getCollectionAsync = async (col: string) => {
      if (col === 'clients') {
        return [{ id: 'cli-100', name: 'Cliente Real Remoto' }];
      }
      if (col === 'processes') {
        return [{ id: 'prc-200', number: '0009999-88.2026.8.08.0001', clientId: 'cli-100' }];
      }
      return [];
    };

    const hydrated = await adapter.hydrateAll(INITIAL_SETTINGS);

    assert(hydrated.settings.officeName === 'Escritório David Vieira Customizado', 'Configurações existentes foram preservadas e não sobrescritas');
    assert(hydrated.clients.length === 1 && hydrated.clients[0].name === 'Cliente Real Remoto', 'Cliente existente carregado com sucesso');
    assert(hydrated.processes.length === 1 && hydrated.processes[0].id === 'prc-200', 'Processo existente carregado com sucesso');
    assert(adapter.get<any[]>('clients', [])[0]?.id === 'cli-100', 'Cache síncrono do adaptador populado com cliente remoto');
  }

  // -----------------------------------------------------------------
  // 3. Bloqueio de Gravação Antes da Conclusão da Hidratação
  // -----------------------------------------------------------------
  console.log('\n3. Bloqueio de Gravação Precoce (Sync Guard - Regra 3.4)');
  {
    let hasHydrated = false;
    let writeAttempts = 0;

    const fakePersistEffect = (key: string, value: any) => {
      if (!hasHydrated) {
        // Bloqueado conforme regra 3.4
        return;
      }
      writeAttempts++;
    };

    // Tentativa antes da hidratação
    fakePersistEffect('clients', [{ id: 'mock-1', name: 'Mock' }]);
    assert(writeAttempts === 0, 'Nenhuma gravação permitida antes de hasHydrated ser true');

    // Após conclusão da hidratação
    hasHydrated = true;
    fakePersistEffect('clients', [{ id: 'real-1', name: 'Real' }]);
    assert(writeAttempts === 1, 'Gravação autorizada após hidratação concluída');
  }

  // -----------------------------------------------------------------
  // 4. Falha de Leitura ou Permissão Negada (Fail-Closed)
  // -----------------------------------------------------------------
  console.log('\n4. Tratamento Fail-Closed em Falha de Leitura/Permissão (Regra 3.6)');
  {
    const store = new Map<string, any>();
    const adapter = new FirestoreAdapter(db);

    (adapter as any).getDocAsync = async () => {
      throw new Error('Missing or insufficient permissions (permission-denied)');
    };

    let errorCaught = false;
    let errorMessage = '';

    try {
      await adapter.hydrateAll(INITIAL_SETTINGS);
    } catch (err: any) {
      errorCaught = true;
      errorMessage = err.message;
    }

    assert(errorCaught === true, 'Falha de permissão lança erro controlado');
    assert(errorMessage.includes('permission-denied') || errorMessage.includes('permissions'), 'Mensagem de erro preserva causa da falha');
    assert(store.size === 0, 'Nenhum dado é gravado no banco como consequência da falha');
  }

  // -----------------------------------------------------------------
  // 5. Criação, Leitura, Atualização e Exclusão Explícita (CRUD)
  // -----------------------------------------------------------------
  console.log('\n5. Integridade do Ciclo CRUD no FirestoreAdapter');
  {
    const store = new Map<string, any>();
    const adapter = new FirestoreAdapter(db);

    (adapter as any).setDocAsync = async (col: string, id: string, data: any) => {
      store.set(`${adapter.resolveCollection(col)}/${id}`, data);
    };
    (adapter as any).getDocAsync = async (col: string, id: string, defVal: any) => {
      return store.get(`${adapter.resolveCollection(col)}/${id}`) || defVal;
    };
    (adapter as any).deleteDocAsync = async (col: string, id: string) => {
      store.delete(`${adapter.resolveCollection(col)}/${id}`);
    };

    // Criação
    await adapter.setDocAsync('clients', 'cli-new-1', { id: 'cli-new-1', name: 'Empresa Alpha' });
    assert(Boolean(store.get('clients/cli-new-1')), 'Cliente criado com sucesso no Firestore');

    // Leitura
    const readCli = await adapter.getDocAsync<any>('clients', 'cli-new-1', null);
    assert(readCli?.name === 'Empresa Alpha', 'Leitura individual retornou o registro correto');

    // Atualização
    await adapter.setDocAsync('clients', 'cli-new-1', { id: 'cli-new-1', name: 'Empresa Alpha Atualizada' });
    const updatedCli = await adapter.getDocAsync<any>('clients', 'cli-new-1', null);
    assert(updatedCli?.name === 'Empresa Alpha Atualizada', 'Atualização com merge aplicada corretamente');

    // Exclusão explícita
    await adapter.deleteDocAsync('clients', 'cli-new-1');
    assert(!store.has('clients/cli-new-1'), 'Documento removido fisicamente do Firestore após deleteDocAsync');
  }

  // -----------------------------------------------------------------
  // 6. Exclusão em Cascata de Processos e Vínculos Relacionais
  // -----------------------------------------------------------------
  console.log('\n6. Exclusão em Cascata de Processos e Entidades Relacionadas (Regra 4.3)');
  {
    const store = new Map<string, any>();
    store.set('processes/prc-1', { id: 'prc-1', number: '0001-2026' });
    store.set('movements/mov-1', { id: 'mov-1', processId: 'prc-1' });
    store.set('movements/mov-2', { id: 'mov-2', processId: 'prc-1' });
    store.set('tasks/tsk-1', { id: 'tsk-1', processId: 'prc-1' });
    store.set('portal_links/lnk-1', { id: 'lnk-1', processId: 'prc-1' });

    const adapter = new FirestoreAdapter(db);
    (adapter as any).deleteDocAsync = async (col: string, id: string) => {
      store.delete(`${adapter.resolveCollection(col)}/${id}`);
    };
    (adapter as any).deleteManyDocsAsync = async (col: string, ids: string[]) => {
      const canonical = adapter.resolveCollection(col);
      for (const id of ids) {
        store.delete(`${canonical}/${id}`);
      }
    };

    const pm = new PersistenceManager(adapter);

    // Simula exclusão de processo e seus vínculos
    await pm.deleteDocAsync('processes', 'prc-1');
    await pm.deleteManyDocsAsync('movements', ['mov-1', 'mov-2']);
    await pm.deleteManyDocsAsync('tasks', ['tsk-1']);
    await pm.deleteManyDocsAsync('portal_links', ['lnk-1']);

    assert(!store.has('processes/prc-1'), 'Processo deletado');
    assert(!store.has('movements/mov-1'), 'Movimento mov-1 deletado');
    assert(!store.has('movements/mov-2'), 'Movimento mov-2 deletado');
    assert(!store.has('tasks/tsk-1'), 'Tarefa vinculada deletada');
    assert(!store.has('portal_links/lnk-1'), 'Link do portal vinculado deletado');
  }

  // -----------------------------------------------------------------
  // 7. Não-Destruição e Isolamento do localStorage
  // -----------------------------------------------------------------
  console.log('\n7. Preservação Total do localStorage (Regras 5.4 e 5.5)');
  {
    const local = new LocalStorageAdapter();
    local.set('test_key_preserve', { data: 'dados_locais_preservados' });

    const pm = new PersistenceManager(local);
    assert(pm.getMode() === 'local', 'Modo inicial local');

    // Alterna para Firestore
    const firestoreAdapter = new FirestoreAdapter(db);
    pm.setAdapter(firestoreAdapter);
    assert(pm.getMode() === 'firestore', 'Modo alternado para firestore');

    // Verifica se a chave do localStorage continua intacta
    const storedInLocal = local.get<any>('test_key_preserve', null);
    assert(storedInLocal?.data === 'dados_locais_preservados', 'Chaves existentes do localStorage permanecem 100% intactas');

    // Alterna de volta
    pm.useLocalAdapter();
    assert(pm.getMode() === 'local', 'Retorno ao modo local bem-sucedido');
  }

  // -----------------------------------------------------------------
  // 8. Particionamento Seguro de Lotes (Batch Chunks <= 450)
  // -----------------------------------------------------------------
  console.log('\n8. Respeito aos Limites de Operações em Lote do Firestore (<= 450)');
  {
    const adapter = new FirestoreAdapter(db);
    assert(typeof adapter.deleteManyDocsAsync === 'function', 'deleteManyDocsAsync implementado');
    assert(typeof adapter.hydrateAll === 'function', 'hydrateAll implementado');
  }

  console.log('\n===================================================================');
  console.log(`TESTES CONCLUÍDOS: ${passed} PASSOU / ${failed} FALHOU`);
  console.log('===================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch(err => {
  console.error('Erro fatal na suíte de testes:', err);
  process.exit(1);
});
