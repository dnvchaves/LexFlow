import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { JSDOM } from 'jsdom';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'https://lexflow.local/'
});

Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLAnchorElement: dom.window.HTMLAnchorElement,
  HTMLButtonElement: dom.window.HTMLButtonElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
  HTMLSelectElement: dom.window.HTMLSelectElement,
  Node: dom.window.Node,
  Element: dom.window.Element,
  MouseEvent: dom.window.MouseEvent,
  Event: dom.window.Event,
  InputEvent: dom.window.InputEvent,
  CustomEvent: dom.window.CustomEvent,
  KeyboardEvent: dom.window.KeyboardEvent
});

Object.defineProperty(globalThis, 'navigator', {
  value: dom.window.navigator,
  configurable: true
});

if (!globalThis.crypto) {
  (globalThis as any).crypto = crypto.webcrypto;
}

import type {
  CaseFolder,
  Client,
  ClientPortalLink,
  OfficeSettings,
  Process,
  ProcessMovement,
  User
} from './src/types';
import {
  buildSanitizedPublicData,
  createPortalLink,
  isConfidentialProcessUpdateInFlight,
  updateProcessWithConfidentialRevocationAsync
} from './src/services/portalService';
import { LocalStorageAdapter } from './src/services/persistence/LocalStorageAdapter';
import { PersistenceManager } from './src/services/persistence/PersistenceManager';
import { isPartialBatchExecutionError } from './src/services/persistence/FirestoreAdapter';
import { persistenceManager as globalPersistenceManager } from './src/services/db';
import {
  applyImportedSnapshot,
  applyImportedSnapshotAsync,
  type DatabaseSnapshot
} from './src/services/dataBackupService';
import { validateAndDetectCourtFromCnj } from './src/services/courtRegistry';
import {
  extractExpressClientIp,
  hashClientIp,
  hashUnidentifiedRateLimitBucket,
  normalizeClientIp,
  PORTAL_RATE_LIMIT_MAX,
  PORTAL_RATE_LIMIT_WINDOW_MS,
  PortalRepository,
  resolveExpressTrustProxyConfig,
  resolvePublicPortalRequest
} from './netlify/functions/portalCore';
import { app, frontendRouter } from './server';

class MockLocalStorage implements Storage {
  private store = new Map<string, string>();
  failOnKey: string | null = null;
  restoreFailOnKey: string | null = null;
  private setCountByKey = new Map<string, number>();

  get length(): number {
    return this.store.size;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  enableRestoreFault(key: string | null) {
    this.setCountByKey.clear();
    this.restoreFailOnKey = key;
  }
  setItem(key: string, value: string): void {
    const count = (this.setCountByKey.get(key) || 0) + 1;
    this.setCountByKey.set(key, count);
    if (this.failOnKey && key === this.failOnKey) {
      throw new Error(`SimulatedQuotaExceededError on ${key}`);
    }
    if (this.restoreFailOnKey && key === this.restoreFailOnKey && count >= 2) {
      throw new Error(`SimulatedRestoreFault on ${key}`);
    }
    this.store.set(key, String(value));
  }
  removeItem(key: string): void {
    if (this.failOnKey && key === this.failOnKey) {
      throw new Error(`SimulatedRemoveError on ${key}`);
    }
    this.store.delete(key);
  }
  clear(): void {
    this.store.clear();
  }
}

function attachMockStorage(storage: MockLocalStorage) {
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  Object.defineProperty(dom.window, 'localStorage', { value: storage, configurable: true });
}

let passed = 0;
let failed = 0;

function check(condition: boolean, label: string) {
  if (condition) {
    passed += 1;
    console.log(`  [PASS] ${label}`);
  } else {
    failed += 1;
    console.error(`  [FAIL] ${label}`);
  }
}

async function flushMicrotasks(ms = 20) {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise(resolve => setTimeout(resolve, ms));
}

function setReactInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prev = input.value;
  const proto =
    input instanceof dom.window.HTMLTextAreaElement
      ? dom.window.HTMLTextAreaElement.prototype
      : dom.window.HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (nativeSetter) {
    nativeSetter.call(input, value);
  } else {
    input.value = value;
  }
  const tracker = (input as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
  if (tracker) {
    tracker.setValue(prev);
  }
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}

function createSampleUser(): User {
  return {
    id: 'usr-admin-1',
    name: 'Dr. Roberto Silveira',
    email: 'roberto@lexflow.local',
    role: 'Administrador',
    oabNumber: 'OAB/ES 12345',
    phone: '(27) 99999-0000',
    status: 'Ativo',
    createdAt: '2026-01-01T00:00:00.000Z'
  };
}

function createSampleClient(): Client {
  return {
    id: 'cli-1',
    type: 'PF',
    name: 'Mariana Souza',
    document: '123.456.789-00',
    email: 'mariana@cliente.local',
    phone: '(27) 98888-1111',
    whatsapp: '(27) 98888-1111',
    address: {
      cep: '29000-000',
      state: 'ES',
      city: 'Vitória',
      district: 'Centro',
      street: 'Av. Vitória',
      number: '100'
    },
    createdAt: '2026-01-01T00:00:00.000Z'
  };
}

function createSampleProcess(overrides: Partial<Process> = {}): Process {
  return {
    id: 'prc-1',
    number: '0001234-56.2026.8.08.0001',
    clientId: 'cli-1',
    area: 'Cível',
    court: 'TJES',
    office: '3ª Vara Cível de Vitória',
    comarca: 'Vitória',
    instance: '1ª Instância',
    class: 'Procedimento Comum Cível',
    subject: 'Obrigações Civis',
    clientPolo: 'Ativo',
    contraryParty: 'Construtora Exemplo S.A.',
    responsibleLawyerId: 'usr-admin-1',
    responsibleLawyerName: 'Dr. Roberto Silveira',
    distributionDate: '2026-02-01',
    value: 50000,
    status: 'Em andamento',
    priority: 'Média',
    confidential: false,
    portalAuthorizationVersion: 0,
    createdAt: '2026-02-01T00:00:00.000Z',
    ...overrides
  };
}

function createMemoryPortalRepo(seed: {
  processes?: Process[];
  clients?: Client[];
  links?: ClientPortalLink[];
  movements?: ProcessMovement[];
  users?: User[];
  settings?: OfficeSettings | null;
}) {
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();
  const accessLogs: Array<{ linkId: string; processId: string; ipHash: string; accessedAt: string }> = [];

  const repo: PortalRepository = {
    async checkAndConsumeRateLimit(key: string, nowMs: number, maxRequests: number, windowMs: number) {
      const current = rateBuckets.get(key);
      if (!current || nowMs >= current.resetAt) {
        rateBuckets.set(key, { count: 1, resetAt: nowMs + windowMs });
        return { allowed: true };
      }
      if (current.count >= maxRequests) {
        return { allowed: false, retryAfter: Math.max(1, Math.ceil((current.resetAt - nowMs) / 1000)) };
      }
      current.count += 1;
      return { allowed: true };
    },
    async findPortalLinksByToken(token: string) {
      return (seed.links || []).filter(l => l.token === token);
    },
    async getProcessById(processId: string) {
      return (seed.processes || []).find(p => p.id === processId) ?? null;
    },
    async getClientById(clientId: string) {
      return (seed.clients || []).find(c => c.id === clientId) ?? null;
    },
    async getMovementsByProcessId(processId: string) {
      return (seed.movements || []).filter(m => m.processId === processId);
    },
    async getUserById(userId: string) {
      return (seed.users || []).find(u => u.id === userId) ?? null;
    },
    async getOfficeSettings() {
      return seed.settings ?? null;
    },
    async incrementLinkAccessMetrics(linkId: string, accessedAtIso: string) {
      const target = (seed.links || []).find(l => l.id === linkId);
      if (target) {
        target.accessCount = (target.accessCount || 0) + 1;
        target.lastAccessedAt = accessedAtIso;
      }
    },
    async recordPortalAccessLog(entry) {
      accessLogs.push({
        linkId: entry.linkId,
        processId: entry.processId,
        ipHash: entry.ipHash,
        accessedAt: entry.accessedAt
      });
    }
  };

  return { repo, rateBuckets, accessLogs };
}

function makeHttpRequest(
  serverUrl: string,
  method: string,
  urlPath: string,
  body?: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlPath, serverUrl);
    const req = http.request(
      parsed,
      { method, headers },
      res => {
        let chunks = '';
        res.setEncoding('utf-8');
        res.on('data', chunk => {
          chunks += chunk;
        });
        res.on('end', () => {
          resolve({ status: res.statusCode || 0, headers: res.headers, text: chunks });
        });
      }
    );
    req.on('error', reject);
    if (body !== undefined) {
      req.write(body);
    }
    req.end();
  });
}

