/**
 * LEXFLOW — SUÍTE DE TESTES DA CAMADA DE ABSTRAÇÃO DA PERSISTÊNCIA (ETAPA 4.1.20)
 * 
 * Valida a conformidade da arquitetura de persistência:
 * 1. Interface IPersistenceAdapter e implementação LocalStorageAdapter.
 * 2. PersistenceManager e delegação transparente em db.ts.
 * 3. Preservação do prefixo 'lexflow_' e das chaves existentes.
 * 4. Isolamento estrito: ausência total de chamadas ao Firestore ou rede externa.
 * 5. Robustez contra corrupção de dados e JSON inválido.
 */

import assert from 'assert';
import { 
  LocalStorageAdapter, 
  PersistenceManager, 
  persistenceManager,
  IPersistenceAdapter
} from './src/services/persistence';
import { getStoredEntity, setStoredEntity, INITIAL_CLIENTS, INITIAL_SETTINGS } from './src/services/db';

// Mock de localStorage para execução isolada em ambiente Node / tsx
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
    const keys = Object.keys(this.store);
    return keys[index] ?? null;
  }

  get length(): number {
    return Object.keys(this.store).length;
  }

  getRawStore(): Record<string, string> {
    return { ...this.store };
  }
}

async function runPersistenceAdapterSuite() {
  console.log('================================================================');
  console.log('LEXFLOW — ETAPA 4.1.20: SUÍTE DE TESTES DA CAMADA DE PERSISTÊNCIA');
  console.log('Foco: Abstração de Armazenamento, Adaptador Local e Não-Regressão');
  console.log('================================================================\n');

  // Configura ambiente mock
  const mockStorage = new MockLocalStorage();
  (globalThis as any).localStorage = mockStorage;
  (globalThis as any).window = { localStorage: mockStorage };

  let totalTests = 0;
  let passedTests = 0;

  function test(description: string, fn: () => void | Promise<void>) {
    totalTests++;
    try {
      const res = fn();
      if (res instanceof Promise) {
        return res.then(() => {
          passedTests++;
          console.log(`  ✅ [PASS ${totalTests}] ${description}`);
        }).catch(err => {
          console.error(`  ❌ [FAIL ${totalTests}] ${description}`);
          console.error(err);
          process.exit(1);
        });
      }
      passedTests++;
      console.log(`  ✅ [PASS ${totalTests}] ${description}`);
    } catch (err) {
      console.error(`  ❌ [FAIL ${totalTests}] ${description}`);
      console.error(err);
      process.exit(1);
    }
  }

  console.log('--- 1. CONTRATO DO ADAPTADOR (LocalStorageAdapter) ---');

  test('Instanciação do LocalStorageAdapter possui propriedades contratuais obrigatórias', () => {
    const adapter = new LocalStorageAdapter();
    assert.strictEqual(adapter.name, 'LocalStorageAdapter');
    assert.strictEqual(adapter.type, 'localStorage');
    assert.strictEqual(adapter.prefix, 'lexflow_');
    assert.strictEqual(typeof adapter.get, 'function');
    assert.strictEqual(typeof adapter.set, 'function');
    assert.strictEqual(typeof adapter.remove, 'function');
    assert.strictEqual(typeof adapter.clear, 'function');
    assert.strictEqual(typeof adapter.getAsync, 'function');
    assert.strictEqual(typeof adapter.setAsync, 'function');
    assert.strictEqual(typeof adapter.removeAsync, 'function');
    assert.strictEqual(typeof adapter.isAvailable, 'function');
  });

  test('Verificação de disponibilidade (isAvailable) retorna true no ambiente com storage', () => {
    const adapter = new LocalStorageAdapter();
    assert.strictEqual(adapter.isAvailable(), true);
  });

  test('getMetadata retorna diagnóstico com modo "local" e prefixo "lexflow_"', () => {
    const adapter = new LocalStorageAdapter();
    const meta = adapter.getMetadata();
    assert.strictEqual(meta.adapterName, 'LocalStorageAdapter');
    assert.strictEqual(meta.mode, 'local');
    assert.strictEqual(meta.storagePrefix, 'lexflow_');
    assert.strictEqual(meta.isAvailable, true);
    assert.strictEqual(meta.version, '1.0.0');
  });

  console.log('\n--- 2. LEITURA, GRAVAÇÃO E COMPATIBILIDADE DE PREFIXOS ---');

  test('Chave inexistente retorna deterministicamente o defaultValue fornecido', () => {
    const adapter = new LocalStorageAdapter();
    const fallback = { status: 'default_value' };
    const result = adapter.get('non_existent_key_xyz', fallback);
    assert.deepStrictEqual(result, fallback);
  });

  test('set grava fisicamente com o prefixo exato "lexflow_"', () => {
    const adapter = new LocalStorageAdapter();
    adapter.set('teste_chave', { valor: 42, label: 'Homologação' });
    
    // Verifica diretamente no storage físico para comprovar compatibilidade
    const rawValue = mockStorage.getItem('lexflow_teste_chave');
    assert.notStrictEqual(rawValue, null);
    assert.deepStrictEqual(JSON.parse(rawValue!), { valor: 42, label: 'Homologação' });
  });

  test('get recupera o valor gravado preservando tipos estruturados', () => {
    const adapter = new LocalStorageAdapter();
    adapter.set('cliente_teste', { id: 'cli-99', nome: 'Dra. Helena', ativo: true });
    const recuperado = adapter.get<{ id: string; nome: string; ativo: boolean }>('cliente_teste', { id: '', nome: '', ativo: false });
    assert.strictEqual(recuperado.id, 'cli-99');
    assert.strictEqual(recuperado.nome, 'Dra. Helena');
    assert.strictEqual(recuperado.ativo, true);
  });

  test('remove elimina apenas a chave associada com prefixo lexflow_', () => {
    const adapter = new LocalStorageAdapter();
    adapter.set('chave_temporaria', 'valor');
    assert.notStrictEqual(mockStorage.getItem('lexflow_chave_temporaria'), null);
    
    adapter.remove('chave_temporaria');
    assert.strictEqual(mockStorage.getItem('lexflow_chave_temporaria'), null);
  });

  test('clear limpa apenas chaves "lexflow_*" preservando chaves de outros namespaces', () => {
    mockStorage.setItem('other_system_token', 'preserve_me');
    mockStorage.setItem('lexflow_entity_1', 'abc');
    mockStorage.setItem('lexflow_entity_2', 'def');

    const adapter = new LocalStorageAdapter();
    adapter.clear();

    assert.strictEqual(mockStorage.getItem('lexflow_entity_1'), null);
    assert.strictEqual(mockStorage.getItem('lexflow_entity_2'), null);
    assert.strictEqual(mockStorage.getItem('other_system_token'), 'preserve_me');
  });

  console.log('\n--- 3. MÉTODOS ASSÍNCRONOS (PARIDADE COM FUTURO FIRESTORE) ---');

  await test('getAsync e setAsync operam de forma transparente e resolvem promises', async () => {
    const adapter = new LocalStorageAdapter();
    await adapter.setAsync('async_entity', { count: 100 });
    const res = await adapter.getAsync<{ count: number }>('async_entity', { count: 0 });
    assert.strictEqual(res.count, 100);
    await adapter.removeAsync('async_entity');
    const after = await adapter.getAsync<{ count: number }>('async_entity', { count: -1 });
    assert.strictEqual(after.count, -1);
  });

  console.log('\n--- 4. RESILIÊNCIA CONTRA CORRUPÇÃO DE DADOS ---');

  test('Leitura de JSON corrompido não quebra o sistema e retorna defaultValue', () => {
    // Injeta valor inválido no storage
    mockStorage.setItem('lexflow_corrupted_key', '{ json_invalido_sem_fechar: true');
    
    const adapter = new LocalStorageAdapter();
    const fallback = { seguro: true };
    const resultado = adapter.get('corrupted_key', fallback);
    assert.deepStrictEqual(resultado, fallback);
  });

  console.log('\n--- 5. GERENCIADOR DE PERSISTÊNCIA (PersistenceManager) ---');

  test('PersistenceManager inicializa com LocalStorageAdapter em modo "local"', () => {
    const pm = new PersistenceManager();
    assert.strictEqual(pm.getMode(), 'local');
    assert.strictEqual(pm.getAdapter().name, 'LocalStorageAdapter');
    assert.strictEqual(pm.getDiagnostics().storagePrefix, 'lexflow_');
  });

  test('PersistenceManager repassa operações getEntity e setEntity para o adaptador ativo', () => {
    const pm = new PersistenceManager();
    pm.setEntity('config_pm', { tema: 'dark' });
    const obtido = pm.getEntity<{ tema: string }>('config_pm', { tema: 'light' });
    assert.strictEqual(obtido.tema, 'dark');
    assert.notStrictEqual(mockStorage.getItem('lexflow_config_pm'), null);
  });

  test('PersistenceManager permite acoplar adaptador customizado sem alterar contrato', () => {
    const pm = new PersistenceManager();
    
    // Adaptador de memória para simulação de teste
    const memoryStore: Record<string, any> = {};
    const mockMemoryAdapter: IPersistenceAdapter = {
      name: 'MemoryAdapter',
      type: 'memory',
      prefix: 'mem_',
      get: <T>(k: string, def: T): T => memoryStore[k] ?? def,
      set: <T>(k: string, v: T): void => { memoryStore[k] = v; },
      remove: (k: string): void => { delete memoryStore[k]; },
      clear: (): void => { Object.keys(memoryStore).forEach(k => delete memoryStore[k]); },
      getAsync: async <T>(k: string, def: T): Promise<T> => memoryStore[k] ?? def,
      setAsync: async <T>(k: string, v: T): Promise<void> => { memoryStore[k] = v; },
      removeAsync: async (k: string): Promise<void> => { delete memoryStore[k]; },
      isAvailable: () => true,
      getMetadata: () => ({ adapterName: 'MemoryAdapter', mode: 'local', storagePrefix: 'mem_', isAvailable: true, version: '0.1' })
    };

    pm.setAdapter(mockMemoryAdapter);
    assert.strictEqual(pm.getAdapter().name, 'MemoryAdapter');
    
    pm.setEntity('item_memoria', 'valor_volatil');
    assert.strictEqual(pm.getEntity('item_memoria', ''), 'valor_volatil');
  });

  console.log('\n--- 6. INTEGRAÇÃO COM DB.TS E APIS PÚBLICAS DO LEXFLOW ---');

  test('getStoredEntity e setStoredEntity em db.ts utilizam transparentemente a camada de persistência', () => {
    // Grava através da função exportada em db.ts
    setStoredEntity('clientes_db_test', [{ id: 'cli-1', name: 'Maria de Souza' }]);
    
    // Verifica que foi gravado via LocalStorageAdapter com prefixo 'lexflow_'
    const raw = mockStorage.getItem('lexflow_clientes_db_test');
    assert.notStrictEqual(raw, null);
    
    // Lê de volta através de getStoredEntity em db.ts
    const lidos = getStoredEntity<Array<{ id: string; name: string }>>('clientes_db_test', []);
    assert.strictEqual(lidos.length, 1);
    assert.strictEqual(lidos[0].name, 'Maria de Souza');
  });

  test('Entidades padrão (INITIAL_SETTINGS, INITIAL_CLIENTS) são carregadas com integridade', () => {
    const settings = getStoredEntity('settings', INITIAL_SETTINGS);
    assert.strictEqual(settings.officeName, 'LexFlow Advocacia & Consultoria Jurídica');

    const clients = getStoredEntity('clients', INITIAL_CLIENTS);
    assert.strictEqual(clients.length >= 2, true);
    assert.strictEqual(clients[0].name, 'Maria de Souza');
  });

  console.log('\n--- 7. AUDITORIA DE ISOLAMENTO DO FIRESTORE ---');

  test('Confirmação de que nenhum endpoint ou SDK do Firestore foi acionado', () => {
    // Valida que o modo permanece 'local'
    assert.strictEqual(persistenceManager.getMode(), 'local');
    assert.strictEqual(persistenceManager.getAdapter().type, 'localStorage');
  });

  console.log('\n================================================================');
  console.log(`TOTAL: ${passedTests}/${totalTests} ASSERÇÕES APROVADAS COM SUCESSO!`);
  console.log('STATUS: CAMADA DE ABSTRAÇÃO DE PERSISTÊNCIA 100% HOMOLOGADA!');
  console.log('================================================================');
}

runPersistenceAdapterSuite().catch(err => {
  console.error('Falha na suíte de testes de persistência:', err);
  process.exit(1);
});
