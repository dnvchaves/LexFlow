import crypto from 'crypto';
import net from 'net';
import type {
  Client,
  ClientPortalLink,
  OfficeSettings,
  Process,
  ProcessMovement,
  PublicPortalData,
  PublicPortalOfficeInfo,
  User
} from '../../src/types';

export const PORTAL_RATE_LIMIT_MAX = 30;
export const PORTAL_RATE_LIMIT_WINDOW_MS = 60 * 1000;
export const PORTAL_RATE_LIMIT_SALT_MIN_LENGTH = 16;
export const PORTAL_TOKEN_MIN_LENGTH = 8;
export const PORTAL_TOKEN_MAX_LENGTH = 128;
export const PORTAL_TOKEN_REGEX = /^[a-zA-Z0-9_.-]{8,128}$/;

export const GENERIC_PORTAL_UNAVAILABLE_MESSAGE =
  'Link de acompanhamento inválido, expirado ou indisponível.';

export class PortalConfigurationError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'PortalConfigurationError';
    this.code = code;
  }
}

export function resolvePortalRateLimitSalt(env: NodeJS.ProcessEnv = process.env): string {
  const salt = typeof env?.PORTAL_RATE_LIMIT_SALT === 'string' ? env.PORTAL_RATE_LIMIT_SALT.trim() : '';
  if (!salt) {
    throw new PortalConfigurationError(
      'MISSING_PORTAL_RATE_LIMIT_SALT',
      'Variável server-side PORTAL_RATE_LIMIT_SALT não configurada.'
    );
  }
  if (salt.length < PORTAL_RATE_LIMIT_SALT_MIN_LENGTH) {
    throw new PortalConfigurationError(
      'WEAK_PORTAL_RATE_LIMIT_SALT',
      `Variável server-side PORTAL_RATE_LIMIT_SALT deve possuir ao menos ${PORTAL_RATE_LIMIT_SALT_MIN_LENGTH} caracteres.`
    );
  }
  return salt;
}

export interface PortalRateLimitResult {
  allowed: boolean;
  retryAfter?: number;
}

export interface PortalAccessLogEntry {
  linkId: string;
  processId: string;
  ipHash: string;
  accessedAt: string;
  outcome: 'granted';
  userAgentSummary?: string;
}

export interface PortalRepository {
  checkAndConsumeRateLimit(
    ipHash: string,
    nowMs: number,
    maxRequests: number,
    windowMs: number
  ): Promise<PortalRateLimitResult>;
  findPortalLinksByToken(token: string): Promise<ClientPortalLink[]>;
  getProcessById(processId: string): Promise<Process | null>;
  getClientById(clientId: string): Promise<Client | null>;
  getMovementsByProcessId(processId: string): Promise<ProcessMovement[]>;
  getUserById(userId: string): Promise<User | null>;
  getOfficeSettings(): Promise<OfficeSettings | null>;
  incrementLinkAccessMetrics(linkId: string, accessedAtIso: string): Promise<void>;
  recordPortalAccessLog?(entry: PortalAccessLogEntry): Promise<void>;
}

export interface PortalApiSuccessResponse {
  success: true;
  data: PublicPortalData;
}

export interface PortalApiErrorResponse {
  success: false;
  error:
    | 'METHOD_NOT_ALLOWED'
    | 'INVALID_REQUEST'
    | 'PORTAL_ACCESS_UNAVAILABLE'
    | 'TOO_MANY_REQUESTS'
    | 'SERVICE_UNAVAILABLE';
  message: string;
}

export type PortalApiResponse = PortalApiSuccessResponse | PortalApiErrorResponse;

export interface PortalHttpResult {
  statusCode: number;
  headers: Record<string, string>;
  body: PortalApiResponse;
}

const DEFAULT_SECURITY_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  'Pragma': 'no-cache',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer'
};

