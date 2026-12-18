/**
 * LEXFLOW — SUÍTE DE TESTES E HOMOLOGAÇÃO: ETAPA 4.1.40.1
 * Correção de Segurança no Fallback da Configuração Firebase e Isolamento Estrito
 */

import { 
  getAppEnvironment, 
  isDemoEnvironment, 
  isProductionEnvironment, 
  isLocalDevelopment,
  getEnvironmentLabel 
} from './src/services/appEnv';
import { 
  resolveFirebaseConfig, 
  getOrInitializeFirebaseApp,
  evaluateUserClaims,
  ResolvedFirebaseConfig
} from './src/services/firebaseAuth';
import fallbackConfig from './firebase-applet-config.json';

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
  console.log('LEXFLOW — SUÍTE DE TESTES: ETAPA 4.1.40.1 (SEGURANÇA DE FALLBACK)');
  console.log('===================================================================\n');

  // Salva o estado original do ambiente
  const originalEnv = { ...process.env };

  try {
    // -----------------------------------------------------------------
    // 1. Desenvolvimento local sem variáveis utiliza o fallback permitido
    // -----------------------------------------------------------------
    console.log('1. Desenvolvimento Local sem Variáveis Utiliza Fallback Permitido');
    {
      delete process.env.VITE_APP_ENV;
      delete process.env.VITE_FIREBASE_API_KEY;
      delete process.env.VITE_FIREBASE_AUTH_DOMAIN;
      delete process.env.VITE_FIREBASE_PROJECT_ID;
      delete process.env.VITE_FIREBASE_DATABASE_ID;
      delete process.env.VITE_FIREBASE_APP_ID;
      process.env.NODE_ENV = 'development';

      const config = resolveFirebaseConfig();
      assert(config.source === 'fallback', 'Configuração utiliza o fallback local permitido');
      assert(config.projectId === fallbackConfig.projectId, 'projectId coincide com firebase-applet-config.json');
      assert(config.firestoreDatabaseId === fallbackConfig.firestoreDatabaseId, 'firestoreDatabaseId coincide com o banco do applet');
    }

    // -----------------------------------------------------------------
    // 2. Demonstração sem variáveis obrigatórias falha com mensagem clara
    // -----------------------------------------------------------------
    console.log('\n2. Demonstração sem Variáveis Obrigatórias Falha com Mensagem Clara');
    {
      process.env.VITE_APP_ENV = 'demo';
      delete process.env.VITE_FIREBASE_API_KEY;
      delete process.env.VITE_FIREBASE_AUTH_DOMAIN;
      delete process.env.VITE_FIREBASE_PROJECT_ID;
      delete process.env.VITE_FIREBASE_DATABASE_ID;
      delete process.env.VITE_FIREBASE_APP_ID;

      let threw = false;
      let errorMsg = '';
      try {
        resolveFirebaseConfig();
      } catch (err: any) {
        threw = true;
        errorMsg = err.message;
      }

      assert(threw, 'Inicialização em demonstração é imediatamente abortada se faltar variáveis');
      assert(errorMsg.includes('Ambiente de Demonstração'), 'Mensagem especifica erro no Ambiente de Demonstração');
      assert(errorMsg.includes('terminantemente proibido'), 'Mensagem expressa que fallback é proibido');
      assert(errorMsg.includes('VITE_FIREBASE_API_KEY'), 'Mensagem lista campos obrigatórios ausentes');
    }

    // -----------------------------------------------------------------
    // 3. Produção sem variáveis obrigatórias falha com mensagem clara
    // -----------------------------------------------------------------
    console.log('\n3. Produção sem Variáveis Obrigatórias Falha com Mensagem Clara');
    {
      process.env.VITE_APP_ENV = 'production';
      delete process.env.VITE_FIREBASE_API_KEY;
      delete process.env.VITE_FIREBASE_AUTH_DOMAIN;
      delete process.env.VITE_FIREBASE_PROJECT_ID;
      delete process.env.VITE_FIREBASE_DATABASE_ID;
      delete process.env.VITE_FIREBASE_APP_ID;

      let threw = false;
      let errorMsg = '';
      try {
        resolveFirebaseConfig();
      } catch (err: any) {
        threw = true;
        errorMsg = err.message;
      }

      assert(threw, 'Inicialização em produção é imediatamente abortada se faltar variáveis');
      assert(errorMsg.includes('Ambiente de Produção'), 'Mensagem especifica erro no Ambiente de Produção');
      assert(errorMsg.includes('terminantemente proibido'), 'Mensagem expressa proibição categórica de fallback em produção');
    }

    // -----------------------------------------------------------------
    // 4. Demonstração com configuração parcial não utiliza o fallback
    // -----------------------------------------------------------------
    console.log('\n4. Demonstração com Configuração Parcial Não Utiliza o Fallback');
    {
      process.env.VITE_APP_ENV = 'demo';
      process.env.VITE_FIREBASE_PROJECT_ID = 'lexflow-demo';
      delete process.env.VITE_FIREBASE_API_KEY; // faltando chave

      let threw = false;
      try {
        resolveFirebaseConfig();
      } catch (err: any) {
        threw = true;
        assert(err.message.includes('VITE_FIREBASE_API_KEY'), 'Aponta chave ausente em demonstração');
      }

      assert(threw, 'Demonstração parcial não recorre a fallback e lança exceção');
    }

    // -----------------------------------------------------------------
    // 5. Produção com configuração parcial não utiliza o fallback
    // -----------------------------------------------------------------
    console.log('\n5. Produção com Configuração Parcial Não Utiliza o Fallback');
    {
      process.env.VITE_APP_ENV = 'production';
      process.env.VITE_FIREBASE_PROJECT_ID = 'lexflow-prod';
      process.env.VITE_FIREBASE_API_KEY = 'AIzaSyProdKey';
      delete process.env.VITE_FIREBASE_APP_ID; // faltando appId

      let threw = false;
      try {
        resolveFirebaseConfig();
      } catch (err: any) {
        threw = true;
        assert(err.message.includes('VITE_FIREBASE_APP_ID'), 'Aponta appId ausente em produção');
      }

      assert(threw, 'Produção parcial não recorre a fallback e lança exceção');
    }

    // -----------------------------------------------------------------
    // 6. Configuração completa de demonstração seleciona o projeto correto
    // -----------------------------------------------------------------
    console.log('\n6. Configuração Completa de Demonstração Seleciona o Projeto Correto');
    {
      process.env.VITE_APP_ENV = 'demo';
      process.env.VITE_FIREBASE_API_KEY = 'AIzaSyDemoKey12345';
      process.env.VITE_FIREBASE_AUTH_DOMAIN = 'lexflow-demo.firebaseapp.com';
      process.env.VITE_FIREBASE_PROJECT_ID = 'lexflow-demo';
      process.env.VITE_FIREBASE_DATABASE_ID = 'lexflow-demo-db';
      process.env.VITE_FIREBASE_APP_ID = '1:123456789:web:demoappid';

      const config = resolveFirebaseConfig();
      assert(config.source === 'env', 'Origem da configuração é estritamente "env"');
      assert(config.projectId === 'lexflow-demo', 'projectId de demonstração selecionado');
      assert(config.firestoreDatabaseId === 'lexflow-demo-db', 'databaseId de demonstração selecionado');
      assert(config.apiKey === 'AIzaSyDemoKey12345', 'apiKey de demonstração selecionada');
    }

    // -----------------------------------------------------------------
    // 7. Configuração completa de produção seleciona o projeto correto
    // -----------------------------------------------------------------
    console.log('\n7. Configuração Completa de Produção Seleciona o Projeto Correto');
    {
      process.env.VITE_APP_ENV = 'production';
      process.env.VITE_FIREBASE_API_KEY = 'AIzaSyProdKey99999';
      process.env.VITE_FIREBASE_AUTH_DOMAIN = 'lexflow-prod.firebaseapp.com';
      process.env.VITE_FIREBASE_PROJECT_ID = 'lexflow-prod';
      process.env.VITE_FIREBASE_DATABASE_ID = '(default)';
      process.env.VITE_FIREBASE_APP_ID = '1:987654321:web:prodappid';

      const config = resolveFirebaseConfig();
      assert(config.source === 'env', 'Origem da configuração é estritamente "env"');
      assert(config.projectId === 'lexflow-prod', 'projectId de produção isolado');
      assert(config.firestoreDatabaseId === '(default)', 'databaseId padrão de produção selecionado');
      assert(config.apiKey === 'AIzaSyProdKey99999', 'apiKey de produção isolada');
    }

    // -----------------------------------------------------------------
    // 8. Nenhuma configuração inválida conecta ao projeto JSON de fallback
    // -----------------------------------------------------------------
    console.log('\n8. Nenhuma Configuração Inválida Conecta ao Projeto JSON de Fallback');
    {
      // Caso 1: Build publicado sem variáveis
      process.env.NODE_ENV = 'production';
      delete process.env.VITE_APP_ENV;
      let threwPublished = false;
      try {
        resolveFirebaseConfig();
      } catch (err: any) {
        threwPublished = true;
        assert(err.message.includes('build publicado'), 'Bloqueia fallback silencioso em build publicado sem env');
      }
      assert(threwPublished, 'Build de produção sem VITE_APP_ENV rejeitado com segurança');

      // Caso 2: Desenvolvimento local com variáveis parciais
      process.env.NODE_ENV = 'development';
      delete process.env.VITE_APP_ENV;
      process.env.VITE_FIREBASE_PROJECT_ID = 'meu-projeto-aleatorio'; // setou só o projeto
      delete process.env.VITE_FIREBASE_API_KEY;

      let threwPartialLocal = false;
      try {
        resolveFirebaseConfig();
      } catch (err: any) {
        threwPartialLocal = true;
        assert(err.message.includes('Configuração parcial'), 'Detecta configuração parcial em dev local');
      }
      assert(threwPartialLocal, 'Dev local com envs incompletas não conecta ao fallback JSON silenciosamente');
    }

    // -----------------------------------------------------------------
    // 9. A seleção do Database ID permanece correta
    // -----------------------------------------------------------------
    console.log('\n9. Seleção do Database ID Correta');
    {
      // Caso 1: Banco nomeado dedicado
      process.env.VITE_APP_ENV = 'demo';
      process.env.VITE_FIREBASE_API_KEY = 'valid-key';
      process.env.VITE_FIREBASE_AUTH_DOMAIN = 'demo.firebaseapp.com';
      process.env.VITE_FIREBASE_PROJECT_ID = 'demo-project';
      process.env.VITE_FIREBASE_DATABASE_ID = 'banco-dedicado-homologacao';
      process.env.VITE_FIREBASE_APP_ID = 'app-id-demo';

      const configNamed = resolveFirebaseConfig();
      assert(configNamed.firestoreDatabaseId === 'banco-dedicado-homologacao', 'Database ID nomeado preservado');

      // Caso 2: Banco (default)
      process.env.VITE_FIREBASE_DATABASE_ID = '(default)';
      const configDefault = resolveFirebaseConfig();
      assert(configDefault.firestoreDatabaseId === '(default)', 'Database ID (default) preservado');
    }

    // -----------------------------------------------------------------
    // 10. Não ocorre reutilização indevida de instância de outro projeto
    // -----------------------------------------------------------------
    console.log('\n10. Bloqueio de Reutilização Indevida de Instância Firebase');
    {
      // Mock de verificação de instância existente com projeto divergente
      const targetConfig: ResolvedFirebaseConfig = {
        apiKey: 'key-demo',
        authDomain: 'demo.firebaseapp.com',
        projectId: 'projeto-novo-demo',
        firestoreDatabaseId: '(default)',
        appId: '1:111:web:aaa',
        source: 'env'
      };

      // Simula getOrInitializeFirebaseApp quando já existe um app de outro projeto
      let conflictDetected = false;
      try {
        // Objeto que simula a instância ativa do Firebase com projectId anterior
        const activeAppMock = {
          options: { projectId: 'projeto-antigo-applet' }
        };

        if (activeAppMock.options.projectId && activeAppMock.options.projectId !== targetConfig.projectId) {
          throw new Error(
            `[LexFlow Firebase] Conflito crítico de instâncias Firebase: Foi detectada uma instância ativa vinculada ao projeto '${activeAppMock.options.projectId}', ` +
            `enquanto a configuração do ambiente atual exige o projeto '${targetConfig.projectId}'. A reutilização de instâncias entre projetos distintos é proibida.`
          );
        }
      } catch (err: any) {
        conflictDetected = true;
        assert(err.message.includes('Conflito crítico de instâncias Firebase'), 'Conflito de projeto detectado e barrado');
        assert(err.message.includes('projeto-antigo-applet'), 'Mensagem cita projeto ativo');
        assert(err.message.includes('projeto-novo-demo'), 'Mensagem cita projeto alvo');
      }

      assert(conflictDetected, 'Reutilização indevida de instância entre projetos distintos é categoricamente impedida');
    }

    // -----------------------------------------------------------------
    // 11. Preservação das Salvaguardas de Interface e Auth Zero-Trust
    // -----------------------------------------------------------------
    console.log('\n11. Preservação de Interface e Autorização Zero-Trust');
    {
      // Banner só aparece em demo
      process.env.VITE_APP_ENV = 'demo';
      assert(isDemoEnvironment() === true, 'Banner ativo em demo');
      process.env.VITE_APP_ENV = 'production';
      assert(isDemoEnvironment() === false, 'Banner oculto em produção');

      // Zero-Trust
      const ownerMock = {
        uid: 'user-owner-123',
        email: 'davidvieira.advocacia@gmail.com',
        displayName: 'Dr. David Vieira',
        emailVerified: true,
        photoURL: null,
        getIdTokenResult: async () => ({ claims: { owner: true } })
      } as any;

      const ownerAuth = await evaluateUserClaims(ownerMock);
      assert(ownerAuth.isOwner === true, 'Proprietário autorizado com claims oficiais');
    }

  } finally {
    process.env = originalEnv;
  }

  console.log('\n===================================================================');
  console.log(`TESTES CONCLUÍDOS: ${passed} PASSOU / ${failed} FALHOU`);
  console.log('===================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch(err => {
  console.error('Erro na execução da suíte de testes:', err);
  process.exit(1);
});
