import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Root } from 'react-dom/client';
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
  Client,
  ClientPortalLink,
  OfficeSettings,
  Process,
  ProcessMovement,
  User
} from './src/types';
import { INITIAL_PORTAL_LINKS } from './src/services/db';
import {
  createPortalLink,
  extractPortalTokenFromBrowserLocation,
  generateSecureToken,
  updateProcessWithConfidentialRevocationAsync
} from './src/services/portalService';
import {
  AUTHORIZED_DATABASE_ID,
  AUTHORIZED_DEMO_ENV,
  AUTHORIZED_PROJECT_ID,
  executeDemoSeed
} from './src/services/seedService';
import { PersistenceManager } from './src/services/persistence/PersistenceManager';
import { LocalStorageAdapter } from './src/services/persistence/LocalStorageAdapter';
import { FirestoreOperationType, PartialBatchExecutionError } from './src/services/persistence/FirestoreAdapter';
import {
  extractExpressClientIp,
  extractNetlifyClientIp,
  extractPortalTokenFromPath,
  PORTAL_RATE_LIMIT_MAX,
  PORTAL_RATE_LIMIT_WINDOW_MS,
  PortalRepository,
  resolvePublicPortalRequest
} from './netlify/functions/portalCore';
import { createPortalNetlifyHandler } from './netlify/functions/portal';
import {
  getOrInitPortalFirestore,
  PortalConfigurationError,
  resolvePortalFirestoreConfig
} from './netlify/functions/portalFirestore';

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

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 15));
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

function createMemoryPortalRepo(seed: {
  processes: Process[];
  clients: Client[];
  movements: ProcessMovement[];
  links: ClientPortalLink[];
  users?: User[];
  settings?: OfficeSettings | null;
}): PortalRepository {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return {
    checkAndConsumeRateLimit: async (ipHash, nowMs, maxRequests, windowMs) => {
      const current = buckets.get(ipHash);
      if (!current || nowMs > current.resetAt) {
        buckets.set(ipHash, { count: 1, resetAt: nowMs + windowMs });
        return { allowed: true };
      }
      if (current.count >= maxRequests) {
        return { allowed: false, retryAfter: Math.max(1, Math.ceil((current.resetAt - nowMs) / 1000)) };
      }
      current.count += 1;
      return { allowed: true };
    },
    findPortalLinksByToken: async (token) => seed.links.filter((l) => l.token === token),
    getProcessById: async (id) => seed.processes.find((p) => p.id === id) || null,
    getClientById: async (id) => seed.clients.find((c) => c.id === id) || null,
    getMovementsByProcessId: async (processId) =>
      seed.movements.filter((m) => m.processId === processId),
    getUserById: async (id) => (seed.users || []).find((u) => u.id === id) || null,
    getOfficeSettings: async () => seed.settings || null,
    incrementLinkAccessMetrics: async (linkId, accessedAtIso) => {
      const target = seed.links.find((l) => l.id === linkId);
      if (target) {
        target.accessCount = (target.accessCount || 0) + 1;
        target.lastAccessedAt = accessedAtIso;
      }
    }
  };
}

const adminUser: User = {
  id: 'usr-admin-1',
  name: 'Dr. Roberto Silveira',
  email: 'roberto@lexflow.adv.br',
  role: 'Administrador',
  oabNumber: 'OAB/ES 12.345',
  status: 'Ativo',
  createdAt: '2026-01-01T00:00:00.000Z'
};

const sampleClient: Client = {
  id: 'cli-504-1',
  type: 'PF',
  name: 'Mariana Oliveira Silva',
  document: '123.456.789-00',
  email: 'mariana@example.com',
  phone: '(27) 99999-1111',
  whatsapp: '(27) 99999-1111',
  address: {
    cep: '29050-000',
    state: 'ES',
    city: 'Vitória',
    district: 'Praia do Canto',
    street: 'Av. Rio Branco',
    number: '100'
  },
  createdAt: '2026-01-05T00:00:00.000Z'
};