export function safeTokenCompare(provided: string, expected: string): boolean {
  try {
    const hashA = crypto.createHash('sha256').update(Buffer.from(provided, 'utf-8')).digest();
    const hashB = crypto.createHash('sha256').update(Buffer.from(expected, 'utf-8')).digest();
    return crypto.timingSafeEqual(hashA, hashB);
  } catch {
    return false;
  }
}

const RFC5952_ZONE_OR_SPACE_REGEX = /[\s%]/;

function isValidPortNumber(rawPort: string): boolean {
  if (!/^\d{1,5}$/.test(rawPort)) return false;
  const parsed = Number(rawPort);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535;
}

function parseIpv4QuadToHextets(ipv4: string): [number, number] | null {
  if (net.isIP(ipv4) !== 4) return null;
  const octets = ipv4.split('.').map((part) => Number(part));
  if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return [((octets[0] << 8) | octets[1]) >>> 0, ((octets[2] << 8) | octets[3]) >>> 0];
}

function parseIpv6ToHextets(rawIpv6: string): number[] | null {
  if (net.isIP(rawIpv6) !== 6) return null;
  const doubleColonCount = rawIpv6.split('::').length - 1;
  if (doubleColonCount > 1) return null;

  const [leftRaw, rightRaw] = rawIpv6.split('::');
  const parseSide = (side: string | undefined, allowTrailingIpv4: boolean): number[] | null => {
    if (!side) return [];
    const tokens = side.split(':');
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (!token) return null;
      if (token.includes('.')) {
        if (!allowTrailingIpv4 || i !== tokens.length - 1) return null;
        const v4Hextets = parseIpv4QuadToHextets(token);
        if (!v4Hextets) return null;
        out.push(v4Hextets[0], v4Hextets[1]);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(token)) return null;
        out.push(parseInt(token, 16));
      }
    }
    return out;
  };

  if (doubleColonCount === 1) {
    const left = parseSide(leftRaw, false);
    const right = parseSide(rightRaw, true);
    if (!left || !right) return null;
    const missingZeros = 8 - (left.length + right.length);
    if (missingZeros < 1) return null;
    return [...left, ...new Array<number>(missingZeros).fill(0), ...right];
  }

  const all = parseSide(rawIpv6, true);
  if (!all || all.length !== 8) return null;
  return all;
}

function formatIpv6Rfc5952(hextets: number[]): string {
  // Mapeamento IPv4-mapped IPv6 (::ffff:0:0/96) converte tanto formato pontuado quanto hexadecimal para IPv4 canônico
  const isIpv4Mapped =
    hextets[0] === 0 &&
    hextets[1] === 0 &&
    hextets[2] === 0 &&
    hextets[3] === 0 &&
    hextets[4] === 0 &&
    hextets[5] === 0xffff;
  if (isIpv4Mapped) {
    const o1 = (hextets[6] >>> 8) & 0xff;
    const o2 = hextets[6] & 0xff;
    const o3 = (hextets[7] >>> 8) & 0xff;
    const o4 = hextets[7] & 0xff;
    return `${o1}.${o2}.${o3}.${o4}`;
  }

  // RFC 5952 §4.2: comprime a maior sequência contígua de >= 2 hextets zero (desempate à esquerda)
  let bestStart = -1;
  let bestLen = 0;
  let currentStart = -1;
  let currentLen = 0;

  for (let i = 0; i < hextets.length; i++) {
    if (hextets[i] === 0) {
      if (currentStart === -1) {
        currentStart = i;
        currentLen = 1;
      } else {
        currentLen += 1;
      }
      if (currentLen > bestLen) {
        bestStart = currentStart;
        bestLen = currentLen;
      }
    } else {
      currentStart = -1;
      currentLen = 0;
    }
  }

  const hexTokens = hextets.map((h) => h.toString(16));
  if (bestLen < 2 || bestStart === -1) {
    return hexTokens.join(':');
  }

  const leftPart = hexTokens.slice(0, bestStart).join(':');
  const rightPart = hexTokens.slice(bestStart + bestLen).join(':');
  return `${leftPart}::${rightPart}`;
}

