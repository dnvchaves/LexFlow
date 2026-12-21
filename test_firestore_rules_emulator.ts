import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import fs from 'fs';
import path from 'path';

const PROJECT_ID = 'lexflow-local-test';
const PRIORITY_OWNER_EMAIL = 'davidvieira.advocacia@gmail.com';

async function runEmulatorTestSuite() {
  console.log('================================================================');
  console.log('LEXFLOW — ETAPA 4.1.17: SUITE DE TESTES DINÂMICOS NO FIRESTORE EMULATOR');
  console.log('Foco: Hardening de Regras, Isolamento de Credenciais e Limites de Confiança');
  console.log('Biblioteca: @firebase/rules-unit-testing');
  console.log('Alvo: firestore.rules');
  console.log('================================================================\n');

  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  if (!fs.existsSync(rulesPath)) {
    console.error('❌ [FAIL] Arquivo firestore.rules não encontrado.');
    process.exit(1);
  }
  const rules = fs.readFileSync(rulesPath, 'utf8');

  const hostPort = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8085').split(':');
  console.log(`[Config] Host do emulador Firestore: ${hostPort.join(':')}`);

  let testEnv;
  try {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        host: hostPort[0],
        port: parseInt(hostPort[1], 10),
        rules: rules
      }
    });
    console.log('✅ Ambiente de testes do Firestore inicializado com sucesso.');
  } catch (err: any) {
    console.error('❌ Falha ao conectar ao emulador do Firestore:');
    console.error(err.message || err);
    process.exit(1);
  }

  let totalAssertions = 0;
  let passedAssertions = 0;

  function countPass(msg: string) {
    totalAssertions++;
    passedAssertions++;
    console.log(`  ✅ [PASS ${totalAssertions}] ${msg}`);
  }

  try {
    // -------------------------------------------------------------
    // CONTEXTOS DE TESTE
    // -------------------------------------------------------------
    // 1. Não Autenticado
    const unauthedDb = testEnv.unauthenticatedContext().firestore();
    
    // 2. Cliente Externo (sem claims de proprietário)
    const clientUserDb = testEnv.authenticatedContext('client_maria_souza', {
      email: 'maria.souza@email.com',
      email_verified: true,
      role: 'Cliente'
    }).firestore();

    // 3. Usuário com alegação legada de Administrador no payload mas SEM a custom claim 'owner: true'
    const legacyRoleAdminDb = testEnv.authenticatedContext('user_fake_admin', {
      email: 'fakeadmin@lexflow.test',
      email_verified: true,
      role: 'Administrador' // Teste contra spoofing de role
    }).firestore();

    // 4. Usuário com claim 'owner: true' mas com e-mail NÃO verificado (email_verified: false)
    const unverifiedOwnerDb = testEnv.authenticatedContext('owner_unverified', {
      email: PRIORITY_OWNER_EMAIL,
      owner: true,
      email_verified: false // Teste de bloqueio de conta pendente de validação
    }).firestore();

    // 5. Usuário tentando explorar UID legado sem claim criptográfica
    const spoofedUidDb = testEnv.authenticatedContext('lexflow_owner_uid', {
      email: 'attacker@lexflow.test',
      email_verified: true
    }).firestore();

    // 6. Claim de proprietário com e-mail verificado, mas diferente do e-mail autorizado.
    const wrongEmailOwnerDb = testEnv.authenticatedContext('owner_wrong_email', {
      email: 'roberto@lexflow.adv.br',
      owner: true,
      email_verified: true
    }).firestore();

    // 7. Proprietário legítimo: claim, e-mail verificado e e-mail prioritário coincidentes.
    const legitimateOwnerDb = testEnv.authenticatedContext('owner_david_vieira', {
      email: PRIORITY_OWNER_EMAIL,
      owner: true,
      email_verified: true
    }).firestore();

    // =============================================================
    // GRUPO 1: REJEIÇÃO ANÔNIMA / ZERO-TRUST (SEM AUTENTICAÇÃO)
    // =============================================================
    console.log('\n--- 1. TESTES DE REJEIÇÃO ANÔNIMA (ZERO-TRUST) ---');
    await assertFails(unauthedDb.collection('clients').doc('cli-1').get());
    countPass('Rejeição de leitura anônima em /clients');

    await assertFails(unauthedDb.collection('processes').doc('prc-1').get());
    countPass('Rejeição de leitura anônima em /processes');

    await assertFails(unauthedDb.collection('financial_transactions').doc('trn-1').get());
    countPass('Rejeição de leitura anônima em /financial_transactions');

    await assertFails(unauthedDb.collection('portal_links').doc('lnk-1').get());
    countPass('Rejeição de leitura anônima em /portal_links');

    await assertFails(unauthedDb.collection('audit_logs').doc('log-1').get());
    countPass('Rejeição de leitura anônima em /audit_logs');

    await assertFails(unauthedDb.collection('cases').doc('case-1').get());
    countPass('Rejeição de leitura anônima em /cases');

    await assertFails(unauthedDb.collection('pje_credentials').doc('cred-1').get());
    countPass('Rejeição de leitura anônima em /pje_credentials');

    await assertFails(unauthedDb.collection('clients').doc('cli-fake').set({ name: 'Hacker' }));
    countPass('Rejeição de escrita anônima em /clients');

    await assertFails(unauthedDb.collection('unmapped_collection').doc('foo').set({ secret: 'bar' }));
    countPass('Rejeição de escrita anônima em coleção não mapeada (Default Deny)');

    // =============================================================
    // GRUPO 2: REJEIÇÃO DE CLIENTES EXTERNOS E TOKENS INSUFICIENTES (HARDENING)
    // =============================================================
    console.log('\n--- 2. TESTES DE HARDENING DE REGRAS E TOKENS INSUFICIENTES ---');
    await assertFails(clientUserDb.collection('clients').doc('cli-1').get());
    countPass('Rejeição de leitura direta por cliente externo em /clients');

    await assertFails(clientUserDb.collection('processes').doc('prc-1').get());
    countPass('Rejeição de leitura direta por cliente externo em /processes');

    await assertFails(clientUserDb.collection('financial_transactions').doc('trn-1').get());
    countPass('Rejeição de leitura de finanças por cliente externo (Sigilo Absoluto)');

    await assertFails(clientUserDb.collection('portal_links').doc('lnk-1').get());
    countPass('Rejeição de leitura de tokens do portal por cliente externo');

    // Hardening contra spoofing de role="Administrador"
    await assertFails(legacyRoleAdminDb.collection('clients').doc('cli-1').get());
    countPass('Rejeição de usuário com role="Administrador" sem claim owner:true (Prevenção de Spoofing)');

    // Hardening contra e-mail não verificado
    await assertFails(unverifiedOwnerDb.collection('clients').doc('cli-1').get());
    countPass('Rejeição de proprietário com email_verified=false (Exigência de Autenticação Segura)');

    // Hardening contra ataque de UID estático legado
    await assertFails(spoofedUidDb.collection('clients').doc('cli-1').get());
    countPass('Rejeição de requisição com UID legado sem claim criptográfica owner:true');

    await assertFails(wrongEmailOwnerDb.collection('clients').doc('cli-1').get());
    countPass('Rejeição de owner:true com e-mail diferente do proprietário autorizado');

    // =============================================================
    // GRUPO 3: ISOLAMENTO TOTAL DE CREDENCIAIS (RESTRIÇÃO NO SDK CLIENTE)
    // =============================================================
    console.log('\n--- 3. ISOLAMENTO ESTRITO DE CREDENCIAIS PJE (ZERO CLIENT ACCESS) ---');
    // Nem mesmo o proprietário legítimo pode ler ou gravar credenciais pelo SDK do navegador!
    await assertFails(legitimateOwnerDb.collection('pje_credentials').doc('cred-owner').get());
    countPass('Rejeição de leitura direta de credenciais PJe pelo SDK cliente do Proprietário');

    await assertFails(legitimateOwnerDb.collection('pje_credentials').doc('cred-owner').set({
      court: 'TJES',
      password: 'cleartext_password_leak'
    }));
    countPass('Rejeição de escrita direta de credenciais PJe pelo SDK cliente do Proprietário');

    await assertFails(clientUserDb.collection('pje_credentials').doc('cred-owner').get());
    countPass('Rejeição de leitura de credenciais PJe por clientes externos');

    // =============================================================
    // GRUPO 4: OPERAÇÕES AUTORIZADAS PARA O PROPRIETÁRIO COM CLAIM
    // =============================================================
    console.log('\n--- 4. AUTORIZAÇÃO OPERACIONAL PARA PROPRIETÁRIO COM CUSTOM CLAIM ---');
    await assertSucceeds(legitimateOwnerDb.collection('clients').doc('cli-hardened-owner').set({
      id: 'cli-hardened-owner',
      type: 'PF',
      name: 'Cliente Teste Hardening',
      document: '111.222.333-44',
      email: 'cliente@teste.com',
      phone: '(31) 98888-0000',
      whatsapp: '(31) 98888-0000',
      createdAt: new Date().toISOString()
    }));
    countPass('Permissão de gravação de clientes para o proprietário com claim verificada');

    await assertSucceeds(legitimateOwnerDb.collection('clients').doc('cli-hardened-owner').get());
    countPass('Permissão de leitura de clientes para o proprietário com claim verificada');

    await assertSucceeds(legitimateOwnerDb.collection('processes').doc('prc-hardened-owner').set({
      id: 'prc-hardened-owner',
      number: '0001111-22.2026.8.08.0001',
      clientId: 'cli-hardened-owner',
      area: 'Cível',
      court: 'TJMG',
      office: '1ª Vara Cível',
      comarca: 'Belo Horizonte',
      clientPolo: 'Ativo',
      contraryParty: 'Parte Contrária Teste',
      responsibleLawyerId: 'owner_david_vieira',
      responsibleLawyerName: 'Advogado Proprietário',
      distributionDate: '2026-10-01',
      status: 'Em andamento',
      priority: 'Média',
      confidential: false,
      createdAt: new Date().toISOString()
    }));
    countPass('Permissão de gravação de processo judicial para o proprietário');

    await assertSucceeds(legitimateOwnerDb.collection('cases').doc('case-hardened-owner').set({
      id: 'case-hardened-owner',
      code: 'CAS-2026-HARDEN',
      title: 'Caso com Hardening no Emulador',
      clientId: 'cli-hardened-owner',
      responsibleLawyerId: 'owner_david_vieira',
      area: 'Cível',
      status: 'Ativo',
      priority: 'Alta',
      startDate: '2026-10-01',
      createdAt: new Date().toISOString()
    }));
    countPass('Permissão de gravação de pasta do caso para o proprietário');

    await assertSucceeds(legitimateOwnerDb.collection('financial_transactions').doc('trn-hardened-owner').set({
      id: 'trn-hardened-owner',
      type: 'receita',
      description: 'Honorários Iniciais',
      category: 'Honorários',
      value: 6500.00,
      dueDate: '2026-10-30',
      status: 'Pendente',
      registeredByUserId: 'owner_david_vieira',
      createdAt: new Date().toISOString()
    }));
    countPass('Permissão de gestão financeira para o proprietário em /financial_transactions');

    await assertSucceeds(legitimateOwnerDb.collection('portal_links').doc('lnk-hardened-owner').set({
      id: 'lnk-hardened-owner',
      processId: 'prc-hardened-owner',
      clientId: 'cli-hardened-owner',
      token: 'hash_sha256_mock_token_123',
      isActive: true,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86400000 * 30).toISOString(),
      accessCount: 0
    }));
    countPass('Permissão de emissão e controle de links de portal pelo proprietário');

    // =============================================================
    // GRUPO 5: IMUTABILIDADE DA TRILHA DE AUDITORIA (APPEND-ONLY)
    // =============================================================
    console.log('\n--- 5. TESTES DE IMUTABILIDADE DE AUDITORIA (APPEND-ONLY) ---');
    const logId = 'log-audit-hardened-1';
    await assertSucceeds(legitimateOwnerDb.collection('audit_logs').doc(logId).set({
      id: logId,
      userId: 'owner_david_vieira',
      userName: 'Advogado Proprietário',
      userRole: 'Administrador',
      action: 'Auditoria de Hardening Etapa 4.1.17',
      entity: 'Segurança',
      entityId: 'sec-rule-01',
      details: 'Log gravado no teste dinâmico do emulador.',
      timestamp: new Date().toISOString()
    }));
    countPass('Gravação de log de auditoria autorizada para o proprietário (create permitido)');

    await assertSucceeds(legitimateOwnerDb.collection('audit_logs').doc(logId).get());
    countPass('Leitura de log de auditoria autorizada para o proprietário (read permitido)');

    // Imutabilidade estrita via Firestore Rules
    await assertFails(legitimateOwnerDb.collection('audit_logs').doc(logId).update({
      details: 'Tentativa de adulterar ou apagar rastro de auditoria'
    }));
    countPass('Imutabilidade comprovada: alteração de audit_log rejeitada categoricamente (update false)');

    await assertFails(legitimateOwnerDb.collection('audit_logs').doc(logId).delete());
    countPass('Imutabilidade comprovada: exclusão de audit_log rejeitada categoricamente (delete false)');

    // =============================================================
    // GRUPO 6: DEFAULT DENY EM SUPERFÍCIES NÃO MAPEADAS
    // =============================================================
    console.log('\n--- 6. REJEIÇÃO EM SUPERFÍCIES NÃO MAPEADAS (DEFAULT DENY) ---');
    await assertFails(legitimateOwnerDb.collection('non_existent_collection').doc('doc-x').set({ leak: true }));
    countPass('Coleção desconhecida rejeitada para o proprietário (Default Deny estrito)');

    console.log('\n================================================================');
    console.log(`TOTAL: ${passedAssertions}/${totalAssertions} ASSERÇÕES DINÂMICAS EXECUTADAS E APROVADAS NO EMULADOR`);
    console.log('STATUS: HARDENING DE REGRAS E LIMITES DE CONFIANÇA 100% HOMOLOGADO DINAMICAMENTE!');
    console.log('================================================================');
  } finally {
    if (testEnv) {
      await testEnv.cleanup();
    }
  }
}

runEmulatorTestSuite().catch(err => {
  console.error('❌ Erro na execução da suite:', err);
  process.exit(1);
});

