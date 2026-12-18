/**
 * LEXFLOW — SUÍTE DE TESTES UNITÁRIOS DO PROVISIONAMENTO DE PROPRIETÁRIO (ETAPA 4.1.25)
 * 
 * Validação rigorosa das salvaguardas reforçadas:
 * 1. Constante imutável de e-mail prioritário e rejeição de contas desqualificadas.
 * 2. Rejeição de usuário com disabled === true.
 * 3. Rejeição de e-mail não verificado e de provedores não-Google.
 * 4. Validação de projectId da instância Admin SDK (rejeição de projetos divergentes).
 * 5. Exigência estrita de DUPLA confirmação para gravação (apply === true E confirmEmail === PRIORITY_OWNER_EMAIL).
 * 6. Preservação integral de claims legítimas existentes.
 * 7. Garantia de que NENHUMA gravação (setCustomUserClaims) ocorre no modo de simulação (dry-run).
 * 8. Falha segura (fail-closed) na ausência de credenciais administrativas.
 * 
 * NOTA TÉCNICA: Todos os testes desta suíte são testes unitários em memória (isolados de rede).
 * Eles não acessam o Firebase real e não provam a conectividade administrativa em nuvem.
 */

import assert from 'assert';
import {
  EXPECTED_PROJECT_ID,
  PRIORITY_OWNER_EMAIL,
  DISQUALIFIED_EMAILS,
  mergeOwnerClaims,
  validateTargetAccount,
  initializeAdminSdk,
  runProvisioningFlow
} from './provision_owner_claim';

