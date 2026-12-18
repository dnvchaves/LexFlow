import assert from 'node:assert';
import http from 'node:http';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Root } from 'react-dom/client';
import { JSDOM } from 'jsdom';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
process.env.NODE_ENV = 'test';
if (!process.env.PORTAL_RATE_LIMIT_SALT) {
  process.env.PORTAL_RATE_LIMIT_SALT = 'lexflow-test-salt-41506-min-length-ok';
}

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
  AuditLog,
  Client,
  ClientPortalLink,
  OfficeSettings,
  Process,
  ProcessMovement,
  User
} from './src/types';
import {
  buildSanitizedPublicData,
  canGeneratePortalLinkForProcess,
  createPortalLink,
  updateProcessWithConfidentialRevocationAsync
} from './src/services/portalService';
import {
  FirestoreAdapter,
  FirestoreSdkDriver
} from './src/services/persistence/FirestoreAdapter';
import { LocalStorageAdapter } from './src/services/persistence/LocalStorageAdapter';
import { PersistenceManager } from './src/services/persistence/PersistenceManager';
import { executeConfirmedMutation } from './src/services/persistence/mutationController';
import { BatchWriteOperation } from './src/services/persistence/types';
import {
  extractExpressClientIp,
  PORTAL_RATE_LIMIT_MAX,
  PortalConfigurationError,
  PortalRepository,
  resolveExpressTrustProxyConfig,
  resolvePublicPortalRequest
} from './netlify/functions/portalCore';
import { app } from './server';

class MockLocalStorage implements Storage {
  private store: Record<string, string> = {};
  public onBeforeSetItem?: (key: string, value: string, callIndex: number) => void;
  private setCount = 0;

  getItem(key: string): string | null {
    return Object.prototype.hasOwnProperty.call(this.store, key) ? this.store[key] : null;
  }
  setItem(key: string, value: string): void {
    this.setCount += 1;
    if (this.onBeforeSetItem) {
      this.onBeforeSetItem(key, String(value), this.setCount);
    }
    this.store[key] = String(value);
  }
  removeItem(key: string): void {
    delete this.store[key];
  }
  clear(): void {
    this.store = {};
  }
  key(index: number): string | null {
    return Object.keys(this.store)[index] ?? null;
  }
  get length(): number {
    return Object.keys(this.store).length;
  }
  snapshot(): Record<string, string> {
    return { ...this.store };
  }
}

const sharedMockStorage = new MockLocalStorage();
(globalThis as any).localStorage = sharedMockStorage;
Object.defineProperty(dom.window, 'localStorage', {
  value: sharedMockStorage,
  configurable: true
});

let passed = 0;
let failed = 0;

function check(condition: boolean, label: string, detail?: string) {
  if (condition) {
    passed += 1;
    console.log(`  [PASS] ${label}`);
  } else {
    failed += 1;
    console.error(`  [FAIL] ${label}${detail ? ` -> ${detail}` : ''}`);
  }
}

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 15));
}

