/**
 * LEXFLOW — SUÍTE DE VALIDAÇÃO DAS CORREÇÕES DE AUDITORIA (ETAPA 4.1.50.2)
 *
 * Valida, sem acessar Firestore/Firebase Auth remotos:
 *  - ACH-01: Formatação segura de datas (YYYY-MM-DD, ISO-8601 UTC/offset, null, "", inválida) sem "Invalid Date"
 *  - ACH-02: Renderização real React/DOM via JSDOM (`PortalPublicRoute`) cobrindo troca de tokens,
 *            limpeza imediata de estado anterior, erro HTTP/rede, race condition com AbortController,
 *            e ausência de botão administrativo para visitante público
 *  - ACH-03: Consistência estrita FIREBASE_PROJECT_ID vs service account project_id + obrigatoriedade FIRESTORE_DATABASE_ID
 *  - ACH-04: Obrigatoriedade fail-closed de PORTAL_RATE_LIMIT_SALT (>=16 chars), ordem barata
 *            (formato antes de I/O rate limit), expiração de janela, TTL expireAt em rate limits & logs
 *  - ACH-06: Remoção de fallbacks Math.random/Date.now e comportamento fail-closed sem crypto.getRandomValues
 *  - ACH-07: Bloqueio de geração/exposição de portal para processos sigilosos (confidential === true)
 *            no serviço, App.tsx, UI real de Processes.tsx e backend portalCore.ts
 *  - ACH-09: Referrer-Policy global em netlify.toml e ausência de exposição de segredos
 */

import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import type { Root } from 'react-dom/client';
import type {
  Client,
  ClientPortalLink,
  Process,
  ProcessMovement,
  PublicPortalData,
  User
} from './src/types';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'https://lexfloteste.netlify.app/'
});

Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLAnchorElement: dom.window.HTMLAnchorElement,
  HTMLButtonElement: dom.window.HTMLButtonElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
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

let passed = 0;
let failed = 0;

function assert(condition: boolean, name: string, details?: string) {
  if (condition) {
    console.log(`  ✓ ${name}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${name}${details ? ` (${details})` : ''}`);
    failed++;
  }
}

function flushMicrotasks() {
  return new Promise<void>(resolve => setTimeout(resolve, 10));
}