async function runSuite() {
  const React = (await import('react')).default;
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const ConfirmModal = (await import('./src/components/ConfirmModal')).default;
  const Processes = (await import('./src/components/Processes')).default;
  const CaseFolderView = (await import('./src/components/CaseFolderView')).default;

  console.log('===================================================================');
  console.log('LEXFLOW — SUÍTE ADVERSARIAL ETAPA 4.1.50.8 (ACH-507-01..07 + SEÇÃO 9/10)');
  console.log('===================================================================');

  const adminUser = createSampleUser();
  const sampleClient = createSampleClient();
  const rateLimitSalt = 'lexflow-50-8-test-rate-limit-salt-secret';

  // -----------------------------------------------------------------
  // 1. ACH-507-01 — Revogação, Versionamento Fail-Closed & Estado Autoritativo
  // -----------------------------------------------------------------
  console.log('\n1. [ACH-507-01] Revogação permanente, estado autoritativo DB e versionamento fail-closed');
  {
    const mockStorage = new MockLocalStorage();
    attachMockStorage(mockStorage);
    const adapter = new LocalStorageAdapter();
    const manager = new PersistenceManager(adapter);

    const dbProc = createSampleProcess({
      id: 'prc-auth-1',
      confidential: true,
      portalAuthorizationVersion: 2,
      portalRevocationPending: true
    });
    const activeDbLink = createPortalLink('prc-auth-1', sampleClient.id, 30, 1);
    await manager.createDocAsync('processes', dbProc.id, dbProc);
    await manager.createDocAsync('portal_links', activeDbLink.id, activeDbLink);

    // 1a. React estado defasado tenta desmarcar sigilo enquanto DB ainda tem pending=true + link ativo
    let procPersistedCount = 0;
    const staleReleaseOutcome = await updateProcessWithConfidentialRevocationAsync({
      manager,
      isHydrated: true,
      procWithMeta: { ...dbProc, confidential: false, portalRevocationPending: false },
      existingProcess: { ...dbProc, confidential: false, portalRevocationPending: false },
      portalLinks: [], // stale!
      currentUser: adminUser,
      onProcessPersisted: () => {
        procPersistedCount += 1;
      },
      onLinksRevoked: () => {}
    });
    check(
      !staleReleaseOutcome.ok && procPersistedCount === 0,
      'ACH-507-01: bloqueia fail-closed liberação de sigilo quando React state está defasado e DB tem link ativo/pendência'
    );

    // 1b. Tentativa de downgrade de versão do processo rejeitada fail-closed
    const dbProcClean = createSampleProcess({
      id: 'prc-auth-2',
      confidential: true,
      portalAuthorizationVersion: 5,
      portalRevocationPending: false
    });
    await manager.createDocAsync('processes', dbProcClean.id, dbProcClean);
    const downgradeOutcome = await updateProcessWithConfidentialRevocationAsync({
      manager,
      isHydrated: true,
      procWithMeta: { ...dbProcClean, confidential: false, portalAuthorizationVersion: 1 },
      existingProcess: dbProcClean,
      portalLinks: [],
      currentUser: adminUser,
      onProcessPersisted: () => {},
      onLinksRevoked: () => {}
    });
    check(
      !downgradeOutcome.ok,
      'ACH-507-01: bloqueia tentativa de downgrade de portalAuthorizationVersion'
    );

    // 1c. Falha de leitura autoritativa -> fail-closed
    const failingAdapter = Object.assign(Object.create(Object.getPrototypeOf(adapter)), adapter, {
      getDocAsync: async () => {
        throw new Error('Firestore network timeout');
      },
      getCollectionAsync: async () => []
    });
    const failingManager = new PersistenceManager(failingAdapter as any);
    const readFailOutcome = await updateProcessWithConfidentialRevocationAsync({
      manager: failingManager,
      isHydrated: true,
      procWithMeta: { ...dbProcClean, confidential: false },
      existingProcess: dbProcClean,
      portalLinks: [],
      currentUser: adminUser,
      onProcessPersisted: () => {},
      onLinksRevoked: () => {}
    });
    check(
      !readFailOutcome.ok,
      'ACH-507-01: falha ao consultar estado autoritativo bloqueia mutação fail-closed'
    );

    // 1d. Link sem authorizationVersion ou com NaN/-1 é rejeitado fail-closed em frontend e backend
    const validProc = createSampleProcess({ id: 'prc-ver-chk', portalAuthorizationVersion: 0 });
    const unversionedLink = { ...createPortalLink(validProc.id, sampleClient.id, 30, 0) } as any;
    delete unversionedLink.authorizationVersion;
    const nanLink = { ...createPortalLink(validProc.id, sampleClient.id, 30, 0), authorizationVersion: Number.NaN } as any;
    const negLink = { ...createPortalLink(validProc.id, sampleClient.id, 30, 0), authorizationVersion: -1 };

    check(
      !buildSanitizedPublicData(unversionedLink, validProc, sampleClient, []).success,
      'ACH-507-01: buildSanitizedPublicData rejeita link sem authorizationVersion'
    );
    check(
      !buildSanitizedPublicData(nanLink, validProc, sampleClient, []).success &&
        !buildSanitizedPublicData(negLink, validProc, sampleClient, []).success,
      'ACH-507-01: buildSanitizedPublicData rejeita authorizationVersion NaN ou negativo'
    );

    const { repo } = createMemoryPortalRepo({
      processes: [validProc],
      clients: [sampleClient],
      links: [unversionedLink, negLink]
    });
    const unverHttp = await resolvePublicPortalRequest({
      rawToken: unversionedLink.token,
      clientIp: '198.51.100.10',
      rateLimitSalt,
      repo
    });
    const negHttp = await resolvePublicPortalRequest({
      rawToken: negLink.token,
      clientIp: '198.51.100.10',
      rateLimitSalt,
      repo
    });
    check(
      unverHttp.statusCode === 404 && negHttp.statusCode === 404,
      'ACH-507-01: resolvePublicPortalRequest rejeita fail-closed (HTTP 404) link sem versão ou versão negativa'
    );

    // 1e. Ciclo completo: link v0 -> ativa sigilo -> libera sigilo (v1) -> link antigo jamais volta mesmo se adulterado
    const lifecycleProc = createSampleProcess({
      id: 'prc-lifecycle',
      confidential: false,
      portalAuthorizationVersion: 0
    });
    const oldLinkV0 = createPortalLink(lifecycleProc.id, sampleClient.id, 30, 0);
    await manager.createDocAsync('processes', lifecycleProc.id, lifecycleProc);
    await manager.createDocAsync('portal_links', oldLinkV0.id, oldLinkV0);

    let savedLifecycleProc = lifecycleProc;
    const revokedIdsCollector = new Set<string>();
    const activateOutcome = await updateProcessWithConfidentialRevocationAsync({
      manager,
      isHydrated: true,
      procWithMeta: { ...lifecycleProc, confidential: true },
      existingProcess: lifecycleProc,
      portalLinks: [], // até mesmo sem estar em props, deve revogar o link do DB!
      currentUser: adminUser,
      onProcessPersisted: p => {
        savedLifecycleProc = p;
      },
      onLinksRevoked: ids => ids.forEach(id => revokedIdsCollector.add(id))
    });
    check(
      activateOutcome.ok &&
        savedLifecycleProc.confidential === true &&
        (savedLifecycleProc.portalAuthorizationVersion ?? 0) >= 1 &&
        revokedIdsCollector.has(oldLinkV0.id),
      'ACH-507-01: ativar sigilo incrementa versão e revoga também links presentes somente no DB'
    );

    // Libera sigilo posteriormente
    const releaseOutcome = await updateProcessWithConfidentialRevocationAsync({
      manager,
      isHydrated: true,
      procWithMeta: { ...savedLifecycleProc, confidential: false },
      existingProcess: savedLifecycleProc,
      portalLinks: [],
      currentUser: adminUser,
      onProcessPersisted: p => {
        savedLifecycleProc = p;
      },
      onLinksRevoked: () => {}
    });
    check(
      releaseOutcome.ok &&
        savedLifecycleProc.confidential === false &&
        (savedLifecycleProc.portalAuthorizationVersion ?? 0) >= 1,
      'ACH-507-01: liberação posterior de sigilo preserva portalAuthorizationVersion incrementada'
    );

    // Atacante reativa manualmente oldLinkV0 no storage (simulando inconsistência ou bypass)
    const tamperedOldLink: ClientPortalLink = { ...oldLinkV0, isActive: true, revokedAt: undefined };
    const newValidLinkV1 = createPortalLink(
      lifecycleProc.id,
      sampleClient.id,
      30,
      savedLifecycleProc.portalAuthorizationVersion
    );
    const { repo: lifecycleRepo } = createMemoryPortalRepo({
      processes: [savedLifecycleProc],
      clients: [sampleClient],
      links: [tamperedOldLink, newValidLinkV1],
      users: [adminUser]
    });
    const oldRes = await resolvePublicPortalRequest({
      rawToken: tamperedOldLink.token,
      clientIp: '198.51.100.11',
      rateLimitSalt,
      repo: lifecycleRepo
    });
    const newRes = await resolvePublicPortalRequest({
      rawToken: newValidLinkV1.token,
      clientIp: '198.51.100.12',
      rateLimitSalt,
      repo: lifecycleRepo
    });
    check(
      oldRes.statusCode === 404 && newRes.statusCode === 200,
      'ACH-507-01: link antigo adulterado para isActive=true continua bloqueado por versão (404), enquanto novo link funciona (200)'
    );

    // 1f. Trava síncrona de execução concorrente em atualização sigilosa
    let resolveSlowRead!: () => void;
    const slowReadGate = new Promise<void>(r => {
      resolveSlowRead = r;
    });
    const slowAdapter = Object.assign(Object.create(Object.getPrototypeOf(adapter)), adapter, {
      getDocAsync: async (...args: any[]) => {
        await slowReadGate;
        return adapter.getDocAsync(args[0], args[1]);
      }
    });
    const slowManager = new PersistenceManager(slowAdapter as any);
    const firstPromise = updateProcessWithConfidentialRevocationAsync({
      manager: slowManager,
      isHydrated: true,
      procWithMeta: { ...savedLifecycleProc, confidential: true },
      existingProcess: savedLifecycleProc,
      portalLinks: [],
      currentUser: adminUser,
      onProcessPersisted: () => {},
      onLinksRevoked: () => {}
    });
    check(
      isConfidentialProcessUpdateInFlight(savedLifecycleProc.id) === true,
      'ACH-507-01: isConfidentialProcessUpdateInFlight indica operação em curso imediatamente'
    );
    const concurrentSecond = await updateProcessWithConfidentialRevocationAsync({
      manager: slowManager,
      isHydrated: true,
      procWithMeta: { ...savedLifecycleProc, confidential: false },
      existingProcess: savedLifecycleProc,
      portalLinks: [],
      currentUser: adminUser,
      onProcessPersisted: () => {},
      onLinksRevoked: () => {}
    });
    resolveSlowRead();
    await firstPromise;
    check(
      !concurrentSecond.ok && !isConfidentialProcessUpdateInFlight(savedLifecycleProc.id),
      'ACH-507-01: execução concorrente sobre o mesmo processo é bloqueada e lock é liberado após término'
    );
  }

  // -----------------------------------------------------------------
  // 2. ACH-507-02 — Imutabilidade Estrita de `audit_logs` / `logs` no `LocalStorageAdapter`
  // -----------------------------------------------------------------
  console.log('\n2. [ACH-507-02] Imutabilidade estrita de audit_logs/logs em todos os métodos do LocalStorageAdapter');
  {
    const mockStorage = new MockLocalStorage();
    attachMockStorage(mockStorage);
    const adapter = new LocalStorageAdapter();

    const log1 = { id: 'log-immutable-1', action: 'Login', entity: 'Sistema', timestamp: '2026-01-01T00:00:00Z' };
    const log2 = { id: 'log-immutable-2', action: 'Criar', entity: 'Processo', timestamp: '2026-01-01T01:00:00Z' };

    await adapter.createDocAsync('audit_logs', log1.id, log1);
    await adapter.setDocAsync('logs', log2.id, log2);

    const expectRejectAsync = async (fn: () => Promise<any>, label: string) => {
      let rejected = false;
      try {
        await fn();
      } catch {
        rejected = true;
      }
      check(rejected, label);
    };
    const expectRejectSync = (fn: () => any, label: string) => {
      let rejected = false;
      try {
        fn();
      } catch {
        rejected = true;
      }
      check(rejected, label);
    };

    await expectRejectAsync(
      () => adapter.createDocAsync('audit_logs', log1.id, { ...log1, action: 'Adulterado' }),
      'ACH-507-02: createDocAsync rejeita criação com ID existente em audit_logs'
    );
    await expectRejectAsync(
      () => adapter.setDocAsync('audit_logs', log1.id, { ...log1, action: 'Adulterado' }),
      'ACH-507-02: setDocAsync rejeita sobrescrita de ID existente em audit_logs'
    );
    await expectRejectAsync(
      () => adapter.updateDocAsync('audit_logs', log1.id, { action: 'Adulterado' }),
      'ACH-507-02: updateDocAsync rejeita atualização em audit_logs'
    );
    await expectRejectAsync(
      () => adapter.deleteDocAsync('audit_logs', log1.id),
      'ACH-507-02: deleteDocAsync rejeita exclusão em audit_logs'
    );
    await expectRejectAsync(
      () => adapter.deleteManyDocsAsync('logs', [log1.id]),
      'ACH-507-02: deleteManyDocsAsync rejeita exclusão em lote em logs'
    );
    await expectRejectAsync(
      () => adapter.commitBatchAsync([{ type: 'update', collection: 'audit_logs', docId: log1.id, data: { action: 'X' } }]),
      'ACH-507-02: commitBatchAsync rejeita operação update em audit_logs'
    );
    await expectRejectAsync(
      () => adapter.commitBatchAsync([{ type: 'delete', collection: 'logs', docId: log2.id }]),
      'ACH-507-02: commitBatchAsync rejeita operação delete em logs'
    );
    await expectRejectAsync(
      () =>
        adapter.commitBatchAsync([
          { type: 'create', collection: 'audit_logs', docId: 'log-dup', data: { action: 'A' } },
          { type: 'create', collection: 'logs', docId: 'log-dup', data: { action: 'B' } }
        ]),
      'ACH-507-02: commitBatchAsync rejeita IDs duplicados intralote em audit_logs'
    );
    expectRejectSync(
      () => adapter.set('logs', [log1]),
      'ACH-507-02: set síncrono rejeita exclusão de registro existente em logs'
    );
    expectRejectSync(
      () => adapter.set('logs', [{ ...log1, action: 'Editado' }, log2]),
      'ACH-507-02: set síncrono rejeita adulteração de registro existente em logs'
    );
    await expectRejectAsync(
      () => adapter.setAsync('audit_logs', []),
      'ACH-507-02: setAsync rejeita truncamento/apagamento de audit_logs'
    );
    expectRejectSync(() => adapter.remove('logs'), 'ACH-507-02: remove síncrono rejeita remoção de logs');
    await expectRejectAsync(
      () => adapter.removeAsync('audit_logs'),
      'ACH-507-02: removeAsync rejeita remoção de audit_logs'
    );

    const logsAfterAttacks = await adapter.getCollectionAsync<any>('audit_logs');
    check(
      logsAfterAttacks.length === 2 &&
        logsAfterAttacks.find(l => l.id === log1.id)?.action === 'Login' &&
        logsAfterAttacks.find(l => l.id === log2.id)?.action === 'Criar',
      'ACH-507-02: conteúdo original de audit_logs permanece 100% íntegro após todos os ataques'
    );
  }

  // -----------------------------------------------------------------
  // 3. ACH-507-03 — Canonização RFC 5952 IPv6 & Allowlist
  // -----------------------------------------------------------------
  console.log('\n3. [ACH-507-03] Canonização RFC 5952 IPv6, IPv4-mapped e PORTAL_TRUSTED_PROXY_IPS');
  {
    const eqForms = [
      '2001:0db8:0000:0000:0000:0000:0000:0001',
      '2001:DB8::1',
      '[2001:0DB8:0:0:0:0:0:1]:443',
      '2001:db8:0:0::1'
    ];
    const normalizedEq = eqForms.map(f => normalizeClientIp(f));
    const hashedEq = eqForms.map(f => hashClientIp(f, rateLimitSalt));
    check(
      normalizedEq.every(v => v === '2001:db8::1') && new Set(hashedEq).size === 1,
      'ACH-507-03: formas equivalentes IPv6 (expandido/maiúsculo/colchetes+porta) produzem mesmo IP e hash'
    );

    check(
      normalizeClientIp('2001:0db8:0000:0000:0001:0000:0000:0001') === '2001:db8::1:0:0:1' &&
        normalizeClientIp('2001:db8:0:1:1:1:1:1') === '2001:db8:0:1:1:1:1:1',
      'ACH-507-03: desempate à esquerda na maior sequência de zeros e não-compressão de zero único (RFC 5952)'
    );

    check(
      normalizeClientIp('::ffff:192.0.2.128') === '192.0.2.128' &&
        normalizeClientIp('::ffff:c000:0280') === '192.0.2.128' &&
        normalizeClientIp('0:0:0:0:0:ffff:c000:280') === '192.0.2.128',
      'ACH-507-03: IPv4-mapped IPv6 (pontuado e hexadecimal) canoniza para IPv4'
    );

    check(
      normalizeClientIp('fe80::1%eth0') === null &&
        normalizeClientIp('[2001:db8::1]:99999') === null &&
        normalizeClientIp('not-an-ip') === null,
      'ACH-507-03: rejeita IPs inválidos, porta inválida ou zone IDs'
    );

    const proxyCfg = resolveExpressTrustProxyConfig({
      trustProxy: true,
      trustedProxyIps: ['2001:db8::a']
    });
    const extracted = extractExpressClientIp(
      {
        headers: { 'x-forwarded-for': '2001:0db8:0000:0000:0000:0000:0000:0099' },
        socket: { remoteAddress: '2001:0DB8:0000:0000:0000:0000:0000:000A' }
      },
      { trustProxy: true, trustedProxyIps: ['2001:db8::a'] }
    );
    check(
      proxyCfg.trustProxy && proxyCfg.trustedProxySet.has('2001:db8::a') && extracted === '2001:db8::99',
      'ACH-507-03: allowlist de proxy reconhece forma expandida equivalente ao IPv6 canônico configurado'
    );
  }

  // -----------------------------------------------------------------
  // 4. ACH-507-04 — Controle de Duplo Clique & Concorrência na UI React
  // -----------------------------------------------------------------
  console.log('\n4. [ACH-507-04] Proteção contra duplo clique em ConfirmModal, Processes e CaseFolderView');
  {
    const container = document.getElementById('root')!;
    const root = createRoot(container);

    try {
      // 4a. ConfirmModal: duplo clique simultâneo + recuperação após falha
      let confirmCalls = 0;
      let rejectCurrent!: (err: Error) => void;
      let resolveCurrent!: () => void;
      let shouldFailNext = true;

      const onConfirmMock = () => {
        confirmCalls += 1;
        return new Promise<void>((resolve, reject) => {
          resolveCurrent = resolve;
          rejectCurrent = reject;
        });
      };

      await act(async () => {
        root.render(
          <ConfirmModal
            isOpen={true}
            title="Confirmar Exclusão"
            message="Confirma?"
            confirmLabel="Excluir"
            onConfirm={onConfirmMock}
            onCancel={() => {}}
          />
        );
        await flushMicrotasks();
      });

      const confirmBtn1 = Array.from(container.querySelectorAll('button')).find(b =>
        b.textContent?.includes('Excluir')
      ) as HTMLButtonElement;

      await act(async () => {
        confirmBtn1.click();
        confirmBtn1.click();
        await Promise.resolve();
      });
      check(
        confirmCalls === 1 && confirmBtn1.disabled && confirmBtn1.textContent?.includes('Processando'),
        'ACH-507-04: ConfirmModal bloqueia duplo clique síncrono e desabilita botão durante Promise'
      );

      // Rejeita e verifica se trava foi liberada para nova tentativa
      await act(async () => {
        if (shouldFailNext) {
          shouldFailNext = false;
          rejectCurrent(new Error('Falha transitória'));
        }
        await flushMicrotasks();
      });
      check(
        !confirmBtn1.disabled,
        'ACH-507-04: ConfirmModal libera trava e botão após erro sem travar modal'
      );

      await act(async () => {
        confirmBtn1.click();
        await Promise.resolve();
        resolveCurrent();
        await flushMicrotasks();
      });
      check(
        confirmCalls === 2,
        'ACH-507-04: ConfirmModal permite nova tentativa controlada após recuperação de falha'
      );

      // 4b. Processes: duplo clique em onDeleteProcess (aba Documentos removida)
      const proc = createSampleProcess();
      let deleteProcCalls = 0;
      let finishDelProc!: () => void;

      await act(async () => {
        root.render(
          <Processes
            processes={[proc]}
            clients={[sampleClient]}
            movements={[]}
            transactions={[]}
            portalLinks={[]}
            currentUser={adminUser}
            onAddProcess={async () => true}
            onUpdateProcess={async () => true}
            onDeleteProcess={() => {
              deleteProcCalls += 1;
              return new Promise<boolean>(r => {
                finishDelProc = () => r(true);
              });
            }}
            onAddMovement={async () => undefined}
            onUpdateMovement={async () => true}
            onDeleteMovement={async () => true}
            onGeneratePortalLink={async () => true}
            onRevokePortalLink={async () => true}
            onNavigateToPortal={() => {}}
          />
        );
        await flushMicrotasks();
      });

      // Clica no card do processo na lista para selecionar e abrir o painel de detalhes
      const procCard = Array.from(container.querySelectorAll('div')).find(
        d => d.textContent?.includes(proc.number) && d.className.includes('cursor-pointer')
      ) as HTMLElement | undefined;
      await act(async () => {
        procCard?.click();
        await flushMicrotasks();
      });

      // Módulo Documentos removido: o detalhe do processo não deve mais oferecer a aba nem o botão Anexar
      const docsTabBtn = Array.from(container.querySelectorAll('button')).find(b =>
        b.textContent?.includes('Documentos (')
      );
      check(!docsTabBtn, 'DOC-REMOVIDO: Processes não exibe mais a aba Documentos');
      check(
        !Array.from(container.querySelectorAll('button[type="submit"]')).some(b => b.textContent?.includes('Anexar')),
        'DOC-REMOVIDO: Processes não exibe mais o botão Anexar'
      );

      // Testa exclusão com duplo clique no ConfirmModal dentro de Processes
      const deleteProcBtn = Array.from(container.querySelectorAll('button')).find(
        b => b.title === 'Excluir Processo'
      ) as HTMLButtonElement | undefined;
      if (deleteProcBtn) {
        await act(async () => {
          deleteProcBtn.click();
          await flushMicrotasks();
        });
        const confirmDelBtn = Array.from(container.querySelectorAll('button')).find(
          b => b.textContent?.includes('Sim, Excluir Processo')
        ) as HTMLButtonElement | undefined;
        if (confirmDelBtn) {
          await act(async () => {
            confirmDelBtn.click();
            confirmDelBtn.click();
            await Promise.resolve();
          });
          check(
            deleteProcCalls === 1 && confirmDelBtn.disabled,
            'ACH-507-04: Processes.tsx exclusão via ConfirmModal executa onDeleteProcess apenas 1 vez em duplo clique'
          );
          await act(async () => {
            finishDelProc?.();
            await flushMicrotasks();
          });
        } else {
          check(false, 'ACH-507-04: botão Sim, Excluir Processo encontrado no ConfirmModal');
        }
      } else {
        check(false, 'ACH-507-04: botão Excluir Processo encontrado');
      }

      // 4c. CaseFolderView: duplo clique em Unlink Process e DeleteNote
      let updateCaseCalls = 0;
      let finishCaseUpdate!: () => void;
      const sampleCase: CaseFolder = {
        id: 'cas-1',
        code: 'CASO-001',
        title: 'Ação de Cobrança Caso 1',
        clientId: sampleClient.id,
        area: 'Cível',
        status: 'Em andamento',
        priority: 'Alta',
        description: 'Objeto da lide de cobrança para validação de concorrência.',
        startDate: '2026-02-01',
        responsibleLawyerId: adminUser.id,
        responsibleLawyerName: adminUser.name,
        processIds: [proc.id],
        notes: [
          {
            id: 'note-1',
            caseId: 'cas-1',
            authorId: adminUser.id,
            authorName: adminUser.name,
            title: 'Audiência inicial',
            category: 'Geral',
            content: 'Nota de audiência importante',
            createdAt: '2026-03-01T10:00:00Z'
          }
        ],
        nextAction: {
          description: 'Protocolar manifestação',
          responsibleId: adminUser.id,
          responsibleName: adminUser.name,
          status: 'Pendente',
          targetDate: '2026-12-01'
        },
        createdAt: '2026-02-01T00:00:00Z'
      };

      await act(async () => {
        root.render(
          <CaseFolderView
            cases={[sampleCase]}
            clients={[sampleClient]}
            processes={[proc]}
            movements={[]}
            tasks={[]}
            events={[]}
            transactions={[]}
            currentUser={adminUser}
            selectedCaseId={sampleCase.id}
            onSelectCase={() => {}}
            onAddCase={async () => true}
            onUpdateCase={() => {
              updateCaseCalls += 1;
              return new Promise<boolean>(r => {
                finishCaseUpdate = () => r(true);
              });
            }}
            onDeleteCase={async () => true}
            onAddMovement={async () => undefined}
            onAddTask={async () => true}
            onUpdateTask={async () => true}
            onAddEvent={async () => true}
            onAddTransaction={async () => true}
            onNavigate={() => {}}
          />
        );
        await flushMicrotasks();
      });

      // Módulo Documentos removido: a Pasta do Caso não oferece mais "Anexar Documento"
      check(
        !Array.from(container.querySelectorAll('button')).some(b => b.textContent?.includes('Anexar Documento')),
        'DOC-REMOVIDO: CaseFolderView não exibe mais o botão Anexar Documento'
      );

      // Aba Processos Judiciais -> Desvincular processo
      const processosTabBtn = Array.from(container.querySelectorAll('button')).find(b =>
        b.textContent?.includes('Processos Judiciais (1)')
      ) as HTMLButtonElement | undefined;
      await act(async () => {
        processosTabBtn?.click();
        await flushMicrotasks();
      });
      const unlinkBtn = Array.from(container.querySelectorAll('button')).find(
        b => b.textContent?.includes('Desvincular deste Caso')
      ) as HTMLButtonElement | undefined;
      if (unlinkBtn) {
        await act(async () => {
          unlinkBtn.click();
          unlinkBtn.click();
          await Promise.resolve();
        });
        check(
          updateCaseCalls === 1 && unlinkBtn.disabled,
          'ACH-507-04: CaseFolderView handleToggleProcessLink bloqueia duplo clique e desabilita ação'
        );
        await act(async () => {
          finishCaseUpdate?.();
          await flushMicrotasks();
        });
      } else {
        check(false, 'ACH-507-04: botão Desvincular deste Caso encontrado');
      }

      // Aba Anotações -> Excluir nota
      const notasTabBtn = Array.from(container.querySelectorAll('button')).find(b =>
        b.textContent?.includes('Anotações (1)')
      ) as HTMLButtonElement | undefined;
      await act(async () => {
        notasTabBtn?.click();
        await flushMicrotasks();
      });
      const delNoteBtn = Array.from(container.querySelectorAll('button')).find(
        b => b.title === 'Excluir nota'
      ) as HTMLButtonElement | undefined;
      if (delNoteBtn) {
        await act(async () => {
          delNoteBtn.click();
          delNoteBtn.click();
          await Promise.resolve();
        });
        check(
          updateCaseCalls === 2 && delNoteBtn.disabled,
          'ACH-507-04: CaseFolderView handleDeleteNote bloqueia duplo clique e desabilita ação'
        );
        await act(async () => {
          finishCaseUpdate?.();
          await flushMicrotasks();
        });
      } else {
        check(false, 'ACH-507-04: botão Excluir nota encontrado');
      }
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  }

  // -----------------------------------------------------------------
  // 5. ACH-507-05 — Express Error Middleware Ordering & Sanitized Responses
  // -----------------------------------------------------------------
  console.log('\n5. [ACH-507-05] Ordem do middleware de erro no Express (Vite/estáticos -> JSON handler)');
  {
    // Simula middleware de Vite/estático quebrando dentro do slot frontendRouter (montado ANTES do error handler)
    frontendRouter.get('/__test-vite-crash', (_req, _res, next) => {
      next(new Error('/internal/secret/path/node_modules/vite failed with stack info'));
    });

    const server = http.createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as any;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const crashRes = await makeHttpRequest(baseUrl, 'GET', '/__test-vite-crash');
      const crashJson = JSON.parse(crashRes.text);
      check(
        Boolean(crashRes.status === 500 &&
          crashRes.headers['x-powered-by'] === undefined &&
          crashRes.headers['content-type']?.includes('application/json') &&
          crashJson.error === 'INTERNAL_ERROR' &&
          !crashRes.text.includes('/internal/secret/path') &&
          !crashRes.text.includes('<html')),
        'ACH-507-05: erro em middleware montado no slot frontendRouter cai no error handler JSON sem vazar HTML/path/stack'
      );

      const notFoundApi = await makeHttpRequest(baseUrl, 'GET', '/api/endpoint-que-nao-existe');
      const notFoundJson = JSON.parse(notFoundApi.text);
      check(
        notFoundApi.status === 404 && notFoundJson.error === 'NOT_FOUND',
        'ACH-507-05: rota /api/* inexistente retorna JSON 404 controlado'
      );

      const badJsonRes = await makeHttpRequest(baseUrl, 'POST', '/api/rota-generica', '{invalid_json', {
        'Content-Type': 'application/json'
      });
      const badJsonBody = JSON.parse(badJsonRes.text);
      check(
        badJsonRes.status === 400 && badJsonBody.error === 'INVALID_REQUEST',
        'ACH-507-05: JSON malformado retorna JSON 400 sanitizado'
      );

      const malformedParamRes = await makeHttpRequest(baseUrl, 'GET', '/portal/%E0%A4%A');
      const malformedParamJson = JSON.parse(malformedParamRes.text);
      check(
        malformedParamRes.status === 400 && malformedParamJson.error === 'INVALID_REQUEST',
        'ACH-507-05: parâmetro URI malformado (/portal/%E0%A4%A) retorna JSON 400 sanitizado'
      );
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  }

  // -----------------------------------------------------------------
  // 6. ACH-507-06 — Rate Limiting sem IP Identificado (Sem Bloqueio Cruzado + Sem PII)
  // -----------------------------------------------------------------
  console.log('\n6. [ACH-507-06] Rate limiting seguro quando IP é unknown sem cross-client starvation');
  {
    const procA = createSampleProcess({ id: 'prc-rl-a' });
    const procB = createSampleProcess({ id: 'prc-rl-b' });
    const linkA = createPortalLink(procA.id, sampleClient.id, 30, 0);
    const linkB = createPortalLink(procB.id, sampleClient.id, 30, 0);
    const { repo, accessLogs } = createMemoryPortalRepo({
      processes: [procA, procB],
      clients: [sampleClient],
      links: [linkA, linkB],
      users: [adminUser]
    });

    const warnings: string[] = [];
    const origWarn = console.warn;
    console.warn = (...args: any[]) => {
      warnings.push(args.map(a => String(a)).join(' '));
    };

    try {
      const attackerToken = 'attacker_unknown_token_123456';
      for (let i = 0; i < PORTAL_RATE_LIMIT_MAX; i++) {
        await resolvePublicPortalRequest({
          rawToken: attackerToken,
          clientIp: 'unknown',
          rateLimitSalt,
          nowMs: 1_700_000_000_000 + i * 10,
          repo
        });
      }
      const blockedAttacker = await resolvePublicPortalRequest({
        rawToken: attackerToken,
        clientIp: 'unknown',
        rateLimitSalt,
        nowMs: 1_700_000_000_000 + PORTAL_RATE_LIMIT_MAX * 10,
        repo
      });

      const legitimateClientB = await resolvePublicPortalRequest({
        rawToken: linkB.token,
        clientIp: 'unknown',
        rateLimitSalt,
        nowMs: 1_700_000_000_000 + PORTAL_RATE_LIMIT_MAX * 10,
        repo
      });

      const bucketKey = hashUnidentifiedRateLimitBucket(attackerToken, rateLimitSalt);
      check(
        blockedAttacker.statusCode === 429 && legitimateClientB.statusCode === 200,
        'ACH-507-06: flooding com IP unknown bloqueia (429) o bucket do token atacado sem bloquear cliente legítimo B (200)'
      );
      check(
        warnings.length > 0 &&
          warnings.every(w => !w.includes(attackerToken) && !w.includes(linkB.token)) &&
          bucketKey !== hashClientIp('unknown', rateLimitSalt) &&
          accessLogs[0]?.ipHash === hashClientIp('unknown', rateLimitSalt),
        'ACH-507-06: ausência de IP gera aviso operacional sem expor token e preserva ipHash separado do bucket de rate limit'
      );
    } finally {
      console.warn = origWarn;
    }
  }

  // -----------------------------------------------------------------
  // 7. ACH-507-07 — Consistência da `writeQueue` & Snapshot Backup + Rollback
  // -----------------------------------------------------------------
  console.log('\n7. [ACH-507-07] Serialização writeQueue (leituras/gravações), trava sync/async e rollback');
  {
    const mockStorage = new MockLocalStorage();
    attachMockStorage(mockStorage);
    const adapter = new LocalStorageAdapter();

    // 7a. Leitura assíncrona concorrente com gravação enfileirada vê estado atualizado + 2 writes não perdem registro
    const p1Write = adapter.createDocAsync('clients', 'cli-q1', { id: 'cli-q1', name: 'Primeiro' });
    const p2Write = adapter.createDocAsync('clients', 'cli-q2', { id: 'cli-q2', name: 'Segundo' });
    const pRead = adapter.getCollectionAsync<any>('clients');
    const pDocRead = adapter.getDocAsync<any>('clients', 'cli-q1');

    // Enquanto gravações estão pendentes na fila, set síncrono legado deve ser bloqueado (sem silent clobber!)
    let syncClobberBlocked = false;
    try {
      adapter.set('clients', []);
    } catch (err: any) {
      syncClobberBlocked = String(err?.message || '').includes('Conflito de concorrência');
    }

    let syncImportBlocked = false;
    globalPersistenceManager.setAdapter(adapter);
    try {
      const snap: DatabaseSnapshot = {
        clients: [sampleClient],
        processes: [],
        movements: [],
        tasks: [],
        events: [],
        transactions: [],
        documents: [],
        cases: [],
        users: [adminUser],
        logs: [],
        notifications: [],
        portalLinks: [],
        settings: { tradeName: 'Teste' } as OfficeSettings
      };
      try {
        applyImportedSnapshot(snap, true);
      } catch (err: any) {
        syncImportBlocked = String(err?.message || '').includes('Conflito de concorrência');
      }

      const [, , colRead, docRead] = await Promise.all([p1Write, p2Write, pRead, pDocRead]);
      check(
        syncClobberBlocked && syncImportBlocked,
        'ACH-507-07: gravação síncrona e snapshot síncrono são bloqueados enquanto há writes pendentes na fila'
      );
      check(
        colRead.length === 2 &&
          colRead.some(c => c.id === 'cli-q1') &&
          colRead.some(c => c.id === 'cli-q2') &&
          docRead?.name === 'Primeiro',
        'ACH-507-07: leituras assíncronas aguardam writes enfileirados e 2 gravações paralelas preservam ambos registros'
      );

      // 7b. applyImportedSnapshotAsync aguarda writes e grava serializado
      await applyImportedSnapshotAsync(snap, true);
      check(
        (await adapter.getCollectionAsync<any>('clients')).some(c => c.id === sampleClient.id),
        'ACH-507-07: applyImportedSnapshotAsync executa com sucesso serializado na fila'
      );
    } finally {
      globalPersistenceManager.useLocalAdapter();
    }

    // 7c. Falha durante batch aciona rollback compensatório; dupla falha expõe PartialBatchExecutionError
    mockStorage.failOnKey = 'lexflow_tasks';
    let batchErr: any = null;
    try {
      await adapter.commitBatchAsync([
        { type: 'create', collection: 'clients', docId: 'cli-rollback', data: { name: 'Rollback' } },
        { type: 'create', collection: 'tasks', docId: 'tsk-fail', data: { title: 'Falha' } }
      ]);
    } catch (err) {
      batchErr = err;
    }
    mockStorage.failOnKey = null;
    const clientsAfterRollback = await adapter.getCollectionAsync<any>('clients');
    check(
      batchErr !== null && !clientsAfterRollback.some(c => c.id === 'cli-rollback'),
      'ACH-507-07: falha parcial no batch reverte chave anterior (clients) preservando estado consistente'
    );

    // Dupla falha durante rollback
    mockStorage.failOnKey = 'lexflow_tasks';
    mockStorage.enableRestoreFault('lexflow_clients');
    let doubleFaultErr: any = null;
    try {
      await adapter.commitBatchAsync([
        { type: 'create', collection: 'clients', docId: 'cli-double-fault', data: { name: 'DF' } },
        { type: 'create', collection: 'tasks', docId: 'tsk-fail-2', data: { title: 'Falha' } }
      ]);
    } catch (err) {
      doubleFaultErr = err;
    }
    mockStorage.failOnKey = null;
    mockStorage.enableRestoreFault(null);
    check(
      isPartialBatchExecutionError(doubleFaultErr),
      'ACH-507-07: falha dupla durante rollback lança PartialBatchExecutionError explícito (sem mascaramento ACID)'
    );
  }

  // -----------------------------------------------------------------
  // 8. Seção 9 & 10 — Remoção de integrações automáticas & Preservação do Portal
  // -----------------------------------------------------------------
  console.log('\n8. [Seção 9 & 10] Ausência de integrações automáticas + preservação do catálogo CNJ & Portal do Cliente');
  {
    const removedFiles = [
      'src/services/pjeService.ts',
      'src/services/connectors/tjesConnector.ts',
      'src/services/connectors/pjeGenericConnector.ts',
      'src/services/connectors/eprocConnector.ts',
      'src/services/connectors/esajConnector.ts',
      'src/services/connectors/pdpjConnector.ts',
      'src/services/connectors/datajudConnector.ts',
      'src/services/connectors/courtConnector.ts',
      'src/services/datajudService.ts',
      'src/components/PJeIntegration.tsx'
    ];
    check(
      removedFiles.every(rel => !fs.existsSync(path.resolve(process.cwd(), rel))),
      'Seção 9: serviço PJe, conectores e módulo DataJud foram removidos do repositório (andamentos 100% manuais)'
    );

    // Preservação do catálogo de tribunais + validação CNJ
    const cnjCheck = validateAndDetectCourtFromCnj('0001234-56.2026.8.08.0001');
    check(
      cnjCheck.valid && cnjCheck.courtSuggested === 'TJES',
      'Seção 9: validador CNJ em courtRegistry.ts preservado e funcional'
    );

    // Seção 10: Portal do Cliente preservado (visibleToClient === true, sem sigilosos, sem PII/financeiro)
    const publicProc = createSampleProcess({ confidential: false, portalAuthorizationVersion: 0 });
    const portalLink = createPortalLink(publicProc.id, sampleClient.id, 30, 0);
    const movVisible: ProcessMovement = {
      id: 'mov-pub-1',
      processId: publicProc.id,
      date: '2026-06-01T10:00:00Z',
      title: 'Publicação DJE',
      description: 'Despacho publicado no DJE.',
      type: 'Publicação',
      visibleToClient: true,
      registeredByUserId: adminUser.id,
      registeredByName: adminUser.name,
      createdAt: '2026-06-01T10:00:00Z'
    };
    const movHidden: ProcessMovement = {
      id: 'mov-priv-1',
      processId: publicProc.id,
      date: '2026-06-02T10:00:00Z',
      title: 'Estratégia interna confidencial',
      description: 'Uso exclusivo do advogado.',
      type: 'Interno',
      visibleToClient: false,
      registeredByUserId: adminUser.id,
      registeredByName: adminUser.name,
      createdAt: '2026-06-02T10:00:00Z'
    };

    const { repo: portalRepo } = createMemoryPortalRepo({
      processes: [publicProc],
      clients: [sampleClient],
      links: [portalLink],
      movements: [movVisible, movHidden],
      users: [adminUser]
    });
    const portalRes = await resolvePublicPortalRequest({
      rawToken: portalLink.token,
      clientIp: '203.0.113.50',
      rateLimitSalt,
      repo: portalRepo
    });
    const serializedPortal = JSON.stringify(portalRes.body);
    check(
      portalRes.statusCode === 200 &&
        portalRes.body.success === true &&
        portalRes.body.data.movements.length === 1 &&
        portalRes.body.data.movements[0].id === movVisible.id &&
        !serializedPortal.includes('Estratégia interna') &&
        !serializedPortal.includes(sampleClient.document) &&
        !serializedPortal.includes(sampleClient.email),
      'Seção 10: Portal do Cliente preserva filtragem estrita (visibleToClient=true) e não vaza PII nem notas internas'
    );
  }

  console.log('\n===================================================================');
  console.log(`RESULTADO FINAL (ETAPA 4.1.50.8): ${passed} aprovados | ${failed} falharam`);
  console.log('===================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch(err => {
  console.error('Erro inesperado na suíte 4.1.50.8:', err);
  process.exit(1);
});