export function hashClientIp(rawIp: string, salt: string = ''): string {
  const trimmed = typeof rawIp === 'string' ? rawIp.trim() : '';
  const normalized =
    !trimmed || trimmed === 'unknown' ? 'unknown' : normalizeClientIp(trimmed) || 'unknown';
  return crypto
    .createHash('sha256')
    .update(`${salt}:${normalized}`, 'utf-8')
    .digest('hex')
    .slice(0, 32);
}

export function hashUnidentifiedRateLimitBucket(token: string, salt: string = ''): string {
  return crypto
    .createHash('sha256')
    .update(`${salt}:unidentified-token:${token}`, 'utf-8')
    .digest('hex')
    .slice(0, 32);
}

export function isValidPortalTokenFormat(token: string): boolean {
  if (!token || typeof token !== 'string') return false;
  if (token.length < PORTAL_TOKEN_MIN_LENGTH || token.length > PORTAL_TOKEN_MAX_LENGTH) {
    return false;
  }
  if (token.includes('..')) return false;
  return PORTAL_TOKEN_REGEX.test(token);
}

export function normalizeClientIp(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let candidate = raw.trim();
  if (!candidate || RFC5952_ZONE_OR_SPACE_REGEX.test(candidate)) return null;

  // Desempacota IPv6 entre colchetes com porta opcional: [2001:db8::1]:443
  if (candidate.startsWith('[')) {
    const closeBracket = candidate.indexOf(']');
    if (closeBracket <= 1) return null;
    const remainder = candidate.slice(closeBracket + 1);
    if (remainder.length > 0) {
      if (!remainder.startsWith(':')) return null;
      const portStr = remainder.slice(1);
      if (!isValidPortNumber(portStr)) return null;
    }
    const inner = candidate.slice(1, closeBracket).trim();
    if (net.isIP(inner) !== 6) return null;
    const hextets = parseIpv6ToHextets(inner);
    return hextets ? formatIpv6Rfc5952(hextets) : null;
  }

  if (candidate.includes(']')) return null;

  // Remove :porta em IPv4 caso exista exatamente um ':'
  const firstColon = candidate.indexOf(':');
  const lastColon = candidate.lastIndexOf(':');
  if (firstColon !== -1 && firstColon === lastColon) {
    const possibleHost = candidate.slice(0, firstColon).trim();
    const possiblePort = candidate.slice(firstColon + 1).trim();
    if (net.isIP(possibleHost) === 4 && isValidPortNumber(possiblePort)) {
      candidate = possibleHost;
    } else {
      return null;
    }
  }

  const ipVersion = net.isIP(candidate);
  if (ipVersion === 4) {
    return candidate
      .split('.')
      .map((octet) => String(Number(octet)))
      .join('.');
  }
  if (ipVersion === 6) {
    const hextets = parseIpv6ToHextets(candidate);
    return hextets ? formatIpv6Rfc5952(hextets) : null;
  }

  return null;
}

function getHeaderCaseInsensitive(
  headers: Record<string, string | string[] | undefined> | undefined,
  targetName: string
): string | undefined {
  if (!headers) return undefined;
  const targetLower = targetName.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === targetLower) {
      if (typeof value === 'string') return value;
      if (Array.isArray(value) && typeof value[0] === 'string') return value.join(', ');
    }
  }
  return undefined;
}

/**
 * Extrai o IP de origem em ambiente Netlify:
 * Prioriza exclusivamente metadados da borda Netlify (x-nf-client-connection-ip / context.ip),
 * ignorando cabeçalhos spoofáveis como X-Forwarded-For ou Client-Ip.
 */
