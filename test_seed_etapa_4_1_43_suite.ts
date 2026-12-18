/**
 * LEXFLOW — SUÍTE DE TESTES E HOMOLOGAÇÃO: ETAPA 4.1.43
 * Validação Integral do Mecanismo Controlado de Carga de Dados de Demonstração (Seed)
 * 
 * Cobre estritamente os 16 cenários de teste obrigatórios:
 * 1. Bloqueio em ambiente production
 * 2. Bloqueio em ambiente unknown
 * 3. Bloqueio por projectId divergente
 * 4. Bloqueio por databaseId divergente
 * 5. Bloqueio sem autenticação
 * 6. Bloqueio sem owner === true
 * 7. Bloqueio sem email_verified === true
 * 8. Preservação integral do usuário autenticado
 * 9. Preservação de office_settings/default
 * 10. Idempotência em duas execuções consecutivas
 * 11. Exclusão de pje_credentials
 * 12. Exclusão dos logs históricos fictícios (INITIAL_AUDIT_LOGS)
 * 13. Proteção dos tokens do Portal do Cliente
 * 14. Integridade das referências entre entidades (FKs válidas)
 * 15. Tratamento de falha na gravação do log de auditoria
 * 16. Bloqueio de execuções simultâneas (concurrency lock)
 */

import { 
  AUTHORIZED_DEMO_ENV,
  AUTHORIZED_PROJECT_ID,
  AUTHORIZED_DATABASE_ID,
  validateSeedPreconditions,
  executeDemoSeed,
  generateSecureDemoToken,
  isSeedInProgress,
  SeedValidationContext,
  SeedFirestoreOperations
} from './src/services/seedService';

import { 
  INITIAL_SETTINGS,
  INITIAL_USERS,
  INITIAL_CLIENTS,
  INITIAL_CASES,
  INITIAL_PROCESSES,
  INITIAL_MOVEMENTS,
  INITIAL_PORTAL_LINKS,
  INITIAL_TASKS,
  INITIAL_EVENTS,
  INITIAL_TRANSACTIONS,
  INITIAL_NOTIFICATIONS,
  INITIAL_AUDIT_LOGS
} from './src/services/db';
import { User } from './src/types';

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

// Criação de Mock in-memory do Firestore com a interface SeedFirestoreOperations
function createMockFirestore(initialData: Record<string, any> = {}) {
  const store = new Map<string, any>(Object.entries(initialData));
  const writtenCollections = new Set<string>();

  const operations: SeedFirestoreOperations = {
    getDoc: async (col: string, id: string) => {
      const path = `${col}/${id}`;
      const data = store.get(path);
      return {
        exists: data !== undefined,
        data
      };
    },
    setDoc: async (col: string, id: string, data: any, options?: { merge?: boolean }) => {
      writtenCollections.add(col);
      const path = `${col}/${id}`;
      if (options?.merge && store.has(path)) {
        store.set(path, { ...store.get(path), ...data });
      } else {
        store.set(path, data);
      }
    },
    commitBatch: async (items: Array<{ col: string; id: string; data: any; options?: { merge?: boolean } }>) => {
      for (const item of items) {
        writtenCollections.add(item.col);
        const path = `${item.col}/${item.id}`;
        if (item.options?.merge && store.has(path)) {
          store.set(path, { ...store.get(path), ...item.data });
        } else {
          store.set(path, item.data);
        }
      }
    }
  };

  return {
    store,
    writtenCollections,
    operations
  };
}

