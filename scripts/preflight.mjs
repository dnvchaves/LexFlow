import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function decodeServiceAccount(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const value = raw.trim();
  const jsonText = value.startsWith('{') ? value : Buffer.from(value, 'base64').toString('utf8').trim();
  const parsed = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('JSON de conta de serviço inválido.');
  return parsed;
}

export function runPreflight({ env = process.env, root = ROOT, production = false } = {}) {
  const checks = [];
  const add = (level, name, detail) => checks.push({ level, name, detail });
  const requiredFrontend = [
    'VITE_FIREBASE_API_KEY',
    'VITE_FIREBASE_AUTH_DOMAIN',
    'VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_DATABASE_ID',
    'VITE_FIREBASE_APP_ID'
  ];
  const mode = production ? 'production' : (env.VITE_APP_ENV || 'local');

  if (!['local', 'demo', 'production'].includes(mode)) {
    add('FAIL', 'Ambiente', `VITE_APP_ENV possui valor não reconhecido: ${mode}`);
  } else {
    add('PASS', 'Ambiente', `Modo identificado: ${mode}`);
  }

  if (mode === 'production' || production) {
    const missing = requiredFrontend.filter((key) => !String(env[key] || '').trim());
    add(missing.length ? 'FAIL' : 'PASS', 'Configuração Firebase do frontend', missing.length
      ? `Variáveis ausentes: ${missing.join(', ')}`
      : 'Variáveis obrigatórias presentes (valores não exibidos).');
  } else if (mode === 'demo') {
    const missing = requiredFrontend.filter((key) => !String(env[key] || '').trim());
    add(missing.length ? 'WARN' : 'PASS', 'Configuração Firebase do frontend', missing.length
      ? `Ambiente demo sem configuração completa: ${missing.join(', ')}`
      : 'Variáveis obrigatórias presentes (valores não exibidos).');
  } else {
    add('WARN', 'Configuração Firebase do frontend', 'Modo local: o projeto permite fallback para firebase-applet-config.json quando não há variáveis conflitantes.');
  }

  const firebaseConfigPath = path.join(root, 'firebase-applet-config.json');
  let fallbackConfig = null;
  try {
    fallbackConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));
    add('PASS', 'Arquivo firebase-applet-config.json', 'JSON válido.');
  } catch {
    add('FAIL', 'Arquivo firebase-applet-config.json', 'Arquivo ausente ou JSON inválido.');
  }

  const frontProject = String(env.VITE_FIREBASE_PROJECT_ID || fallbackConfig?.projectId || '').trim();
  const frontDatabase = String(env.VITE_FIREBASE_DATABASE_ID || fallbackConfig?.firestoreDatabaseId || '').trim();
  const serverProject = String(env.FIREBASE_PROJECT_ID || '').trim();
  const serverDatabase = String(env.FIRESTORE_DATABASE_ID || '').trim();

  const serviceJson = String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  const hasSplitCredentials = Boolean(env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY && serverProject);
  let serviceAccount = null;
  if (serviceJson) {
    try {
      serviceAccount = decodeServiceAccount(serviceJson);
      if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) {
        add('FAIL', 'Credencial Firebase Admin', 'JSON configurado, mas sem project_id, client_email ou private_key.');
      } else {
        add('PASS', 'Credencial Firebase Admin', 'JSON presente e estrutura mínima válida; conteúdo sensível ocultado.');
      }
    } catch {
      add('FAIL', 'Credencial Firebase Admin', 'JSON/Base64 inválido; conteúdo sensível não foi exibido.');
    }
  } else if (hasSplitCredentials) {
    add('PASS', 'Credencial Firebase Admin', 'Variáveis server-side separadas presentes; valores sensíveis ocultados.');
  } else {
    add(production ? 'FAIL' : 'WARN', 'Credencial Firebase Admin', 'Não configurada. O Portal do Cliente não conseguirá consultar o Firestore no backend.');
  }

  const effectiveServerProject = serverProject || serviceAccount?.project_id || '';
  if (effectiveServerProject && frontProject) {
    add(effectiveServerProject === frontProject ? 'PASS' : 'FAIL', 'Consistência do projeto Firebase',
      effectiveServerProject === frontProject ? 'Frontend e backend apontam para o mesmo projeto.' : 'Frontend e backend apontam para projetos diferentes.');
  } else if (production) {
    add('FAIL', 'Consistência do projeto Firebase', 'Não foi possível confirmar o projectId do frontend e do backend.');
  }

  const effectiveDatabase = serverDatabase;
  if (effectiveDatabase) {
    const validNamedDb = effectiveDatabase !== '(default)' && effectiveDatabase.toLowerCase() !== 'default' && /^[a-zA-Z0-9_-]{3,128}$/.test(effectiveDatabase);
    add(validNamedDb ? 'PASS' : 'FAIL', 'Banco Firestore do Portal', validNamedDb ? 'Database ID nomeado válido.' : 'O Portal exige um databaseId nomeado válido; (default) não é aceito.');
    if (frontDatabase) add(effectiveDatabase === frontDatabase ? 'PASS' : 'FAIL', 'Consistência do databaseId', effectiveDatabase === frontDatabase ? 'Frontend e backend usam o mesmo databaseId.' : 'Frontend e backend usam databaseIds diferentes.');
  } else {
    add(production ? 'FAIL' : 'WARN', 'Banco Firestore do Portal', 'FIRESTORE_DATABASE_ID não configurado no backend.');
  }

  const salt = String(env.PORTAL_RATE_LIMIT_SALT || '');
  add(salt.length >= 16 ? 'PASS' : (production ? 'FAIL' : 'WARN'), 'Sal de rate limit do Portal',
    salt.length >= 16 ? 'Configurado com comprimento mínimo; valor ocultado.' : 'PORTAL_RATE_LIMIT_SALT ausente ou menor que 16 caracteres.');

  const rulesPath = path.join(root, 'firestore.rules');
  let rules = '';
  try { rules = fs.readFileSync(rulesPath, 'utf8'); } catch { /* recorded below */ }
  const ruleChecks = [
    ['Custom Claim owner', /request\.auth\.token\.owner\s*==\s*true/.test(rules)],
    ['E-mail verificado', /request\.auth\.token\.email_verified\s*==\s*true/.test(rules)],
    ['Negação padrão', /match\s*\/\{document=\*\*\}[\s\S]*?allow\s+read\s*,\s*write\s*:\s*if\s+false/.test(rules)],
    ['Sem regras para funcionalidades excluídas (PJe, DataJud, documentos)', !/match\s*\/(pje_credentials|pje_tracking_rules|datajud_sync_records|documents)\//.test(rules)],
    ['Auditoria sem atualização/exclusão', /match\s*\/audit_logs\/\{[^}]+\}[\s\S]*?allow\s+update\s*,\s*delete\s*:\s*if\s+false/.test(rules)]
  ];
  for (const [name, ok] of ruleChecks) add(ok ? 'PASS' : 'FAIL', `Firestore Rules — ${name}`, ok ? 'Regra encontrada por inspeção estática.' : 'Regra esperada não localizada.');

  const netlifyPath = path.join(root, 'netlify.toml');
  let netlify = '';
  try { netlify = fs.readFileSync(netlifyPath, 'utf8'); } catch { /* recorded below */ }
  const portalRedirect = netlify.includes('from = "/api/portal/*"') && netlify.includes('to = "/.netlify/functions/portal/:splat"');
  add(portalRedirect ? 'PASS' : 'FAIL', 'Rota serverless do Portal', portalRedirect ? 'Redirecionamento /api/portal/* localizado.' : 'Redirecionamento esperado não localizado em netlify.toml.');

  const failures = checks.filter((item) => item.level === 'FAIL').length;
  const warnings = checks.filter((item) => item.level === 'WARN').length;
  return { mode, checks, failures, warnings, ok: failures === 0 };
}

function main() {
  const production = process.argv.includes('--production');
  const result = runPreflight({ production });
  console.log(`\nLexFlow — Pré-verificação de configuração (${result.mode})\n`);
  for (const item of result.checks) {
    const marker = item.level === 'PASS' ? '✓' : item.level === 'WARN' ? '!' : '✗';
    console.log(`${marker} [${item.level}] ${item.name}: ${item.detail}`);
  }
  console.log(`\nResumo: ${result.checks.length - result.failures - result.warnings} aprovados, ${result.warnings} avisos, ${result.failures} falhas.`);
  if (result.failures) process.exitCode = 1;
  else if (production && result.warnings) process.exitCode = 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