export function extractNetlifyClientIp(
  headers?: Record<string, string | string[] | undefined>,
  contextIp?: string | null
): string {
  const nfIp = normalizeClientIp(getHeaderCaseInsensitive(headers, 'x-nf-client-connection-ip'));
  if (nfIp) return nfIp;

  const ctxIp = normalizeClientIp(contextIp);
  if (ctxIp) return ctxIp;

  return 'unknown';
}

export interface ResolvedExpressTrustProxyConfig {
  trustProxy: boolean;
  trustedProxySet: Set<string>;
}

/**
 * Valida explicitamente a política de trust proxy do Express (fail-closed).
 * Quando PORTAL_TRUST_PROXY=true/1, exige ao menos um IP válido em PORTAL_TRUSTED_PROXY_IPS
 * e rejeita qualquer entrada inválida (ex: '*', CIDR malformado, hostname).
 */
export function resolveExpressTrustProxyConfig(options?: {
  trustProxy?: boolean;
  trustedProxyIps?: string[];
  env?: NodeJS.ProcessEnv;
}): ResolvedExpressTrustProxyConfig {
  const env = options?.env ?? process.env;
  let trustProxy: boolean;

  if (options?.trustProxy !== undefined) {
    trustProxy = options.trustProxy;
  } else {
    const rawTrust = env?.PORTAL_TRUST_PROXY;
    if (rawTrust === undefined || rawTrust.trim() === '') {
      trustProxy = false;
    } else {
      const normalized = rawTrust.trim().toLowerCase();
      if (normalized === 'true' || normalized === '1') {
        trustProxy = true;
      } else if (normalized === 'false' || normalized === '0') {
        trustProxy = false;
      } else {
        throw new PortalConfigurationError(
          'INVALID_TRUST_PROXY_CONFIG',
          'Variável PORTAL_TRUST_PROXY possui valor inválido (use "true" ou "false").'
        );
      }
    }
  }

  if (!trustProxy) {
    return { trustProxy: false, trustedProxySet: new Set<string>() };
  }

  const rawTrustedList =
    options?.trustedProxyIps !== undefined
      ? options.trustedProxyIps
      : typeof env?.PORTAL_TRUSTED_PROXY_IPS === 'string'
        ? env.PORTAL_TRUSTED_PROXY_IPS.split(',').map((s) => s.trim()).filter(Boolean)
        : [];

  if (!Array.isArray(rawTrustedList) || rawTrustedList.length === 0) {
    throw new PortalConfigurationError(
      'MISSING_TRUSTED_PROXY_IPS',
      'PORTAL_TRUST_PROXY ativo exige configuração explícita de PORTAL_TRUSTED_PROXY_IPS com ao menos um IP válido.'
    );
  }

  const trustedProxySet = new Set<string>();
  for (const entry of rawTrustedList) {
    const normalizedIp = normalizeClientIp(typeof entry === 'string' ? entry : '');
    if (!normalizedIp) {
      throw new PortalConfigurationError(
        'INVALID_TRUSTED_PROXY_IPS',
        'PORTAL_TRUSTED_PROXY_IPS contém endereço IP inválido; configuração recusada (fail-closed).'
      );
    }
    trustedProxySet.add(normalizedIp);
  }

  return { trustProxy: true, trustedProxySet };
}

/**
 * Extrai o IP de origem em ambiente Express com política fail-closed contra spoofing:
 * - Por padrão (trustProxy=false), ignora X-Forwarded-For e usa exclusivamente socket.remoteAddress.
 * - Quando trustProxy=true, exige allowlist explícita válida (PORTAL_TRUSTED_PROXY_IPS) e só confia
 *   em X-Forwarded-For se o peer TCP imediato pertencer a essa allowlist, analisando da direita para a esquerda
 *   e interrompendo ao encontrar qualquer hop inválido/malformado.
 */