async function runSuite() {
  const React = await import('react');
  const { act } = React;
  const { createRoot } = await import('react-dom/client');
  const { renderToStaticMarkup } = await import('react-dom/server');

  const { default: PortalCliente, formatPortalDate } = await import('./src/components/PortalCliente');
  const { default: PortalPublicRoute } = await import('./src/components/PortalPublicRoute');
  const { default: Processes } = await import('./src/components/Processes');
  const {
    generateSecureToken,
    createPortalLink,
    canGeneratePortalLinkForProcess,
    buildSanitizedPublicData
  } = await import('./src/services/portalService');
  const { generateSecureDemoToken } = await import('./src/services/seedService');
  const {
    PORTAL_RATE_LIMIT_MAX,
    PORTAL_RATE_LIMIT_WINDOW_MS,
    resolvePortalRateLimitSalt,
    resolvePublicPortalRequest
  } = await import('./netlify/functions/portalCore');
  const {
    FirestorePortalRepository,
    PORTAL_ACCESS_LOG_RETENTION_DAYS,
    PortalConfigurationError,
    resolvePortalFirestoreConfig
  } = await import('./netlify/functions/portalFirestore');
  const { createPortalNetlifyHandler } = await import('./netlify/functions/portal');

  console.log('===================================================================');
  console.log('LEXFLOW — SUÍTE DE CORREÇÕES DA AUDITORIA (ETAPA 4.1.50.2)');
  console.log('===================================================================\n');

  // -----------------------------------------------------------------
  // 1. ACH-01: Formatação segura de datas no PortalCliente
  // -----------------------------------------------------------------
  console.log('1. ACH-01: Formatação segura de datas sem "Invalid Date"');
  {
    assert(formatPortalDate('2026-06-10') === '10/06/2026', 'Data pura YYYY-MM-DD formatada corretamente');
    assert(formatPortalDate('2026-06-10T14:00:00.000Z') === '10/06/2026', 'ISO-8601 completo UTC (.000Z) formatado sem Invalid Date');
    assert(formatPortalDate('2026-06-10T14:00:00-03:00') === '10/06/2026', 'ISO-8601 com fuso horário formatado corretamente');
    assert(formatPortalDate('2026-06-10T14:00:00Z') === '10/06/2026', 'ISO-8601 com sufixo Z formatado corretamente');
    assert(formatPortalDate('') === 'Data não informada', 'String vazia retorna fallback neutro');
    assert(formatPortalDate(null) === 'Data não informada', 'Null retorna fallback neutro');
    assert(formatPortalDate(undefined) === 'Data não informada', 'Undefined retorna fallback neutro');
    assert(formatPortalDate('data-corrompida') === 'Data não informada', 'Data inválida retorna fallback neutro');
    assert(formatPortalDate('2026-02-31') === 'Data não informada', 'Data inexistente (31/02) retorna fallback neutro');

    const dtoWithMixedDates: PublicPortalData = {
      processNumber: '0009999-11.2026.8.08.0024',
      area: 'Cível',
      court: 'TJES',
      office: '1ª Vara Cível',
      comarca: 'Vitória/ES',
      status: 'Em andamento',
      distributionDate: '2026-01-15T10:30:00.000Z',
      clientName: 'Cliente Datas Variadas',
      lastUpdatedDate: '2026-06-10T14:00:00.000Z',
      responsibleLawyer: { name: 'Dr. David Vieira', email: 'contato@lexflow.example', phone: '(27) 3333-0000' },
      movements: [
        {
          id: 'm-iso-utc',
          date: '2026-06-10T14:00:00.000Z',
          title: 'Audiência Designada UTC',
          description: 'Descrição UTC',
          type: 'Audiência'
        },
        {
          id: 'm-iso-offset',
          date: '2026-05-05T11:20:00-03:00',
          title: 'Despacho Offset',
          description: 'Descrição Offset',
          type: 'Despacho'
        },
        {
          id: 'm-bad-date',
          date: '',
          title: 'Sem Data Definida',
          description: 'Descrição sem data',
          type: 'Movimentação'
        }
      ]
    };

    const html = renderToStaticMarkup(React.createElement(PortalCliente, { portalData: dtoWithMixedDates }));
    assert(!html.includes('Invalid Date'), 'HTML renderizado nunca contém "Invalid Date"');
    assert(html.includes('15/01/2026'), 'distributionDate ISO-8601 renderizada em pt-BR');
    assert(html.includes('10/06/2026'), 'Movimento ISO UTC renderizado em pt-BR');
    assert(html.includes('05/05/2026'), 'Movimento ISO com offset renderizado em pt-BR');
    assert(html.includes('Data não informada'), 'Movimento com data vazia exibe fallback neutro');
  }

  // -----------------------------------------------------------------
  // 2. ACH-02: React/DOM real em PortalPublicRoute (stale data, race condition, botão público)
  // -----------------------------------------------------------------
  console.log('\n2. ACH-02: Fluxo React/DOM real do PortalPublicRoute (stale data, race condition, erro público)');
  {
    const originalFetch = globalThis.fetch;
    const container = document.getElementById('root')!;
    const root: Root = createRoot(container);

    const makeDto = (clientName: string, processNumber: string): PublicPortalData => ({
      processNumber,
      area: 'Trabalhista',
      court: 'TRT-17',
      office: '2ª Vara do Trabalho',
      comarca: 'Vitória/ES',
      status: 'Em andamento',
      distributionDate: '2026-03-01',
      clientName,
      lastUpdatedDate: '2026-06-01T12:00:00.000Z',
      responsibleLawyer: { name: 'Dr. David Vieira', email: 'escritorio@example.com', phone: '(27) 3000-0000' },
      movements: []
    });

    const makeResponse = (ok: boolean, status: number, bodyObj: any) =>
      ({
        ok,
        status,
        json: async () => bodyObj
      }) as Response;

    try {
      // 2a. Token A válido -> exibe A
      globalThis.fetch = (async () =>
        makeResponse(true, 200, { success: true, data: makeDto('Cliente A Alpha', 'PROC-A-001') })) as any;

      await act(async () => {
        root.render(
          React.createElement(PortalPublicRoute, {
            token: 'token_alpha_0001',
            isAuthenticatedUser: false,
            onExitPortal: () => {}
          })
        );
        await flushMicrotasks();
      });

      assert(container.textContent?.includes('Cliente A Alpha') ?? false, 'Token A renderiza Cliente A Alpha');
      assert(!container.textContent?.includes('Retornar ao Painel Administrativo'), 'Modo cliente válido autenticado=false sem barra admin');

      // 2b. Troca para Token B ainda em loading -> limpa imediatamente Cliente A
      let resolveB!: (res: Response) => void;
      globalThis.fetch = (() =>
        new Promise<Response>(r => {
          resolveB = r;
        })) as any;

      await act(async () => {
        root.render(
          React.createElement(PortalPublicRoute, {
            token: 'token_beta_0002',
            isAuthenticatedUser: false,
            onExitPortal: () => {}
          })
        );
      });

      assert(
        !(container.textContent?.includes('Cliente A Alpha') ?? false) &&
          (container.textContent?.includes('Verificando autorização') ?? false),
        'Durante loading de Token B, Cliente A é limpo imediatamente da tela'
      );

      // Token B resolve válido
      await act(async () => {
        resolveB(makeResponse(true, 200, { success: true, data: makeDto('Cliente B Beta', 'PROC-B-002') }));
        await flushMicrotasks();
      });

      assert(container.textContent?.includes('Cliente B Beta') ?? false, 'Token B renderiza Cliente B Beta');
      assert(!(container.textContent?.includes('Cliente A Alpha') ?? false), 'Nenhum resquício de Cliente A após carga de Token B');

      // 2c. Troca para Token C inválido (HTTP 404) -> limpa Cliente B e não exibe "Painel Administrativo"
      globalThis.fetch = (async () =>
        makeResponse(false, 404, {
          success: false,
          error: 'PORTAL_ACCESS_UNAVAILABLE',
          message: 'Link de acompanhamento inválido, expirado ou indisponível.'
        })) as any;

      await act(async () => {
        root.render(
          React.createElement(PortalPublicRoute, {
            token: 'token_invalid_0003',
            isAuthenticatedUser: false,
            onExitPortal: () => {}
          })
        );
        await flushMicrotasks();
      });

      const errText = container.textContent || '';
      assert(!errText.includes('Cliente B Beta'), 'Erro HTTP em Token C limpa integralmente portalData anterior (Cliente B)');
      assert(errText.includes('Acesso Inválido ou Link Expirado'), 'Tela de erro público exibida');
      assert(!errText.includes('Painel Administrativo'), 'Visitante público não vê botão "Retornar ao Painel Administrativo"');
      assert(errText.includes('Voltar ao Início'), 'Visitante público vê CTA neutro "Voltar ao Início"');

      // 2d. Erro de rede após token válido -> limpa portalData anterior
      globalThis.fetch = (async () =>
        makeResponse(true, 200, { success: true, data: makeDto('Cliente D Delta', 'PROC-D-004') })) as any;

      await act(async () => {
        root.render(
          React.createElement(PortalPublicRoute, {
            token: 'token_delta_0004',
            isAuthenticatedUser: false,
            onExitPortal: () => {}
          })
        );
        await flushMicrotasks();
      });
      assert(container.textContent?.includes('Cliente D Delta') ?? false, 'Pré-condição: Token D válido exibido');

      globalThis.fetch = (async () => {
        throw new Error('Network failure');
      }) as any;

      await act(async () => {
        root.render(
          React.createElement(PortalPublicRoute, {
            token: 'token_neterr_0005',
            isAuthenticatedUser: false,
            onExitPortal: () => {}
          })
        );
        await flushMicrotasks();
      });
      assert(!(container.textContent?.includes('Cliente D Delta') ?? false), 'Erro de rede limpa Cliente D anterior');
      assert(container.textContent?.includes('conexão segura') ?? false, 'Mensagem de erro de conexão exibida');

      // 2e. Race condition: Token 1 demora mais e responde APÓS Token 2 já ter respondido
      let resolveSlow!: (res: Response) => void;
      let slowSignalAborted = false;
      let callCount = 0;

      globalThis.fetch = ((_url: string, init?: RequestInit) => {
        callCount += 1;
        if (callCount === 1) {
          if (init?.signal) {
            init.signal.addEventListener('abort', () => {
              slowSignalAborted = true;
            });
          }
          return new Promise<Response>(r => {
            resolveSlow = r;
          });
        }
        return Promise.resolve(
          makeResponse(true, 200, { success: true, data: makeDto('Cliente Rápido Final', 'PROC-FAST-002') })
        );
      }) as any;

      await act(async () => {
        root.render(
          React.createElement(PortalPublicRoute, {
            token: 'token_slow_race_1',
            isAuthenticatedUser: false,
            onExitPortal: () => {}
          })
        );
      });

      await act(async () => {
        root.render(
          React.createElement(PortalPublicRoute, {
            token: 'token_fast_race_2',
            isAuthenticatedUser: false,
            onExitPortal: () => {}
          })
        );
        await flushMicrotasks();
      });

      assert(Boolean(slowSignalAborted), 'AbortController abortou requisição antiga pendente ao trocar token');
      assert(container.textContent?.includes('Cliente Rápido Final') ?? false, 'Token rápido exibido imediatamente');

      // Agora resolve a promessa atrasada do primeiro token
      await act(async () => {
        resolveSlow(makeResponse(true, 200, { success: true, data: makeDto('Cliente Lento Obsoleto', 'PROC-SLOW-001') }));
        await flushMicrotasks();
      });

      assert(container.textContent?.includes('Cliente Rápido Final') ?? false, 'Estado vencedor do token atual mantido');
      assert(!(container.textContent?.includes('Cliente Lento Obsoleto') ?? false), 'Resposta atrasada do token anterior nunca sobrescreve estado atual');

      // 2f. Usuário autenticado vê CTA de retorno ao painel administrativo
      globalThis.fetch = (async () =>
        makeResponse(false, 404, { success: false, message: 'Não encontrado' })) as any;

      await act(async () => {
        root.render(
          React.createElement(PortalPublicRoute, {
            token: 'token_auth_err_006',
            isAuthenticatedUser: true,
            onExitPortal: () => {}
          })
        );
        await flushMicrotasks();
      });
      assert(
        container.textContent?.includes('Retornar ao Painel Administrativo') ?? false,
        'Operador autenticado mantém botão "Retornar ao Painel Administrativo"'
      );
    } finally {
      await act(async () => {
        root.unmount();
      });
      globalThis.fetch = originalFetch;
    }
  }

  // -----------------------------------------------------------------
  // 3. ACH-03: Validação cruzada FIREBASE_PROJECT_ID vs service account
  // -----------------------------------------------------------------
  console.log('\n3. ACH-03: Validação cruzada de FIREBASE_PROJECT_ID e FIRESTORE_DATABASE_ID');
  {
    const baseSa = {
      project_id: 'gen-lang-client-0231897226',
      client_email: 'portal-reader@gen-lang-client-0231897226.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\\nFAKEKEY\\n-----END PRIVATE KEY-----\\n'
    };
    const dbId = 'ai-studio-lexflowgestojurd-a4daeeff-8614-48e1-84b7-66a50df4c206';

    // 3a. Project IDs iguais -> válido
    const equalCfg = resolvePortalFirestoreConfig({
      FIRESTORE_DATABASE_ID: dbId,
      FIREBASE_PROJECT_ID: 'gen-lang-client-0231897226',
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(baseSa)
    } as NodeJS.ProcessEnv);
    assert(equalCfg.projectId === 'gen-lang-client-0231897226', 'FIREBASE_PROJECT_ID igual ao JSON aceito');

    // 3b. FIREBASE_PROJECT_ID omitido -> usa project_id do JSON
    const omittedCfg = resolvePortalFirestoreConfig({
      FIRESTORE_DATABASE_ID: dbId,
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(baseSa)
    } as NodeJS.ProcessEnv);
    assert(omittedCfg.projectId === 'gen-lang-client-0231897226', 'Sem FIREBASE_PROJECT_ID utiliza project_id do JSON');

    // 3c. Base64 codificado funciona igualmente
    const b64Cfg = resolvePortalFirestoreConfig({
      FIRESTORE_DATABASE_ID: dbId,
      FIREBASE_SERVICE_ACCOUNT_JSON: Buffer.from(JSON.stringify(baseSa), 'utf-8').toString('base64')
    } as NodeJS.ProcessEnv);
    assert(b64Cfg.projectId === 'gen-lang-client-0231897226', 'FIREBASE_SERVICE_ACCOUNT_JSON em Base64 aceito');

    // 3d. Divergência FIREBASE_PROJECT_ID vs parsed.project_id -> falha fechada (PROJECT_ID_MISMATCH)
    let mismatchErr: any = null;
    try {
      resolvePortalFirestoreConfig({
        FIRESTORE_DATABASE_ID: dbId,
        FIREBASE_PROJECT_ID: 'outro-projeto-divergente',
        FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(baseSa)
      } as NodeJS.ProcessEnv);
    } catch (err) {
      mismatchErr = err;
    }
    assert(
      mismatchErr instanceof PortalConfigurationError && mismatchErr.code === 'PROJECT_ID_MISMATCH',
      'Divergência entre FIREBASE_PROJECT_ID e parsed.project_id lança PROJECT_ID_MISMATCH'
    );
    assert(
      !mismatchErr?.message?.includes('gen-lang-client') && !mismatchErr?.message?.includes('outro-projeto'),
      'Mensagem de divergência não expõe IDs de projeto'
    );

    // Verificar resposta HTTP 503 pelo handler com divergência
    const mismatchHandler = createPortalNetlifyHandler({
      getEnv: () =>
        ({
          PORTAL_RATE_LIMIT_SALT: 'lexflow-portal-test-salt-2026-secure',
          FIRESTORE_DATABASE_ID: dbId,
          FIREBASE_PROJECT_ID: 'outro-projeto-divergente',
          FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(baseSa)
        }) as NodeJS.ProcessEnv
    });
    const mismatchHttpRes = await mismatchHandler({
      httpMethod: 'GET',
      path: '/api/portal/valid_portal_token_abc123'
    });
    assert(mismatchHttpRes.statusCode === 503, 'Divergência de project_id resulta em HTTP 503');
    assert(
      !mismatchHttpRes.body.includes('gen-lang-client') && !mismatchHttpRes.body.includes('outro-projeto'),
      'Corpo HTTP 503 não vaza IDs de projeto ou JSON da conta de serviço'
    );

    // 3e. Ausência de project_id no JSON -> falha fechada mesmo com FIREBASE_PROJECT_ID setado
    let missingSaProjErr: any = null;
    try {
      resolvePortalFirestoreConfig({
        FIRESTORE_DATABASE_ID: dbId,
        FIREBASE_PROJECT_ID: 'gen-lang-client-0231897226',
        FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
          client_email: baseSa.client_email,
          private_key: baseSa.private_key
        })
      } as NodeJS.ProcessEnv);
    } catch (err) {
      missingSaProjErr = err;
    }
    assert(
      missingSaProjErr instanceof PortalConfigurationError && missingSaProjErr.code === 'INCOMPLETE_SERVICE_ACCOUNT',
      'JSON sem project_id interno é rejeitado mesmo com FIREBASE_PROJECT_ID'
    );

    // 3f. Ausência de FIRESTORE_DATABASE_ID -> falha fechada
    let missingDbErr: any = null;
    try {
      resolvePortalFirestoreConfig({
        FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(baseSa)
      } as NodeJS.ProcessEnv);
    } catch (err) {
      missingDbErr = err;
    }
    assert(
      missingDbErr instanceof PortalConfigurationError && missingDbErr.code === 'MISSING_FIRESTORE_DATABASE_ID',
      'FIRESTORE_DATABASE_ID ausente lança MISSING_FIRESTORE_DATABASE_ID sem fallback para (default)'
    );
  }

  // -----------------------------------------------------------------
  // 4. ACH-04: Salt obrigatório, ordem de validação & TTL metadata
  // -----------------------------------------------------------------
  console.log('\n4. ACH-04: Endurecimento de rate limit (salt, ordem de validação, janela e TTL expireAt)');
  {
    let rateLimitCalls = 0;
    const mockRepoForOrder = {
      checkAndConsumeRateLimit: async () => {
        rateLimitCalls += 1;
        return { allowed: true };
      },
      findPortalLinksByToken: async () => [],
      getProcessById: async () => null,
      getClientById: async () => null,
      getMovementsByProcessId: async () => [],
      getUserById: async () => null,
      getOfficeSettings: async () => null,
      incrementLinkAccessMetrics: async () => {}
    };

    // 4a. Salt ausente, vazio ou curto -> HTTP 503 sem consumir rate limit
    for (const badSalt of [undefined, '', '   ', 'short-salt-15c']) {
      const saltHandler = createPortalNetlifyHandler({
        getRepository: () => mockRepoForOrder,
        getEnv: () =>
          (badSalt === undefined ? {} : { PORTAL_RATE_LIMIT_SALT: badSalt }) as NodeJS.ProcessEnv
      });
      const res = await saltHandler({
        httpMethod: 'GET',
        path: '/api/portal/valid_portal_token_abc123'
      });
      assert(res.statusCode === 503, `Salt inválido (${String(badSalt)}) retorna 503 fail-closed`);
      if (badSalt && badSalt.trim()) {
        assert(!res.body.includes(badSalt.trim()), 'Corpo HTTP 503 nunca vaza valor parcial de salt');
      }
    }
    assert(rateLimitCalls === 0, 'Salt ausente/inválido falha antes de consultar repositório');

    // 4b. validate throw direto em resolvePortalRateLimitSalt
    let weakSaltThrown = false;
    try {
      resolvePortalRateLimitSalt({ PORTAL_RATE_LIMIT_SALT: '12345' } as NodeJS.ProcessEnv);
    } catch (e) {
      weakSaltThrown = e instanceof PortalConfigurationError;
    }
    assert(weakSaltThrown, 'resolvePortalRateLimitSalt rejeita sal abaixo de 16 caracteres');

    // 4c. Ordem de validação: tokens malformados retornam 400 com ZERO chamadas a checkAndConsumeRateLimit
    const validSalt = 'lexflow-portal-prod-salt-2026-entropy';
    const orderHandler = createPortalNetlifyHandler({
      getRepository: () => mockRepoForOrder,
      getEnv: () => ({ PORTAL_RATE_LIMIT_SALT: validSalt } as NodeJS.ProcessEnv)
    });
    for (const badToken of ['', 'ab', '../secret', 'tok<script>', 'x'.repeat(135)]) {
      const res = await orderHandler({
        httpMethod: 'GET',
        path: `/api/portal/${badToken}`,
        headers: { 'x-nf-client-connection-ip': '203.0.113.55' }
      });
      assert(res.statusCode === 400, `Token malformado '${badToken.slice(0, 12)}' retorna 400`);
    }
    assert(
      rateLimitCalls === 0,
      'Tokens malformados NÃO consomem transação de rate limit no Firestore (rateLimitCalls === 0)'
    );

    // 4d. Token sintaticamente válido inexistente DEVE consumir rate limit (proteção contra enumeração/força bruta)
    const nonExistentRes = await orderHandler({
      httpMethod: 'GET',
      path: '/api/portal/valid_syntax_nonexistent_token_001',
      headers: { 'x-nf-client-connection-ip': '203.0.113.56' }
    });
    assert(nonExistentRes.statusCode === 404, 'Token sintaticamente válido inexistente retorna 404');
    assert(rateLimitCalls === 1, 'Token sintaticamente válido inexistente consome rate limit no repositório');

    // 4e. Falha de transação de rate limit -> 503 fail-closed
    const failingRlRepo = {
      ...mockRepoForOrder,
      checkAndConsumeRateLimit: async () => {
        throw new Error('Firestore aborted transaction');
      }
    };
    const rlFailRes = await resolvePublicPortalRequest({
      rawToken: 'valid_syntax_token_123456',
      clientIp: '203.0.113.57',
      rateLimitSalt: validSalt,
      repo: failingRlRepo
    });
    assert(rlFailRes.statusCode === 503, 'Erro na transação de rate limit falha fechado com HTTP 503');

    // 4f. Reset de janela temporal de rate limit + expireAt em portal_rate_limits e portal_access_logs
    const writtenDocs: Array<{ col: string; data: any }> = [];
    const storedBuckets = new Map<string, any>();
    const fakeAdminDb: any = {
      collection: (colName: string) => ({
        doc: (docId: string) => ({ colName, docId }),
        add: async (payload: any) => {
          writtenDocs.push({ col: colName, data: payload });
          return { id: 'log-1' };
        }
      }),
      runTransaction: async (fn: (tx: any) => Promise<any>) => {
        const tx = {
          get: async (ref: any) => {
            const val = storedBuckets.get(ref.docId);
            return { exists: val !== undefined, data: () => val };
          },
          set: (ref: any, data: any) => {
            storedBuckets.set(ref.docId, data);
            writtenDocs.push({ col: ref.colName, data });
          },
          update: (ref: any, data: any) => {
            storedBuckets.set(ref.docId, { ...(storedBuckets.get(ref.docId) || {}), ...data });
          }
        };
        return fn(tx);
      }
    };

    const realRepoWithFakeDb = new FirestorePortalRepository(fakeAdminDb);
    const t0 = Date.UTC(2026, 6, 1, 10, 0, 0);
    for (let i = 0; i < PORTAL_RATE_LIMIT_MAX; i++) {
      const r = await realRepoWithFakeDb.checkAndConsumeRateLimit('iphash-1', t0 + i, PORTAL_RATE_LIMIT_MAX, PORTAL_RATE_LIMIT_WINDOW_MS);
      assert(r.allowed === true, `Bucket Firestore real permite tentativa ${i + 1}/${PORTAL_RATE_LIMIT_MAX}`);
    }
    const blocked = await realRepoWithFakeDb.checkAndConsumeRateLimit('iphash-1', t0 + 1000, PORTAL_RATE_LIMIT_MAX, PORTAL_RATE_LIMIT_WINDOW_MS);
    assert(blocked.allowed === false && (blocked.retryAfter || 0) > 0, 'Bucket bloqueado após atingir máximo dentro da janela');

    const resetOk = await realRepoWithFakeDb.checkAndConsumeRateLimit(
      'iphash-1',
      t0 + PORTAL_RATE_LIMIT_WINDOW_MS + 10,
      PORTAL_RATE_LIMIT_MAX,
      PORTAL_RATE_LIMIT_WINDOW_MS
    );
    assert(resetOk.allowed === true, 'Rate limit reinicia corretamente após expiração da janela');

    const rlWritten = writtenDocs.find(w => w.col === 'portal_rate_limits');
    assert(rlWritten?.data?.expireAt instanceof Date, 'portal_rate_limits grava expireAt como Date para política TTL');

    await realRepoWithFakeDb.recordPortalAccessLog({
      linkId: 'lnk-ttl-1',
      processId: 'prc-ttl-1',
      ipHash: 'hashed-ip-only',
      accessedAt: new Date(t0).toISOString(),
      outcome: 'granted',
      userAgentSummary: 'TestBrowser/1.0'
    });
    const logWritten = writtenDocs.find(w => w.col === 'portal_access_logs');
    assert(logWritten?.data?.expireAt instanceof Date, 'portal_access_logs grava expireAt como Date para política TTL');
    const diffDays = Math.round((logWritten!.data.expireAt.getTime() - t0) / (24 * 60 * 60 * 1000));
    assert(
      diffDays === PORTAL_ACCESS_LOG_RETENTION_DAYS,
      `portal_access_logs define expireAt para ${PORTAL_ACCESS_LOG_RETENTION_DAYS} dias após acesso`
    );
    assert(
      !JSON.stringify(logWritten).includes('secret_token'),
      'Log gravado em portal_access_logs não armazena token bruto'
    );
  }

  // -----------------------------------------------------------------
  // 5. ACH-06: CSPRNG obrigatório sem fallback Math.random / Date.now
  // -----------------------------------------------------------------
  console.log('\n5. ACH-06: Geração criptográfica fail-closed sem Math.random/Date.now');
  {
    const tok1 = generateSecureToken();
    const tok2 = generateSecureToken();
    assert(/^[0-9a-f]{32}$/.test(tok1) && tok1 !== tok2, 'generateSecureToken gera tokens hexadecimais de 128 bits únicos');

    const linkObj = createPortalLink('prc-1', 'cli-1', 30);
    assert(linkObj.id.startsWith('lnk_') && linkObj.id.length >= 28, 'createPortalLink gera ID seguro com alta entropia (sem Date.now/Math.random)');
    assert(/^[0-9a-f]{32}$/.test(linkObj.token), 'createPortalLink gera token seguro de 128 bits');

    const demoTok = generateSecureDemoToken('demo_portal_cli-1');
    assert(/^demo_portal_cli-1_[0-9a-f]{40}$/.test(demoTok), 'generateSecureDemoToken gera 160 bits de entropia hexadecimal');

    const portalSvcSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/portalService.ts'), 'utf-8');
    const seedSvcSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/seedService.ts'), 'utf-8');
    assert(!portalSvcSrc.includes('Math.random'), 'portalService.ts não contém nenhuma chamada Math.random');
    assert(
      !seedSvcSrc.slice(seedSvcSrc.indexOf('generateSecureDemoToken'), seedSvcSrc.indexOf('validateSeedPreconditions')).includes('Math.random'),
      'generateSecureDemoToken em seedService.ts não contém fallback Math.random'
    );

    // Simular ausência de crypto.getRandomValues -> deve lançar erro explícito sem fallback fraco
    const originalCryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    try {
      Object.defineProperty(globalThis, 'crypto', {
        value: undefined,
        configurable: true,
        writable: true
      });

      let tokErr = false;
      try {
        generateSecureToken();
      } catch {
        tokErr = true;
      }
      assert(tokErr, 'generateSecureToken falha explicitamente quando crypto.getRandomValues está indisponível');

      let linkErr = false;
      try {
        createPortalLink('prc-1', 'cli-1', 30);
      } catch {
        linkErr = true;
      }
      assert(linkErr, 'createPortalLink falha explicitamente sem emitir link parcial quando CSPRNG está ausente');

      let demoErr = false;
      try {
        generateSecureDemoToken('demo_portal_cli-1');
      } catch {
        demoErr = true;
      }
      assert(demoErr, 'generateSecureDemoToken falha explicitamente sem fallback inseguro quando CSPRNG está ausente');
    } finally {
      if (originalCryptoDescriptor) {
        Object.defineProperty(globalThis, 'crypto', originalCryptoDescriptor);
      }
    }
  }

  // -----------------------------------------------------------------
  // 6. ACH-07 & ACH-09: Bloqueio de processos sigilosos e Referrer-Policy
  // -----------------------------------------------------------------
  console.log('\n6. ACH-07 & ACH-09: Proteção de Segredo de Justiça (UI + Serviço + Backend) & Referrer-Policy');
  {
    assert(canGeneratePortalLinkForProcess({ confidential: true }) === false, 'canGeneratePortalLinkForProcess bloqueia confidential=true');
    assert(canGeneratePortalLinkForProcess({ confidential: false }) === true, 'canGeneratePortalLinkForProcess libera confidential=false');

    const confidentialProcess: Process = {
      id: 'prc-secret-1',
      number: '0007777-88.2026.8.08.0024',
      clientId: 'cli-1',
      area: 'Família',
      court: 'TJES',
      office: '2ª Vara de Família',
      comarca: 'Vitória/ES',
      instance: '1ª Instância',
      class: 'Procedimento Especial',
      subject: 'Ação de Família sob Sigilo',
      clientPolo: 'Ativo',
      contraryParty: 'Parte Contrária Sigilosa',
      responsibleLawyerId: 'usr-1',
      responsibleLawyerName: 'Dr. David Vieira',
      status: 'Em andamento',
      priority: 'Alta',
      confidential: true,
      distributionDate: '2026-04-10',
      value: 15000,
      createdAt: '2026-04-10T10:00:00.000Z'
    };
    const publicProcess: Process = {
      ...confidentialProcess,
      id: 'prc-open-2',
      number: '0008888-99.2026.8.08.0024',
      confidential: false
    };
    const sampleClient: Client = {
      id: 'cli-1',
      type: 'PF',
      name: 'Maria Clara',
      document: '000.000.000-00',
      email: 'maria@example.com',
      phone: '(27) 99999-0000',
      whatsapp: '(27) 99999-0000',
      address: { cep: '29000-000', street: 'Rua A', number: '1', district: 'Centro', city: 'Vitória', state: 'ES' },
      createdAt: '2026-01-01T00:00:00.000Z'
    };
    const adminUser: User = {
      id: 'usr-1',
      name: 'Dr. David Vieira',
      email: 'david@example.com',
      role: 'Administrador',
      status: 'Ativo',
      createdAt: '2026-01-01T00:00:00.000Z'
    };
    const dummyLink: ClientPortalLink = {
      id: 'lnk-existing-secret',
      processId: 'prc-secret-1',
      clientId: 'cli-1',
      token: 'secret_proc_existing_token_001',
      isActive: true,
      createdAt: '2026-04-10T10:00:00.000Z',
      expiresAt: new Date(Date.now() + 86400_000).toISOString(),
      accessCount: 0
    };

    // 6a. buildSanitizedPublicData e resolvePublicPortalRequest bloqueiam processo sigiloso mesmo com link pré-existente
    const localDtoRes = buildSanitizedPublicData(dummyLink, confidentialProcess, sampleClient, []);
    assert(localDtoRes.success === false, 'buildSanitizedPublicData recusa processo com confidential=true');

    const backendSecretRes = await resolvePublicPortalRequest({
      rawToken: dummyLink.token,
      clientIp: '203.0.113.77',
      rateLimitSalt: 'lexflow-portal-test-salt-2026-secure',
      repo: {
        checkAndConsumeRateLimit: async () => ({ allowed: true }),
        findPortalLinksByToken: async () => [dummyLink],
        getProcessById: async () => confidentialProcess,
        getClientById: async () => sampleClient,
        getMovementsByProcessId: async () => [],
        getUserById: async () => adminUser,
        getOfficeSettings: async () => null,
        incrementLinkAccessMetrics: async () => {}
      }
    });
    assert(
      backendSecretRes.statusCode === 404 &&
        !backendSecretRes.body.success &&
        backendSecretRes.body.error === 'PORTAL_ACCESS_UNAVAILABLE',
      'Backend resolvePublicPortalRequest bloqueia (404 uniforme) processo marcado em Segredo de Justiça'
    );

    // 6b. UI real em JSDOM de Processes.tsx para processo sigiloso vs normal
    const container = document.getElementById('root')!;
    const root: Root = createRoot(container);
    let generateCalls = 0;

    try {
      await act(async () => {
        root.render(
          React.createElement(Processes, {
            processes: [confidentialProcess, publicProcess],
            clients: [sampleClient],
            movements: [],
            transactions: [],
            portalLinks: [dummyLink],
            currentUser: adminUser,
            onAddProcess: async () => true,
            onUpdateProcess: async () => true,
            onDeleteProcess: async () => true,
            onAddMovement: async () => undefined,
            onUpdateMovement: async () => true,
            onDeleteMovement: async () => true,
            onGeneratePortalLink: async () => {
              generateCalls += 1;
              return true;
            },
            onRevokePortalLink: async () => true,
            onNavigateToPortal: () => {}
          })
        );
        await flushMicrotasks();
      });

      // Seleciona o processo sigiloso na lista e abre a aba 'Portal do Cliente'
      const secretProcItem = Array.from(container.querySelectorAll('div')).find(
        el => el.className?.includes('cursor-pointer') && el.textContent?.includes('0007777-88.2026.8.08.0024')
      ) as HTMLElement | undefined;

      await act(async () => {
        secretProcItem?.click();
        await flushMicrotasks();
      });

      const portalTabBtn = Array.from(container.querySelectorAll('button')).find(b =>
        b.textContent?.includes('Portal do Cliente')
      );
      assert(Boolean(portalTabBtn), 'Aba Portal do Cliente renderizada em Processes.tsx');

      await act(async () => {
        portalTabBtn?.click();
        await flushMicrotasks();
      });

      const uiTextConfidential = container.textContent || '';
      assert(
        uiTextConfidential.includes('Portal Público Bloqueado — Processo em Segredo de Justiça'),
        'UI exibe aviso claro de bloqueio por Segredo de Justiça para processo sigiloso'
      );
      assert(
        !uiTextConfidential.includes('Gerar Link para o Cliente') &&
          !uiTextConfidential.includes('Renovar Link') &&
          !uiTextConfidential.includes('Visualizar Como Cliente'),
        'Botões de geração, renovação e visualização pública omitidos em processo sigiloso'
      );
      assert(generateCalls === 0, 'Nenhum disparo de geração de link ocorreu para processo sigiloso');

      // Seleciona o processo normal, abre aba Portal do Cliente e clica em Gerar Link para o Cliente
      const openProcItem = Array.from(container.querySelectorAll('div')).find(
        el => el.className?.includes('cursor-pointer') && el.textContent?.includes('0008888-99.2026.8.08.0024')
      ) as HTMLElement | undefined;

      await act(async () => {
        openProcItem?.click();
        await flushMicrotasks();
      });

      const openPortalTabBtn = Array.from(container.querySelectorAll('button')).find(b =>
        b.textContent?.includes('Portal do Cliente')
      );
      await act(async () => {
        openPortalTabBtn?.click();
        await flushMicrotasks();
      });

      const genBtn = Array.from(container.querySelectorAll('button')).find(b =>
        b.textContent?.includes('Gerar Link para o Cliente')
      );
      assert(Boolean(genBtn), 'Botão "Gerar Link para o Cliente" disponível normalmente em processo não sigiloso');

      await act(async () => {
        genBtn?.click();
        await flushMicrotasks();
      });
      assert(generateCalls === 1, 'Geração de link continua funcionando normalmente para processo regular');
    } finally {
      await act(async () => {
        root.unmount();
      });
    }

    // 6c. Verificações estáticas em App.tsx, netlify.toml e portalCore.ts
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
    const netlifyToml = fs.readFileSync(path.resolve(process.cwd(), 'netlify.toml'), 'utf-8');
    assert(
      appSrc.includes('canGeneratePortalLinkForProcess(newProc)') &&
        (appSrc.includes('canGeneratePortalLinkForProcess(targetProcess)') ||
          (appSrc.includes('canGeneratePortalLinkForProcess(persistedProcess)') &&
            appSrc.includes('canGeneratePortalLinkForProcess(reactProcess)'))),
      'App.tsx valida canGeneratePortalLinkForProcess em handleAddProcess e handleGeneratePortalLink'
    );
    assert(
      netlifyToml.includes('Referrer-Policy = "no-referrer"'),
      'netlify.toml configura cabeçalho global Referrer-Policy = "no-referrer"'
    );
  }

  console.log('\n===================================================================');
  console.log(`RESULTADO FINAL (ETAPA 4.1.50.2): ${passed} aprovados | ${failed} falharam`);
  console.log('===================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch(err => {
  console.error('Erro inesperado na execução da suíte Etapa 4.1.50.2:', err);
  process.exit(1);
});
