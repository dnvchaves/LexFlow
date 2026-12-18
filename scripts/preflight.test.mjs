import assert from 'node:assert/strict';
import { runPreflight } from './preflight.mjs';

const root = new URL('..', import.meta.url).pathname;
const base = {
  VITE_APP_ENV: 'production',
  VITE_FIREBASE_API_KEY: 'public-api-key',
  VITE_FIREBASE_AUTH_DOMAIN: 'gen-lang-client-0231897226.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'gen-lang-client-0231897226',
  VITE_FIREBASE_DATABASE_ID: 'ai-studio-lexflowgestojurd-a4daeeff-8614-48e1-84b7-66a50df4c206',
  VITE_FIREBASE_APP_ID: 'app-id',
  FIREBASE_PROJECT_ID: 'gen-lang-client-0231897226',
  FIRESTORE_DATABASE_ID: 'ai-studio-lexflowgestojurd-a4daeeff-8614-48e1-84b7-66a50df4c206',
  FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
    project_id: 'gen-lang-client-0231897226',
    client_email: 'service@example.iam.gserviceaccount.com',
    private_key: 'not-a-real-private-key'
  }),
  PORTAL_RATE_LIMIT_SALT: 'a-long-test-salt-value-123456'
};

const valid = runPreflight({ env: base, root, production: true });
assert.equal(valid.failures, 0, 'Configuração completa de teste deve passar');
assert.equal(valid.ok, true);

const missingSecrets = runPreflight({ env: { ...base, FIREBASE_SERVICE_ACCOUNT_JSON: '', FIREBASE_CLIENT_EMAIL: '', FIREBASE_PRIVATE_KEY: '', PORTAL_RATE_LIMIT_SALT: '' }, root, production: true });
assert(missingSecrets.failures >= 2, 'Credencial Admin e salt ausentes devem falhar em produção');

const projectMismatch = runPreflight({ env: { ...base, FIREBASE_PROJECT_ID: 'outro-projeto' }, root, production: true });
assert(projectMismatch.checks.some((item) => item.name === 'Consistência do projeto Firebase' && item.level === 'FAIL'));

const defaultDatabase = runPreflight({ env: { ...base, FIRESTORE_DATABASE_ID: '(default)' }, root, production: true });
assert(defaultDatabase.checks.some((item) => item.name === 'Banco Firestore do Portal' && item.level === 'FAIL'));

console.log('Pré-verificação: 4 cenários aprovados.');
