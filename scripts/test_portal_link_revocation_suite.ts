import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { LocalStorageAdapter } from '../src/services/persistence/LocalStorageAdapter';
import { PersistenceManager } from '../src/services/persistence/PersistenceManager';
import { FirestoreAdapter } from '../src/services/persistence/FirestoreAdapter';
import { executeConfirmedMutation } from '../src/services/persistence/mutationController';
import type { ClientPortalLink } from '../src/types';

const dom = new JSDOM('', { url: 'https://lexflow.test' });
Object.defineProperty(globalThis, 'window', { configurable: true, value: dom.window });

const link: ClientPortalLink = {
  id: 'portal-link-test',
  processId: 'process-1',
  clientId: 'client-1',
  token: 'a'.repeat(32),
  isActive: true,
  createdAt: '2026-12-01T10:00:00.000Z',
  expiresAt: '2027-01-01T10:00:00.000Z',
  accessCount: 4,
  lastAccessedAt: '2026-12-20T10:00:00.000Z'
};

async function run() {
  const adapter = new LocalStorageAdapter();
  adapter.set('portal_links', [link]);
  const manager = new PersistenceManager(adapter);

  const [first, concurrent] = await Promise.all([
    manager.revokePortalLinkAsync(link.id, 'user-1'),
    manager.revokePortalLinkAsync(link.id, 'user-2')
  ]);

  assert.deepEqual(new Set([first.status, concurrent.status]), new Set(['revoked', 'already_revoked']));
  const persisted = await manager.getDocAsync<ClientPortalLink>('portal_links', link.id);
  assert.ok(persisted);
  assert.equal(persisted.isActive, false);
  assert.ok(persisted.revokedAt);
  assert.ok(['user-1', 'user-2'].includes(persisted.revokedByUserId || ''));
  assert.equal(persisted.token, link.token);
  assert.equal(persisted.processId, link.processId);
  assert.equal(persisted.clientId, link.clientId);
  assert.equal(persisted.accessCount, link.accessCount);
  assert.equal(persisted.lastAccessedAt, link.lastAccessedAt);

  const already = await manager.revokePortalLinkAsync(link.id, 'user-3');
  assert.equal(already.status, 'already_revoked');
  const missing = await manager.revokePortalLinkAsync('does-not-exist', 'user-1');
  assert.equal(missing.status, 'not_found');
  assert.equal(await manager.getDocAsync('portal_links', 'does-not-exist'), null);

  let firestoreStored: ClientPortalLink | null = { ...link };
  let transactionQueue: Promise<void> = Promise.resolve();
  const fakeDb = {};
  const fakeDriver = {
    doc: (_db: unknown, _collection: string, id: string) => ({ id }),
    runTransaction: async (_db: unknown, callback: (tx: any) => Promise<any>) => {
      let release!: () => void;
      const previous = transactionQueue;
      transactionQueue = new Promise<void>(resolve => { release = resolve; });
      await previous;
      try {
        const tx = {
          get: async (ref: { id: string }) => ({
            id: ref.id,
            exists: () => firestoreStored !== null,
            data: () => firestoreStored ? { ...firestoreStored } : undefined
          }),
          update: (_ref: { id: string }, patch: Partial<ClientPortalLink>) => {
            if (firestoreStored) firestoreStored = { ...firestoreStored, ...patch };
          }
        };
        return await callback(tx);
      } finally {
        release();
      }
    }
  };
  const firestoreA = new FirestoreAdapter(fakeDb as any, fakeDriver as any);
  const firestoreB = new FirestoreAdapter(fakeDb as any, fakeDriver as any);
  const [remoteA, remoteB] = await Promise.all([
    firestoreA.revokePortalLinkAsync(link.id, 'remote-user-a'),
    firestoreB.revokePortalLinkAsync(link.id, 'remote-user-b')
  ]);
  assert.deepEqual(new Set([remoteA.status, remoteB.status]), new Set(['revoked', 'already_revoked']));
  const remoteRevoked = remoteA.status === 'revoked' ? remoteA.link : remoteB.status === 'revoked' ? remoteB.link : null;
  assert.ok(remoteRevoked);
  assert.equal(remoteRevoked.isActive, false);
  assert.equal(remoteRevoked.token, link.token);
  assert.equal(remoteRevoked.accessCount, link.accessCount);
  firestoreStored = null;
  assert.equal((await firestoreA.revokePortalLinkAsync(link.id, 'remote-user-c')).status, 'not_found');

  const toastMessages: string[] = [];
  const nonSuccess = await executeConfirmedMutation({
    manager,
    isHydrated: true,
    executePersistence: async () => ({ status: 'already_revoked' as const, link: persisted! }),
    applyLocalState: () => undefined,
    isSuccessfulResult: result => result.status === 'revoked',
    shouldAuditResult: result => result.status === 'revoked',
    auditLog: {
      userId: 'user-1',
      userName: 'Teste',
      userRole: 'Advogado',
      action: 'Revogação de Link Portal',
      entity: 'PortalToken',
      entityId: link.id,
      details: 'Teste de idempotência'
    },
    onToast: message => toastMessages.push(message),
    successToast: 'Revogado',
    failureContext: 'Falha no teste'
  });
  assert.equal(nonSuccess.ok, false);
  assert.equal((await manager.getEntityAsync<any[]>('logs', [])).length, 0);
  assert.equal(toastMessages.length, 0);

  const failedFirestore = new FirestoreAdapter(fakeDb as any, {
    doc: (_db: unknown, _collection: string, id: string) => ({ id }),
    runTransaction: async () => { throw new Error('network failure'); }
  } as any);
  const beforeFailure = firestoreStored;
  await assert.rejects(failedFirestore.revokePortalLinkAsync(link.id, 'remote-user-d'), /network failure/);
  assert.equal(firestoreStored, beforeFailure);

  const unsupportedFirestore = new FirestoreAdapter({} as any, {} as any);
  await assert.rejects(
    unsupportedFirestore.revokePortalLinkAsync('link-1', 'user-1'),
    /não oferece suporte a transações/
  );

  console.log('Portal link revocation suite: 25 assertions passed.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