export function extractExpressClientIp(
  req: {
    headers?: Record<string, string | string[] | undefined>;
    socket?: { remoteAddress?: string | null };
    ip?: string | null;
  },
  options?: {
    trustProxy?: boolean;
    trustedProxyIps?: string[];
    env?: NodeJS.ProcessEnv;
  }
): string {
  const { trustProxy, trustedProxySet } = resolveExpressTrustProxyConfig(options);
  const directIp = normalizeClientIp(req?.socket?.remoteAddress);

  if (!trustProxy) {
    return directIp || 'unknown';
  }

  // O peer TCP imediato precisa obrigatoriamente pertencer à allowlist validada
  if (!directIp || !trustedProxySet.has(directIp)) {
    return directIp || 'unknown';
  }

  const xffHeader = getHeaderCaseInsensitive(req?.headers, 'x-forwarded-for');
  if (xffHeader) {
    const parts = xffHeader.split(',').map((p) => p.trim()).filter(Boolean);
    for (let i = parts.length - 1; i >= 0; i--) {
      const normalized = normalizeClientIp(parts[i]);
      if (!normalized) {
        // Interrompe imediatamente se encontrar hop malformado para não avançar a hops controlados pelo atacante
        break;
      }
      if (!trustedProxySet.has(normalized)) {
        return normalized;
      }
    }
  }

  return directIp;
}

