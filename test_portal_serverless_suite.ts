import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  GENERIC_PORTAL_UNAVAILABLE_MESSAGE,
  PORTAL_RATE_LIMIT_MAX,
  PortalAccessLogEntry,
  PortalRateLimitResult,
  PortalRepository
} from './netlify/functions/portalCore';
import { createPortalNetlifyHandler } from './netlify/functions/portal';
import PortalCliente from './src/components/PortalCliente';
import type {
  Client,
  ClientPortalLink,
  OfficeSettings,
  Process,
  ProcessMovement,
  PublicPortalData,
  User
} from './src/types';

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`❌ FALHA: ${msg}`);
    throw new Error(`Assertion failed: ${msg}`);
  }
  console.log(`  ✓ ${msg}`);
}

class InMemoryFirestorePortalRepository implements PortalRepository {
  public links: ClientPortalLink[] = [];
  public processes: Map<string, Process> = new Map();
  public clients: Map<string, Client> = new Map();
  public movements: ProcessMovement[] = [];
  public users: Map<string, User> = new Map();
  public settings: OfficeSettings | null = null;
  public rateBuckets: Map<string, { count: number; resetAt: number }> = new Map();
  public accessLogs: PortalAccessLogEntry[] = [];

  public failOnFindLink = false;
  public failOnProcessLookup = false;
  public failOnMetricsUpdate = false;
  public failOnAccessLog = false;

  async checkAndConsumeRateLimit(
    ipHash: string,
    nowMs: number,
    maxRequests: number,
    windowMs: number
  ): Promise<PortalRateLimitResult> {
    const existing = this.rateBuckets.get(ipHash);
    if (!existing || nowMs > existing.resetAt) {
      this.rateBuckets.set(ipHash, { count: 1, resetAt: nowMs + windowMs });
      return { allowed: true };
    }
    if (existing.count >= maxRequests) {
      return {
        allowed: false,
        retryAfter: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000))
      };
    }
    existing.count += 1;
    this.rateBuckets.set(ipHash, existing);
    return { allowed: true };
  }

  async findPortalLinksByToken(token: string): Promise<ClientPortalLink[]> {
    if (this.failOnFindLink) {
      throw new Error('Firestore connection error: UNAVAILABLE gen-lang-client-0231897226');
    }
    return this.links.filter((l) => l.token === token).map((l) => ({ ...l }));
  }

  async getProcessById(processId: string): Promise<Process | null> {
    if (this.failOnProcessLookup) {
      throw new Error('Firestore deadline exceeded on processes/' + processId);
    }
    const p = this.processes.get(processId);
    return p ? { ...p } : null;
  }

  async getClientById(clientId: string): Promise<Client | null> {
    const c = this.clients.get(clientId);
    return c ? { ...c } : null;
  }

  async getMovementsByProcessId(processId: string): Promise<ProcessMovement[]> {
    return this.movements.filter((m) => m.processId === processId).map((m) => ({ ...m }));
  }

  async getUserById(userId: string): Promise<User | null> {
    const u = this.users.get(userId);
    return u ? { ...u } : null;
  }

  async getOfficeSettings(): Promise<OfficeSettings | null> {
    return this.settings ? { ...this.settings } : null;
  }

  async incrementLinkAccessMetrics(linkId: string, accessedAtIso: string): Promise<void> {
    if (this.failOnMetricsUpdate) {
      throw new Error('Simulated permission/network failure updating accessCount');
    }
    const target = this.links.find((l) => l.id === linkId);
    if (target) {
      target.accessCount = (target.accessCount || 0) + 1;
      target.lastAccessedAt = accessedAtIso;
    }
  }

  async recordPortalAccessLog(entry: PortalAccessLogEntry): Promise<void> {
    if (this.failOnAccessLog) {
      throw new Error('Simulated failure writing portal_access_logs');
    }
    this.accessLogs.push({ ...entry });
  }
}