async function runProvisioningTestSuite() {
  console.log('================================================================');
  console.log('LEXFLOW — SUÍTE DE TESTES DE ENDURECIMENTO (ETAPA 4.1.25)');
  console.log('Foco: Salvaguardas Reforçadas, Dupla Confirmação e Validação de Projeto');
  console.log('Tipo: Testes Unitários em Memória (Sem dependência de rede externa)');
  console.log('================================================================\n');

  let totalTests = 0;
  let passedTests = 0;

  async function test(description: string, fn: () => void | Promise<void>) {
    totalTests++;
    try {
      await fn();
      passedTests++;
      console.log(`  ✅ [PASS ${totalTests}] ${description}`);
    } catch (err: any) {
      console.error(`  ❌ [FAIL ${totalTests}] ${description}`);
      console.error(err);
      process.exit(1);
    }
  }

  console.log('--- 1. PARÂMETROS IMUTÁVEIS E FILTROS DE CONTA ---');

  await test('Projeto esperado é fixado estritamente em gen-lang-client-0231897226', () => {
    assert.strictEqual(EXPECTED_PROJECT_ID, 'gen-lang-client-0231897226');
  });

  await test('Conta prioritária é fixada na constante imutável davidvieira.advocacia@gmail.com', () => {
    assert.strictEqual(PRIORITY_OWNER_EMAIL, 'davidvieira.advocacia@gmail.com');
  });

  await test('Conta davidnascimento.v@gmail.com está expressamente desqualificada', () => {
    assert(DISQUALIFIED_EMAILS.includes('davidnascimento.v@gmail.com'));
  });

  console.log('\n--- 2. VALIDAÇÃO DE CONTA E REQUISITOS ZERO-TRUST ---');

  await test('Rejeição de qualquer e-mail que divirja da constante prioritária', () => {
    const mockUser: any = {
      uid: 'user_outro_email',
      email: 'outro.advogado@gmail.com',
      emailVerified: true,
      disabled: false,
      providerData: [{ providerId: 'google.com' }]
    };
    const res = validateTargetAccount(mockUser);
    assert.strictEqual(res.valid, false);
    assert(res.reason?.includes('não corresponde à conta prioritária'));
  });

  await test('Rejeição expressa da conta desqualificada davidnascimento.v@gmail.com', () => {
    const mockUser: any = {
      uid: 'user_desqualificado',
      email: 'davidnascimento.v@gmail.com',
      emailVerified: true,
      disabled: false,
      providerData: [{ providerId: 'google.com' }]
    };
    const res = validateTargetAccount(mockUser);
    assert.strictEqual(res.valid, false);
  });

  await test('Rejeição categórica de usuário com disabled === true (conta desativada)', () => {
    const mockUser: any = {
      uid: 'user_disabled',
      email: 'davidvieira.advocacia@gmail.com',
      emailVerified: true,
      disabled: true, // Conta desativada
      providerData: [{ providerId: 'google.com' }]
    };
    const res = validateTargetAccount(mockUser);
    assert.strictEqual(res.valid, false);
    assert(res.reason?.includes('desativada') || res.reason?.includes('disabled === true'));
  });

  await test('Rejeição de conta prioritária com e-mail não verificado (email_verified === false)', () => {
    const mockUser: any = {
      uid: 'user_unverified',
      email: 'davidvieira.advocacia@gmail.com',
      emailVerified: false,
      disabled: false,
      providerData: [{ providerId: 'google.com' }]
    };
    const res = validateTargetAccount(mockUser);
    assert.strictEqual(res.valid, false);
    assert(res.reason?.includes('email_verified = false'));
  });

  await test('Rejeição de conta prioritária sem provedor oficial google.com', () => {
    const mockUser: any = {
      uid: 'user_non_google',
      email: 'davidvieira.advocacia@gmail.com',
      emailVerified: true,
      disabled: false,
      providerData: [{ providerId: 'password' }]
    };
    const res = validateTargetAccount(mockUser);
    assert.strictEqual(res.valid, false);
    assert(res.reason?.includes('google.com'));
  });

  await test('Conta prioritária ativa, verificada e com Google é devidamente aprovada', () => {
    const mockUser: any = {
      uid: 'uid_prioritario_valido',
      email: 'davidvieira.advocacia@gmail.com',
      emailVerified: true,
      disabled: false,
      providerData: [{ providerId: 'google.com' }],
      customClaims: { existingRole: 'advogado' }
    };
    const res = validateTargetAccount(mockUser);
    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.user?.uid, 'uid_prioritario_valido');
    assert.strictEqual(res.user?.disabled, false);
    assert.strictEqual(res.user?.targetClaims.owner, true);
    assert.strictEqual(res.user?.targetClaims.existingRole, 'advogado');
  });

  console.log('\n--- 3. FUSÃO SEGURA DE CLAIMS (PRESERVAÇÃO INTEGRAL) ---');

  await test('Preserva claims existentes e altera estritamente owner: true', () => {
    const existing = {
      tenant: 'lexflow-vix',
      oabNumber: '99999/ES',
      specialty: 'civel'
    };
    const merged = mergeOwnerClaims(existing);
    assert.strictEqual(merged.owner, true);
    assert.strictEqual(merged.tenant, 'lexflow-vix');
    assert.strictEqual(merged.oabNumber, '99999/ES');
    assert.strictEqual(merged.specialty, 'civel');
    assert.strictEqual(Object.keys(merged).length, 4);
    assert.strictEqual(merged.admin, undefined);
  });

  console.log('\n--- 4. VALIDAÇÃO DE PROJECT_ID E FAIL-CLOSED ---');

  await test('Rejeição imediata se a instância do Admin SDK apontar para outro projectId', async () => {
    const mockAuthWrongProject: any = {
      app: { options: { projectId: 'outro-projeto-hospedeiro-255159436861' } },
      getUserByEmail: async () => ({})
    };

    const flowResult = await runProvisioningFlow({
      apply: true,
      confirmEmail: PRIORITY_OWNER_EMAIL,
      authInstance: mockAuthWrongProject
    });

    assert.strictEqual(flowResult.success, false);
    assert(flowResult.message.includes('Projeto Firebase divergente'));
    assert(flowResult.message.includes(EXPECTED_PROJECT_ID));
  });

  await test('Inicialização do SDK falha de forma segura sem credenciais válidas', () => {
    const initRes = initializeAdminSdk('/chave_inexistente.json');
    assert.strictEqual(initRes.success, false);
    assert.strictEqual(initRes.projectId, EXPECTED_PROJECT_ID);
  });

  console.log('\n--- 5. SALVAGUARDAS DE DUPLA CONFIRMAÇÃO E MODO SIMULAÇÃO ---');

  await test('Chamada sem argumentos roda em modo simulação e NÃO grava claims', async () => {
    let writeCalled = false;
    const mockAuth: any = {
      app: { options: { projectId: EXPECTED_PROJECT_ID } },
      getUserByEmail: async () => ({
        uid: 'uid_test_123',
        email: PRIORITY_OWNER_EMAIL,
        emailVerified: true,
        disabled: false,
        providerData: [{ providerId: 'google.com' }]
      }),
      setCustomUserClaims: async () => { writeCalled = true; }
    };

    const flowResult = await runProvisioningFlow({
      authInstance: mockAuth
      // Sem apply, sem confirmEmail
    });

    assert.strictEqual(flowResult.success, true);
    assert.strictEqual(flowResult.dryRun, true);
    assert.strictEqual(writeCalled, false, 'Modo simulação NUNCA deve chamar setCustomUserClaims');
    assert(flowResult.message.includes('[SIMULAÇÃO / DRY-RUN]'));
  });

  await test('Passagem de apply: true SEM confirmEmail é categoricamente RECUSADA (success: false) e NÃO grava', async () => {
    let writeCalled = false;
    const mockAuth: any = {
      app: { options: { projectId: EXPECTED_PROJECT_ID } },
      getUserByEmail: async () => ({
        uid: 'uid_test_123',
        email: PRIORITY_OWNER_EMAIL,
        emailVerified: true,
        disabled: false,
        providerData: [{ providerId: 'google.com' }]
      }),
      setCustomUserClaims: async () => { writeCalled = true; }
    };

    const flowResult = await runProvisioningFlow({
      apply: true,
      confirmEmail: undefined, // Confirmação ausente
      authInstance: mockAuth
    });

    assert.strictEqual(flowResult.success, false, 'Deve retornar success: false');
    assert.strictEqual(flowResult.dryRun, true, 'Deve manter dryRun: true');
    assert.strictEqual(writeCalled, false, 'Sem confirmação literal do e-mail, gravação não pode ocorrer');
    assert(flowResult.message.includes('GRAVAÇÃO RECUSADA'), 'Deve emitir mensagem explícita de recusa');
  });

  await test('Passagem de confirmEmail divergente é categoricamente RECUSADA (success: false) e NÃO grava', async () => {
    let writeCalled = false;
    const mockAuth: any = {
      app: { options: { projectId: EXPECTED_PROJECT_ID } },
      getUserByEmail: async () => ({
        uid: 'uid_test_123',
        email: PRIORITY_OWNER_EMAIL,
        emailVerified: true,
        disabled: false,
        providerData: [{ providerId: 'google.com' }]
      }),
      setCustomUserClaims: async () => { writeCalled = true; }
    };

    const flowResult = await runProvisioningFlow({
      apply: true,
      confirmEmail: 'email_diferente@gmail.com', // Confirmação divergente
      authInstance: mockAuth
    });

    assert.strictEqual(flowResult.success, false, 'Deve retornar success: false');
    assert.strictEqual(flowResult.dryRun, true, 'Deve manter dryRun: true');
    assert.strictEqual(writeCalled, false, 'Com e-mail divergente, gravação deve ser bloqueada');
    assert(flowResult.message.includes('GRAVAÇÃO RECUSADA'), 'Deve emitir mensagem explícita de recusa');
  });

  await test('Gravação real é permitida SOMENTE quando apply: true E confirmEmail coincidem exatamente', async () => {
    let writeCalled = false;
    let claimsWritten: any = null;
    let targetUidWritten: string | null = null;

    const mockAuth: any = {
      app: { options: { projectId: EXPECTED_PROJECT_ID } },
      getUserByEmail: async () => ({
        uid: 'uid_autorizado_final',
        email: PRIORITY_OWNER_EMAIL,
        emailVerified: true,
        disabled: false,
        providerData: [{ providerId: 'google.com' }],
        customClaims: { existingRole: 'advogado' }
      }),
      setCustomUserClaims: async (uid: string, claims: any) => {
        writeCalled = true;
        targetUidWritten = uid;
        claimsWritten = claims;
      }
    };

    const flowResult = await runProvisioningFlow({
      apply: true,
      confirmEmail: PRIORITY_OWNER_EMAIL, // Ambas as condições satisfeitas
      authInstance: mockAuth
    });

    assert.strictEqual(flowResult.success, true);
    assert.strictEqual(flowResult.dryRun, false);
    assert.strictEqual(writeCalled, true);
    assert.strictEqual(targetUidWritten, 'uid_autorizado_final');
    assert.strictEqual(claimsWritten.owner, true);
    assert.strictEqual(claimsWritten.existingRole, 'advogado');
  });

  console.log('\n================================================================');
  console.log(`TOTAL: ${passedTests}/${totalTests} ASSERÇÕES APROVADAS COM SUCESSO!`);
  console.log('STATUS: TODAS AS SALVAGUARDAS DA ETAPA 4.1.25 HOMOLOGADAS 100%!');
  console.log('================================================================');
}

runProvisioningTestSuite().catch(err => {
  console.error('Falha na suíte de testes de provisionamento:', err);
  process.exit(1);
});
