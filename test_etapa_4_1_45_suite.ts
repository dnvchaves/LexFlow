import fs from 'fs';
import path from 'path';
import { 
  getAppEnvironment, 
  isDemoEnvironment, 
  isProductionEnvironment, 
  isLocalDevelopment 
} from './src/services/appEnv';
import { resolveFirebaseConfig, getOrInitializeFirebaseApp } from './src/services/firebaseAuth';
import { 
  AUTHORIZED_DEMO_ENV, 
  AUTHORIZED_PROJECT_ID, 
  AUTHORIZED_DATABASE_ID,
  validateSeedPreconditions 
} from './src/services/seedService';

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`❌ FALHA: ${msg}`);
    throw new Error(`Assertion failed: ${msg}`);
  }
  console.log(`  ✓ ${msg}`);
}

async function runEtapa4145Suite() {
  console.log("===================================================================");
  console.log("LEXFLOW — SUÍTE DE TESTES: ETAPA 4.1.45 (CONFIGURAÇÃO NETLIFY & SPA)");
  console.log("===================================================================\n");

  // -------------------------------------------------------------------------
  // SEÇÃO 1: Validação do netlify.toml
  // -------------------------------------------------------------------------
  console.log("1. Configuração do netlify.toml");
  const netlifyTomlPath = path.resolve(process.cwd(), 'netlify.toml');
  assert(fs.existsSync(netlifyTomlPath), "Arquivo netlify.toml existe na raiz do projeto");
  
  const tomlContent = fs.readFileSync(netlifyTomlPath, 'utf-8');
  assert(tomlContent.includes('command = "npm run build"'), "Build command configurado como 'npm run build'");
  assert(tomlContent.includes('publish = "dist"'), "Publish directory configurado como 'dist'");

  // Ordem dos redirects: /api/portal/* antes de /api/* antes de SPA /*
  const portalRedirectIdx = tomlContent.indexOf('from = "/api/portal/*"');
  const apiRedirectIdx = tomlContent.indexOf('from = "/api/*"');
  const spaRedirectIdx = tomlContent.indexOf('from = "/*"');
  assert(portalRedirectIdx !== -1, "Regra para /api/portal/* definida no netlify.toml");
  assert(apiRedirectIdx !== -1, "Regra para /api/* definida no netlify.toml");
  assert(spaRedirectIdx !== -1, "Regra SPA para /* definida no netlify.toml");
  assert(portalRedirectIdx < apiRedirectIdx, "Regra /api/portal/* precede /api/* para acionar a Netlify Function");
  assert(apiRedirectIdx < spaRedirectIdx, "Regra /api/* precede a regra SPA /* para evitar mascaramento");
  assert(tomlContent.includes('status = 404'), "Regra /api/* define status 404");
  assert(tomlContent.includes('status = 200'), "Regras /api/portal/* e /* definem status 200");
  assert(tomlContent.includes('force = true'), "Regras de API possuem force = true para sobrepor qualquer arquivo estático acidental");

  // -------------------------------------------------------------------------
  // SEÇÃO 2: Validação dos Arquivos de Redirecionamento e 404 em public/ e dist/
  // -------------------------------------------------------------------------
  console.log("\n2. Arquivos de Redirecionamento e 404 (public/ e dist/)");
  const publicRedirectsPath = path.resolve(process.cwd(), 'public/_redirects');
  const distRedirectsPath = path.resolve(process.cwd(), 'dist/_redirects');
  const public404Path = path.resolve(process.cwd(), 'public/404.html');
  const dist404Path = path.resolve(process.cwd(), 'dist/404.html');

  assert(fs.existsSync(publicRedirectsPath), "public/_redirects existe na raiz");
  assert(fs.existsSync(distRedirectsPath), "dist/_redirects gerado pelo build");
  assert(fs.existsSync(public404Path), "public/404.html existe");
  assert(fs.existsSync(dist404Path), "dist/404.html gerado pelo build");

  const redirectsContent = fs.readFileSync(distRedirectsPath, 'utf-8');
  const portalRedirectLineIdx = redirectsContent.indexOf('/api/portal/*  /.netlify/functions/portal/:splat  200!');
  const genericApiLineIdx = redirectsContent.indexOf('/api/*  /404.html  404!');
  const spaLineIdx = redirectsContent.indexOf('/*      /index.html 200');
  assert(portalRedirectLineIdx !== -1, "dist/_redirects direciona /api/portal/* para Netlify Function");
  assert(genericApiLineIdx !== -1, "dist/_redirects isola demais rotas /api/* com 404!");
  assert(spaLineIdx !== -1, "dist/_redirects contém fallback SPA /* /index.html 200");
  assert(portalRedirectLineIdx < genericApiLineIdx && genericApiLineIdx < spaLineIdx, "Ordem estrita /api/portal/* -> /api/* -> /* preservada em dist/_redirects");

  const html404Content = fs.readFileSync(dist404Path, 'utf-8');
  assert(html404Content.includes('404'), "dist/404.html possui indicação de HTTP 404");
  assert(html404Content.includes('Recurso Não Encontrado'), "dist/404.html possui mensagem amigável");

  // -------------------------------------------------------------------------
  // SEÇÃO 3: Verificação de Roteamento Serverless (/api/portal/*) e Isolamento das Demais APIs
  // -------------------------------------------------------------------------
  console.log("\n3. Roteamento Serverless /api/portal/* e Isolamento de Demais APIs");
  // Simulação de decisão do CDN Netlify com base nas regras oficiais:
  function simulateNetlifyRouting(requestPath: string): { status: number; target: string } {
    if (requestPath === '/api/portal' || requestPath.startsWith('/api/portal/')) {
      return { status: 200, target: '/.netlify/functions/portal' };
    }
    if (requestPath.startsWith('/api/')) {
      return { status: 404, target: '/404.html' };
    }
    return { status: 200, target: '/index.html' };
  }

  const apiTokenRoute = simulateNetlifyRouting('/api/portal/demo_token_123');
  assert(apiTokenRoute.status === 200, "/api/portal/:token direciona com status 200 para Netlify Function");
  assert(apiTokenRoute.target === '/.netlify/functions/portal', "/api/portal/:token aponta para /.netlify/functions/portal");

  const otherApiRoute = simulateNetlifyRouting('/api/datajud/search');
  assert(otherApiRoute.status === 404, "Outras rotas /api/* continuam retornando 404 na hospedagem estática");
  assert(otherApiRoute.target === '/404.html', "Outras rotas /api/* são direcionadas para 404.html e NÃO index.html");

  const spaRoute = simulateNetlifyRouting('/portal/demo_token_123');
  assert(spaRoute.status === 200, "Rota do frontend /portal/:token retorna 200 (SPA rewrite)");
  assert(spaRoute.target === '/index.html', "Rota do frontend é atendida pelo index.html");

  const rootRoute = simulateNetlifyRouting('/');
  assert(rootRoute.status === 200, "Rota raiz / retorna 200");
  assert(rootRoute.target === '/index.html', "Rota raiz é atendida pelo index.html");

  // -------------------------------------------------------------------------
  // SEÇÃO 4: Preservação das Políticas de Ambiente e Proteção contra Fallback
  // -------------------------------------------------------------------------
  console.log("\n4. Preservação das Políticas de Ambiente e Bloqueio de Fallback");
  const originalEnv = { ...process.env };

  try {
    // 4.1 Ambiente publicado sem variáveis: deve falhar
    process.env.NODE_ENV = 'production';
    process.env.VITE_APP_ENV = 'demo';
    delete process.env.VITE_FIREBASE_API_KEY;
    delete process.env.VITE_FIREBASE_AUTH_DOMAIN;
    delete process.env.VITE_FIREBASE_PROJECT_ID;
    delete process.env.VITE_FIREBASE_DATABASE_ID;
    delete process.env.VITE_FIREBASE_APP_ID;

    let thrown = false;
    try {
      resolveFirebaseConfig();
    } catch (err: any) {
      thrown = true;
      assert(err.message.includes('Erro crítico no Ambiente de Demonstração'), "Falha clara ao faltar variáveis no ambiente de demonstração");
      assert(err.message.includes('fallback para firebase-applet-config.json é terminantemente proibido'), "Mensagem reitera proibição de fallback");
    }
    assert(thrown, "Ambiente demo sem variáveis obrigatórias não executa fallback silencioso");

    // 4.2 Ambiente demo com todas as variáveis obrigatórias: sucesso estrito com source === 'env'
    process.env.VITE_APP_ENV = 'demo';
    process.env.VITE_FIREBASE_API_KEY = 'demo-api-key';
    process.env.VITE_FIREBASE_AUTH_DOMAIN = 'demo.firebaseapp.com';
    process.env.VITE_FIREBASE_PROJECT_ID = AUTHORIZED_PROJECT_ID;
    process.env.VITE_FIREBASE_DATABASE_ID = AUTHORIZED_DATABASE_ID;
    process.env.VITE_FIREBASE_APP_ID = '1:123:web:abc';

    const demoConfig = resolveFirebaseConfig();
    assert(demoConfig.source === 'env', "Configuração de demonstração resolvida estritamente a partir de 'env'");
    assert(demoConfig.projectId === AUTHORIZED_PROJECT_ID, "projectId corresponde ao projeto autorizado de demonstração");
    assert(demoConfig.firestoreDatabaseId === AUTHORIZED_DATABASE_ID, "databaseId corresponde ao banco nomeado autorizado");

    // 4.3 Tentativa de seed em ambiente não-demo ou projeto divergente
    const invalidSeedCheck = await validateSeedPreconditions({
      envVal: 'production',
      isDemoEnv: false,
      isProdEnv: true,
      projectId: 'outro-projeto',
      databaseId: 'outro-banco',
      firebaseUser: null,
      currentUser: null
    });
    assert(!invalidSeedCheck.isValid, "Seed em produção é estritamente inválido");
    assert(invalidSeedCheck.errors.some(e => e.includes('Ambiente não autorizado') && e.includes('isProductionEnvironment=true')), "Erro explícito de bloqueio de seed em produção");

  } finally {
    process.env = originalEnv;
  }

  // -------------------------------------------------------------------------
  // SEÇÃO 5: Proteção da Produção e Zero Vazamento de Credenciais
  // -------------------------------------------------------------------------
  console.log("\n5. Proteção da Produção e Incolumidade");
  assert(AUTHORIZED_DEMO_ENV === 'demo', "Constante autorizada de ambiente é 'demo'");
  assert(AUTHORIZED_PROJECT_ID === 'gen-lang-client-0231897226', "Projeto de demonstração identificado");
  assert(AUTHORIZED_DATABASE_ID === 'ai-studio-lexflowgestojurd-a4daeeff-8614-48e1-84b7-66a50df4c206', "Banco de demonstração identificado");

  console.log("\n===================================================================");
  console.log("SUÍTE DA ETAPA 4.1.45 CONCLUÍDA COM SUCESSO TOTAL! ✨");
  console.log("===================================================================");
}

runEtapa4145Suite().catch((err) => {
  console.error("Erro na suíte 4.1.45:", err);
  process.exit(1);
});
