import express, { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import {
  extractExpressClientIp,
  isValidPortalTokenFormat,
  resolvePortalRateLimitSalt,
  resolvePublicPortalRequest,
  safeDecodeUriComponent
} from './netlify/functions/portalCore';
import {
  createFirestorePortalRepository,
  PortalConfigurationError
} from './netlify/functions/portalFirestore';
import { initializeApp as initAdminApp, getApps as getAdminApps, App as FirebaseAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth, Auth as FirebaseAdminAuth } from 'firebase-admin/auth';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Inicialização do Firebase Admin SDK com ProjectId do LexFlow
const FIREBASE_PROJECT_ID = process.env.VITE_FIREBASE_PROJECT_ID || 'gen-lang-client-0231897226';
let adminApp: FirebaseAdminApp | null = null;
let adminAuth: FirebaseAdminAuth | null = null;

try {
  adminApp = getAdminApps().length > 0 
    ? getAdminApps()[0] 
    : initAdminApp({ projectId: FIREBASE_PROJECT_ID });
  adminAuth = getAdminAuth(adminApp);
} catch (err: any) {
  console.warn('[LexFlow Auth Warning] Não foi possível inicializar Firebase Admin SDK:', err.message);
}

const app = express();
app.disable('x-powered-by');
// Garante política fail-closed nativa do Express (nunca confiar em X-Forwarded-For sem allowlist explícita)
app.set('trust proxy', false);
// O container do AI Studio utiliza a porta 3000 para o applet dev server (NGINX atua como proxy reverso em 8080)
const PORT = 3000;

app.use(express.json());

// ============================================================================
// ENDPOINTS DO PORTAL DO CLIENTE (DEV SERVER DELEGANDO AO CORE CLOUD FIRESTORE)
// ============================================================================

const PORTAL_CONTROLLED_SECURITY_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  'Pragma': 'no-cache',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer'
};

function sendPortalControlledError(
  res: Response,
  statusCode: number,
  error: string,
  message: string,
  extraHeaders?: Record<string, string>
) {
  for (const [k, v] of Object.entries(PORTAL_CONTROLLED_SECURITY_HEADERS)) {
    res.setHeader(k, v);
  }
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v);
    }
  }
  return res.status(statusCode).json({
    success: false,
    error,
    message
  });
}

// Redirecionamento seguro para rotas amigáveis de navegador sem acionar decode_param do Express
app.use(['/acompanhar', '/portal'], (req: Request, res: Response) => {
  const method = req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return sendPortalControlledError(
      res,
      405,
      'METHOD_NOT_ALLOWED',
      'Método HTTP não permitido para consulta pública do portal.',
      { Allow: 'GET, HEAD' }
    );
  }

  const rawSubPath = (req.url || '/').split('?')[0].split('#')[0].replace(/^\/+|\/+$/g, '');
  if (!rawSubPath) {
    return res.redirect('/');
  }

  // Rejeita múltiplos segmentos (/portal/a/b) sem mascarar erro
  if (rawSubPath.includes('/')) {
    return sendPortalControlledError(res, 400, 'INVALID_REQUEST', 'Parâmetro de acesso inválido.');
  }

  const decoded = safeDecodeUriComponent(rawSubPath);
  const trimmedToken = decoded !== null ? decoded.trim() : null;
  if (!trimmedToken || !isValidPortalTokenFormat(trimmedToken)) {
    return sendPortalControlledError(res, 400, 'INVALID_REQUEST', 'Parâmetro de acesso inválido.');
  }

  return res.redirect(`/#/portal/${encodeURIComponent(trimmedToken)}`);
});

