import {
  extractNetlifyClientIp,
  extractPortalTokenFromPath,
  PortalConfigurationError,
  PortalRepository,
  resolvePortalRateLimitSalt,
  resolvePublicPortalRequest
} from './portalCore';
import { createFirestorePortalRepository } from './portalFirestore';

export { extractNetlifyClientIp };

export interface NetlifyFunctionEvent {
  httpMethod: string;
  path: string;
  rawUrl?: string;
  headers?: Record<string, string | undefined>;
  queryStringParameters?: Record<string, string | undefined> | null;
}

export interface NetlifyFunctionContext {
  ip?: string;
}

export interface NetlifyFunctionResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

function getHeaderCaseInsensitive(
  headers: Record<string, string | undefined> | undefined,
  targetName: string
): string | undefined {
  if (!headers) return undefined;
  const targetLower = targetName.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === targetLower && typeof value === 'string') {
      return value;
    }
  }
  return undefined;
}

export function createPortalNetlifyHandler(options?: {
  getRepository?: () => PortalRepository;
  getEnv?: () => NodeJS.ProcessEnv;
  getNowMs?: () => number;
}) {
  return async (
    event: NetlifyFunctionEvent,
    context?: NetlifyFunctionContext
  ): Promise<NetlifyFunctionResponse> => {
    const baseHeaders: Record<string, string> = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      'Pragma': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer'
    };

    const method = (event?.httpMethod || 'GET').toUpperCase();
    if (method !== 'GET') {
      return {
        statusCode: 405,
        headers: {
          ...baseHeaders,
          Allow: 'GET'
        },
        body: JSON.stringify({
          success: false,
          error: 'METHOD_NOT_ALLOWED',
          message: 'Método HTTP não permitido para consulta pública do portal.'
        })
      };
    }

    const env = options?.getEnv ? options.getEnv() : process.env;
    let repo: PortalRepository;
    let rateLimitSalt: string;

    try {
      rateLimitSalt = resolvePortalRateLimitSalt(env);
      repo = options?.getRepository
        ? options.getRepository()
        : createFirestorePortalRepository(env);
    } catch (err: any) {
      if (err instanceof PortalConfigurationError) {
        console.error(`[LexFlow Portal Netlify Function] ${err.code}: ${err.message}`);
      } else {
        console.error('[LexFlow Portal Netlify Function] Erro ao inicializar repositório Firestore:', err?.message || err);
      }

      return {
        statusCode: 503,
        headers: baseHeaders,
        body: JSON.stringify({
          success: false,
          error: 'SERVICE_UNAVAILABLE',
          message: 'Serviço temporariamente indisponível. Tente novamente em instantes.'
        })
      };
    }

    const rawToken = extractPortalTokenFromPath(
      event.path || event.rawUrl,
      event.queryStringParameters?.token || null
    );
    const clientIp = extractNetlifyClientIp(event.headers, context?.ip);
    const userAgent = getHeaderCaseInsensitive(event.headers, 'user-agent');
    const nowMs = options?.getNowMs ? options.getNowMs() : Date.now();

    const result = await resolvePublicPortalRequest({
      rawToken,
      clientIp,
      userAgent,
      rateLimitSalt,
      nowMs,
      repo
    });

    return {
      statusCode: result.statusCode,
      headers: result.headers,
      body: JSON.stringify(result.body)
    };
  };
}

export const handler = createPortalNetlifyHandler();
