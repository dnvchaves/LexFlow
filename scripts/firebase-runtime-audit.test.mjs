import assert from 'node:assert/strict';
import { EXPECTED_PROJECT_ID, OWNER_EMAIL, EXPECTED_DATABASE_ID, validateRuntimeOwner, resolveRuntimeDatabaseId } from './firebase-runtime-audit.mjs';

const validUser = {
  email: OWNER_EMAIL,
  disabled: false,
  emailVerified: true,
  providerData: [{ providerId: 'google.com' }],
  customClaims: { owner: true, preservedRole: 'owner' }
};

assert.equal(OWNER_EMAIL, 'davidnascimento.v@gmail.com', 'usa o e-mail do proprietário atual');
assert.equal(EXPECTED_DATABASE_ID, 'ai-studio-lexflowgestojurd-a4daeeff-8614-48e1-84b7-66a50df4c206', 'usa o banco nomeado oficial do LexFlow');
assert.equal(validateRuntimeOwner(validUser).ok, true, 'aprova conta proprietária íntegra');
assert.equal(validateRuntimeOwner({ ...validUser, customClaims: {} }).ok, false, 'reprova ausência da claim owner');
assert.equal(validateRuntimeOwner({ ...validUser, emailVerified: false }).ok, false, 'reprova e-mail não verificado');
assert.equal(validateRuntimeOwner({ ...validUser, disabled: true }).ok, false, 'reprova conta desativada');
assert.equal(validateRuntimeOwner({ ...validUser, providerData: [{ providerId: 'password' }] }).ok, false, 'reprova provedor diferente de Google');
assert.equal(resolveRuntimeDatabaseId({ FIREBASE_PROJECT_ID: EXPECTED_PROJECT_ID, FIRESTORE_DATABASE_ID: EXPECTED_DATABASE_ID }, new URL('..', import.meta.url).pathname), EXPECTED_DATABASE_ID, 'aceita projeto e databaseId oficiais');
assert.throws(() => resolveRuntimeDatabaseId({ FIREBASE_PROJECT_ID: 'projeto-divergente', FIRESTORE_DATABASE_ID: EXPECTED_DATABASE_ID }, new URL('..', import.meta.url).pathname), /projectId configurado diverge/, 'bloqueia projeto divergente');
assert.throws(() => resolveRuntimeDatabaseId({ FIREBASE_PROJECT_ID: EXPECTED_PROJECT_ID, FIRESTORE_DATABASE_ID: '(default)' }, new URL('..', import.meta.url).pathname), /banco nomeado/, 'bloqueia banco default');
console.log('LexFlow — Firebase Runtime Audit: 8/8 verificações unitárias aprovadas.');
