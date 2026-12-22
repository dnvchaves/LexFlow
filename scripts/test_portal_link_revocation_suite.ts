import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { LocalStorageAdapter } from '../src/services/persistence/LocalStorageAdapter';
import { PersistenceManager } from '../src/services/persistence/PersistenceManager';
import { FirestoreAdapter } from '../src/services/persistence/FirestoreAdapter';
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

  const unsupportedFirestore = new FirestoreAdapter({} as any, {} as any);
  await assert.rejects(
    unsupportedFirestore.revokePortalLinkAsync('link-1', 'user-1'),
    /não oferece suporte a transações/
  );

  console.log('Portal link revocation suite: 12 assertions passed.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