// Consulta pública sanitizada delegada ao mesmo núcleo Firestore da Netlify Function (sem :token para evitar URIError nativo)
app.use('/api/portal', async (req: Request, res: Response) => {
  const method = req.method.toUpperCase();
  if (method !== 'GET') {
    return sendPortalControlledError(
      res,
      405,
      'METHOD_NOT_ALLOWED',
      'Método HTTP não permitido para consulta pública do portal.',
      { Allow: 'GET' }
    );
  }

  const rawRemainder = (req.url || '/').split('?')[0].split('#')[0].replace(/^\/+|\/+$/g, '');
  let rawToken: string | null = null;
  if (rawRemainder) {
    // Se há segmento na URL (/api/portal/<segment>), decodifica de forma segura; % malformado resulta em null -> HTTP 400
    rawToken = safeDecodeUriComponent(rawRemainder);
  } else if (typeof req.query?.token === 'string' && req.query.token.trim()) {
    rawToken = safeDecodeUriComponent(req.query.token.trim());
  }

  const trimmedToken = rawToken !== null ? rawToken.trim() : '';
  if (!isValidPortalTokenFormat(trimmedToken)) {
    return sendPortalControlledError(res, 400, 'INVALID_REQUEST', 'Parâmetro de acesso inválido.');
  }

  try {
    const rateLimitSalt = resolvePortalRateLimitSalt(process.env);
    const repo = createFirestorePortalRepository(process.env);
    const clientIp = extractExpressClientIp(req, { env: process.env });

    const result = await resolvePublicPortalRequest({
      rawToken: trimmedToken,
      clientIp,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
      rateLimitSalt,
      repo
    });

    for (const [k, v] of Object.entries(result.headers)) {
      res.setHeader(k, v);
    }
    return res.status(result.statusCode).json(result.body);
  } catch (err: any) {
    if (err instanceof PortalConfigurationError) {
      console.warn(`[LexFlow Portal Dev] ${err.code}: ${err.message}`);
    } else {
      console.error('[LexFlow Portal Dev] Falha na consulta pública ao Firestore:', err?.message || err);
    }
    return sendPortalControlledError(
      res,
      503,
      'SERVICE_UNAVAILABLE',
      'Serviço temporariamente indisponível. Tente novamente em instantes.'
    );
  }
});

// Fallback JSON controlado para rotas /api/* não mapeadas (evita cair em HTML SPA)
app.use('/api', (_req: Request, res: Response) => {
  return sendPortalControlledError(
    res,
    404,
    'NOT_FOUND',
    'Endpoint de API não encontrado.'
  );
});

// Slot dedicado para montagem de middlewares de frontend (Vite dev / estáticos dist/) ANTES do error handler global
const frontendRouter = express.Router();
app.use(frontendRouter);

// Middleware global centralizado contra erros em rotas /api, /portal, Vite ou arquivos estáticos (sempre último na cadeia)
app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    return next(err);
  }
  if (err instanceof URIError) {
    return sendPortalControlledError(res, 400, 'INVALID_REQUEST', 'Parâmetro de acesso inválido.');
  }
  if (err instanceof SyntaxError && 'body' in err) {
    return sendPortalControlledError(res, 400, 'INVALID_REQUEST', 'Corpo da requisição JSON inválido.');
  }
  const rawStatus =
    typeof err?.statusCode === 'number'
      ? err.statusCode
      : typeof err?.status === 'number'
        ? err.status
        : 500;
  const statusCode =
    Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
  const errorCode = statusCode === 404 ? 'NOT_FOUND' : statusCode < 500 ? 'INVALID_REQUEST' : 'INTERNAL_ERROR';
  const safeMessage =
    statusCode === 404
      ? 'Recurso solicitado não encontrado.'
      : statusCode < 500
        ? 'Requisição inválida ou não processável.'
        : 'Não foi possível processar a requisição.';

  console.error('[LexFlow Express Error]:', err?.message || 'Erro interno não especificado');
  return sendPortalControlledError(res, statusCode, errorCode, safeMessage);
});

const isMain = Boolean(process.argv[1] && (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js')));

// ============================================================================
// INICIALIZAÇÃO DO SERVIDOR COM VITE EM DESENVOLVIMENTO
// ============================================================================
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    frontendRouter.use(vite.middlewares);
  } else {
    frontendRouter.use(express.static(path.resolve(__dirname, 'dist')));
    frontendRouter.get('*', (_req: Request, res: Response, next: NextFunction) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'), (sendErr) => {
        if (sendErr) next(sendErr);
      });
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[LexFlow] Servidor rodando na porta ${PORT} com portal do cliente e Vite montado.`);
  });
}

// Exporta app e utilitários para testes automatizados sem subir a porta
export { 
  app,
  frontendRouter,
  adminAuth,
  adminApp
};

if (isMain && process.env.NODE_ENV !== 'test') {
  startServer().catch((err) => {
    console.error('[LexFlow] Erro ao iniciar servidor:', err);
    process.exit(1);
  });
}

