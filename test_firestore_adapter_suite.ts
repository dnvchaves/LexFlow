/**
 * LEXFLOW — SUÍTE DE TESTES UNITÁRIOS DO ADAPTADOR FIRESTORE (ETAPA 4.1.29)
 * 
 * Valida a implementação controlada de:
 * 1. FirestoreAdapter (contrato IPersistenceAdapter, cache em memória, caminhos de documentos, operações assíncronas e tratamento de erros).
 * 2. PersistenceManager (alternância controlada entre local e firestore, preservando 'local' como padrão).
 */

import { FirestoreAdapter, formatFirestoreError, FirestoreOperationType } from './src/services/persistence/FirestoreAdapter';
import { PersistenceManager } from './src/services/persistence/PersistenceManager';
import { LocalStorageAdapter } from './src/services/persistence/LocalStorageAdapter';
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

async function runTests() {
  console.log('===============================================================');
  console.log('LEXFLOW — TEST SUITE: FIRESTORE ADAPTER & PERSISTENCE MANAGER');
  console.log('===============================================================\n');

  // -------------------------------------------------------------
  // 1. Metadados e Contrato IPersistenceAdapter
  // -------------------------------------------------------------
  console.log('1. Verificação de Propriedades e Metadados do FirestoreAdapter');
  {
    const adapter = new FirestoreAdapter(db);

    assert(adapter.name === 'FirestoreAdapter', 'Nome do adaptador deve ser "FirestoreAdapter"');
    assert(adapter.type === 'firestore', 'Tipo do adaptador deve ser "firestore"');
    assert(adapter.prefix === 'firestore://', 'Prefixo deve ser "firestore://"');
    assert(adapter.version === '2.0.0', 'Versão deve ser "2.0.0"');
    assert(adapter.isAvailable() === true, 'isAvailable() deve retornar true com instância válida');

    const meta = adapter.getMetadata();
    assert(meta.adapterName === 'FirestoreAdapter', 'getMetadata().adapterName correto');
    assert(meta.mode === 'firestore', 'getMetadata().mode deve ser "firestore"');
    assert(meta.isAvailable === true, 'getMetadata().isAvailable correto');
  }

  // -------------------------------------------------------------
  // 2. Resolução de Caminhos de Documentos (resolveDocRef)
  // -------------------------------------------------------------
  console.log('\n2. Verificação do Mapeamento de Coleções e Chaves (resolveDocRef)');
  {
    const adapter = new FirestoreAdapter(db);

    // Chave padrão com barra (coleção explícita)
    const docWithSlash = adapter.resolveDocRef('cases/case-123');
    assert(docWithSlash.path === 'cases/case-123', 'Chave com barra deve resolver para a coleção e documento especificados');

    // Chave de configurações do escritório (singleton)
    const docSettings = adapter.resolveDocRef('settings');
    assert(docSettings.path === 'office_settings/default', 'Chave "settings" deve mapear para "office_settings/default"');

    // Chaves de entidades individuais
    const docClients = adapter.resolveDocRef('clients/cli-1');
    assert(docClients.path === 'clients/cli-1', 'Chave clients/cli-1 mapeia para /clients/cli-1');

    const docEvents = adapter.resolveDocRef('events/evt-1');
    assert(docEvents.path === 'calendar_events/evt-1', 'Chave events/evt-1 mapeia para coleção canônica /calendar_events/evt-1');
  }

  // -------------------------------------------------------------
  // 3. Operações Síncronas e Cache em Memória
  // -------------------------------------------------------------
  console.log('\n3. Verificação de Operações Síncronas via Cache em Memória');
  {
    const adapter = new FirestoreAdapter(db);

    // Leitura de chave inexistente deve retornar defaultValue
    const fallback = adapter.get('non_existent', { test: 123 });
    assert(fallback.test === 123, 'Leitura de chave não cacheada retorna defaultValue');

    // Gravação síncrona popula cache em memória imediatamente
    adapter.set('cached_key', { foo: 'bar' });
    const cached = adapter.get('cached_key', { foo: 'default' });
    assert(cached.foo === 'bar', 'Leitura após set síncrono retorna valor do cache');

    // Remoção síncrona remove do cache
    adapter.remove('cached_key');
    const afterRemove = adapter.get('cached_key', 'fallback_after_remove');
    assert(afterRemove === 'fallback_after_remove', 'Remoção síncrona descarta a chave do cache');

    // Clear limpa todas as entradas
    adapter.set('k1', 1);
    adapter.set('k2', 2);
    adapter.clear();
    assert(adapter.get('k1', 0) === 0 && adapter.get('k2', 0) === 0, 'Clear limpa o cache em memória');
  }

  // -------------------------------------------------------------
  // 4. Tratamento e Estruturação de Erros (formatFirestoreError)
  // -------------------------------------------------------------
  console.log('\n4. Verificação da Formatação e Diagnóstico de Erros');
  {
    const rawError = new Error('Missing or insufficient permissions.');
    const formatted = formatFirestoreError(rawError, FirestoreOperationType.GET, 'app_data/clients');

    assert(formatted.message.includes('[Firestore Error]'), 'Mensagem formatada deve conter prefixo "[Firestore Error]"');
    assert(formatted.message.includes('Missing or insufficient permissions'), 'Mensagem deve conter o erro original');
    assert(formatted.message.includes('app_data/clients'), 'Mensagem deve registrar o caminho do documento');
    assert(formatted.message.includes('"operationType":"get"'), 'Mensagem deve registrar o tipo de operação');
  }

  // -------------------------------------------------------------
  // 5. Integração com o PersistenceManager e Alternância de Modo
  // -------------------------------------------------------------
  console.log('\n5. Verificação da Camada de Gerenciamento (PersistenceManager)');
  {
    const manager = new PersistenceManager();

    // 1. Modo padrão obrigatório: 'local'
    assert(manager.getMode() === 'local', 'PersistenceManager deve iniciar estritamente no modo "local"');
    assert(manager.getAdapter().type === 'localStorage', 'Adaptador padrão deve ser LocalStorageAdapter');

    // 2. Alternância para firestore via helper
    manager.useFirestoreAdapter(db);
    assert(manager.getMode() === 'firestore', 'useFirestoreAdapter() altera o modo para "firestore"');
    assert(manager.getAdapter().name === 'FirestoreAdapter', 'Adaptador ativo torna-se FirestoreAdapter');

    // 3. Reversão para local via helper
    manager.useLocalAdapter();
    assert(manager.getMode() === 'local', 'useLocalAdapter() retorna o modo para "local"');
    assert(manager.getAdapter().type === 'localStorage', 'Adaptador ativo volta a ser LocalStorageAdapter');

    // 4. Isolamento: escrita no modo local não afeta a instância firestore
    manager.setEntity('test_isolation', 'local_value');
    assert(manager.getEntity<string>('test_isolation', '') === 'local_value', 'Leitura local preservada');
    manager.removeEntity('test_isolation');
  }

  // -------------------------------------------------------------
  // 6. Resumo Final da Suíte
  // -------------------------------------------------------------
  console.log('\n===============================================================');
  console.log(`TESTES CONCLUÍDOS: ${testsPassed} PASSOU / ${testsFailed} FALHOU`);
  console.log('===============================================================');

  if (testsFailed > 0) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error('Erro fatal na execução da suíte de testes:', err);
  process.exit(1);
});