async function runSuite() {
  const ReactModule = await import('react');
  const React = ReactModule.default;
  const { act } = ReactModule;
  const { createRoot } = await import('react-dom/client');
  const Processes = (await import('./src/components/Processes')).default;
  const CaseFolderView = (await import('./src/components/CaseFolderView')).default;

  console.log('===================================================================');
  console.log('LEXFLOW ETAPA 4.1.50.4 — SUÍTE DE TESTES (NEW-01 A NEW-08)');
  console.log('===================================================================');

  // -----------------------------------------------------------------
  // 1. NEW-01: decodeURIComponent seguro & URLs malformadas no Portal
  // -----------------------------------------------------------------
  console.log('\n1. NEW-01: Tratamento seguro de decodeURIComponent e URLs malformadas');
  {
    check(
      extractPortalTokenFromBrowserLocation({ hash: '#/portal/tok_valid_123456' }) === 'tok_valid_123456',
      'Extrai token válido de #/portal/<token>'
    );
    check(
      extractPortalTokenFromBrowserLocation({ hash: '#/acompanhar/tok_valid_654321?utm=1' }) === 'tok_valid_654321',
      'Extrai token válido de #/acompanhar/<token>'
    );
    check(
      extractPortalTokenFromBrowserLocation({ pathname: '/portal/tok_path_98765432' }) === 'tok_path_98765432',
      'Extrai token válido de /portal/<token>'
    );
    check(
      extractPortalTokenFromBrowserLocation({ pathname: '/acompanhar/tok_path_11223344' }) === 'tok_path_11223344',
      'Extrai token válido de /acompanhar/<token>'
    );
    check(
      extractPortalTokenFromBrowserLocation({ search: '?token=tok_query_12345678' }) === 'tok_query_12345678',
      'Extrai token válido de ?token=<token>'
    );
    check(
      extractPortalTokenFromBrowserLocation({ search: '?portal=tok_query_87654321' }) === 'tok_query_87654321',
      'Extrai token válido de ?portal=<token>'
    );

    const malformedLocations = [
      { label: 'Hash #/portal/%E0%A4%A', loc: { hash: '#/portal/%E0%A4%A' } },
      { label: 'Hash #/acompanhar/%E0%A4%A', loc: { hash: '#/acompanhar/%E0%A4%A' } },
      { label: 'Hash % incompleto #/portal/abc%2', loc: { hash: '#/portal/abc%2' } },
      { label: 'Hash % isolado #/portal/%', loc: { hash: '#/portal/%' } },
      { label: 'Path /portal/%ZZ', loc: { pathname: '/portal/%ZZ' } },
      { label: 'Path /acompanhar/%E0%A4%A', loc: { pathname: '/acompanhar/%E0%A4%A' } },
      { label: 'Query ?token=%E0%A4%A', loc: { search: '?token=%E0%A4%A' } },
      { label: 'Query ?portal=%2G', loc: { search: '?portal=%2G' } }
    ];

    for (const item of malformedLocations) {
      let threw = false;
      let extracted: string | null = 'sentinel';
      try {
        extracted = extractPortalTokenFromBrowserLocation(item.loc);
      } catch {
        threw = true;
      }
      check(!threw, `${item.label} não lança URIError`);
      check(extracted === null, `${item.label} aplica fallback seguro (null) sem autorizar rota`);
    }

    // Backend extractPortalTokenFromPath e resolvePublicPortalRequest com %E0%A4%A / %ZZ
    check(
      extractPortalTokenFromPath('/api/portal/%E0%A4%A') === null,
      'Backend extractPortalTokenFromPath trata URIError no path retornando null'
    );
    check(
      extractPortalTokenFromPath('/api/portal/', '%ZZ') === null,
      'Backend extractPortalTokenFromPath trata URIError na query retornando null'
    );
    const dummyRepo = createMemoryPortalRepo({ processes: [], clients: [], movements: [], links: [] });
    const badUriBackendRes = await resolvePublicPortalRequest({
      rawToken: extractPortalTokenFromPath('/api/portal/%E0%A4%A'),
      clientIp: '203.0.113.10',
      rateLimitSalt: 'lexflow-test-salt-16chars-min',
      repo: dummyRepo
    });
    check(
      badUriBackendRes.statusCode === 400 &&
        !badUriBackendRes.body.success &&
        badUriBackendRes.body.error === 'INVALID_REQUEST',
      'Backend retorna HTTP 400 INVALID_REQUEST para token URI malformado sem crash'
    );
  }

  // -----------------------------------------------------------------
  // 2. NEW-02: Segredo de Justiça revoga permanentemente links do portal
  // -----------------------------------------------------------------
  console.log('\n2. NEW-02: Revogação permanente de links ao ativar Segredo de Justiça');
  {
    const baseProcess: Process = {
      id: 'prc-new02-1',
      number: '0005555-11.2026.8.08.0024',
      clientId: sampleClient.id,
      area: 'Direito Cível',
      court: 'TJES',
      office: '2ª Vara Cível de Vitória',
      comarca: 'Vitória',
      instance: '1ª Instância',
      class: 'Procedimento Comum',
      subject: 'Obrigação de Fazer',
      clientPolo: 'Ativo',
      contraryParty: 'Réu Exemplo',
      responsibleLawyerId: adminUser.id,
      responsibleLawyerName: adminUser.name,
      distributionDate: '2026-03-01',
      value: 15000,
      status: 'Em andamento',
      priority: 'Média',
      confidential: false,
      createdAt: '2026-03-01T10:00:00.000Z'
    };

    const initialLink = createPortalLink(baseProcess.id, sampleClient.id, 30);
    const otherProcessLink = createPortalLink('prc-other-999', sampleClient.id, 30);

    // LocalStorageAdapter em memória simulada
    const memStorage = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => (memStorage.has(k) ? memStorage.get(k)! : null),
      setItem: (k: string, v: string) => memStorage.set(k, v),
      removeItem: (k: string) => memStorage.delete(k),
      key: (idx: number) => Array.from(memStorage.keys())[idx] ?? null,
      get length() {
        return memStorage.size;
      }
    };

    const localAdapter = new LocalStorageAdapter();
    localAdapter.set('processes', [baseProcess]);
    localAdapter.set('portal_links', [initialLink, otherProcessLink]);
    localAdapter.set('logs', []);
    const manager = new PersistenceManager(localAdapter);

    let stateProcesses: Process[] = [baseProcess];
    let stateLinks: ClientPortalLink[] = [initialLink, otherProcessLink];
    let stateLogs: any[] = [];
    const toasts: Array<{ msg: string; type?: string }> = [];

    const portalRepo = createMemoryPortalRepo({
      processes: stateProcesses,
      clients: [sampleClient],
      movements: [],
      links: stateLinks,
      users: [adminUser]
    });
    const testSalt = 'lexflow-new02-test-salt-entropy-2026';

    // Antes de sigilo: token ativo retorna 200
    const beforeRes = await resolvePublicPortalRequest({
      rawToken: initialLink.token,
      clientIp: '198.51.100.1',
      rateLimitSalt: testSalt,
      repo: portalRepo
    });
    check(beforeRes.statusCode === 200, 'Cenário 1: link ativo inicial concede acesso 200 antes do sigilo');

    // Usuário ativa confidential: true
    const confidentialUpdate: Process = {
      ...baseProcess,
      confidential: true,
      updatedAt: new Date().toISOString()
    };

    const outcomeConfidential = await updateProcessWithConfidentialRevocationAsync({
      manager,
      isHydrated: true,
      procWithMeta: confidentialUpdate,
      portalLinks: stateLinks,
      currentUser: adminUser,
      onProcessPersisted: (proc) => {
        stateProcesses = stateProcesses.map((p) => (p.id === proc.id ? proc : p));
      },
      onLinksRevoked: (ids, revokedAt, revokedByUserId) => {
        stateLinks = stateLinks.map((l) =>
          ids.has(l.id) ? { ...l, isActive: false, revokedAt, revokedByUserId } : l
        );
      },
      onAuditPersisted: (log) => stateLogs.unshift(log),
      onToast: (msg, type) => toasts.push({ msg, type })
    });

    check(outcomeConfidential.ok === true, 'Cenário 2: atualização para confidential=true confirmada');

    const persistedProcAfterSecret = await localAdapter.getDocAsync<Process>('processes', baseProcess.id);
    const persistedLinkAfterSecret = await localAdapter.getDocAsync<ClientPortalLink>('portal_links', initialLink.id);
    const persistedOtherLink = await localAdapter.getDocAsync<ClientPortalLink>('portal_links', otherProcessLink.id);

    check(persistedProcAfterSecret?.confidential === true, 'Cenário 3: processes/{id} persistido com confidential=true');
    check(
      persistedLinkAfterSecret?.isActive === false &&
        Boolean(persistedLinkAfterSecret?.revokedAt) &&
        persistedLinkAfterSecret?.revokedByUserId === adminUser.id,
      'Cenário 4: portal_links persistido permanentemente com isActive=false, revokedAt e revokedByUserId'
    );
    check(persistedOtherLink?.isActive === true && !persistedOtherLink?.revokedAt, 'Links de outros processos permanecem intactos');

    const localStateLink = stateLinks.find((l) => l.id === initialLink.id);
    check(
      stateProcesses[0].confidential === true &&
        localStateLink?.isActive === false &&
        Boolean(localStateLink?.revokedAt),
      'Cenário 5: estado local atualizado com processo sigiloso e link revogado'
    );

    // Atualiza repo com registros persistidos e testa backend enquanto sigiloso
    const repoDuringSecret = createMemoryPortalRepo({
      processes: [persistedProcAfterSecret!],
      clients: [sampleClient],
      movements: [],
      links: [persistedLinkAfterSecret!],
      users: [adminUser]
    });
    const duringSecretRes = await resolvePublicPortalRequest({
      rawToken: initialLink.token,
      clientIp: '198.51.100.2',
      rateLimitSalt: testSalt,
      repo: repoDuringSecret
    });
    check(
      duringSecretRes.statusCode === 404 &&
        !duringSecretRes.body.success &&
        duringSecretRes.body.error === 'PORTAL_ACCESS_UNAVAILABLE',
      'Cenário 6: backend bloqueia com 404 enquanto processo é sigiloso'
    );

    // Usuário remove confidential -> false
    const reopenUpdate: Process = {
      ...persistedProcAfterSecret!,
      confidential: false,
      updatedAt: new Date().toISOString()
    };
    const outcomeReopen = await updateProcessWithConfidentialRevocationAsync({
      manager,
      isHydrated: true,
      procWithMeta: reopenUpdate,
      portalLinks: stateLinks,
      currentUser: adminUser,
      onProcessPersisted: (proc) => {
        stateProcesses = stateProcesses.map((p) => (p.id === proc.id ? proc : p));
      },
      onLinksRevoked: () => {},
      onAuditPersisted: (log) => stateLogs.unshift(log),
      onToast: (msg, type) => toasts.push({ msg, type })
    });
    check(outcomeReopen.ok === true, 'Cenário 7: reversão de confidential para false confirmada');

    const persistedProcReopened = await localAdapter.getDocAsync<Process>('processes', baseProcess.id);
    const persistedLinkAfterReopen = await localAdapter.getDocAsync<ClientPortalLink>('portal_links', initialLink.id);

    check(persistedProcReopened?.confidential === false, 'Cenário 8: processes/{id} persistido com confidential=false');
    check(
      persistedLinkAfterReopen?.isActive === false && Boolean(persistedLinkAfterReopen?.revokedAt),
      'Cenário 9: link antigo continua isActive=false e com revokedAt mesmo após confidential=false'
    );

    const repoAfterReopen = createMemoryPortalRepo({
      processes: [persistedProcReopened!],
      clients: [sampleClient],
      movements: [],
      links: [persistedLinkAfterReopen!],
      users: [adminUser]
    });
    const afterReopenRes = await resolvePublicPortalRequest({
      rawToken: initialLink.token,
      clientIp: '198.51.100.3',
      rateLimitSalt: testSalt,
      repo: repoAfterReopen
    });
    check(
      afterReopenRes.statusCode === 404 &&
        !afterReopenRes.body.success &&
        afterReopenRes.body.error === 'PORTAL_ACCESS_UNAVAILABLE',
      'Cenário 10: backend CONTINUA rejeitando o token antigo após remoção de Segredo de Justiça'
    );

    // Cenário 11: UI em JSDOM após confidential=false NÃO exibe link antigo e pede nova geração explícita
    const container = document.getElementById('root')!;
    const root: Root = createRoot(container);
    let regenerateClicks = 0;
    try {
      await act(async () => {
        root.render(
          React.createElement(Processes, {
            processes: [persistedProcReopened!],
            clients: [sampleClient],
            movements: [],
            transactions: [],
            portalLinks: [persistedLinkAfterReopen!],
            currentUser: adminUser,
            onAddProcess: async () => true,
            onUpdateProcess: async () => true,
            onDeleteProcess: async () => true,
            onAddMovement: async () => undefined,
            onUpdateMovement: async () => true,
            onDeleteMovement: async () => true,
            onGeneratePortalLink: async () => {
              regenerateClicks += 1;
              return true;
            },
            onRevokePortalLink: async () => true,
            onNavigateToPortal: () => {}
          })
        );
        await flushMicrotasks();
      });

      const procCard = Array.from(container.querySelectorAll('div')).find(
        (el) => el.className?.includes('cursor-pointer') && el.textContent?.includes(baseProcess.number)
      ) as HTMLElement | undefined;
      await act(async () => {
        procCard?.click();
        await flushMicrotasks();
      });

      const portalTab = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Portal do Cliente')
      );
      await act(async () => {
        portalTab?.click();
        await flushMicrotasks();
      });

      const portalHtml = container.innerHTML;
      check(
        !portalHtml.includes(initialLink.token),
        'Cenário 11a: UI não exibe token antigo revogado após reabertura de sigilo'
      );
      const genNewBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Gerar Link para o Cliente')
      );
      check(Boolean(genNewBtn), 'Cenário 11b: UI exige geração explícita de novo link');
      await act(async () => {
        genNewBtn?.click();
        await flushMicrotasks();
      });
      check(regenerateClicks === 1, 'Cenário 11c: geração explícita dispara novo link novo');
    } finally {
      await act(async () => {
        root.unmount();
      });
    }

    // Novo link gerado tem token distinto do antigo
    const newIssuedLink = createPortalLink(baseProcess.id, sampleClient.id, 30);
    check(newIssuedLink.token !== initialLink.token && newIssuedLink.isActive === true, 'Novo link emitido tem novo token criptográfico distinto');

    // Cenário 12: Falha total ao tentar ativar sigilo e revogar link
    const failingLocalAdapter = new LocalStorageAdapter();
    failingLocalAdapter.commitBatchAsync = async () => {
      throw new Error('Falha simulada de escrita no lote Firestore');
    };
    const failingManager = new PersistenceManager(failingLocalAdapter);
    const failingToasts: Array<{ msg: string; type?: string }> = [];
    let failedProcState = { ...baseProcess, confidential: false };
    let failedLinksState = [createPortalLink(baseProcess.id, sampleClient.id, 30)];

    const failOutcome = await updateProcessWithConfidentialRevocationAsync({
      manager: failingManager,
      isHydrated: true,
      procWithMeta: { ...baseProcess, confidential: true },
      portalLinks: failedLinksState,
      currentUser: adminUser,
      onProcessPersisted: (p) => {
        failedProcState = p;
      },
      onLinksRevoked: (ids, revokedAt, by) => {
        failedLinksState = failedLinksState.map((l) =>
          ids.has(l.id) ? { ...l, isActive: false, revokedAt, revokedByUserId: by } : l
        );
      },
      onToast: (msg, type) => failingToasts.push({ msg, type })
    });
    check(failOutcome.ok === false, 'Cenário 12a: falha na revogação retorna ok=false');
    check(failedProcState.confidential === false, 'Cenário 12b: estado local não marca processo como sigiloso após falha total');
    check(
      failingToasts.some((t) => t.type === 'error') && !failingToasts.some((t) => t.type === 'success'),
      'Cenário 12c: UI recebe apenas toast de erro (jamais indica sucesso)'
    );

    // Cenário 12d: UI real em Processes.tsx mantém modal aberto quando onUpdateProcess retorna false
    const containerModal = document.getElementById('root')!;
    const rootModal: Root = createRoot(containerModal);
    try {
      await act(async () => {
        rootModal.render(
          React.createElement(Processes, {
            processes: [baseProcess],
            clients: [sampleClient],
            movements: [],
            transactions: [],
            portalLinks: [initialLink],
            currentUser: adminUser,
            onAddProcess: async () => true,
            onUpdateProcess: async () => false,
            onDeleteProcess: async () => true,
            onAddMovement: async () => undefined,
            onUpdateMovement: async () => true,
            onDeleteMovement: async () => true,
            onGeneratePortalLink: async () => true,
            onRevokePortalLink: async () => true,
            onNavigateToPortal: () => {}
          })
        );
        await flushMicrotasks();
      });

      const procItem = Array.from(containerModal.querySelectorAll('div')).find(
        (el) => el.className?.includes('cursor-pointer') && el.textContent?.includes(baseProcess.number)
      ) as HTMLElement | undefined;
      await act(async () => {
        procItem?.click();
        await flushMicrotasks();
      });

      const editBtn = Array.from(containerModal.querySelectorAll('button')).find((b) =>
        b.getAttribute('title')?.includes('Editar') || b.textContent?.includes('Editar')
      );
      await act(async () => {
        editBtn?.click();
        await flushMicrotasks();
      });

      const saveBtn = Array.from(containerModal.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Salvar Alterações')
      );
      check(Boolean(saveBtn), 'Cenário 12d: modal de edição de processo aberto');
      await act(async () => {
        saveBtn?.closest('form')?.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
        await flushMicrotasks();
      });

      check(
        containerModal.textContent?.includes('Não foi possível confirmar a atualização do processo') || false,
        'Cenário 12e: UI exibe erro explícito e mantém modal aberto quando persistência falha'
      );
    } finally {
      await act(async () => {
        rootModal.unmount();
      });
    }

    // Cenário 13: Falha parcial (processo confirmado confidential=true no chunk 1, revogação de link pendente no chunk 2)
    const linkP1 = createPortalLink(baseProcess.id, sampleClient.id, 30);
    const linkP2 = createPortalLink(baseProcess.id, sampleClient.id, 30);
    let partialProcState: Process = { ...baseProcess, confidential: false };
    let partialLinksState: ClientPortalLink[] = [linkP1, linkP2];
    const partialAudits: any[] = [];
    const partialToasts: Array<{ msg: string; type?: string }> = [];

    dom.window.localStorage.removeItem('lexflow_logs');
    dom.window.localStorage.removeItem('lexflow_audit_logs');
    const partialLocalAdapter = new LocalStorageAdapter();
    partialLocalAdapter.commitBatchAsync = async (ops) => {
      // Simula chunk 0 confirmado (processo + linkP1) e chunk 1 falhando (linkP2)
      const confirmed = ops.slice(0, 2);
      const failedOps = ops.slice(2);
      throw new PartialBatchExecutionError(
        'Lote parcialmente gravado (2/3 operações confirmadas) antes de falha no lote 2/2.',
        FirestoreOperationType.WRITE,
        'portal_links',
        new Error('Network dropped on chunk 2'),
        {
          totalOperations: ops.length,
          totalChunks: 2,
          confirmedChunks: 1,
          failedChunkIndex: 1,
          confirmedOperations: confirmed,
          failedOperations: failedOps,
          confirmedCount: confirmed.length,
          failedCount: failedOps.length,
          isPartialSuccess: true,
          affectedCollections: ['processes', 'portal_links']
        }
      );
    };
    const partialManager = new PersistenceManager(partialLocalAdapter);

    const partialOutcome = await updateProcessWithConfidentialRevocationAsync({
      manager: partialManager,
      isHydrated: true,
      procWithMeta: { ...baseProcess, confidential: true },
      portalLinks: partialLinksState,
      currentUser: adminUser,
      onProcessPersisted: (p) => {
        partialProcState = p;
      },
      onLinksRevoked: (ids, revokedAt, by) => {
        partialLinksState = partialLinksState.map((l) =>
          ids.has(l.id) ? { ...l, isActive: false, revokedAt, revokedByUserId: by } : l
        );
      },
      onAuditPersisted: (log) => partialAudits.push(log),
      onToast: (msg, type) => partialToasts.push({ msg, type })
    });

    check(
      partialOutcome.ok === false && partialOutcome.partialSuccess === true,
      'Cenário 13a: falha parcial retorna ok=false e partialSuccess=true'
    );
    check(
      partialProcState.confidential === true &&
        partialLinksState.find((l) => l.id === linkP1.id)?.isActive === false &&
        partialLinksState.find((l) => l.id === linkP2.id)?.isActive === true,
      'Cenário 13b: applyPartialState reconcilia exatamente processo confirmado e apenas link confirmado'
    );
    check(
      partialToasts.some((t) => t.type === 'error') && !partialToasts.some((t) => t.type === 'success'),
      'Cenário 13c: falha parcial exibe erro e nunca exibe toast de sucesso'
    );
    check(
      partialAudits.length === 1 && partialAudits[0].action.includes('(Execução Parcial)'),
      'Cenário 13d: auditoria registra ocorrência parcial em audit_logs'
    );
  }

  // -----------------------------------------------------------------
  // 3. NEW-03 & NEW-05: Admin SDK reuse projectId check & named Database ID
  // -----------------------------------------------------------------
  console.log('\n3. NEW-03 & NEW-05: Validação Admin SDK projectId e proibição de (default)');
  {
    const samplePrivateKey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
      type: 'pkcs8',
      format: 'pem'
    }) as string;

    const baseSa = {
      project_id: 'gen-lang-client-0231897226',
      client_email: 'portal-reader@gen-lang-client-0231897226.iam.gserviceaccount.com',
      private_key: samplePrivateKey
    };
    const namedDb = 'ai-studio-lexflowgestojurd-a4daeeff-8614-48e1-84b7-66a50df4c206';

    // NEW-05: Database ID (default) / default / espaços inválidos / vazio
    for (const invalidDb of ['(default)', '(DEFAULT)', 'default', ' db-leading', 'db with spaces', 'bad/db']) {
      let thrown: any = null;
      try {
        resolvePortalFirestoreConfig({
          FIRESTORE_DATABASE_ID: invalidDb,
          FIREBASE_PROJECT_ID: 'gen-lang-client-0231897226',
          FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(baseSa)
        } as NodeJS.ProcessEnv);
      } catch (e) {
        thrown = e;
      }
      check(
        thrown instanceof PortalConfigurationError && thrown.code === 'INVALID_FIRESTORE_DATABASE_ID',
        `NEW-05: FIRESTORE_DATABASE_ID='${invalidDb}' rejeitado com INVALID_FIRESTORE_DATABASE_ID`
      );
    }

    let emptyDbErr: any = null;
    try {
      resolvePortalFirestoreConfig({
        FIRESTORE_DATABASE_ID: '   ',
        FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(baseSa)
      } as NodeJS.ProcessEnv);
    } catch (e) {
      emptyDbErr = e;
    }
    check(
      emptyDbErr instanceof PortalConfigurationError && emptyDbErr.code === 'MISSING_FIRESTORE_DATABASE_ID',
      'NEW-05: FIRESTORE_DATABASE_ID vazio rejeitado com MISSING_FIRESTORE_DATABASE_ID'
    );

    const validResolved = resolvePortalFirestoreConfig({
      FIRESTORE_DATABASE_ID: namedDb,
      FIREBASE_PROJECT_ID: 'gen-lang-client-0231897226',
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(baseSa)
    } as NodeJS.ProcessEnv);
    check(validResolved.databaseId === namedDb, 'NEW-05: FIRESTORE_DATABASE_ID nomeado aceito');

    // NEW-03: getOrInitPortalFirestore valida projectId quando app já está inicializado
    const envProjectA: NodeJS.ProcessEnv = {
      FIRESTORE_DATABASE_ID: namedDb,
      FIREBASE_PROJECT_ID: 'gen-lang-client-0231897226',
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(baseSa)
    };
    const dbInstance1 = getOrInitPortalFirestore(envProjectA);
    const dbInstance2 = getOrInitPortalFirestore(envProjectA);
    check(Boolean(dbInstance1) && Boolean(dbInstance2), 'NEW-03: reutiliza lexflow-portal-admin quando projectId é compatível');

    // Reutilização com projectId divergente na mesma instância runtime deve falhar fechado!
    const otherSa = {
      project_id: 'other-firebase-project-999',
      client_email: 'reader@other-firebase-project-999.iam.gserviceaccount.com',
      private_key: samplePrivateKey
    };
    let reuseMismatchErr: any = null;
    try {
      getOrInitPortalFirestore({
        FIRESTORE_DATABASE_ID: namedDb,
        FIREBASE_PROJECT_ID: 'other-firebase-project-999',
        FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(otherSa)
      });
    } catch (e) {
      reuseMismatchErr = e;
    }
    check(
      reuseMismatchErr instanceof PortalConfigurationError && reuseMismatchErr.code === 'PROJECT_ID_MISMATCH',
      'NEW-03: recusa reutilizar app Firebase Admin já inicializado com projectId divergente'
    );
    check(
      !reuseMismatchErr?.message?.includes('gen-lang-client') &&
        !reuseMismatchErr?.message?.includes('other-firebase-project'),
      'NEW-03: erro PROJECT_ID_MISMATCH não expõe IDs de projeto'
    );
  }

  // -----------------------------------------------------------------
  // 4. NEW-04: Identificação segura de IP (Netlify & Express) + Rate Limit
  // -----------------------------------------------------------------
  console.log('\n4. NEW-04: Endurecimento de extração de IP e proteção anti-spoofing');
  {
    // Netlify
    check(
      extractNetlifyClientIp({}) === 'unknown',
      'Netlify: requisição sem cabeçalhos de proxy retorna fallback seguro "unknown"'
    );
    check(
      extractNetlifyClientIp({ 'x-forwarded-for': '1.2.3.4' }) === 'unknown',
      'Netlify: X-Forwarded-For sem x-nf-client-connection-ip é ignorado (anti-spoofing)'
    );
    check(
      extractNetlifyClientIp({ 'client-ip': '5.6.7.8', 'x-forwarded-for': '1.2.3.4, 9.9.9.9' }) === 'unknown',
      'Netlify: Client-Ip e X-Forwarded-For múltiplos sem borda Netlify retornam "unknown"'
    );
    check(
      extractNetlifyClientIp({
        'x-nf-client-connection-ip': '203.0.113.42',
        'x-forwarded-for': '1.2.3.4'
      }) === '203.0.113.42',
      'Netlify: usa x-nf-client-connection-ip válido ignorando X-Forwarded-For falsificado'
    );
    check(
      extractNetlifyClientIp({
        'x-nf-client-connection-ip': 'not-an-ip',
        'x-forwarded-for': '1.2.3.4'
      }) === 'unknown',
      'Netlify: x-nf-client-connection-ip inválido cai para "unknown" sem confiar em X-Forwarded-For'
    );

    // Express
    check(
      extractExpressClientIp(
        { headers: {}, socket: { remoteAddress: '::ffff:192.0.2.15' } },
        { trustProxy: false }
      ) === '192.0.2.15',
      'Express sem proxy: extrai socket.remoteAddress normalizado'
    );
    check(
      extractExpressClientIp(
        {
          headers: { 'x-forwarded-for': '8.8.8.8, 1.1.1.1' },
          socket: { remoteAddress: '192.0.2.15' }
        },
        { trustProxy: false }
      ) === '192.0.2.15',
      'Express com proxy não confiável: ignora X-Forwarded-For falsificado e usa socket.remoteAddress'
    );
    check(
      extractExpressClientIp(
        {
          headers: { 'x-forwarded-for': '1.1.1.1, 203.0.113.99, 10.0.0.5' },
          socket: { remoteAddress: '10.0.0.5' }
        },
        { trustProxy: true, trustedProxyIps: ['10.0.0.5'] }
      ) === '203.0.113.99',
      'Express com proxy confiável: percorre cadeia da direita para a esquerda e ignora hop esquerdo falsificado'
    );
    check(
      extractExpressClientIp(
        {
          headers: { 'x-forwarded-for': '1.1.1.1, 203.0.113.99' },
          socket: { remoteAddress: '198.51.100.44' }
        },
        { trustProxy: true, trustedProxyIps: ['10.0.0.5'] }
      ) === '198.51.100.44',
      'Express com trustedProxyIps: se peer TCP não for o proxy autorizado, ignora X-Forwarded-For'
    );

    // Tentativa de contornar rate limit rotacionando X-Forwarded-For no handler Netlify
    const spoofRepo = createMemoryPortalRepo({ processes: [], clients: [], movements: [], links: [] });
    const envWithSalt = { PORTAL_RATE_LIMIT_SALT: 'lexflow-spoof-test-salt-123456' } as NodeJS.ProcessEnv;
    const netlifyHandler = createPortalNetlifyHandler({
      getRepository: () => spoofRepo,
      getEnv: () => envWithSalt,
      getNowMs: () => Date.UTC(2026, 6, 1, 12, 0, 0)
    });

    for (let i = 0; i < PORTAL_RATE_LIMIT_MAX; i++) {
      const res = await netlifyHandler({
        httpMethod: 'GET',
        path: '/api/portal/valid_token_for_rl_001',
        headers: {
          'x-nf-client-connection-ip': '203.0.113.77',
          'x-forwarded-for': `10.0.0.${i + 1}` // atacante rotacionando XFF
        }
      });
      check(res.statusCode === 404, `Rate limit permite requisição ${i + 1}/${PORTAL_RATE_LIMIT_MAX}`);
    }
    const blockedSpoof = await netlifyHandler({
      httpMethod: 'GET',
      path: '/api/portal/valid_token_for_rl_001',
      headers: {
        'x-nf-client-connection-ip': '203.0.113.77',
        'x-forwarded-for': '172.16.99.99' // XFF diferente, mesmo IP real
      }
    });
    check(
      blockedSpoof.statusCode === 429,
      'NEW-04: falsificação/rotação de X-Forwarded-For NÃO contorna o rate limit (HTTP 429)'
    );
  }

  // -----------------------------------------------------------------
  // 5. NEW-06: Ausência de tokens previsíveis em INITIAL_PORTAL_LINKS e geração segura
  // -----------------------------------------------------------------
  console.log('\n5. NEW-06: Remoção de tokens previsíveis iniciais e geração segura CSPRNG');
  {
    const dbSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/db.ts'), 'utf-8');
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
    check(
      !dbSrc.includes('maria_souza_0000000') && !dbSrc.includes('techsolutions_5012345'),
      'Tokens previsíveis removidos integralmente de src/services/db.ts'
    );
    check(
      INITIAL_PORTAL_LINKS.every((l) => l.token === '' && l.isActive === false),
      'INITIAL_PORTAL_LINKS não possui tokens utilizáveis nem registros ativos'
    );
    check(
      appSrc.includes("getStoredEntity('portal_links', [])") && !appSrc.includes('INITIAL_PORTAL_LINKS'),
      'App.tsx inicializa portalLinks vazio sem recorrer a INITIAL_PORTAL_LINKS'
    );

    const t1 = generateSecureToken();
    const t2 = generateSecureToken();
    check(t1.length >= 32 && t1 !== t2, 'generateSecureToken gera tokens aleatórios CSPRNG distintos');

    const seededDocs = new Map<string, any>();
    await executeDemoSeed({
      confirmationText: 'DEMO',
      currentUser: adminUser,
      customOperations: {
        getDoc: async (col, id) => {
          const d = seededDocs.get(`${col}/${id}`);
          return { exists: d !== undefined, data: d };
        },
        setDoc: async (col, id, data) => {
          seededDocs.set(`${col}/${id}`, data);
        },
        commitBatch: async (items) => {
          for (const item of items) {
            seededDocs.set(`${item.col}/${item.id}`, item.data);
          }
        }
      },
      customContext: {
        envVal: AUTHORIZED_DEMO_ENV,
        isDemoEnv: true,
        isProdEnv: false,
        projectId: AUTHORIZED_PROJECT_ID,
        databaseId: AUTHORIZED_DATABASE_ID,
        firebaseUser: {
          uid: adminUser.id,
          email: adminUser.email,
          emailVerified: true,
          getIdTokenResult: async () => ({ claims: { owner: true } })
        },
        currentUser: adminUser,
        confirmationText: 'DEMO'
      }
    });
    const seedLnk1 = seededDocs.get('portal_links/lnk-1');
    check(
      Boolean(seedLnk1?.isActive) &&
        typeof seedLnk1?.token === 'string' &&
        seedLnk1.token.startsWith('demo_portal_cli-1_') &&
        seedLnk1.token.length >= 32,
      'Seed demo gera tokens controlados e criptograficamente seguros com prefixo demo_portal_'
    );
  }

  // -----------------------------------------------------------------
  // 6. NEW-07: Padrão seguro visibleToClient: false na criação/importação
  // -----------------------------------------------------------------
  console.log('\n6. NEW-07: Movimentações novas/importadas com visibleToClient=false por padrão');
  {
    const procForMov: Process = {
      id: 'prc-new07-1',
      number: '0009999-22.2026.8.08.0024',
      clientId: sampleClient.id,
      area: 'Direito Cível',
      court: 'TJES',
      office: '1ª Vara Cível',
      comarca: 'Vitória',
      instance: '1ª Instância',
      class: 'Execução',
      subject: 'Cobrança',
      clientPolo: 'Ativo',
      contraryParty: 'Devedor',
      responsibleLawyerId: adminUser.id,
      responsibleLawyerName: adminUser.name,
      distributionDate: '2026-03-10',
      value: 20000,
      status: 'Em andamento',
      priority: 'Média',
      confidential: false,
      createdAt: '2026-03-10T10:00:00.000Z'
    };

    // 6a. Processes.tsx novo andamento inicia com visibleToClient=false
    const procContainer = document.getElementById('root')!;
    const procRoot: Root = createRoot(procContainer);
    const createdFromProcesses: Array<Omit<ProcessMovement, 'id' | 'createdAt'>> = [];

    try {
      await act(async () => {
        procRoot.render(
          React.createElement(Processes, {
            processes: [procForMov],
            clients: [sampleClient],
            movements: [],
            transactions: [],
            portalLinks: [],
            currentUser: adminUser,
            onAddProcess: async () => true,
            onUpdateProcess: async () => true,
            onDeleteProcess: async () => true,
            onAddMovement: async (mov) => {
              createdFromProcesses.push(mov);
              return { ...mov, id: 'mov-test-1', createdAt: new Date().toISOString() };
            },
            onUpdateMovement: async () => true,
            onDeleteMovement: async () => true,
            onGeneratePortalLink: async () => true,
            onRevokePortalLink: async () => true,
            onNavigateToPortal: () => {}
          })
        );
        await flushMicrotasks();
      });

      const procCard = Array.from(procContainer.querySelectorAll('div')).find(
        (el) => el.className?.includes('cursor-pointer') && el.textContent?.includes(procForMov.number)
      ) as HTMLElement | undefined;
      await act(async () => {
        procCard?.click();
        await flushMicrotasks();
      });

      const movTab = Array.from(procContainer.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Andamentos')
      );
      await act(async () => {
        movTab?.click();
        await flushMicrotasks();
      });

      const newMovBtn = Array.from(procContainer.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Novo Andamento')
      );
      await act(async () => {
        newMovBtn?.click();
        await flushMicrotasks();
      });

      const checkboxes = Array.from(procContainer.querySelectorAll('input[type="checkbox"]')) as HTMLInputElement[];
      const visibleCheckbox = checkboxes.find((cb) =>
        cb.closest('label')?.textContent?.includes('visível ao cliente')
      );
      check(Boolean(visibleCheckbox) && visibleCheckbox!.checked === false, 'Processes.tsx: checkbox de visibilidade inicia DESMARCADA');

      const titleInput = procContainer.querySelector('input[placeholder*="Petição inicial protocolizada"]') as HTMLInputElement;
      const descInput = procContainer.querySelector('textarea[placeholder*="Detalhe o teor"]') as HTMLTextAreaElement;
      await act(async () => {
        setReactInputValue(titleInput, 'Andamento Interno Sigiloso');
        setReactInputValue(descInput, 'Estratégia interna não marcada para portal');
        await flushMicrotasks();
      });
      const saveMovBtn1 = Array.from(procContainer.querySelectorAll('button[type="submit"]')).find((b) =>
        b.textContent?.includes('Salvar Andamento')
      ) as HTMLButtonElement | undefined;
      await act(async () => {
        saveMovBtn1?.closest('form')?.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
        await flushMicrotasks();
      });

      check(
        createdFromProcesses.length === 1 && createdFromProcesses[0].visibleToClient === false,
        'Processes.tsx: andamento criado sem marcação explícita é salvo com visibleToClient=false'
      );

      // Marcação explícita deve salvar visibleToClient=true
      await act(async () => {
        newMovBtn?.click();
        await flushMicrotasks();
      });
      const visibleCheckbox2 = Array.from(procContainer.querySelectorAll('input[type="checkbox"]')).find((cb) =>
        cb.closest('label')?.textContent?.includes('visível ao cliente')
      ) as HTMLInputElement;
      check(visibleCheckbox2.checked === false, 'Processes.tsx: reabertura do modal reseta checkbox para DESMARCADA');
      const titleInput2 = procContainer.querySelector('input[placeholder*="Petição inicial protocolizada"]') as HTMLInputElement;
      const descInput2 = procContainer.querySelector('textarea[placeholder*="Detalhe o teor"]') as HTMLTextAreaElement;
      await act(async () => {
        setReactInputValue(titleInput2, 'Publicação Autorizada');
        setReactInputValue(descInput2, 'Texto autorizado para cliente');
        visibleCheckbox2.click();
        await flushMicrotasks();
      });
      const saveMovBtn2 = Array.from(procContainer.querySelectorAll('button[type="submit"]')).find((b) =>
        b.textContent?.includes('Salvar Andamento')
      ) as HTMLButtonElement | undefined;
      await act(async () => {
        saveMovBtn2?.closest('form')?.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
        await flushMicrotasks();
      });
      check(
        createdFromProcesses.length === 2 && createdFromProcesses[1].visibleToClient === true,
        'Processes.tsx: marcação explícita pelo advogado salva visibleToClient=true'
      );
    } finally {
      await act(async () => {
        procRoot.unmount();
      });
    }

    // 6b. CaseFolderView.tsx quick add movement inicia com visibleToClient=false
    const caseContainer = document.getElementById('root')!;
    const caseRoot: Root = createRoot(caseContainer);
    const createdFromCase: Array<Omit<ProcessMovement, 'id' | 'createdAt'>> = [];
    const sampleCase = {
      id: 'case-504',
      code: 'CAS-2026-504',
      title: 'Pasta Teste',
      clientId: sampleClient.id,
      processIds: [procForMov.id],
      responsibleLawyerId: adminUser.id,
      responsibleLawyerName: adminUser.name,
      area: 'Direito Cível',
      status: 'Em andamento' as const,
      priority: 'Média' as const,
      description: 'Caso de teste',
      startDate: '2026-03-01',
      createdAt: '2026-03-01T00:00:00.000Z'
    };

    try {
      await act(async () => {
        caseRoot.render(
          React.createElement(CaseFolderView, {
            cases: [sampleCase],
            clients: [sampleClient],
            processes: [procForMov],
            movements: [],
            tasks: [],
            events: [],
            transactions: [],
            currentUser: adminUser,
            selectedCaseId: sampleCase.id,
            onSelectCase: () => {},
            onAddCase: async () => true,
            onUpdateCase: async () => true,
            onDeleteCase: async () => true,
            onAddTask: async () => true,
            onUpdateTask: async () => true,
            onAddMovement: async (mov) => {
              createdFromCase.push(mov);
              return { ...mov, id: 'mov-case-1', createdAt: new Date().toISOString() };
            },
            onAddEvent: async () => true,
            onAddTransaction: async () => true,
            onNavigate: () => {}
          })
        );
        await flushMicrotasks();
      });

      const movTabCase = Array.from(caseContainer.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Andamentos')
      );
      await act(async () => {
        movTabCase?.click();
        await flushMicrotasks();
      });

      const newMovCaseBtn = Array.from(caseContainer.querySelectorAll('button')).find((b) =>
        b.textContent?.trim().includes('Novo Andamento')
      );
      await act(async () => {
        newMovCaseBtn?.click();
        await flushMicrotasks();
      });

      const visCaseCheckbox = caseContainer.querySelector('#visClient') as HTMLInputElement | null;
      check(Boolean(visCaseCheckbox) && visCaseCheckbox!.checked === false, 'CaseFolderView.tsx: checkbox #visClient inicia DESMARCADA');

      const caseTitle = caseContainer.querySelector('input[placeholder*="Juntada de Petição"]') as HTMLInputElement;
      const caseDesc = caseContainer.querySelector('textarea[placeholder*="Texto completo do despacho"]') as HTMLTextAreaElement;
      await act(async () => {
        setReactInputValue(caseTitle, 'Movimentação Caso Privada');
        setReactInputValue(caseDesc, 'Descrição privada do caso');
        await flushMicrotasks();
      });
      const submitCaseMovBtn = Array.from(caseContainer.querySelectorAll('button[type="submit"]')).find((b) =>
        b.textContent?.includes('Registrar Andamento')
      ) as HTMLButtonElement | undefined;
      await act(async () => {
        submitCaseMovBtn?.closest('form')?.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
        await flushMicrotasks();
      });
      check(
        createdFromCase.length === 1 && createdFromCase[0].visibleToClient === false,
        'CaseFolderView.tsx: andamento criado pela pasta do caso inicia com visibleToClient=false'
      );
    } finally {
      await act(async () => {
        caseRoot.unmount();
      });
    }

    // 6c. Defaults de privacidade em App.tsx (andamento automático inicial)
    const appSrcMov = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
    check(
      appSrcMov.includes("title: 'Ação Distribuída Eletronicamente'") &&
        !appSrcMov.includes("registeredByName: currentUser.name,\n        visibleToClient: true"),
      'App.tsx: andamento automático inicial ao criar processo nasce com visibleToClient=false'
    );

    // 6d. Backend continua filtrando estritamente visibleToClient === true
    const portalMovLink = createPortalLink(procForMov.id, sampleClient.id, 30);
    const repoFilter = createMemoryPortalRepo({
      processes: [procForMov],
      clients: [sampleClient],
      links: [portalMovLink],
      users: [adminUser],
      movements: [
        {
          id: 'mov-priv',
          processId: procForMov.id,
          date: '2026-04-01',
          title: 'Movimento Privado Padrão',
          description: 'Não deve vazar',
          type: 'Despacho',
          registeredByUserId: adminUser.id,
          registeredByName: adminUser.name,
          visibleToClient: false,
          createdAt: '2026-04-01T10:00:00.000Z'
        },
        {
          id: 'mov-pub',
          processId: procForMov.id,
          date: '2026-04-02',
          title: 'Movimento Público Autorizado',
          description: 'Deve aparecer',
          type: 'Despacho',
          registeredByUserId: adminUser.id,
          registeredByName: adminUser.name,
          visibleToClient: true,
          createdAt: '2026-04-02T10:00:00.000Z'
        }
      ]
    });
    const filterRes = await resolvePublicPortalRequest({
      rawToken: portalMovLink.token,
      clientIp: '198.51.100.88',
      rateLimitSalt: 'lexflow-filter-test-salt-2026',
      repo: repoFilter
    });
    check(
      filterRes.statusCode === 200 &&
        filterRes.body.success &&
        filterRes.body.data.movements.length === 1 &&
        filterRes.body.data.movements[0].id === 'mov-pub',
      'Backend retorna apenas movimentos explicitamente marcados com visibleToClient=true'
    );
  }

  // -----------------------------------------------------------------
  // 7. NEW-08: Inspeção de public/assets/aistudio/ & exclusão do build público
  // -----------------------------------------------------------------
  console.log('\n7. NEW-08: Artefatos internos do AI Studio fora do site público');
  {
    check(!fs.existsSync(path.resolve(process.cwd(), 'public/assets/aistudio')), 'public/assets/aistudio não existe mais (nada interno é servido no site)');
    check(
      fs.existsSync(path.resolve(process.cwd(), 'docs/arquivo-ai-studio/colado-2026-11-19.txt')) &&
      fs.existsSync(path.resolve(process.cwd(), 'docs/arquivo-ai-studio/colado-2026-11-25.txt')),
      'Textos históricos preservados em docs/arquivo-ai-studio (fora de public/)'
    );
    const viteCfg = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf-8');
    check(!viteCfg.includes('aistudio'), 'vite.config.ts não precisa mais de plugin para excluir artefatos do build');
  }

  console.log('\n===================================================================');
  console.log(`RESULTADO FINAL (ETAPA 4.1.50.4): ${passed} aprovados | ${failed} falharam`);
  console.log('===================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch((err) => {
  console.error('Erro inesperado na suíte 4.1.50.4:', err);
  process.exit(1);
});
