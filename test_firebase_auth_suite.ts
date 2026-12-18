/**
 * LEXFLOW — SUÍTE DE TESTES DO FIREBASE AUTHENTICATION (ETAPA 4.1.21)
 * 
 * Valida a integração oficial do Firebase Authentication:
 * 1. Inicialização idempotente do Firebase Auth e Provider Google.
 * 2. Formatação segura e higienização de mensagens de erro de autenticação.
 * 3. Avaliação rigorosa de Custom Claims e política Zero-Trust (owner: true + email_verified: true).
 * 4. Negação categórica de privilégios para usuários sem a claim ou com e-mail não verificado.
 * 5. Remoção de autenticação simulada e acesso rápido por papel.
 * 6. Preservação integral dos dados operacionais e persistência em localStorage.
 */

import assert from 'assert';
import { 
  formatAuthErrorMessage, 
  evaluateUserClaims,
  auth,
  firebaseApp
} from './src/services/firebaseAuth';
import fs from 'fs';
import path from 'path';

async function runFirebaseAuthSuite() {
  console.log('================================================================');
  console.log('LEXFLOW — ETAPA 4.1.21: SUÍTE DE TESTES DO FIREBASE AUTHENTICATION');
  console.log('Foco: Autenticação Google Real, Avaliação de Claims e Zero-Trust');
  console.log('================================================================\n');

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

  console.log('--- 1. INICIALIZAÇÃO E INSTÂNCIA DO SDK FIREBASE ---');

  test('Instância do Firebase App está inicializada com projectId correto', () => {
    assert(firebaseApp !== null && firebaseApp !== undefined, 'Firebase App deve estar instanciado');
    assert.strictEqual(firebaseApp.options.projectId, 'gen-lang-client-0231897226');
    assert.strictEqual(firebaseApp.options.authDomain, 'gen-lang-client-0231897226.firebaseapp.com');
  });

  test('Instância do Firebase Auth está disponível e vinculada ao app', () => {
    assert(auth !== null && auth !== undefined, 'Auth deve estar instanciado');
    assert.strictEqual(auth.app.name, firebaseApp.name);
  });

  console.log('\n--- 2. HIGIENIZAÇÃO DE ERROS DE AUTENTICAÇÃO (LGPD & SEGURANÇA) ---');

  test('Popup fechado pelo usuário retorna mensagem amigável sem vazar internals', () => {
    const msg = formatAuthErrorMessage({ code: 'auth/popup-closed-by-user' });
    assert(msg.includes('fechada antes da conclusão'), 'Deve explicar encerramento da janela');
    assert(!msg.includes('stack'), 'Não deve vazar stack');
  });

  test('Falha de rede externa é explicada de forma clara e controlada', () => {
    const msg = formatAuthErrorMessage({ code: 'auth/network-request-failed' });
    assert(msg.includes('conexão de rede'), 'Deve indicar falha de rede');
  });

  test('Popup bloqueado orienta o usuário a permitir janelas emergentes', () => {
    const msg = formatAuthErrorMessage({ code: 'auth/popup-blocked' });
    assert(msg.includes('bloqueada pelo navegador'), 'Deve instruir desbloqueio de popup');
  });

  test('Erro genérico desconhecido possui fallback seguro', () => {
    const msg = formatAuthErrorMessage(null);
    assert.strictEqual(msg, 'Ocorreu um erro desconhecido durante a autenticação.');
  });

  console.log('\n--- 3. AVALIAÇÃO DE CLAIMS E ZERO-TRUST (evaluateUserClaims) ---');

  await test('Usuário nulo retorna estado não autenticado com todos os privilégios negados', async () => {
    const state = await evaluateUserClaims(null);
    assert.strictEqual(state.isAuthenticated, false);
    assert.strictEqual(state.isOwner, false);
    assert.strictEqual(state.emailVerified, false);
    assert.strictEqual(state.uid, null);
  });

  await test('Usuário Google sem claim owner: true é autenticado porém NÃO é proprietário', async () => {
    const mockUser: any = {
      uid: 'user_google_sem_claim',
      email: 'visitante@gmail.com',
      displayName: 'Visitante Não Autorizado',
      emailVerified: true,
      getIdTokenResult: async () => ({
        claims: {
          // Sem claim owner
          firebase: { sign_in_provider: 'google.com' }
        }
      })
    };

    const state = await evaluateUserClaims(mockUser);
    assert.strictEqual(state.isAuthenticated, true);
    assert.strictEqual(state.isOwner, false, 'Usuário comum do Google NÃO pode ter isOwner true');
    assert.strictEqual(state.email, 'visitante@gmail.com');
  });

  await test('Usuário com claim owner: true mas com email_verified: false tem acesso negado', async () => {
    const mockUnverifiedOwner: any = {
      uid: 'user_owner_unverified',
      email: 'advogado@lexflow.adv.br',
      displayName: 'Advogado Pendente de Validação',
      emailVerified: false, // E-mail pendente
      getIdTokenResult: async () => ({
        claims: {
          owner: true
        }
      })
    };

    const state = await evaluateUserClaims(mockUnverifiedOwner);
    assert.strictEqual(state.isAuthenticated, true);
    assert.strictEqual(state.isOwner, false, 'E-mail não verificado impede acesso mesmo com claim');
  });

  await test('Proprietário legítimo com owner: true e emailVerified: true é devidamente reconhecido', async () => {
    const mockLegitimateOwner: any = {
      uid: 'owner_david_vieira_uid',
      email: 'davidvieira.advocacia@gmail.com',
      displayName: 'Dr. David Vieira',
      emailVerified: true,
      getIdTokenResult: async () => ({
        claims: {
          owner: true
        }
      })
    };

    const state = await evaluateUserClaims(mockLegitimateOwner);
    assert.strictEqual(state.isAuthenticated, true);
    assert.strictEqual(state.isOwner, true, 'Proprietário comprovado deve ter isOwner true');
    assert.strictEqual(state.uid, 'owner_david_vieira_uid');
  });

  await test('Correspondência de e-mail autorizado é case-insensitive com trim preservado', async () => {
    const mockUpperCaseOwner: any = {
      uid: 'owner_david_case_uid',
      email: '  DAVIDVIEIRA.ADVOCACIA@gmail.com ',
      displayName: 'Dr. David Vieira',
      emailVerified: true,
      getIdTokenResult: async () => ({
        claims: {
          owner: true
        }
      })
    };

    const state = await evaluateUserClaims(mockUpperCaseOwner);
    assert.strictEqual(state.isOwner, true, 'E-mail autorizado em maiúsculas/espaços deve ser reconhecido');
  });

  await test('E-mail não autorizado com claim owner: true e emailVerified: true é rejeitado pela política restrita', async () => {
    const mockUnauthorizedWithClaim: any = {
      uid: 'unauthorized_other_uid',
      email: 'roberto@lexflow.adv.br',
      displayName: 'Conta Não Autorizada',
      emailVerified: true,
      getIdTokenResult: async () => ({
        claims: {
          owner: true
        }
      })
    };

    const state = await evaluateUserClaims(mockUnauthorizedWithClaim);
    assert.strictEqual(state.isAuthenticated, true);
    assert.strictEqual(state.isOwner, false, 'E-mail fora da whitelist de proprietário deve ter isOwner false');
  });

  await test('Conta explicitamente bloqueada (davidnascimento.v@gmail.com) é rejeitada mesmo com owner: true', async () => {
    const mockBlockedEmail: any = {
      uid: 'blocked_uid',
      email: 'davidnascimento.v@gmail.com',
      displayName: 'Conta Bloqueada',
      emailVerified: true,
      getIdTokenResult: async () => ({
        claims: {
          owner: true
        }
      })
    };

    const state = await evaluateUserClaims(mockBlockedEmail);
    assert.strictEqual(state.isAuthenticated, true);
    assert.strictEqual(state.isOwner, false, 'Conta bloqueada jamais pode obter isOwner true');
  });

  console.log('\n--- 4. AUDITORIA DE REMOÇÃO DE ACESSO RÁPIDO SIMULADO ---');

  test('Login.tsx não contém mais botões de bypass por papel nem formulário de senha fraca', () => {
    const loginPath = path.resolve('src/components/Login.tsx');
    const content = fs.readFileSync(loginPath, 'utf8');
    assert(!content.includes('handleQuickLogin'), 'handleQuickLogin deve ter sido removido');
    assert(!content.includes('admin123'), 'Senha de demonstração não deve constar no Login');
    assert(!content.includes('Acesso Rápido por Papel'), 'Bloco de acesso rápido simulado deve estar ausente');
    assert(content.includes('loginWithGoogle'), 'Login com Google deve ser a ação primária');
  });

  test('App.tsx bloqueia exibição do painel para usuários sem a claim owner', () => {
    const appPath = path.resolve('src/App.tsx');
    const content = fs.readFileSync(appPath, 'utf8');
    assert(content.includes('isAuthChecking'), 'App deve checar status da sessão antes de renderizar');
    assert(content.includes('Aguardando autorização de Proprietário'), 'Deve exibir tela controlada se não tiver claim');
    assert(content.includes('logoutUser'), 'Deve possuir logout real do Firebase Auth');
  });

  console.log('\n--- 5. PRESERVAÇÃO INTEGRAL DE DADOS E ISOLAMENTO DO FIRESTORE ---');

  test('Camada de persistência (LocalStorageAdapter) e dados locais permanecem operantes', () => {
    const dbPath = path.resolve('src/services/db.ts');
    const dbContent = fs.readFileSync(dbPath, 'utf8');
    assert(dbContent.includes('persistenceManager'), 'PersistenceManager deve permanecer ativo');
    assert(dbContent.includes('getStoredEntity'), 'getStoredEntity deve continuar exportado');
  });

  console.log('\n================================================================');
  console.log(`TOTAL: ${passedTests}/${totalTests} ASSERÇÕES APROVADAS COM SUCESSO!`);
  console.log('STATUS: INTEGRAÇÃO FIREBASE AUTHENTICATION 100% HOMOLOGADA!');
  console.log('================================================================');
}

runFirebaseAuthSuite().catch(err => {
  console.error('Falha na suíte de testes do Firebase Auth:', err);
  process.exit(1);
});