export function safeDecodeUriComponent(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

export function extractPortalTokenFromPath(
  pathValue?: string | null,
  queryToken?: string | null
): string | null {
  if (typeof queryToken === 'string' && queryToken.trim()) {
    return safeDecodeUriComponent(queryToken.trim());
  }

  if (!pathValue || typeof pathValue !== 'string') {
    return null;
  }

  const cleanPath = pathValue.split('?')[0].split('#')[0];
  const prefixes = ['/.netlify/functions/portal/', '/api/portal/'];
  for (const prefix of prefixes) {
    const idx = cleanPath.indexOf(prefix);
    if (idx !== -1) {
      const remainder = cleanPath.slice(idx + prefix.length).replace(/^\/+|\/+$/g, '');
      if (!remainder) return null;
      return safeDecodeUriComponent(remainder);
    }
  }

  return null;
}

function formatOfficeAddress(settings?: Partial<OfficeSettings> | null): string | undefined {
  const addr = settings?.address;
  if (!addr || typeof addr !== 'object') return undefined;

  const streetLine = [addr.street?.trim(), addr.number?.trim()].filter(Boolean).join(', ');
  const complementLine = addr.complement?.trim();
  const districtLine = addr.district?.trim();
  const cityState = [addr.city?.trim(), addr.state?.trim()].filter(Boolean).join(' - ');
  const cep = addr.cep?.trim() ? `CEP ${addr.cep.trim()}` : '';

  const parts = [streetLine, complementLine, districtLine, cityState, cep].filter(Boolean);
  return parts.length > 0 ? parts.join(' • ') : undefined;
}

export function buildServerOfficeInfo(
  settings?: Partial<OfficeSettings> | null
): PublicPortalOfficeInfo | undefined {
  if (!settings || typeof settings !== 'object') return undefined;

  const officeName = settings.tradeName?.trim() || settings.officeName?.trim() || '';
  const formattedAddress = formatOfficeAddress(settings);
  const phone = settings.phone?.trim() || undefined;
  const whatsapp = settings.whatsapp?.trim() || undefined;
  const email = settings.email?.trim() || undefined;
  const oabRegistration = settings.oabRegistration?.trim() || undefined;
  const welcomeMessage = settings.portalWelcomeMessage?.trim() || undefined;
  const privacyPolicyUrl = settings.lgpdPrivacyPolicyUrl?.trim() || undefined;

  if (
    !officeName &&
    !formattedAddress &&
    !phone &&
    !whatsapp &&
    !email &&
    !oabRegistration &&
    !welcomeMessage &&
    !privacyPolicyUrl
  ) {
    return undefined;
  }

  return {
    officeName: officeName || 'Escritório de Advocacia',
    ...(oabRegistration ? { oabRegistration } : {}),
    ...(email ? { email } : {}),
    ...(phone ? { phone } : {}),
    ...(whatsapp ? { whatsapp } : {}),
    ...(formattedAddress ? { formattedAddress } : {}),
    ...(welcomeMessage ? { welcomeMessage } : {}),
    ...(privacyPolicyUrl ? { privacyPolicyUrl } : {})
  };
}

export function buildStrictPublicPortalDto(params: {
  processRecord: Process;
  clientRecord: Client;
  movements: ProcessMovement[];
  lawyerRecord?: User | null;
  settings?: Partial<OfficeSettings> | null;
}): PublicPortalData {
  const { processRecord, clientRecord, movements, lawyerRecord, settings } = params;

  // Apenas andamentos explicitamente autorizados para o cliente (visibleToClient === true)
  // Nunca projeta observations, whatsappSentAt, whatsappSentTo, registeredByUserId ou metadados internos
  const visibleMovements = (movements || [])
    .filter((m) => m && m.processId === processRecord.id && m.visibleToClient === true)
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
    .map((m) => ({
      id: String(m.id),
      date: String(m.date),
      title: String(m.title),
      description: String(m.description || ''),
      type: String(m.type || 'Movimentação')
    }));

  const lastUpdate = visibleMovements[0]?.date || processRecord.distributionDate;
  const officeInfo = buildServerOfficeInfo(settings);
  const lawyerOab = lawyerRecord?.oabNumber?.trim() || officeInfo?.oabRegistration || undefined;

  return {
    processNumber: String(processRecord.number),
    area: String(processRecord.area || ''),
    court: String(processRecord.court || ''),
    office: String(processRecord.office || ''),
    comarca: String(processRecord.comarca || ''),
    ...(processRecord.instance ? { instance: String(processRecord.instance) } : {}),
    ...(processRecord.subject ? { subject: String(processRecord.subject) } : {}),
    status: processRecord.status,
    distributionDate: String(processRecord.distributionDate),
    clientName: String(clientRecord.name),
    lastUpdatedDate: String(lastUpdate),
    responsibleLawyer: {
      name:
        lawyerRecord?.name?.trim() ||
        processRecord.responsibleLawyerName?.trim() ||
        'Advogado Responsável',
      // Contatos estritamente institucionais (nunca expõe e-mail/telefone pessoal não autorizado)
      email: officeInfo?.email || '',
      phone: officeInfo?.phone || '',
      ...(lawyerOab ? { oab: lawyerOab } : {})
    },
    ...(officeInfo ? { officeInfo } : {}),
    movements: visibleMovements
  };
}

function unavailableResponse(): PortalHttpResult {
  return {
    statusCode: 404,
    headers: { ...DEFAULT_SECURITY_HEADERS },
    body: {
      success: false,
      error: 'PORTAL_ACCESS_UNAVAILABLE',
      message: GENERIC_PORTAL_UNAVAILABLE_MESSAGE
    }
  };
}

function serviceUnavailableResponse(): PortalHttpResult {
  return {
    statusCode: 503,
    headers: { ...DEFAULT_SECURITY_HEADERS },
    body: {
      success: false,
      error: 'SERVICE_UNAVAILABLE',
      message: 'Serviço temporariamente indisponível. Tente novamente em instantes.'
    }
  };
}

export async function resolvePublicPortalRequest(params: {
  rawToken?: string | null;
  clientIp?: string;
  userAgent?: string;
  rateLimitSalt?: string;
  nowMs?: number;
  repo: PortalRepository;
}): Promise<PortalHttpResult> {
  const { rawToken, clientIp = 'unknown', userAgent, rateLimitSalt = '', repo } = params;
  const nowMs = typeof params.nowMs === 'number' ? params.nowMs : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const normalizedSalt = typeof rateLimitSalt === 'string' ? rateLimitSalt.trim() : '';

  if (!normalizedSalt || normalizedSalt.length < PORTAL_RATE_LIMIT_SALT_MIN_LENGTH) {
    console.error('[LexFlow Portal] PORTAL_RATE_LIMIT_SALT ausente ou abaixo do tamanho mínimo exigido.');
    return serviceUnavailableResponse();
  }

  // 1. Validação estrita de formato e tamanho do token ANTES de consumir I/O de rate limit no Firestore
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!isValidPortalTokenFormat(token)) {
    return {
      statusCode: 400,
      headers: { ...DEFAULT_SECURITY_HEADERS },
      body: {
        success: false,
        error: 'INVALID_REQUEST',
        message: 'Parâmetro de acesso inválido.'
      }
    };
  }

  // Canonicaliza o IP antes do hash para impedir fragmentação de buckets via strings malformadas ou equivalentes RFC 5952
  const canonicalClientIp =
    clientIp === 'unknown' ? 'unknown' : normalizeClientIp(clientIp) || 'unknown';
  const isUnidentifiedIp = canonicalClientIp === 'unknown';
  const ipHash = hashClientIp(canonicalClientIp, normalizedSalt);
  const rateLimitKey = isUnidentifiedIp
    ? hashUnidentifiedRateLimitBucket(token, normalizedSalt)
    : ipHash;

  if (isUnidentifiedIp) {
    console.warn(
      '[LexFlow Portal] Requisição sem endereço IP identificável recebida; aplicando rate limit isolado por token.'
    );
  }

  // 2. Rate limiting persistente (compatível com serverless, sem estado em memória)
  try {
    const rateLimit = await repo.checkAndConsumeRateLimit(
      rateLimitKey,
      nowMs,
      PORTAL_RATE_LIMIT_MAX,
      PORTAL_RATE_LIMIT_WINDOW_MS
    );
    if (!rateLimit.allowed) {
      return {
        statusCode: 429,
        headers: {
          ...DEFAULT_SECURITY_HEADERS,
          'Retry-After': String(Math.max(1, rateLimit.retryAfter || 60))
        },
        body: {
          success: false,
          error: 'TOO_MANY_REQUESTS',
          message:
            'Muitas tentativas de consulta ao portal. Aguarde alguns instantes antes de tentar novamente.'
        }
      };
    }
  } catch (err: any) {
    console.error('[LexFlow Portal] Falha no controle de taxa (rate limit):', err?.message || err);
    return serviceUnavailableResponse();
  }

  // 3. Consulta do vínculo na coleção portal_links
  let matchedLinks: ClientPortalLink[] = [];
  try {
    const candidates = await repo.findPortalLinksByToken(token);
    matchedLinks = candidates.filter(
      (candidate) =>
        candidate &&
        typeof candidate.token === 'string' &&
        safeTokenCompare(candidate.token, token)
    );
  } catch (err: any) {
    console.error('[LexFlow Portal] Falha ao consultar portal_links no Firestore:', err?.message || err);
    return serviceUnavailableResponse();
  }

  // Rejeição genérica caso não exista ou haja ambiguidade (sem enumerar causa)
  if (matchedLinks.length !== 1) {
    return unavailableResponse();
  }

  const link = matchedLinks[0];

  // 4. Validação de estado ativo, não revogado e não expirado (resposta genérica uniforme)
  if (link.isActive !== true || Boolean(link.revokedAt)) {
    return unavailableResponse();
  }

  const expiresAtMs = Date.parse(link.expiresAt);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) {
    return unavailableResponse();
  }

  if (!link.processId || !link.clientId) {
    return unavailableResponse();
  }

  // 5. Carregamento e verificação de integridade referencial entre processo e cliente
  let processRecord: Process | null = null;
  let clientRecord: Client | null = null;
  let movements: ProcessMovement[] = [];

  try {
    [processRecord, clientRecord, movements] = await Promise.all([
      repo.getProcessById(link.processId),
      repo.getClientById(link.clientId),
      repo.getMovementsByProcessId(link.processId)
    ]);
  } catch (err: any) {
    console.error('[LexFlow Portal] Falha ao consultar processo/cliente/andamentos no Firestore:', err?.message || err);
    return serviceUnavailableResponse();
  }

  if (!processRecord || !clientRecord) {
    return unavailableResponse();
  }

  // Integridade referencial estrita: o processo deve pertencer ao mesmo clientId do link
  if (processRecord.clientId !== link.clientId || clientRecord.id !== link.clientId) {
    return unavailableResponse();
  }

  // Processos em segredo de justiça ou com revogação de links pendente nunca são expostos no portal público
  if (processRecord.confidential === true || processRecord.portalRevocationPending === true) {
    return unavailableResponse();
  }

  // Revogação monotônica irreversível e validação estrita de versão (fail-closed contra versões ausentes ou corrompidas)
  const rawProcessAuthVersion = processRecord.portalAuthorizationVersion;
  const processAuthVersion = rawProcessAuthVersion === undefined ? 0 : rawProcessAuthVersion;
  if (
    typeof processAuthVersion !== 'number' ||
    !Number.isFinite(processAuthVersion) ||
    !Number.isInteger(processAuthVersion) ||
    processAuthVersion < 0
  ) {
    return unavailableResponse();
  }

  const linkAuthVersion = link.authorizationVersion;
  if (
    typeof linkAuthVersion !== 'number' ||
    !Number.isFinite(linkAuthVersion) ||
    !Number.isInteger(linkAuthVersion) ||
    linkAuthVersion < 0
  ) {
    return unavailableResponse();
  }

  if (linkAuthVersion < processAuthVersion) {
    return unavailableResponse();
  }

  // 6. Carregamento de dados complementares (advogado responsável e configurações institucionais)
  let lawyerRecord: User | null = null;
  let settings: OfficeSettings | null = null;

  try {
    [lawyerRecord, settings] = await Promise.all([
      processRecord.responsibleLawyerId
        ? repo.getUserById(processRecord.responsibleLawyerId).catch(() => null)
        : Promise.resolve(null),
      repo.getOfficeSettings().catch(() => null)
    ]);
  } catch {
    // Falha não-fatal em metadados complementares: segue com fallback neutro
  }

  // 7. Construção do DTO público sanitizado (LGPD)
  const publicData = buildStrictPublicPortalDto({
    processRecord,
    clientRecord,
    movements,
    lawyerRecord,
    settings
  });

  // 8. Atualização atômica de métricas e registro de auditoria (isolados contra falhas)
  // Falhas na atualização de métricas nunca expõem dados nem invalidam uma consulta autorizada.
  try {
    await repo.incrementLinkAccessMetrics(link.id, nowIso);
  } catch (metricsErr: any) {
    console.warn(
      `[LexFlow Portal] Falha não-fatal ao atualizar accessCount/lastAccessedAt para o link ${link.id}:`,
      metricsErr?.message || metricsErr
    );
  }

  if (repo.recordPortalAccessLog) {
    try {
      await repo.recordPortalAccessLog({
        linkId: link.id,
        processId: processRecord.id,
        ipHash,
        accessedAt: nowIso,
        outcome: 'granted',
        ...(userAgent ? { userAgentSummary: userAgent.slice(0, 120) } : {})
      });
    } catch (auditErr: any) {
      console.warn(
        `[LexFlow Portal] Falha não-fatal ao registrar log de acesso do portal (${link.id}):`,
        auditErr?.message || auditErr
      );
    }
  }

  return {
    statusCode: 200,
    headers: { ...DEFAULT_SECURITY_HEADERS },
    body: {
      success: true,
      data: publicData
    }
  };
}
