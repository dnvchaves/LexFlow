import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const EXPECTED_PROJECT_ID = 'gen-lang-client-0231897226';
export const OWNER_EMAIL = 'davidvieira.advocacia@gmail.com';
export const EXPECTED_DATABASE_ID = 'ai-studio-lexflowgestojurd-a4daeeff-8614-48e1-84b7-66a50df4c206';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function decodeServiceAccount(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const value = raw.trim();
  const jsonText = value.startsWith('{') ? value : Buffer.from(value, 'base64').toString('utf8').trim();
  const parsed = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Credencial inválida.');
  return parsed;
}

export function validateRuntimeOwner(user) {
  if (!user) return { ok: false, reason: 'Conta proprietária não localizada no Firebase Authentication.' };
  const email = String(user.email || '').trim().toLowerCase();
  if (email !== OWNER_EMAIL) return { ok: false, reason: 'A conta retornada não corresponde ao e-mail proprietário autorizado.' };
  if (user.disabled === true) return { ok: false, reason: 'A conta proprietária está desativada.' };
  if (user.emailVerified !== true) return { ok: false, reason: 'O e-mail da conta proprietária não está verificado.' };
  const providers = (user.providerData || []).map((item) => item.providerId);
  if (!providers.includes('google.com')) return { ok: false, reason: 'A conta proprietária não possui provedor Google vinculado.' };
  if (user.customClaims?.owner !== true) return { ok: false, reason: 'A Custom Claim owner: true ainda não está atribuída.' };
  return { ok: true, reason: 'Conta proprietária ativa, verificada, vinculada ao Google e com owner: true.' };
}

export function resolveRuntimeDatabaseId(env = process.env, root = ROOT) {
  const configPath = path.join(root, 'firebase-applet-config.json');
  const fallback = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const frontendProjectId = String(env.VITE_FIREBASE_PROJECT_ID || fallback.projectId || '').trim();
  const frontendDatabaseId = String(env.VITE_FIREBASE_DATABASE_ID || fallback.firestoreDatabaseId || '').trim();
  const serverProjectId = String(env.FIREBASE_PROJECT_ID || '').trim();
  const databaseId = String(env.FIRESTORE_DATABASE_ID || '').trim();

  if (frontendProjectId !== EXPECTED_PROJECT_ID || (serverProjectId && serverProjectId !== EXPECTED_PROJECT_ID)) {
    throw new Error('O projectId configurado diverge do projeto oficial do LexFlow.');
  }
  if (!databaseId || databaseId === '(default)' || databaseId.toLowerCase() === 'default') {
    throw new Error('FIRESTORE_DATABASE_ID deve apontar para o banco nomeado do LexFlow.');
  }
  if (databaseId !== EXPECTED_DATABASE_ID || frontendDatabaseId !== databaseId) {
    throw new Error('Frontend e backend não apontam para o databaseId oficial idêntico.');
  }
  return databaseId;
}

async function main() {
  console.log('\nLexFlow — Auditoria operacional Firebase (somente leitura)\n');
  let adminApp;
  try {
    const databaseId = resolveRuntimeDatabaseId();
    const { initializeApp, applicationDefault, cert } = await import('firebase-admin/app');
    const { getAuth } = await import('firebase-admin/auth');
    const { getFirestore } = await import('firebase-admin/firestore');

    const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '';
    let credential;
    if (rawServiceAccount) {
      const serviceAccount = decodeServiceAccount(rawServiceAccount);
      if (serviceAccount.project_id !== EXPECTED_PROJECT_ID) throw new Error('A conta de serviço pertence a projeto diferente do projeto oficial.');
      if (!serviceAccount.client_email || !serviceAccount.private_key) throw new Error('A conta de serviço está incompleta.');
      credential = cert(serviceAccount);
    } else {
      // Usa GOOGLE_APPLICATION_CREDENTIALS ou ADC já configurada no ambiente seguro.
      credential = applicationDefault();
    }

    adminApp = initializeApp({ credential, projectId: EXPECTED_PROJECT_ID }, `lexflow-readonly-audit-${Date.now()}`);
    const auth = getAuth(adminApp);
    const user = await auth.getUserByEmail(OWNER_EMAIL);
    const ownerCheck = validateRuntimeOwner(user);
    console.log(`${ownerCheck.ok ? '✓' : '✗'} Autenticação/Proprietário: ${ownerCheck.reason}`);

    const db = getFirestore(adminApp, databaseId);
    const collections = await db.listCollections();
    console.log(`✓ Firestore: conexão administrativa confirmada no banco nomeado (${databaseId}).`);
    console.log(`✓ Metadados: ${collections.length} coleções de primeiro nível identificadas; nomes e documentos não foram exibidos.`);

    if (!ownerCheck.ok) process.exitCode = 2;
    else console.log('\nResultado: verificações operacionais de leitura aprovadas. Nenhum dado foi alterado.');
  } catch (error) {
    console.error(`✗ Auditoria não concluída: ${error?.message || 'erro inesperado'}`);
    console.error('Nenhuma operação de gravação foi executada. Confira as variáveis e permissões no ambiente local seguro.');
    process.exitCode = 1;
  } finally {
    if (adminApp) {
      try { await adminApp.delete(); } catch { /* encerramento best-effort */ }
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