async function runSuite() {
  console.log('===================================================================');
  console.log('LEXFLOW — SUÍTE DE TESTES: ETAPA 4.1.43 (SEED DE DEMONSTRAÇÃO)');
  console.log('===================================================================\n');

  const validAdminUser: User = {
    id: 'uid-david-vieira-123',
    name: 'Dr. David Vieira',
    email: 'davidvieira.advocacia@gmail.com',
    role: 'Administrador',
    status: 'Ativo',
    createdAt: '2026-09-01T10:00:00Z'
  };

  const validFirebaseUser = {
    uid: 'uid-david-vieira-123',
    email: 'davidvieira.advocacia@gmail.com',
    emailVerified: true,
    getIdTokenResult: async () => ({ claims: { owner: true } })
  };

  const validContext: SeedValidationContext = {
    envVal: AUTHORIZED_DEMO_ENV,
    isDemoEnv: true,
    isProdEnv: false,
    projectId: AUTHORIZED_PROJECT_ID,
    databaseId: AUTHORIZED_DATABASE_ID,
    firebaseUser: validFirebaseUser,
    currentUser: validAdminUser,
    confirmationText: 'DEMO'
  };

  // -----------------------------------------------------------------
  // 1. Bloqueio em ambiente production
  // -----------------------------------------------------------------
  console.log('1. Bloqueio em ambiente production');
  {
    const res = await validateSeedPreconditions({
      ...validContext,
      envVal: 'production',
      isDemoEnv: false,
      isProdEnv: true
    });
    assert(res.isValid === false, 'Validação falha se ambiente for production');
    assert(res.details.envValid === false, 'Flag envValid é false para production');
    assert(res.errors.some(e => e.includes('Ambiente não autorizado')), 'Mensagem de erro explicita ambiente não autorizado');
  }

  // -----------------------------------------------------------------
  // 2. Bloqueio em ambiente unknown
  // -----------------------------------------------------------------
  console.log('\n2. Bloqueio em ambiente unknown');
  {
    const res = await validateSeedPreconditions({
      ...validContext,
      envVal: 'unknown',
      isDemoEnv: false,
      isProdEnv: false
    });
    assert(res.isValid === false, 'Validação falha se ambiente for unknown');
    assert(res.details.envValid === false, 'Flag envValid é false para unknown');
  }

  // -----------------------------------------------------------------
  // 3. Bloqueio por projectId divergente
  // -----------------------------------------------------------------
  console.log('\n3. Bloqueio por projectId divergente');
  {
    const res = await validateSeedPreconditions({
      ...validContext,
      projectId: 'projeto-de-producao-divergente'
    });
    assert(res.isValid === false, 'Validação falha com projectId divergente');
    assert(res.details.projectValid === false, 'Flag projectValid é false');
    assert(res.errors.some(e => e.includes('Project ID divergente')), 'Mensagem explicita divergência de Project ID');
  }

  // -----------------------------------------------------------------
  // 4. Bloqueio por databaseId divergente
  // -----------------------------------------------------------------
  console.log('\n4. Bloqueio por databaseId divergente');
  {
    const res = await validateSeedPreconditions({
      ...validContext,
      databaseId: '(default)'
    });
    assert(res.isValid === false, 'Validação falha com databaseId divergente');
    assert(res.details.databaseValid === false, 'Flag databaseValid é false');
    assert(res.errors.some(e => e.includes('Database ID divergente')), 'Mensagem explicita divergência de Database ID');
  }

  // -----------------------------------------------------------------
  // 5. Bloqueio sem autenticação
  // -----------------------------------------------------------------
  console.log('\n5. Bloqueio sem autenticação');
  {
    const res = await validateSeedPreconditions({
      ...validContext,
      firebaseUser: null
    });
    assert(res.isValid === false, 'Validação falha quando não há usuário autenticado');
    assert(res.details.authValid === false, 'Flag authValid é false');
  }

  // -----------------------------------------------------------------
  // 6. Bloqueio sem owner === true
  // -----------------------------------------------------------------
  console.log('\n6. Bloqueio sem claim owner === true');
  {
    const res = await validateSeedPreconditions({
      ...validContext,
      firebaseUser: {
        ...validFirebaseUser,
        getIdTokenResult: async () => ({ claims: { owner: false } })
      }
    });
    assert(res.isValid === false, 'Validação falha sem custom claim owner: true');
    assert(res.details.ownerClaimValid === false, 'Flag ownerClaimValid é false');
  }

  // -----------------------------------------------------------------
  // 7. Bloqueio sem email_verified === true
  // -----------------------------------------------------------------
  console.log('\n7. Bloqueio sem email_verified === true');
  {
    const res = await validateSeedPreconditions({
      ...validContext,
      firebaseUser: {
        ...validFirebaseUser,
        emailVerified: false
      }
    });
    assert(res.isValid === false, 'Validação falha quando e-mail não é verificado');
    assert(res.details.emailVerifiedValid === false, 'Flag emailVerifiedValid é false');
  }

  // -----------------------------------------------------------------
  // 8. Preservação integral do usuário autenticado
  // -----------------------------------------------------------------
  console.log('\n8. Preservação integral do usuário autenticado');
  {
    const mock = createMockFirestore({
      [`users/${validAdminUser.id}`]: {
        ...validAdminUser,
        oabNumber: 'OAB/MG 999.888-REAL'
      }
    });

    const result = await executeDemoSeed({
      confirmationText: 'DEMO',
      currentUser: validAdminUser,
      customOperations: mock.operations,
      customContext: validContext
    });

    assert(result.success === true, 'Carga de demonstração executa com sucesso');

    // Verifica que o documento do admin real foi preservado integralmente
    const adminDoc = mock.store.get(`users/${validAdminUser.id}`);
    assert(adminDoc !== undefined, 'Documento do administrador autenticado existe');
    assert(adminDoc.oabNumber === 'OAB/MG 999.888-REAL', 'Dados reais do administrador não foram sobrescritos');
    assert(adminDoc.email === 'davidvieira.advocacia@gmail.com', 'E-mail do administrador real preservado');

    // Verifica que usr-1 NÃO foi inserido como substituto do admin
    assert(!mock.store.has('users/usr-1'), 'usr-1 NÃO foi gravado na coleção users');

    // Verifica que apenas os colaboradores secundários (usr-2, usr-3, usr-4) foram inseridos
    assert(mock.store.has('users/usr-2'), 'Colaborador secundário usr-2 inserido');
    assert(mock.store.has('users/usr-3'), 'Colaborador secundário usr-3 inserido');
    assert(mock.store.has('users/usr-4'), 'Colaborador secundário usr-4 inserido');
  }

  // -----------------------------------------------------------------
  // 9. Preservação de office_settings/default
  // -----------------------------------------------------------------
  console.log('\n9. Preservação de office_settings/default');
  {
    const realOfficeSettings = {
      id: 'default',
      officeName: 'David Vieira Advocacia Especializada',
      cnpj: '99.888.777/0001-66',
      email: 'contato@davidvieira.adv.br'
    };

    const mock = createMockFirestore({
      'office_settings/default': realOfficeSettings
    });

    await executeDemoSeed({
      confirmationText: 'DEMO',
      currentUser: validAdminUser,
      customOperations: mock.operations,
      customContext: validContext
    });

    const settingsDoc = mock.store.get('office_settings/default');
    assert(settingsDoc.officeName === 'David Vieira Advocacia Especializada', 'Nome real do escritório preservado');
    assert(settingsDoc.cnpj === '99.888.777/0001-66', 'CNPJ real do escritório preservado');
    assert(settingsDoc.email === 'contato@davidvieira.adv.br', 'E-mail institucional preservado');
  }

  // -----------------------------------------------------------------
  // 10. Idempotência em duas execuções consecutivas
  // -----------------------------------------------------------------
  console.log('\n10. Idempotência em duas execuções consecutivas');
  {
    const mock = createMockFirestore();

    // Primeira execução (banco limpo)
    const run1 = await executeDemoSeed({
      confirmationText: 'DEMO',
      currentUser: validAdminUser,
      customOperations: mock.operations,
      customContext: validContext
    });

    assert(run1.success === true, 'Primeira execução concluída');
    assert(run1.insertedCount > 0, `Primeira execução inseriu ${run1.insertedCount} documentos`);
    const countAfterRun1 = mock.store.size;

    // Segunda execução consecutiva
    const run2 = await executeDemoSeed({
      confirmationText: 'DEMO',
      currentUser: validAdminUser,
      customOperations: mock.operations,
      customContext: validContext
    });

    assert(run2.success === true, 'Segunda execução concluída sem erros de colisão');
    assert(run2.insertedCount === 0, 'Segunda execução não duplicou nenhum documento (insertedCount === 0)');
    assert(run2.updatedCount > 0, `Segunda execução atualizou/preservou ${run2.updatedCount} documentos idempotentemente`);
    // O único documento novo adicionado entre as execuções é o registro único de auditoria da segunda execução
    assert(mock.store.size === countAfterRun1 + 1, 'Total de documentos consistente com 1 único log adicional');
  }

  // -----------------------------------------------------------------
  // 11. Exclusão de pje_credentials
  // -----------------------------------------------------------------
  console.log('\n11. Exclusão de pje_credentials');
  {
    const mock = createMockFirestore();

    await executeDemoSeed({
      confirmationText: 'DEMO',
      currentUser: validAdminUser,
      customOperations: mock.operations,
      customContext: validContext
    });

    assert(!mock.writtenCollections.has('pje_credentials'), 'Coleção pje_credentials nunca recebeu escrita');
    for (const [key] of mock.store.entries()) {
      assert(!key.startsWith('pje_credentials/'), `Nenhum documento sob pje_credentials foi gravado (${key})`);
    }
  }

  // -----------------------------------------------------------------
  // 12. Exclusão dos logs históricos fictícios (INITIAL_AUDIT_LOGS)
  // -----------------------------------------------------------------
  console.log('\n12. Exclusão de INITIAL_AUDIT_LOGS');
  {
    const mock = createMockFirestore();

    const result = await executeDemoSeed({
      confirmationText: 'DEMO',
      currentUser: validAdminUser,
      customOperations: mock.operations,
      customContext: validContext
    });

    // Verifica que nenhum dos IDs estáticos de INITIAL_AUDIT_LOGS (log-1, log-2, log-3, log-4) foi gravado
    for (const fakeLog of INITIAL_AUDIT_LOGS) {
      assert(!mock.store.has(`audit_logs/${fakeLog.id}`), `Log histórico fictício ${fakeLog.id} NÃO foi gravado`);
    }

    // Verifica que foi gravado exatamente 1 evento real de auditoria
    const auditEntries = Array.from(mock.store.entries()).filter(([k]) => k.startsWith('audit_logs/'));
    assert(auditEntries.length === 1, 'Exatamente 1 registro real de auditoria foi gerado');
    const auditData = auditEntries[0][1];
    assert(auditData.action === 'Carga de Dados de Demonstração', 'Ação de auditoria está correta');
    assert(auditData.category === 'SISTEMA', 'Categoria SISTEMA correta');
    assert(auditData.userId === validAdminUser.id, 'UID do administrador registrado no log');
    assert(result.auditStatus === 'registrado', 'Status da auditoria retornado como registrado');
  }

  // -----------------------------------------------------------------
  // 13. Proteção dos tokens do Portal do Cliente
  // -----------------------------------------------------------------
  console.log('\n13. Proteção dos tokens do Portal do Cliente');
  {
    const token1 = generateSecureDemoToken();
    const token2 = generateSecureDemoToken();

    assert(token1 !== token2, 'Tokens gerados são únicos');
    assert(token1.length >= 25, 'Comprimento criptográfico adequado do token');
    assert(token1.startsWith('demo_portal_'), 'Token possui namespace isolado de demonstração');

    const mock = createMockFirestore();
    await executeDemoSeed({
      confirmationText: 'DEMO',
      currentUser: validAdminUser,
      customOperations: mock.operations,
      customContext: validContext
    });

    const link1 = mock.store.get('portal_links/lnk-1');
    const link2 = mock.store.get('portal_links/lnk-2');

    assert(link1 !== undefined, 'Link de portal lnk-1 inserido');
    assert(link2 !== undefined, 'Link de portal lnk-2 inserido');
    assert(link1.token !== 'maria_souza_0000000', 'Token estático previsível foi substituído por token seguro');
    assert(link2.token !== 'techsolutions_5012345', 'Token estático previsível foi substituído por token seguro');
    assert(link1.token !== link2.token, 'Tokens entre links diferentes não colidem');
    assert(link1.token.startsWith('demo_portal_cli-1_'), 'Token do link 1 possui prefixo padronizado demo_portal_cli-1_');
    assert(link2.token.startsWith('demo_portal_cli-2_'), 'Token do link 2 possui prefixo padronizado demo_portal_cli-2_');
    assert(/^[a-zA-Z0-9_\-\.]{8,128}$/.test(link1.token), 'Token do link 1 compatível com regex de segurança do backend');
    assert(/^[a-zA-Z0-9_\-\.]{8,128}$/.test(link2.token), 'Token do link 2 compatível com regex de segurança do backend');
  }

  // -----------------------------------------------------------------
  // 14. Integridade das referências entre entidades (FKs válidas)
  // -----------------------------------------------------------------
  console.log('\n14. Integridade das referências entre entidades');
  {
    const clientIds = new Set(INITIAL_CLIENTS.map(c => c.id));
    const caseIds = new Set(INITIAL_CASES.map(c => c.id));
    const processIds = new Set(INITIAL_PROCESSES.map(p => p.id));

    // Casos -> Clientes
    for (const cs of INITIAL_CASES) {
      assert(clientIds.has(cs.clientId), `Caso ${cs.id} aponta para cliente válido ${cs.clientId}`);
    }

    // Processos -> Casos e Clientes
    for (const prc of INITIAL_PROCESSES) {
      assert(clientIds.has(prc.clientId), `Processo ${prc.id} aponta para cliente válido ${prc.clientId}`);
      if (prc.caseId) {
        assert(caseIds.has(prc.caseId), `Processo ${prc.id} aponta para caso válido ${prc.caseId}`);
      }
    }

    // Andamentos -> Processos
    for (const mov of INITIAL_MOVEMENTS) {
      assert(processIds.has(mov.processId), `Andamento ${mov.id} aponta para processo válido ${mov.processId}`);
    }

    // Links do Portal -> Processos e Clientes
    for (const lnk of INITIAL_PORTAL_LINKS) {
      assert(processIds.has(lnk.processId), `PortalLink ${lnk.id} aponta para processo válido ${lnk.processId}`);
      assert(clientIds.has(lnk.clientId), `PortalLink ${lnk.id} aponta para cliente válido ${lnk.clientId}`);
    }
  }

  // -----------------------------------------------------------------
  // 15. Tratamento de falha na gravação do log de auditoria
  // -----------------------------------------------------------------
  console.log('\n15. Tratamento de falha na gravação do log de auditoria');
  {
    const baseMock = createMockFirestore();
    const failingOperations: SeedFirestoreOperations = {
      ...baseMock.operations,
      setDoc: async (col: string, id: string, data: any, options?: any) => {
        if (col === 'audit_logs') {
          throw new Error('PERMISSION_DENIED: simulação de falha append-only no log');
        }
        return baseMock.operations.setDoc(col, id, data, options);
      }
    };

    const result = await executeDemoSeed({
      confirmationText: 'DEMO',
      currentUser: validAdminUser,
      customOperations: failingOperations,
      customContext: validContext
    });

    assert(result.success === true, 'Carga principal tem sucesso mesmo com falha no log');
    assert(result.auditStatus === 'pendente', 'Situação da auditoria retornada como pendente');
    assert(result.auditError !== undefined, 'auditError preenchido com a mensagem de erro');
    assert(result.failures.length > 0, 'Falha registrada na lista de observações');
  }

  // -----------------------------------------------------------------
  // 16. Bloqueio de execuções simultâneas (concurrency lock)
  // -----------------------------------------------------------------
  console.log('\n16. Bloqueio de execuções simultâneas (concurrency lock)');
  {
    const slowMock = createMockFirestore();
    const originalCommit = slowMock.operations.commitBatch;
    slowMock.operations.commitBatch = async (items) => {
      await new Promise(r => setTimeout(r, 60));
      return originalCommit(items);
    };

    // Dispara a primeira execução (que durará pelo menos 60ms)
    const promise1 = executeDemoSeed({
      confirmationText: 'DEMO',
      currentUser: validAdminUser,
      customOperations: slowMock.operations,
      customContext: validContext
    });

    // Dispara a segunda execução imediatamente em paralelo
    let secondFailed = false;
    let concurrencyErrorMsg = '';

    try {
      await executeDemoSeed({
        confirmationText: 'DEMO',
        currentUser: validAdminUser,
        customOperations: slowMock.operations,
        customContext: validContext
      });
    } catch (err: any) {
      secondFailed = true;
      concurrencyErrorMsg = err?.message || '';
    }

    const res1 = await promise1;

    assert(res1.success === true, 'Primeira execução conclui com sucesso');
    assert(secondFailed === true, 'Segunda execução disparada em paralelo foi bloqueada');
    assert(concurrencyErrorMsg.includes('já está em andamento'), 'Mensagem de erro explicita execução em andamento');
    assert(isSeedInProgress() === false, 'Trava é liberada após a conclusão da execução');
  }

  // -----------------------------------------------------------------
  // Resumo Final
  // -----------------------------------------------------------------
  console.log('\n===================================================================');
  console.log(`RESULTADO DA SUÍTE: ${passed} asserções passaram, ${failed} falharam.`);
  console.log('===================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch(err => {
  console.error('Erro fatal na execução da suíte:', err);
  process.exit(1);
});