function seedFixtureRepo(): InMemoryFirestorePortalRepository {
  const repo = new InMemoryFirestorePortalRepository();
  const baseTime = Date.UTC(2026, 5, 15, 12, 0, 0);

  repo.clients.set('cli-1', {
    id: 'cli-1',
    name: 'Mariana Souza Almeida',
    type: 'PF',
    document: '123.456.789-00', // PII estritamente proibida no DTO público
    rg: 'MG-12.345.678',
    email: 'mariana.pessoal@example.net',
    phone: '(27) 99999-1111',
    whatsapp: '(27) 99999-1111',
    address: {
      cep: '29010-000',
      state: 'ES',
      city: 'Vitória',
      district: 'Centro',
      street: 'Rua Privada Residencial',
      number: '900',
      complement: 'Apto 402'
    },
    observations: 'Observação interna confidencial: cliente sensível sobre acordo.',
    createdAt: '2026-01-10T10:00:00.000Z'
  });

  repo.clients.set('cli-other', {
    id: 'cli-other',
    name: 'Empresa Terceira S.A.',
    type: 'PJ',
    document: '11.222.333/0001-44',
    email: 'juridico@terceira.example.net',
    phone: '(27) 3333-4444',
    whatsapp: '(27) 93333-4444',
    address: {
      cep: '29020-000',
      state: 'ES',
      city: 'Vitória',
      district: 'Praia do Canto',
      street: 'Av. Confidencial',
      number: '500'
    },
    observations: 'Sigilo absoluto',
    createdAt: '2026-01-12T10:00:00.000Z'
  });

  repo.users.set('usr-adv-1', {
    id: 'usr-adv-1',
    name: 'Dr. Carlos Eduardo Andrade',
    email: 'carlos.pessoal@advocacia.internal',
    phone: '(27) 98888-0000',
    role: 'Advogado',
    oabNumber: 'OAB/ES 22.110',
    status: 'Ativo',
    createdAt: '2026-01-01T10:00:00.000Z'
  });

  repo.processes.set('proc-1', {
    id: 'proc-1',
    number: '0004567-89.2026.8.08.0024',
    clientId: 'cli-1',
    area: 'Cível',
    court: 'TJES',
    office: '4ª Vara Cível de Vitória',
    comarca: 'Vitória/ES',
    instance: '1ª Instância',
    class: 'Procedimento Comum Cível',
    subject: 'Indenização por Danos Morais e Materiais',
    clientPolo: 'Ativo',
    contraryParty: 'Banco Modelo S.A.',
    responsibleLawyerId: 'usr-adv-1',
    responsibleLawyerName: 'Dr. Carlos Eduardo Andrade',
    status: 'Em andamento',
    priority: 'Alta',
    confidential: false,
    distributionDate: '2026-02-01',
    value: 95400.5, // Dado financeiro estritamente proibido no DTO público
    observations: 'Estratégia interna: aguardar laudo pericial antes de propor acordo.',
    createdAt: '2026-02-01T10:00:00.000Z'
  });

  repo.settings = {
    officeName: 'Andrade & Chaves Advogados Associados',
    tradeName: 'Andrade & Chaves Advocacia',
    cnpj: '99.888.777/0001-66',
    oabRegistration: 'OAB/ES 1.234',
    email: 'atendimento@andradechaves.adv.br',
    phone: '(27) 3200-5500',
    whatsapp: '(27) 99777-5500',
    address: {
      cep: '29050-000',
      street: 'Av. Nossa Senhora dos Navegantes',
      number: '455',
      complement: 'Sala 1201',
      district: 'Enseada do Suá',
      city: 'Vitória',
      state: 'ES'
    },
    portalLinkExpirationDays: 30,
    portalWelcomeMessage: 'Acompanhe seu processo em tempo real pelo canal oficial do escritório.',
    lgpdPrivacyPolicyUrl: 'https://andradechaves.adv.br/privacidade'
  };

  repo.movements = [
    {
      id: 'mov-pub-1',
      processId: 'proc-1',
      date: '2026-05-01T10:00:00.000Z',
      title: 'Juntada de Petição Inicial',
      description: 'Protocolo inicial recebido pelo juízo.',
      type: 'Petição',
      visibleToClient: true,
      registeredByUserId: 'usr-adv-1',
      registeredByName: 'Dr. Carlos Eduardo Andrade',
      whatsappSentAt: '2026-05-01T12:00:00.000Z',
      whatsappSentTo: '+5527999991111',
      createdAt: '2026-05-01T10:05:00.000Z'
    },
    {
      id: 'mov-priv-1',
      processId: 'proc-1',
      date: '2026-05-20T15:30:00.000Z',
      title: 'NOTA INTERNA CONFIDENCIAL: Risco de Sucumbência',
      description: 'Avaliação financeira interna e cálculo de honorários de R$ 18.000,00.',
      type: 'Anotação Interna',
      visibleToClient: false,
      registeredByUserId: 'usr-adv-1',
      registeredByName: 'Dr. Carlos Eduardo Andrade',
      createdAt: '2026-05-20T15:35:00.000Z'
    },
    {
      id: 'mov-pub-2',
      processId: 'proc-1',
      date: '2026-06-10T14:00:00.000Z',
      title: 'Designada Audiência de Conciliação',
      description: 'Audiência marcada para o próximo mês em sala virtual do TJES.',
      type: 'Audiência',
      visibleToClient: true,
      registeredByUserId: 'usr-adv-1',
      registeredByName: 'Dr. Carlos Eduardo Andrade',
      createdAt: '2026-06-10T14:05:00.000Z'
    }
  ];

  const validExp = new Date(baseTime + 30 * 24 * 3600 * 1000).toISOString();
  const expiredExp = new Date(baseTime - 24 * 3600 * 1000).toISOString();

  repo.links = [
    {
      id: 'link-valid',
      processId: 'proc-1',
      clientId: 'cli-1',
      token: 'valid_portal_token_abc123',
      isActive: true,
      createdAt: '2026-05-01T00:00:00.000Z',
      expiresAt: validExp,
      accessCount: 2,
      authorizationVersion: 0
    },
    {
      id: 'link-expired',
      processId: 'proc-1',
      clientId: 'cli-1',
      token: 'expired_portal_token_xyz789',
      isActive: true,
      createdAt: '2026-04-01T00:00:00.000Z',
      expiresAt: expiredExp,
      accessCount: 0
    },
    {
      id: 'link-revoked',
      processId: 'proc-1',
      clientId: 'cli-1',
      token: 'revoked_portal_token_111222',
      isActive: false,
      revokedAt: '2026-05-10T10:00:00.000Z',
      revokedByUserId: 'usr-adv-1',
      createdAt: '2026-05-01T00:00:00.000Z',
      expiresAt: validExp,
      accessCount: 1
    },
    {
      id: 'link-inactive-no-revokedAt',
      processId: 'proc-1',
      clientId: 'cli-1',
      token: 'inactive_portal_token_333444',
      isActive: false,
      createdAt: '2026-05-01T00:00:00.000Z',
      expiresAt: validExp,
      accessCount: 0
    },
    {
      id: 'link-missing-proc',
      processId: 'proc-nao-existe',
      clientId: 'cli-1',
      token: 'missing_proc_token_555666',
      isActive: true,
      createdAt: '2026-05-01T00:00:00.000Z',
      expiresAt: validExp,
      accessCount: 0
    },
    {
      id: 'link-client-mismatch',
      processId: 'proc-1',
      clientId: 'cli-other', // DIVERGENTE de proc-1.clientId ('cli-1')
      token: 'mismatch_client_token_777888',
      isActive: true,
      createdAt: '2026-05-01T00:00:00.000Z',
      expiresAt: validExp,
      accessCount: 0
    }
  ];

  return repo;
}