function setReactInputValue(
  input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string
) {
  const prev = input.value;
  const proto =
    input instanceof dom.window.HTMLTextAreaElement
      ? dom.window.HTMLTextAreaElement.prototype
      : input instanceof dom.window.HTMLSelectElement
      ? dom.window.HTMLSelectElement.prototype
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

const DELETE_SENTINEL = Symbol('deleteField');

function createFirestoreHarness() {
  const store = new Map<string, Record<string, any>>();
  let batchCommitFailure: { failOnCallNumber: number; code: string; message: string } | null = null;
  let batchCommitCalls = 0;

  const applySet = (docPath: string, data: Record<string, any>, options?: { merge?: boolean }) => {
    if (docPath.startsWith('audit_logs/') && (options?.merge || store.has(docPath))) {
      throw Object.assign(new Error(`audit_logs append-only violation on ${docPath}`), { code: 'permission-denied' });
    }
    const base = options?.merge && store.has(docPath) ? { ...store.get(docPath)! } : {};
    for (const [k, v] of Object.entries(data)) {
      if (v === DELETE_SENTINEL) delete base[k];
      else base[k] = JSON.parse(JSON.stringify(v));
    }
    store.set(docPath, base);
  };

  const sdkDriver: FirestoreSdkDriver = {
    doc: ((_db: any, col: string, id: string) => ({ path: `${col}/${id}`, id, col })) as any,
    collection: ((_db: any, col: string) => ({ path: col })) as any,
    deleteField: (() => DELETE_SENTINEL) as any,
    getDoc: (async (ref: any) => {
      const val = store.get(ref.path);
      return { exists: () => val !== undefined, id: ref.id, data: () => (val ? JSON.parse(JSON.stringify(val)) : undefined) };
    }) as any,
    getDocs: (async (colRef: any) => {
      const prefix = `${colRef.path}/`;
      const docs: any[] = [];
      for (const [p, val] of store.entries()) {
        if (p.startsWith(prefix)) docs.push({ id: p.slice(prefix.length), data: () => JSON.parse(JSON.stringify(val)) });
      }
      return { docs };
    }) as any,
    setDoc: (async (ref: any, data: any, options?: { merge?: boolean }) => {
      applySet(ref.path, data, options);
    }) as any,
    deleteDoc: (async (ref: any) => {
      if (ref.path.startsWith('audit_logs/')) {
        throw Object.assign(new Error('audit_logs delete forbidden'), { code: 'permission-denied' });
      }
      store.delete(ref.path);
    }) as any,
    writeBatch: (() => {
      const ops: Array<{ type: 'set' | 'delete'; ref: any; data?: any; options?: any }> = [];
      return {
        set: (ref: any, data: any, options?: any) => ops.push({ type: 'set', ref, data, options }),
        delete: (ref: any) => ops.push({ type: 'delete', ref }),
        commit: async () => {
          batchCommitCalls += 1;
          if (batchCommitFailure && batchCommitCalls === batchCommitFailure.failOnCallNumber) {
            const err = Object.assign(new Error(batchCommitFailure.message), { code: batchCommitFailure.code });
            batchCommitFailure = null;
            throw err;
          }
          for (const op of ops) {
            if (op.type === 'set') applySet(op.ref.path, op.data, op.options);
            else store.delete(op.ref.path);
          }
        }
      };
    }) as any
  };

  const adapter = new FirestoreAdapter({} as any, sdkDriver);
  const manager = new PersistenceManager(adapter);

  const createBackendRepo = (): PortalRepository => {
    const rlBuckets = new Map<string, { count: number; resetAtMs: number }>();
    return {
      async checkAndConsumeRateLimit(ipHash, nowMs, maxRequests, windowMs) {
        const cur = rlBuckets.get(ipHash);
        if (!cur || nowMs >= cur.resetAtMs) {
          rlBuckets.set(ipHash, { count: 1, resetAtMs: nowMs + windowMs });
          return { allowed: true };
        }
        cur.count += 1;
        if (cur.count > maxRequests) {
          return { allowed: false, retryAfter: Math.ceil((cur.resetAtMs - nowMs) / 1000) };
        }
        return { allowed: true };
      },
      async findPortalLinksByToken(token) {
        const results: ClientPortalLink[] = [];
        for (const [p, val] of store.entries()) {
          if (p.startsWith('portal_links/') && val.token === token) {
            results.push(JSON.parse(JSON.stringify(val)));
          }
        }
        return results;
      },
      async getProcessById(id) {
        const val = store.get(`processes/${id}`);
        return val ? (JSON.parse(JSON.stringify(val)) as Process) : null;
      },
      async getClientById(id) {
        const val = store.get(`clients/${id}`);
        return val ? (JSON.parse(JSON.stringify(val)) as Client) : null;
      },
      async getMovementsByProcessId(processId) {
        const out: ProcessMovement[] = [];
        for (const [p, val] of store.entries()) {
          if (p.startsWith('movements/') && val.processId === processId) {
            out.push(JSON.parse(JSON.stringify(val)));
          }
        }
        return out;
      },
      async getUserById(id) {
        const val = store.get(`users/${id}`);
        return val ? (JSON.parse(JSON.stringify(val)) as User) : null;
      },
      async getOfficeSettings() {
        const val = store.get('office_settings/main');
        return val ? (JSON.parse(JSON.stringify(val)) as OfficeSettings) : null;
      },
      async incrementLinkAccessMetrics(linkId, accessedAtIso) {
        const cur = store.get(`portal_links/${linkId}`);
        if (cur) {
          cur.accessCount = Number(cur.accessCount || 0) + 1;
          cur.lastAccessedAt = accessedAtIso;
        }
      },
      async recordPortalAccessLog() {}
    };
  };

  return {
    store,
    manager,
    adapter,
    createBackendRepo,
    setBatchCommitFailure: (failOnCallNumber: number, code = 'unavailable', message = 'Simulated chunk failure') => {
      batchCommitCalls = 0;
      batchCommitFailure = { failOnCallNumber, code, message };
    },
    clearFailure: () => {
      batchCommitFailure = null;
    }
  };
}

function sendRawHttpRequest(
  port: number,
  method: string,
  reqPath: string,
  headers: Record<string, string> = {},
  body?: string
): Promise<{ statusCode: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path: reqPath,
        headers
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8')
          });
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
  console.log('========================================================================');
  console.log('LEXFLOW 4.1.50.6 — SUÍTE DE REGRESSÃO DE SEGURANÇA, CONCORRÊNCIA E PERSISTÊNCIA');
  console.log('========================================================================\n');

  const testSalt = 'lexflow-portal-salt-41506-abcdef';
  const adminUser: User = {
    id: 'usr-admin-1',
    name: 'Dra. Helena Vasconcelos',
    email: 'helena@lexflow.com',
    role: 'Administrador',
    oabNumber: 'OAB/SP 123456',
    status: 'Ativo',
    createdAt: '2026-01-01T00:00:00.000Z'
  };
  const clientRecord: Client = {
    id: 'cli-new02',
    name: 'Roberto Almeida',
    type: 'PF',
    document: '111.222.333-44',
    email: 'roberto@exemplo.com',
    phone: '11999990000',
    whatsapp: '11999990000',
    address: {
      cep: '01000-000',
      state: 'SP',
      city: 'São Paulo',
      district: 'Centro',
      street: 'Rua Exemplo',
      number: '100'
    },
    createdAt: '2026-01-01T00:00:00.000Z'
  };

  // ==========================================================================
  // GRUPO 1 — NEW-02: REVOGAÇÃO IRREVERSÍVEL E FAIL-CLOSED (> 450 OPS)
  // ==========================================================================
  console.log('--- 1. NEW-02: Revogação Irreversível e Fail-Closed (> 450 ops) ---');
  {
    const h = createFirestoreHarness();
    const repo = h.createBackendRepo();
    const auditLogs: AuditLog[] = [];

    let currentProc: Process = {
      id: 'proc-new02',
      number: '0099999-11.2026.8.26.0100',
      clientId: clientRecord.id,
      area: 'Direito Cível',
      court: 'TJSP',
      office: '1ª Vara Cível',
      comarca: 'São Paulo',
      instance: '1º Grau',
      class: 'Procedimento Comum',
      subject: 'Contrato',
      clientPolo: 'Ativo',
      contraryParty: 'Réu S.A.',
      responsibleLawyerId: adminUser.id,
      responsibleLawyerName: adminUser.name,
      distributionDate: '2026-02-01',
      value: 50000,
      status: 'Em andamento',
      priority: 'Alta',
      confidential: false,
      portalAuthorizationVersion: 0,
      createdAt: '2026-02-01T00:00:00.000Z'
    };

    const movVisible: ProcessMovement = {
      id: 'mov-new02-1',
      processId: currentProc.id,
      date: '2026-02-10T10:00:00.000Z',
      title: 'Petição Inicial Protocolada',
      description: 'Distribuição confirmada nos autos.',
      type: 'Petição',
      registeredByUserId: adminUser.id,
      registeredByName: adminUser.name,
      visibleToClient: true,
      createdAt: '2026-02-10T10:00:00.000Z'
    };

    h.store.set(`users/${adminUser.id}`, adminUser);
    h.store.set(`clients/${clientRecord.id}`, clientRecord);
    h.store.set(`processes/${currentProc.id}`, currentProc);
    h.store.set(`movements/${movVisible.id}`, movVisible);

    // 1. Criar 460 links válidos vinculados ao mesmo processo
    let links: ClientPortalLink[] = [];
    for (let i = 0; i < 460; i++) {
      const lnk = createPortalLink(currentProc.id, clientRecord.id, 30, 0);
      links.push(lnk);
      h.store.set(`portal_links/${lnk.id}`, lnk);
    }

    const resBeforeFirst = await resolvePublicPortalRequest({
      rawToken: links[0].token,
      clientIp: '198.51.100.10',
      rateLimitSalt: testSalt,
      repo
    });
    const resBeforeLast = await resolvePublicPortalRequest({
      rawToken: links[459].token,
      clientIp: '198.51.100.11',
      rateLimitSalt: testSalt,
      repo
    });
    check(resBeforeFirst.statusCode === 200 && resBeforeLast.statusCode === 200, 'Passo 1: Links iniciais #1 e #460 retornam HTTP 200 antes do sigilo');

    // 2 & 3. Marcar como confidential=true e simular falha no 2º chunk (> 450 ops)
    h.setBatchCommitFailure(2, 'unavailable', 'Simulated chunk-2 drop');
    const partialRes = await updateProcessWithConfidentialRevocationAsync({
      manager: h.manager,
      isHydrated: true,
      procWithMeta: { ...currentProc, confidential: true },
      existingProcess: currentProc,
      portalLinks: links,
      currentUser: adminUser,
      onProcessPersisted: (p) => { currentProc = p; },
      onLinksRevoked: (ids, revokedAt, uid, revokedByVer) => {
        links = links.map((l) =>
          ids.has(l.id)
            ? { ...l, isActive: false, revokedAt, revokedByUserId: uid, revokedByAuthorizationVersion: revokedByVer }
            : l
        );
      },
      onAuditPersisted: (log) => { auditLogs.push(log); }
    });

    // 4. Conferir resultado parcial e proteção no banco
    const procInDbAfterPartial = h.store.get(`processes/${currentProc.id}`) as Process;
    const activeLinksStillInDb = links.filter((l) => {
      const dbLnk = h.store.get(`portal_links/${l.id}`) as ClientPortalLink;
      return dbLnk.isActive === true;
    });
    check(
      partialRes.ok === false && partialRes.partialSuccess === true && partialRes.partialDetails?.confirmedCount === 450,
      'Passos 2-4: Falha parcial no 2º lote reporta ok=false, partialSuccess=true e 450 ops confirmadas'
    );
    check(
      currentProc.confidential === true &&
      currentProc.portalRevocationPending === true &&
      currentProc.portalAuthorizationVersion === 1 &&
      procInDbAfterPartial.confidential === true &&
      procInDbAfterPartial.portalRevocationPending === true &&
      procInDbAfterPartial.portalAuthorizationVersion === 1 &&
      activeLinksStillInDb.length === 11,
      'Passo 4: Processo fica protegido (confidential=true, portalRevocationPending=true, version=1) com 11 links ainda pendentes'
    );
    check(
      auditLogs.some((l) => l.action.includes('Execução Parcial')),
      'Passo 4: Log de auditoria (Execução Parcial) gravado'
    );
    check(
      canGeneratePortalLinkForProcess(currentProc) === false,
      'Passo 4: Geração de novos links bloqueada enquanto revogação está pendente'
    );

    // 5. Tentar remover confidential enquanto portalRevocationPending=true -> deve bloquear
    const blockedUnmark = await updateProcessWithConfidentialRevocationAsync({
      manager: h.manager,
      isHydrated: true,
      procWithMeta: { ...currentProc, confidential: false },
      existingProcess: currentProc,
      portalLinks: links,
      currentUser: adminUser,
      onProcessPersisted: (p) => { currentProc = p; },
      onLinksRevoked: () => {}
    });
    check(
      blockedUnmark.ok === false && Boolean(blockedUnmark.errorMessage?.includes('revogação pendente')),
      'Passo 5: Tentativa de remover Segredo de Justiça com revogação pendente é bloqueada (fail-closed)'
    );

    // 6. Testar backend adversarialmente caso DB tivesse confidential=false precocemente
    const savedProcBackup = { ...procInDbAfterPartial };
    h.store.set(`processes/${currentProc.id}`, { ...savedProcBackup, confidential: false });
    const pendingResOnLastLink = await resolvePublicPortalRequest({
      rawToken: links[459].token,
      clientIp: '198.51.100.12',
      rateLimitSalt: testSalt,
      repo
    });
    check(
      pendingResOnLastLink.statusCode === 404,
      'Passo 6a: Backend bloqueia link pendente (404) enquanto portalRevocationPending=true mesmo se confidential fosse false'
    );

    h.store.set(`processes/${currentProc.id}`, {
      ...savedProcBackup,
      confidential: false,
      portalRevocationPending: false
    });
    const staleVersionResOnLastLink = await resolvePublicPortalRequest({
      rawToken: links[459].token,
      clientIp: '198.51.100.13',
      rateLimitSalt: testSalt,
      repo
    });
    check(
      staleVersionResOnLastLink.statusCode === 404,
      'Passo 6b: Mesmo após remoção forçada de confidential e pending, link antigo (version 0 < process version 1) retorna HTTP 404'
    );
    h.store.set(`processes/${currentProc.id}`, savedProcBackup);

    // 7. Retomar revogação mantendo confidential=true
    h.clearFailure();
    const resumeRes = await updateProcessWithConfidentialRevocationAsync({
      manager: h.manager,
      isHydrated: true,
      procWithMeta: { ...currentProc, confidential: true },
      existingProcess: currentProc,
      portalLinks: links,
      currentUser: adminUser,
      onProcessPersisted: (p) => { currentProc = p; },
      onLinksRevoked: (ids, revokedAt, uid, revokedByVer) => {
        links = links.map((l) =>
          ids.has(l.id)
            ? { ...l, isActive: false, revokedAt, revokedByUserId: uid, revokedByAuthorizationVersion: revokedByVer }
            : l
        );
      },
      onAuditPersisted: (log) => { auditLogs.push(log); }
    });
    const allRevokedInDb = links.every((l) => (h.store.get(`portal_links/${l.id}`) as ClientPortalLink).isActive === false);
    check(
      resumeRes.ok === true &&
      currentProc.portalRevocationPending === false &&
      currentProc.portalAuthorizationVersion === 1 &&
      allRevokedInDb,
      'Passo 7: Retomada conclui revogação dos 11 links restantes e limpa portalRevocationPending mantendo version=1'
    );

    // 8. Repetir operação (idempotente)
    const repeatRes = await updateProcessWithConfidentialRevocationAsync({
      manager: h.manager,
      isHydrated: true,
      procWithMeta: { ...currentProc, confidential: true },
      existingProcess: currentProc,
      portalLinks: links,
      currentUser: adminUser,
      onProcessPersisted: (p) => { currentProc = p; },
      onLinksRevoked: () => {}
    });
    check(
      repeatRes.ok === true && currentProc.portalAuthorizationVersion === 1 && currentProc.portalRevocationPending === false,
      'Passo 8: Repetição da operação é idempotente sem corromper versão de autorização'
    );

    // 9. Remover confidential após conclusão integral
    const releaseRes = await updateProcessWithConfidentialRevocationAsync({
      manager: h.manager,
      isHydrated: true,
      procWithMeta: { ...currentProc, confidential: false },
      existingProcess: currentProc,
      portalLinks: links,
      currentUser: adminUser,
      onProcessPersisted: (p) => { currentProc = p; },
      onLinksRevoked: () => {}
    });
    const procInDbAfterRelease = h.store.get(`processes/${currentProc.id}`) as Process;
    check(
      releaseRes.ok === true &&
      procInDbAfterRelease.confidential === false &&
      procInDbAfterRelease.portalRevocationPending === false &&
      procInDbAfterRelease.portalAuthorizationVersion === 1,
      'Passo 9: Remoção de confidential após conclusão preserva portalAuthorizationVersion=1'
    );

    // 10. Validar que TODOS os 460 links antigos permanecem inválidos (404 + buildSanitizedPublicData false)
    let oldLinks404Count = 0;
    for (let i = 0; i < links.length; i++) {
      const checkClient = buildSanitizedPublicData(links[i], procInDbAfterRelease, clientRecord, [movVisible]);
      if (!checkClient.success) {
        oldLinks404Count += 1;
      }
    }
    const oldFirstBackend = await resolvePublicPortalRequest({
      rawToken: links[0].token,
      clientIp: '198.51.100.14',
      rateLimitSalt: testSalt,
      repo
    });
    const oldLastBackend = await resolvePublicPortalRequest({
      rawToken: links[459].token,
      clientIp: '198.51.100.15',
      rateLimitSalt: testSalt,
      repo
    });
    check(
      oldLinks404Count === 460 && oldFirstBackend.statusCode === 404 && oldLastBackend.statusCode === 404,
      'Passo 10: Todos os 460 links antigos continuam inválidos após remoção do Segredo de Justiça'
    );

    // 11. Gerar NOVO link após retirada do sigilo e validar funcionamento normal (200)
    const freshLink = createPortalLink(
      currentProc.id,
      clientRecord.id,
      30,
      procInDbAfterRelease.portalAuthorizationVersion ?? 0
    );
    h.store.set(`portal_links/${freshLink.id}`, freshLink);
    const freshRes = await resolvePublicPortalRequest({
      rawToken: freshLink.token,
      clientIp: '198.51.100.16',
      rateLimitSalt: testSalt,
      repo
    });
    check(
      freshLink.authorizationVersion === 1 && freshRes.statusCode === 200 && freshRes.body.success === true,
      'Passo 11: Novo link gerado após retirada do sigilo (authorizationVersion=1) funciona normalmente (HTTP 200)'
    );

    // 12. Reativar sigilo -> incrementa versão para 2 e invalida o freshLink permanentemente
    let allLinksWithFresh = [...links, freshLink];
    const reConfRes = await updateProcessWithConfidentialRevocationAsync({
      manager: h.manager,
      isHydrated: true,
      procWithMeta: { ...currentProc, confidential: true },
      existingProcess: currentProc,
      portalLinks: allLinksWithFresh,
      currentUser: adminUser,
      onProcessPersisted: (p) => { currentProc = p; },
      onLinksRevoked: (ids, revokedAt, uid, ver) => {
        allLinksWithFresh = allLinksWithFresh.map((l) =>
          ids.has(l.id) ? { ...l, isActive: false, revokedAt, revokedByUserId: uid, revokedByAuthorizationVersion: ver } : l
        );
      }
    });
    const freshAfterReconf = await resolvePublicPortalRequest({
      rawToken: freshLink.token,
      clientIp: '198.51.100.17',
      rateLimitSalt: testSalt,
      repo
    });
    check(
      reConfRes.ok === true && currentProc.portalAuthorizationVersion === 2 && freshAfterReconf.statusCode === 404,
      'Passo 12: Reativação de sigilo incrementa portalAuthorizationVersion para 2 e revoga o novo link (404)'
    );

    // Falha logo no chunk 0 (0 confirmados)
    const procZeroFail: Process = {
      ...currentProc,
      id: 'proc-zero-fail',
      confidential: false,
      portalAuthorizationVersion: 0,
      portalRevocationPending: false
    };
    const zeroFailLink = createPortalLink(procZeroFail.id, clientRecord.id, 30, 0);
    h.store.set(`processes/${procZeroFail.id}`, procZeroFail);
    h.store.set(`portal_links/${zeroFailLink.id}`, zeroFailLink);
    h.setBatchCommitFailure(1, 'unavailable', 'Chunk 0 outage');
    const zeroFailRes = await updateProcessWithConfidentialRevocationAsync({
      manager: h.manager,
      isHydrated: true,
      procWithMeta: { ...procZeroFail, confidential: true },
      existingProcess: procZeroFail,
      portalLinks: [zeroFailLink],
      currentUser: adminUser,
      onProcessPersisted: () => {},
      onLinksRevoked: () => {}
    });
    check(
      zeroFailRes.ok === false && !zeroFailRes.partialSuccess && (h.store.get(`portal_links/${zeroFailLink.id}`) as ClientPortalLink).isActive === true,
      'NEW-02 Extra: Falha no lote inicial aborta integralmente sem estado fantasma em memória'
    );
  }

  // ==========================================================================
  // GRUPO 2 — CONCORRÊNCIA E TRAVA ANTI-DUPLO CLIQUE (REACT + SERVICE)
  // ==========================================================================
  console.log('\n--- 2. Concorrência: Processes.tsx (React 19 JSDOM) + portalService ---');
  {
    const h = createFirestoreHarness();
    const slowManager = h.manager;
    const procConc: Process = {
      id: 'proc-conc-1',
      number: '0008888-22.2026.8.26.0100',
      clientId: clientRecord.id,
      area: 'Direito Cível',
      court: 'TJSP',
      office: '2ª Vara Cível',
      comarca: 'São Paulo',
      instance: '1º Grau',
      class: 'Procedimento Comum',
      subject: 'Cobrança',
      clientPolo: 'Ativo',
      contraryParty: 'Empresa Beta',
      responsibleLawyerId: adminUser.id,
      responsibleLawyerName: adminUser.name,
      distributionDate: '2026-03-01',
      value: 10000,
      status: 'Em andamento',
      priority: 'Média',
      confidential: false,
      portalAuthorizationVersion: 0,
      createdAt: '2026-03-01T00:00:00.000Z'
    };
    const linkConc = createPortalLink(procConc.id, clientRecord.id, 30, 0);
    h.store.set(`processes/${procConc.id}`, procConc);
    h.store.set(`portal_links/${linkConc.id}`, linkConc);
    h.store.set(`clients/${clientRecord.id}`, clientRecord);
    h.store.set(`users/${adminUser.id}`, adminUser);

    // 2a. Duas chamadas concorrentes em updateProcessWithConfidentialRevocationAsync
    const origCommit = slowManager.commitBatchAsync.bind(slowManager);
    let releaseBatch!: () => void;
    let commitCallCount = 0;
    (slowManager as any).commitBatchAsync = async (ops: BatchWriteOperation[]) => {
      commitCallCount += 1;
      await new Promise<void>((resolve) => {
        releaseBatch = resolve;
      });
      return origCommit(ops);
    };

    const p1 = updateProcessWithConfidentialRevocationAsync({
      manager: slowManager,
      isHydrated: true,
      procWithMeta: { ...procConc, confidential: true },
      existingProcess: procConc,
      portalLinks: [linkConc],
      currentUser: adminUser,
      onProcessPersisted: () => {},
      onLinksRevoked: () => {}
    });
    const p2 = updateProcessWithConfidentialRevocationAsync({
      manager: slowManager,
      isHydrated: true,
      procWithMeta: { ...procConc, confidential: true },
      existingProcess: procConc,
      portalLinks: [linkConc],
      currentUser: adminUser,
      onProcessPersisted: () => {},
      onLinksRevoked: () => {}
    });

    await flushMicrotasks();
    releaseBatch();
    const [r1, r2] = await Promise.all([p1, p2]);
    check(
      commitCallCount === 1 && r1.ok === true && r2.ok === false,
      'Concorrência Service: Duas execuções simultâneas para o mesmo processo disparam apenas 1 batch e rejeitam a concorrente'
    );

    // 2b. JSDOM React 19: duplo clique / submissão simultânea em Processes.tsx
    const React = (await import('react')).default;
    const { act } = await import('react');
    const { createRoot } = await import('react-dom/client');
    const Processes = (await import('./src/components/Processes')).default;

    const container = document.getElementById('root')!;
    const root: Root = createRoot(container);

    let addProcCalls = 0;
    let editProcCalls = 0;
    let addMovCalls = 0;
    let genPortalCalls = 0;
    let revokePortalCalls = 0;

    let releaseAddProc!: (val: boolean) => void;
    let releaseEditProc!: (val: boolean) => void;
    let releaseAddMov!: (val: ProcessMovement | undefined) => void;
    let releaseGenPortal!: (val: boolean) => void;
    let releaseRevokePortal!: (val: boolean) => void;
    let shouldFailNextAddProc = true;

    const existingMov: ProcessMovement = {
      id: 'mov-conc-1',
      processId: procConc.id,
      date: '2026-03-02',
      title: 'Andamento Base',
      description: 'Descrição inicial',
      type: 'Petição',
      registeredByUserId: adminUser.id,
      registeredByName: adminUser.name,
      visibleToClient: true,
      createdAt: '2026-03-02T00:00:00.000Z'
    };

    await act(async () => {
      root.render(
        <Processes
          processes={[procConc]}
          clients={[clientRecord]}
          movements={[existingMov]}
          transactions={[]}
          portalLinks={[linkConc]}
          currentUser={adminUser}
          onAddProcess={async () => {
            addProcCalls += 1;
            if (shouldFailNextAddProc) {
              shouldFailNextAddProc = false;
              return new Promise<boolean>((resolve) => {
                releaseAddProc = resolve;
              });
            }
            return true;
          }}
          onUpdateProcess={async () => {
            editProcCalls += 1;
            return new Promise<boolean>((resolve) => {
              releaseEditProc = resolve;
            });
          }}
          onDeleteProcess={async () => true}
          onAddMovement={async (m) => {
            addMovCalls += 1;
            return new Promise<ProcessMovement | undefined>((resolve) => {
              releaseAddMov = () => resolve({ ...m, id: `mov-gen-${addMovCalls}`, createdAt: new Date().toISOString() });
            });
          }}
          onUpdateMovement={async () => true}
          onDeleteMovement={async () => true}
          onGeneratePortalLink={async () => {
            genPortalCalls += 1;
            return new Promise<boolean>((resolve) => {
              releaseGenPortal = resolve;
            });
          }}
          onRevokePortalLink={async () => {
            revokePortalCalls += 1;
            return new Promise<boolean>((resolve) => {
              releaseRevokePortal = resolve;
            });
          }}
          onNavigateToPortal={() => {}}
        />
      );
    });
    await flushMicrotasks();

    // Abrir Novo Processo e disparar 2 submits síncronos no mesmo tick
    const newProcBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Novo Processo'))!;
    await act(async () => {
      newProcBtn.click();
    });
    await flushMicrotasks();

    const modalForm = container.querySelector('form')!;
    const selects = Array.from(modalForm.querySelectorAll('select')) as HTMLSelectElement[];
    const allTextInputs = Array.from(modalForm.querySelectorAll('input[type="text"]')) as HTMLInputElement[];

    await act(async () => {
      if (allTextInputs[0]) {
        setReactInputValue(allTextInputs[0], '5000123-44.2026.8.26.0100');
      }
      if (selects[0]) {
        setReactInputValue(selects[0], clientRecord.id);
      }
      for (const inp of allTextInputs) {
        if (inp.placeholder?.includes('Vara')) {
          setReactInputValue(inp, '3ª Vara Cível');
        }
        if (inp.placeholder?.includes('TJMG')) {
          setReactInputValue(inp, 'TJSP');
        }
      }
    });
    await flushMicrotasks();

    await act(async () => {
      modalForm.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
      modalForm.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    });
    check(addProcCalls === 1, 'Concorrência UI (Novo Processo): Dois submits síncronos executam apenas 1 chamada onAddProcess');

    // Simula falha na 1ª tentativa (retorna false) e verifica desbloqueio em finally para nova tentativa
    await act(async () => {
      releaseAddProc(false);
      await flushMicrotasks();
    });
    await act(async () => {
      modalForm.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
      await flushMicrotasks();
    });
    check(addProcCalls === 2, 'Concorrência UI (Unlock após erro): Nova tentativa funciona normalmente após falha anterior');

    // Fecha modal de criação se ainda estiver aberto antes de testar o dossiê
    const cancelCreateBtn = Array.from(modalForm.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Cancelar')
    );
    if (cancelCreateBtn) {
      await act(async () => {
        cancelCreateBtn.click();
      });
      await flushMicrotasks();
    }

    // Seleciona o processo na lista lateral para testar edição, andamento e portal
    const procNumberSpan = Array.from(container.querySelectorAll('span')).find(
      (s) => s.textContent?.trim() === procConc.number
    );
    const procCard = procNumberSpan?.closest('div.cursor-pointer') as HTMLElement | null;
    await act(async () => {
      if (procCard) procCard.click();
    });
    await flushMicrotasks();

    // Testar Portal: duplo clique em Renovar Link e Revogar Link
    const portalTabBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Portal do Cliente')
    );
    if (portalTabBtn) {
      await act(async () => {
        portalTabBtn.click();
      });
      await flushMicrotasks();

      const renewBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Renovar Link')
      )!;
      await act(async () => {
        renewBtn.click();
        renewBtn.click();
      });
      check(genPortalCalls === 1, 'Concorrência UI (Portal Renovar): Duplo clique rápido dispara apenas 1 chamada onGeneratePortalLink');
      await act(async () => {
        releaseGenPortal(true);
        await flushMicrotasks();
      });

      const revokeBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Revogar Acesso Imediatamente')
      )!;
      await act(async () => {
        revokeBtn.click();
        await flushMicrotasks();
      });
      check(revokePortalCalls === 0, 'Revogar link do portal exige confirmação: o clique inicial não revoga');
      const confirmRevokeBtn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Sim, Revogar Link')
      )!;
      check(!!confirmRevokeBtn, 'Modal de confirmação de revogação é exibido');
      await act(async () => {
        confirmRevokeBtn.click();
        confirmRevokeBtn.click();
      });
      check(revokePortalCalls === 1, 'Concorrência UI (Portal Revogar): Duplo clique rápido na confirmação dispara apenas 1 chamada onRevokePortalLink');
      await act(async () => {
        releaseRevokePortal(true);
        await flushMicrotasks();
      });
    }

    // Testar Edição de Processo com duplo submit (incluindo clique no botão Editar do cabeçalho)
    const editProcBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Editar'
    );
    check(Boolean(editProcBtn), 'Concorrência UI: Botão Editar do processo localizado');
    if (editProcBtn) {
      await act(async () => {
        editProcBtn.click();
      });
      await flushMicrotasks();
      const editForm = container.querySelector('form')!;
      await act(async () => {
        editForm.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
        editForm.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
      });
      check(editProcCalls === 1, 'Concorrência UI (Editar Processo): Duplo submit síncrono dispara apenas 1 chamada onUpdateProcess');
      await act(async () => {
        releaseEditProc(true);
        await flushMicrotasks();
      });
    }

    // Testar Novo Andamento com duplo submit
    const movTabBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Andamentos')
    );
    if (movTabBtn) {
      await act(async () => {
        movTabBtn.click();
      });
      await flushMicrotasks();
      const newMovBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Novo Andamento')
      );
      if (newMovBtn) {
        await act(async () => {
          newMovBtn.click();
        });
        await flushMicrotasks();
        const movForm = container.querySelector('form')!;
        const movTitleInput = movForm.querySelector('input[type="text"]') as HTMLInputElement;
        const movDescInput = movForm.querySelector('textarea') as HTMLTextAreaElement;
        await act(async () => {
          setReactInputValue(movTitleInput, 'Decisão Publicada');
          setReactInputValue(movDescInput, 'Intimação eletrônica expedida.');
        });
        await flushMicrotasks();
        await act(async () => {
          movForm.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
          movForm.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
        });
        check(addMovCalls === 1, 'Concorrência UI (Novo Andamento): Duplo submit síncrono dispara apenas 1 chamada onAddMovement');
        await act(async () => {
          releaseAddMov(undefined);
          await flushMicrotasks();
        });
      }
    }

    await act(async () => {
      root.unmount();
    });
  }

  // ==========================================================================
  // GRUPO 3 — NEW-01 EXPRESS: SERVER HTTP REAL CONTRA PORTA EFÊMERA
  // ==========================================================================
  console.log('\n--- 3. NEW-01 Express: Teste HTTP Real (server.ts) ---');
  {
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;

    try {
      const assertControlledJsonError = (
        res: { statusCode: number; headers: http.IncomingHttpHeaders; body: string },
        expectedStatus: number,
        label: string
      ) => {
        const isHtmlOrTrace =
          res.body.includes('<html') ||
          res.body.includes('<!DOCTYPE') ||
          res.body.includes('<pre>') ||
          res.body.includes('URIError') ||
          res.body.includes('decode_param') ||
          res.body.includes('/app/applet');
        let parsed: any = null;
        try {
          parsed = JSON.parse(res.body);
        } catch {
          parsed = null;
        }
        check(
          res.statusCode === expectedStatus &&
          parsed !== null &&
          parsed.success === false &&
          typeof parsed.error === 'string' &&
          !isHtmlOrTrace &&
          String(res.headers['content-type'] || '').includes('application/json'),
          label,
          `status=${res.statusCode}, body=${res.body.slice(0, 120)}`
        );
      };

      const badUrls = [
        { path: '/api/portal/%ZZ', status: 400, label: 'Express GET /api/portal/%ZZ retorna 400 JSON sem URIError' },
        { path: '/api/portal/%E0%A4%A', status: 400, label: 'Express GET /api/portal/%E0%A4%A (UTF-8 incompleto) retorna 400 JSON' },
        { path: '/api/portal/%', status: 400, label: 'Express GET /api/portal/% retorna 400 JSON' },
        { path: '/api/portal/abc%2', status: 400, label: 'Express GET /api/portal/abc%2 retorna 400 JSON' },
        { path: '/api/portal/%3Cscript%3E', status: 400, label: 'Express GET /api/portal/<script> retorna 400 JSON' },
        { path: '/api/portal/..', status: 400, label: 'Express GET /api/portal/.. retorna 400 JSON' },
        { path: '/api/portal/a/b', status: 400, label: 'Express GET /api/portal/a/b (múltiplos segmentos) retorna 400 JSON' },
        { path: '/api/portal/', status: 400, label: 'Express GET /api/portal/ (token vazio) retorna 400 JSON' },
        { path: '/api/portal?token=%ZZ', status: 400, label: 'Express GET /api/portal?token=%ZZ retorna 400 JSON' },
        { path: '/api/portal/%ZZ?token=token_valido_12345678', status: 400, label: 'Express GET /api/portal/%ZZ com query não mascara erro de path' },
        { path: '/portal/%ZZ', status: 400, label: 'Express GET /portal/%ZZ retorna 400 JSON controlado' },
        { path: '/portal/%E0%A4%A', status: 400, label: 'Express GET /portal/%E0%A4%A retorna 400 JSON controlado' },
        { path: '/portal/a/b', status: 400, label: 'Express GET /portal/a/b retorna 400 JSON controlado' },
        { path: '/acompanhar/%ZZ', status: 400, label: 'Express GET /acompanhar/%ZZ retorna 400 JSON controlado' },
        { path: '/acompanhar/%E0%A4%A', status: 400, label: 'Express GET /acompanhar/%E0%A4%A retorna 400 JSON controlado' }
      ];

      for (const item of badUrls) {
        const res = await sendRawHttpRequest(port, 'GET', item.path);
        assertControlledJsonError(res, item.status, item.label);
      }

      // Métodos HTTP inválidos
      const methodTests = [
        { method: 'POST', path: '/api/portal/token_valido_12345678' },
        { method: 'DELETE', path: '/api/portal/token_valido_12345678' },
        { method: 'PUT', path: '/portal/token_valido_12345678' },
        { method: 'PATCH', path: '/acompanhar/token_valido_12345678' }
      ];
      for (const mt of methodTests) {
        const res = await sendRawHttpRequest(port, mt.method, mt.path);
        assertControlledJsonError(res, 405, `Express ${mt.method} ${mt.path} retorna 405 JSON controlado`);
      }

      // JSON body malformado capturado pelo error handler Express sem HTML/stacktrace
      const badJsonRes = await sendRawHttpRequest(
        port,
        'POST',
        '/api/datajud/search',
        { 'Content-Type': 'application/json' },
        '{"broken": '
      );
      assertControlledJsonError(badJsonRes, 400, 'Express POST com JSON malformado retorna 400 JSON sem HTML/stacktrace');

      // Rotas amigáveis válidas (/portal/:token e /acompanhar/:token)
      const validRedirectPortal = await sendRawHttpRequest(port, 'GET', '/portal/token_valido_12345678');
      const validRedirectAcomp = await sendRawHttpRequest(port, 'GET', '/acompanhar/token_valido_12345678');
      check(
        validRedirectPortal.statusCode === 302 &&
        validRedirectPortal.headers.location === '/#/portal/token_valido_12345678' &&
        validRedirectAcomp.statusCode === 302 &&
        validRedirectAcomp.headers.location === '/#/portal/token_valido_12345678',
        'Express GET /portal/<valid> e /acompanhar/<valid> redirecionam 302 corretamente'
      );

      // /api/portal/<valid>: sem credentials do Firebase Admin local, responde 503 ou 404 JSON controlado (nunca 500 HTML)
      const validApiRes = await sendRawHttpRequest(port, 'GET', '/api/portal/token_valido_12345678');
      let validApiJson: any = null;
      try {
        validApiJson = JSON.parse(validApiRes.body);
      } catch {
        validApiJson = null;
      }
      check(
        (validApiRes.statusCode === 404 || validApiRes.statusCode === 503) &&
        validApiJson !== null &&
        !validApiRes.body.includes('<html') &&
        !validApiRes.body.includes('<pre>'),
        'Express GET /api/portal/<valid> responde JSON controlado sem erro Express 500 HTML'
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  // ==========================================================================
  // GRUPO 4 — NEW-04: TRUST PROXY FAIL-CLOSED, XFF & RATE LIMITING
  // ==========================================================================
  console.log('\n--- 4. NEW-04: Trust Proxy Fail-Closed, XFF e Rate Limiting ---');
  {
    check(app.get('trust proxy') === false, 'Express app.get("trust proxy") está explicitamente configurado como false');

    // Configurações inválidas de trust proxy
    const cfgOff = resolveExpressTrustProxyConfig({ env: {} });
    check(cfgOff.trustProxy === false && cfgOff.trustedProxySet.size === 0, 'PORTAL_TRUST_PROXY ausente assume fail-closed (false)');

    let invalidTrustErr = false;
    try {
      resolveExpressTrustProxyConfig({ env: { PORTAL_TRUST_PROXY: 'maybe' } });
    } catch (e) {
      invalidTrustErr = e instanceof PortalConfigurationError && e.code === 'INVALID_TRUST_PROXY_CONFIG';
    }
    check(invalidTrustErr, 'PORTAL_TRUST_PROXY=maybe falha de forma segura (INVALID_TRUST_PROXY_CONFIG)');

    let emptyListErr = false;
    try {
      resolveExpressTrustProxyConfig({ env: { PORTAL_TRUST_PROXY: 'true', PORTAL_TRUSTED_PROXY_IPS: '  ' } });
    } catch (e) {
      emptyListErr = e instanceof PortalConfigurationError && e.code === 'MISSING_TRUSTED_PROXY_IPS';
    }
    check(emptyListErr, 'PORTAL_TRUST_PROXY=true com lista vazia falha de forma segura (MISSING_TRUSTED_PROXY_IPS)');

    let wildcardErr = false;
    try {
      resolveExpressTrustProxyConfig({ env: { PORTAL_TRUST_PROXY: 'true', PORTAL_TRUSTED_PROXY_IPS: '*' } });
    } catch (e) {
      wildcardErr = e instanceof PortalConfigurationError && e.code === 'INVALID_TRUSTED_PROXY_IPS';
    }
    check(wildcardErr, 'PORTAL_TRUST_PROXY=true com wildcard "*" é recusado (INVALID_TRUSTED_PROXY_IPS)');

    let badHostErr = false;
    try {
      resolveExpressTrustProxyConfig({ env: { PORTAL_TRUST_PROXY: 'true', PORTAL_TRUSTED_PROXY_IPS: '10.0.0.1, proxy.local' } });
    } catch (e) {
      badHostErr = e instanceof PortalConfigurationError && e.code === 'INVALID_TRUSTED_PROXY_IPS';
    }
    check(badHostErr, 'PORTAL_TRUSTED_PROXY_IPS contendo hostname inválido é recusado');

    // Extração de IP com peer confiável vs não confiável vs hop malformado
    const untrustedPeerIp = extractExpressClientIp(
      {
        socket: { remoteAddress: '198.51.100.77' },
        headers: { 'x-forwarded-for': '203.0.113.5' }
      },
      { trustProxy: true, trustedProxyIps: ['127.0.0.1', '10.0.0.10'] }
    );
    check(untrustedPeerIp === '198.51.100.77', 'Peer TCP não confiável ignora X-Forwarded-For spoofado');

    const trustedRightToLeftIp = extractExpressClientIp(
      {
        socket: { remoteAddress: '10.0.0.10' },
        headers: { 'x-forwarded-for': '203.0.113.1, 198.51.100.9, 10.0.0.10' }
      },
      { trustProxy: true, trustedProxyIps: ['127.0.0.1', '10.0.0.10'] }
    );
    check(trustedRightToLeftIp === '198.51.100.9', 'Peer confiável resolve XFF da direita para esquerda parando no primeiro não-confiável');

    const malformedHopIp = extractExpressClientIp(
      {
        socket: { remoteAddress: '10.0.0.10' },
        headers: { 'x-forwarded-for': '203.0.113.50, hop-invalido, 10.0.0.10' }
      },
      { trustProxy: true, trustedProxyIps: ['127.0.0.1', '10.0.0.10'] }
    );
    check(
      malformedHopIp === '10.0.0.10',
      'Hop malformado no X-Forwarded-For interrompe travessia e não confia no IP spoofado à esquerda'
    );

    // Rate limit contra rotação spoofada de X-Forwarded-For e canonicalização de IP malformado/unknown
    const h = createFirestoreHarness();
    const repo = h.createBackendRepo();
    const nowBase = Date.now();
    let blockedAfterMax = false;
    for (let i = 1; i <= PORTAL_RATE_LIMIT_MAX + 1; i++) {
      const extracted = extractExpressClientIp(
        {
          socket: { remoteAddress: '198.51.100.88' },
          headers: { 'x-forwarded-for': `203.0.113.${i}` }
        },
        { env: { PORTAL_TRUST_PROXY: 'false' } }
      );
      const res = await resolvePublicPortalRequest({
        rawToken: 'token_valido_inexistente_12345',
        clientIp: extracted,
        rateLimitSalt: testSalt,
        nowMs: nowBase,
        repo
      });
      if (i <= PORTAL_RATE_LIMIT_MAX && res.statusCode === 429) {
        break;
      }
      if (i === PORTAL_RATE_LIMIT_MAX + 1 && res.statusCode === 429) {
        blockedAfterMax = true;
      }
    }
    check(blockedAfterMax, 'Rotação de X-Forwarded-For não burla rate limit e bloqueia na 31ª requisição (HTTP 429)');

    // Canonicalização de IPs malformados diretamente em resolvePublicPortalRequest
    const hMalformed = createFirestoreHarness();
    const repoMalformed = hMalformed.createBackendRepo();
    let canonical429 = false;
    for (let i = 1; i <= PORTAL_RATE_LIMIT_MAX + 1; i++) {
      const weirdIp = i % 2 === 0 ? `bad-ip-${i}` : 'unknown';
      const res = await resolvePublicPortalRequest({
        rawToken: 'token_valido_inexistente_12345',
        clientIp: weirdIp,
        rateLimitSalt: testSalt,
        nowMs: nowBase,
        repo: repoMalformed
      });
      if (i === PORTAL_RATE_LIMIT_MAX + 1 && res.statusCode === 429) {
        canonical429 = true;
      }
    }
    check(canonical429, 'Strings de IP malformadas/ausentes canonicalizam para bucket único (unknown) impedindo fragmentação de rate limit');
  }

  // ==========================================================================
  // GRUPO 5 — SEÇÃO 6: PERSISTÊNCIA LOCAL E ROLLBACK POR SNAPSHOT
  // ==========================================================================
  console.log('\n--- 5. Seção 6: Persistência Local (LocalStorageAdapter) ---');
  {
    sharedMockStorage.clear();
    sharedMockStorage.onBeforeSetItem = undefined;

    const localAdapter = new LocalStorageAdapter();
    const localPm = new PersistenceManager(localAdapter);

    // 5a. Erro de gravação assíncrona (QuotaExceededError) propaga explicitamente
    sharedMockStorage.onBeforeSetItem = () => {
      throw Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError' });
    };
    let setAsyncThrew = false;
    try {
      await localAdapter.createDocAsync('clients', 'cli-q1', { id: 'cli-q1', name: 'Teste Quota' });
    } catch (e: any) {
      setAsyncThrew = Boolean(e && String(e.message).includes('QuotaExceededError'));
    }
    sharedMockStorage.onBeforeSetItem = undefined;
    check(setAsyncThrew, 'LocalStorageAdapter.createDocAsync propaga QuotaExceededError sem engolir erro');

    // Estado inicial conhecido no localStorage
    const baseProc: Process = {
      id: 'proc-loc-1',
      number: '0000100-00.2026.8.26.0100',
      clientId: clientRecord.id,
      area: 'Direito Cível',
      court: 'TJSP',
      office: '1ª Vara',
      comarca: 'SP',
      instance: '1º Grau',
      class: 'Comum',
      subject: 'Teste',
      clientPolo: 'Ativo',
      contraryParty: 'Réu',
      responsibleLawyerId: adminUser.id,
      responsibleLawyerName: adminUser.name,
      distributionDate: '2026-01-01',
      value: 1000,
      status: 'Em andamento',
      priority: 'Média',
      confidential: false,
      portalAuthorizationVersion: 0,
      createdAt: '2026-01-01T00:00:00.000Z'
    };
    const baseLink = createPortalLink(baseProc.id, clientRecord.id, 30, 0);
    const baseMov: ProcessMovement = {
      id: 'mov-loc-1',
      processId: baseProc.id,
      date: '2026-01-02',
      title: 'Base',
      description: 'Original',
      type: 'Petição',
      registeredByUserId: adminUser.id,
      registeredByName: adminUser.name,
      visibleToClient: true,
      createdAt: '2026-01-02T00:00:00.000Z'
    };
    await localAdapter.createDocAsync('processes', baseProc.id, baseProc);
    await localAdapter.createDocAsync('portal_links', baseLink.id, baseLink);
    await localAdapter.createDocAsync('movements', baseMov.id, baseMov);

    const snapshotBefore = sharedMockStorage.snapshot();

    // 5b. Falha na 1ª gravação do batch
    let memProc = { ...baseProc };
    let memLink = { ...baseLink };
    sharedMockStorage.onBeforeSetItem = (_key, _val, callIdx) => {
      if (callIdx === 1) {
        throw new Error('Disk failure on 1st key');
      }
    };
    // reset setCount indirectly by tracking relative calls:
    let writeCounter = 0;
    sharedMockStorage.onBeforeSetItem = () => {
      writeCounter += 1;
      if (writeCounter === 1) throw new Error('Disk failure on 1st key');
    };
    const resFirstFail = await executeConfirmedMutation({
      manager: localPm,
      isHydrated: true,
      executePersistence: () =>
        localPm.commitBatchAsync([
          { type: 'update', collection: 'processes', docId: baseProc.id, data: { confidential: true } },
          { type: 'update', collection: 'portal_links', docId: baseLink.id, data: { isActive: false } }
        ]),
      applyLocalState: () => {
        memProc = { ...memProc, confidential: true };
        memLink = { ...memLink, isActive: false };
      },
      failureContext: 'Falha local 1ª etapa'
    });
    sharedMockStorage.onBeforeSetItem = undefined;
    check(
      resFirstFail.ok === false &&
      memProc.confidential === false &&
      memLink.isActive === true &&
      JSON.stringify(sharedMockStorage.snapshot()) === JSON.stringify(snapshotBefore),
      'Local commitBatchAsync: Falha na 1ª gravação preserva storage e memória sem parcial'
    );

    // 5c. Falha na 2ª gravação (processes grava, portal_links falha) -> rollback restaura processes
    writeCounter = 0;
    sharedMockStorage.onBeforeSetItem = (key) => {
      writeCounter += 1;
      if (writeCounter === 2 && key === 'lexflow_portal_links') {
        throw new Error('QuotaExceededError on 2nd key');
      }
    };
    const resSecondFailRollback = await executeConfirmedMutation({
      manager: localPm,
      isHydrated: true,
      executePersistence: () =>
        localPm.commitBatchAsync([
          { type: 'update', collection: 'processes', docId: baseProc.id, data: { confidential: true } },
          { type: 'update', collection: 'portal_links', docId: baseLink.id, data: { isActive: false } }
        ]),
      applyLocalState: () => {
        memProc = { ...memProc, confidential: true };
      },
      failureContext: 'Falha local 2ª etapa'
    });
    sharedMockStorage.onBeforeSetItem = undefined;
    check(
      resSecondFailRollback.ok === false &&
      !resSecondFailRollback.partialSuccess &&
      memProc.confidential === false &&
      JSON.stringify(sharedMockStorage.snapshot()) === JSON.stringify(snapshotBefore),
      'Local commitBatchAsync: Falha na 2ª gravação aciona rollback por snapshot e restaura 1ª chave integralmente'
    );

    // 5d. Falha na última gravação de lote com 3 chaves (processes -> portal_links -> movements) -> rollback integral
    writeCounter = 0;
    sharedMockStorage.onBeforeSetItem = (key) => {
      writeCounter += 1;
      if (writeCounter === 3 && key === 'lexflow_movements') {
        throw new Error('Failure on 3rd key');
      }
    };
    const resThirdFailRollback = await executeConfirmedMutation({
      manager: localPm,
      isHydrated: true,
      executePersistence: () =>
        localPm.commitBatchAsync([
          { type: 'update', collection: 'processes', docId: baseProc.id, data: { status: 'Encerrado' } },
          { type: 'update', collection: 'portal_links', docId: baseLink.id, data: { isActive: false } },
          { type: 'update', collection: 'movements', docId: baseMov.id, data: { title: 'Alterado' } }
        ]),
      applyLocalState: () => {},
      failureContext: 'Falha local 3ª etapa'
    });
    sharedMockStorage.onBeforeSetItem = undefined;
    check(
      resThirdFailRollback.ok === false &&
      !resThirdFailRollback.partialSuccess &&
      JSON.stringify(sharedMockStorage.snapshot()) === JSON.stringify(snapshotBefore),
      'Local commitBatchAsync: Falha na última gravação (3 chaves) reverte ambas as chaves anteriores por snapshot'
    );

    // 5e. Double-fault: falha na 2ª gravação + falha no rollback da 1ª gravação -> PartialBatchExecutionError + reconciliação honesta
    let partialCallbackCalled = false;
    let partialToastMsg = '';
    const localAudits: AuditLog[] = [];
    sharedMockStorage.onBeforeSetItem = (key) => {
      // Falha sempre em portal_links e falha ao tentar restaurar processes durante rollback
      if (key === 'lexflow_portal_links') {
        throw new Error('Write failure on portal_links');
      }
      if (key === 'lexflow_processes' && memProc.confidential === false) {
        // Permite 1ª gravação de processes, falha quando tentar rollback para o valor anterior
        const parsed = JSON.parse(sharedMockStorage.getItem('lexflow_processes') || '[]');
        if (parsed[0]?.confidential === true) {
          throw new Error('Rollback write failure on processes');
        }
      }
    };
    const resDoubleFault = await executeConfirmedMutation({
      manager: localPm,
      isHydrated: true,
      executePersistence: () =>
        localPm.commitBatchAsync([
          { type: 'update', collection: 'processes', docId: baseProc.id, data: { confidential: true } },
          { type: 'update', collection: 'portal_links', docId: baseLink.id, data: { isActive: false } }
        ]),
      applyLocalState: () => {
        memProc = { ...memProc, confidential: true };
        memLink = { ...memLink, isActive: false };
      },
      applyPartialState: (details) => {
        partialCallbackCalled = true;
        if (details.confirmedOperations.some((o) => o.collection === 'processes' && o.docId === baseProc.id)) {
          memProc = { ...memProc, confidential: true };
        }
      },
      auditLog: {
        userId: adminUser.id,
        userName: adminUser.name,
        userRole: adminUser.role,
        action: 'Alteração de Processo',
        entity: 'Processo',
        entityId: baseProc.id,
        details: 'Teste falha dupla local'
      },
      onAuditPersisted: (l) => localAudits.push(l),
      onToast: (msg, type) => {
        if (type === 'error') partialToastMsg = msg;
      },
      failureContext: 'Falha dupla local'
    });
    sharedMockStorage.onBeforeSetItem = undefined;
    const dbProcAfterDoubleFault = (await localAdapter.getDocAsync<Process>('processes', baseProc.id))!;
    const dbLinkAfterDoubleFault = (await localAdapter.getDocAsync<ClientPortalLink>('portal_links', baseLink.id))!;
    check(
      resDoubleFault.ok === false &&
      resDoubleFault.partialSuccess === true &&
      partialCallbackCalled &&
      dbProcAfterDoubleFault.confidential === true &&
      memProc.confidential === true &&
      dbLinkAfterDoubleFault.isActive === true &&
      memLink.isActive === true &&
      localAudits.some((l) => l.action.includes('Execução Parcial')) &&
      partialToastMsg.includes('armazenamento local'),
      'Local double-fault: Lança PartialBatchExecutionError, reconcilia memória com localStorage real e registra auditoria parcial'
    );

    // 5f. Recuperação posterior após falha e concorrência local serializada (sem sobrescrita perdida)
    await Promise.all([
      localAdapter.updateDocAsync('processes', baseProc.id, { status: 'Suspenso' }),
      localAdapter.updateDocAsync('processes', baseProc.id, { priority: 'Urgente' })
    ]);
    const procAfterConcurrentLocal = (await localAdapter.getDocAsync<Process>('processes', baseProc.id))!;
    check(
      procAfterConcurrentLocal.status === 'Suspenso' && procAfterConcurrentLocal.priority === 'Urgente',
      'Concorrência local: Duas atualizações assíncronas simultâneas na mesma coleção executam serializadas sem perda'
    );
  }

  console.log('\n========================================================================');
  console.log(`RESULTADO FINAL (ETAPA 4.1.50.6): ${passed} aprovados | ${failed} falharam`);
  console.log('========================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch((err) => {
  console.error('[FATAL] Erro inesperado na suíte 4.1.50.6:', err);
  process.exit(1);
});