async function runServerlessPortalSuite() {
  console.log('===================================================================');
  console.log('LEXFLOW — SUÍTE SERVERLESS PORTAL DO CLIENTE (ETAPA 4.1.50)');
  console.log('===================================================================\n');

  const fixedNow = Date.UTC(2026, 5, 15, 12, 0, 0);

  // -------------------------------------------------------------------------
  // 1. Token válido -> 200 OK, DTO sanitizado, incremento atômico & log
  // -------------------------------------------------------------------------
  console.log('1. Consulta válida + Incremento atômico + Log de acesso');
  const validTestEnv = {
    PORTAL_RATE_LIMIT_SALT: 'lexflow-portal-test-salt-2026-secure'
  } as NodeJS.ProcessEnv;

  const repo = seedFixtureRepo();
  const handler = createPortalNetlifyHandler({
    getRepository: () => repo,
    getEnv: () => validTestEnv,
    getNowMs: () => fixedNow
  });

  const validRes = await handler({
    httpMethod: 'GET',
    path: '/api/portal/valid_portal_token_abc123',
    headers: {
      'x-nf-client-connection-ip': '203.0.113.10',
      'user-agent': 'LexFlowAuditBrowser/1.0'
    }
  });

  assert(validRes.statusCode === 200, 'Token válido retorna HTTP 200');
  assert(validRes.headers['Cache-Control']?.includes('no-store'), 'Header Cache-Control: no-store presente');
  assert(validRes.headers['X-Content-Type-Options'] === 'nosniff', 'Header X-Content-Type-Options: nosniff presente');

  const validPayload = JSON.parse(validRes.body) as { success: true; data: PublicPortalData };
  assert(validPayload.success === true, 'Payload possui success=true');
  assert(validPayload.data.processNumber === '0004567-89.2026.8.08.0024', 'Número do processo retornado');
  assert(validPayload.data.clientName === 'Mariana Souza Almeida', 'Nome público do cliente retornado');
  assert(validPayload.data.instance === '1ª Instância', 'Instância do processo retornada');
  assert(validPayload.data.subject === 'Indenização por Danos Morais e Materiais', 'Assunto do processo retornado');
  assert(validPayload.data.officeInfo?.officeName === 'Andrade & Chaves Advocacia', 'officeInfo carregada de office_settings');

  const updatedLink = repo.links.find((l) => l.id === 'link-valid');
  assert(updatedLink?.accessCount === 3, 'accessCount incrementado atomicamente de 2 para 3');
  assert(updatedLink?.lastAccessedAt === new Date(fixedNow).toISOString(), 'lastAccessedAt atualizado');
  assert(repo.accessLogs.length === 1 && repo.accessLogs[0].linkId === 'link-valid', 'portal_access_logs registrado');

  // -------------------------------------------------------------------------
  // 2. Movimentações públicas vs internas + LGPD / PII / Financeiro
  // -------------------------------------------------------------------------
  console.log('\n2. Sanitização LGPD, exclusão de internos/financeiro/PII e ordenação');
  assert(validPayload.data.movements.length === 2, 'Apenas 2 movimentações visibleToClient=true retornadas');
  assert(validPayload.data.movements[0].id === 'mov-pub-2', 'Movimentações ordenadas da mais recente para mais antiga');
  assert(validPayload.data.movements[1].id === 'mov-pub-1', 'Movimentação anterior na segunda posição');

  const serializedJson = JSON.stringify(validPayload);
  const forbiddenSubstrings = [
    '123.456.789-00', // CPF
    'MG-12.345.678', // RG
    'mariana.pessoal@example.net', // e-mail pessoal cliente
    '(27) 99999-1111', // telefone pessoal cliente
    'Rua Privada Residencial', // endereço residencial cliente
    'Observação interna confidencial', // observação cliente
    'Estratégia interna', // observação processo
    '95400', // valor da causa
    '18.000', // honorários internos
    'NOTA INTERNA CONFIDENCIAL', // movimento interno
    'carlos.pessoal@advocacia.internal', // e-mail pessoal usuário
    '(27) 98888-0000', // telefone pessoal usuário
    '+5527999991111', // whatsappSentTo interno
    '99.888.777/0001-66', // CNPJ do escritório não solicitado
    'Empresa Terceira' // outro cliente
  ];
  for (const secret of forbiddenSubstrings) {
    assert(!serializedJson.includes(secret), `Dado sensível ausente do payload público: ${secret}`);
  }

  // -------------------------------------------------------------------------
  // 3. Anti-enumeração: resposta genérica idêntica para inexistente, expirado, revogado, inativo, processo inexistente e divergência
  // -------------------------------------------------------------------------
  console.log('\n3. Anti-enumeração (respostas uniformes 404)');
  const unavailableTokens = [
    { label: 'Token inexistente', token: 'non_existent_token_999999' },
    { label: 'Token expirado', token: 'expired_portal_token_xyz789' },
    { label: 'Token revogado', token: 'revoked_portal_token_111222' },
    { label: 'Link inativo (isActive=false)', token: 'inactive_portal_token_333444' },
    { label: 'Processo inexistente', token: 'missing_proc_token_555666' },
    { label: 'Divergência clientId', token: 'mismatch_client_token_777888' }
  ];

  const baselineErrors: string[] = [];
  for (let i = 0; i < unavailableTokens.length; i++) {
    const item = unavailableTokens[i];
    const r = await handler({
      httpMethod: 'GET',
      path: `/api/portal/${item.token}`,
      headers: { 'x-nf-client-connection-ip': `198.51.100.${10 + i}` }
    });
    assert(r.statusCode === 404, `${item.label} retorna HTTP 404`);
    const parsed = JSON.parse(r.body);
    assert(parsed.error === 'PORTAL_ACCESS_UNAVAILABLE', `${item.label} retorna código PORTAL_ACCESS_UNAVAILABLE`);
    assert(parsed.message === GENERIC_PORTAL_UNAVAILABLE_MESSAGE, `${item.label} retorna mensagem genérica padrão`);
    baselineErrors.push(r.body);
  }
  assert(new Set(baselineErrors).size === 1, 'Todas as causas de indisponibilidade produzem corpo JSON idêntico (zero enumeração)');

  // -------------------------------------------------------------------------
  // 4. Tokens malformados -> 400 INVALID_REQUEST e Métodos não-GET -> 405
  // -------------------------------------------------------------------------
  console.log('\n4. Validação estrita de token malformado (400) e métodos HTTP (405)');
  const badTokens = ['', 'abc', '../etc/passwd', 'token<script>alert(1)</script>', 'a'.repeat(130)];
  for (const bad of badTokens) {
    const r = await handler({
      httpMethod: 'GET',
      path: `/api/portal/${bad}`,
      headers: { 'x-nf-client-connection-ip': '198.51.100.80' }
    });
    assert(r.statusCode === 400, `Token malformado (${bad.slice(0, 20)}) retorna HTTP 400`);
    assert(JSON.parse(r.body).error === 'INVALID_REQUEST', 'Código INVALID_REQUEST retornado');
  }

  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const r = await handler({
      httpMethod: method,
      path: '/api/portal/valid_portal_token_abc123'
    });
    assert(r.statusCode === 405, `Método ${method} retorna HTTP 405`);
    assert(r.headers['Allow'] === 'GET', `Método ${method} inclui Allow: GET`);
  }

  // -------------------------------------------------------------------------
  // 5. Falha de conexão ao Firestore e falha não-fatal de accessCount
  // -------------------------------------------------------------------------
  console.log('\n5. Falha de conexão Firestore (503) e isolamento de falha em métricas (200)');
  const repoDbDown = seedFixtureRepo();
  repoDbDown.failOnFindLink = true;
  const downHandler = createPortalNetlifyHandler({
    getRepository: () => repoDbDown,
    getEnv: () => validTestEnv,
    getNowMs: () => fixedNow
  });
  const downRes = await downHandler({
    httpMethod: 'GET',
    path: '/api/portal/valid_portal_token_abc123',
    headers: { 'x-nf-client-connection-ip': '198.51.100.90' }
  });
  assert(downRes.statusCode === 503, 'Falha no Firestore retorna HTTP 503');
  assert(!downRes.body.includes('gen-lang-client-0231897226'), 'Erro 503 não vaza Project ID ou stack trace');

  const repoMetricsDown = seedFixtureRepo();
  repoMetricsDown.failOnMetricsUpdate = true;
  repoMetricsDown.failOnAccessLog = true;
  const metricsDownHandler = createPortalNetlifyHandler({
    getRepository: () => repoMetricsDown,
    getEnv: () => validTestEnv,
    getNowMs: () => fixedNow
  });
  const okDespiteMetricsFail = await metricsDownHandler({
    httpMethod: 'GET',
    path: '/api/portal/valid_portal_token_abc123',
    headers: { 'x-nf-client-connection-ip': '198.51.100.91' }
  });
  assert(okDespiteMetricsFail.statusCode === 200, 'Falha em accessCount/log não impede retorno 200 da consulta válida');

  // -------------------------------------------------------------------------
  // 6. Rate limiting persistente entre invocações serverless separadas
  // -------------------------------------------------------------------------
  console.log('\n6. Rate limiting persistente entre invocações serverless (429)');
  const sharedPersistentRepo = seedFixtureRepo();
  for (let attempt = 1; attempt <= PORTAL_RATE_LIMIT_MAX; attempt++) {
    // Instancia um novo handler a cada chamada para comprovar ausência de estado em memória
    const isolatedInvocation = createPortalNetlifyHandler({
      getRepository: () => sharedPersistentRepo,
      getEnv: () => validTestEnv,
      getNowMs: () => fixedNow + attempt
    });
    const res = await isolatedInvocation({
      httpMethod: 'GET',
      path: '/api/portal/valid_portal_token_abc123',
      headers: { 'x-nf-client-connection-ip': '203.0.113.200' }
    });
    assert(res.statusCode === 200, `Requisição ${attempt}/${PORTAL_RATE_LIMIT_MAX} permitida`);
  }

  const blockedInvocation = createPortalNetlifyHandler({
    getRepository: () => sharedPersistentRepo,
    getEnv: () => validTestEnv,
    getNowMs: () => fixedNow + 50
  });
  const blockedRes = await blockedInvocation({
    httpMethod: 'GET',
    path: '/api/portal/valid_portal_token_abc123',
    headers: { 'x-nf-client-connection-ip': '203.0.113.200' }
  });
  assert(blockedRes.statusCode === 429, `Requisição ${PORTAL_RATE_LIMIT_MAX + 1} bloqueada com HTTP 429`);
  assert(Boolean(blockedRes.headers['Retry-After']), 'Resposta 429 inclui header Retry-After');

  const otherIpRes = await blockedInvocation({
    httpMethod: 'GET',
    path: '/api/portal/valid_portal_token_abc123',
    headers: { 'x-nf-client-connection-ip': '203.0.113.201' }
  });
  assert(otherIpRes.statusCode === 200, 'Outro IP continua atendido normalmente com HTTP 200');

  // -------------------------------------------------------------------------
  // 7. Fail-closed sem credenciais server-side ou FIRESTORE_DATABASE_ID
  // -------------------------------------------------------------------------
  console.log('\n7. Fail-closed sem variáveis server-side configuradas (503)');
  const unconfiguredHandler = createPortalNetlifyHandler({
    getEnv: () => ({} as NodeJS.ProcessEnv)
  });
  const unconfiguredRes = await unconfiguredHandler({
    httpMethod: 'GET',
    path: '/api/portal/valid_portal_token_abc123'
  });
  assert(unconfiguredRes.statusCode === 503, 'Sem credenciais Admin SDK retorna HTTP 503 fail-closed');
  assert(JSON.parse(unconfiguredRes.body).error === 'SERVICE_UNAVAILABLE', 'Código SERVICE_UNAVAILABLE sem vazar segredos');

  // -------------------------------------------------------------------------
  // 8. Compatibilidade React com PortalCliente.tsx + eliminação de textos fictícios
  // -------------------------------------------------------------------------
  console.log('\n8. Compatibilidade React (PortalCliente.tsx) e eliminação de placeholders hardcoded');
  const htmlWithSettings = renderToStaticMarkup(
    React.createElement(PortalCliente, { portalData: validPayload.data })
  );
  assert(htmlWithSettings.includes('Mariana Souza Almeida'), 'Renderiza nome do cliente vindo do backend');
  assert(htmlWithSettings.includes('0004567-89.2026.8.08.0024'), 'Renderiza número do processo');
  assert(htmlWithSettings.includes('1ª Instância'), 'Renderiza instância vinda do DTO');
  assert(htmlWithSettings.includes('Vitória/ES'), 'Renderiza comarca vinda do DTO');
  assert(htmlWithSettings.includes('Indenização por Danos Morais e Materiais'), 'Renderiza assunto vindo do DTO');
  assert(htmlWithSettings.includes('Andrade &amp; Chaves Advocacia'), 'Renderiza nome do escritório vindo de office_settings');
  assert(htmlWithSettings.includes('Av. Nossa Senhora dos Navegantes, 455'), 'Renderiza endereço dinâmico de office_settings');
  assert(htmlWithSettings.includes('https://wa.me/5527997775500'), 'Renderiza WhatsApp dinâmico de office_settings');
  assert(htmlWithSettings.includes('atendimento@andradechaves.adv.br'), 'Renderiza e-mail institucional dinâmico');
  assert(htmlWithSettings.includes('https://andradechaves.adv.br/privacidade'), 'Renderiza URL da política de privacidade LGPD');
  assert(htmlWithSettings.includes(`© ${new Date().getFullYear()} Andrade &amp; Chaves Advocacia`), 'Renderiza ano corrente dinâmico e nome do escritório no rodapé');
  assert(!htmlWithSettings.includes('Invalid Date'), 'Renderiza datas ISO-8601 e YYYY-MM-DD sem "Invalid Date" (ACH-01)');
  assert(htmlWithSettings.includes('01/02/2026'), 'Renderiza distributionDate YYYY-MM-DD formatada em pt-BR');
  assert(htmlWithSettings.includes('10/06/2026') && htmlWithSettings.includes('01/05/2026'), 'Renderiza datas ISO-8601 das movimentações em pt-BR');

  const legacyHardcodedStrings = [
    'Rua da Bahia',
    '5531988887777',
    'contato@lexflow.adv.br',
    '(31) 3224-1020',
    'OAB/MG 145.890'
  ];
  for (const legacyStr of legacyHardcodedStrings) {
    assert(!htmlWithSettings.includes(legacyStr), `String fictícia legada removida do PortalCliente: ${legacyStr}`);
  }

  // Sem officeInfo: deve renderizar fallback neutro sem strings fictícias
  const dtoWithoutOffice: PublicPortalData = {
    ...validPayload.data,
    officeInfo: undefined,
    responsibleLawyer: {
      name: 'Dr. Carlos Eduardo Andrade',
      email: '',
      phone: '',
      oab: 'OAB/ES 22.110'
    }
  };
  const htmlNeutral = renderToStaticMarkup(
    React.createElement(PortalCliente, { portalData: dtoWithoutOffice })
  );
  assert(htmlNeutral.includes('Endereço institucional não informado'), 'Fallback neutro para endereço ausente');
  assert(!htmlNeutral.includes('https://wa.me/'), 'Botão WhatsApp omitido quando não há WhatsApp configurado');

  // -------------------------------------------------------------------------
  // 9. Verificações estáticas de código-fonte e remoção do legado /api/portal/sync
  // -------------------------------------------------------------------------
  console.log('\n9. Auditoria estática de segurança e remoção do legado /api/portal/sync');
  const appTsx = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
  const serverTs = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf-8');
  const portalClienteTsx = fs.readFileSync(path.resolve(process.cwd(), 'src/components/PortalCliente.tsx'), 'utf-8');
  const envExample = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf-8');

  assert(!appTsx.includes('/api/portal/sync'), 'src/App.tsx não realiza mais polling/sync para /api/portal/sync');
  assert(!serverTs.includes('/api/portal/sync'), 'server.ts não expõe mais POST /api/portal/sync');
  assert(!serverTs.includes('portal-store.json'), 'server.ts não lê nem grava mais data/portal-store.json');
  assert(!portalClienteTsx.includes('Rua da Bahia') && !portalClienteTsx.includes('5531988887777'), 'PortalCliente.tsx livre de dados fictícios');
  assert(!envExample.includes('VITE_FIREBASE_SERVICE_ACCOUNT'), '.env.example não usa prefixo VITE_ para credenciais Admin');
  assert(envExample.includes('FIREBASE_SERVICE_ACCOUNT_JSON='), '.env.example documenta FIREBASE_SERVICE_ACCOUNT_JSON server-side');
  assert(envExample.includes('FIRESTORE_DATABASE_ID='), '.env.example documenta FIRESTORE_DATABASE_ID server-side');

  console.log('\n===================================================================');
  console.log('SUÍTE SERVERLESS PORTAL (ETAPA 4.1.50) CONCLUÍDA COM SUCESSO! ✨');
  console.log('===================================================================');
}

runServerlessPortalSuite().catch((err) => {
  console.error('Erro na suíte serverless do portal:', err);
  process.exit(1);
});
