import { initializeApp, getApps, cert, App, ServiceAccount } from 'firebase-admin/app';
import { getFirestore, Firestore, FieldValue } from 'firebase-admin/firestore';
import type {
  Client,
  ClientPortalLink,
  OfficeSettings,
  Process,
  ProcessMovement,
  User
} from '../../src/types';
import {
  PortalAccessLogEntry,
  PortalConfigurationError,
  PortalRateLimitResult,
  PortalRepository
} from './portalCore';

export { PortalConfigurationError };

const PORTAL_ADMIN_APP_NAME = 'lexflow-portal-admin';
// Retenção padrão de 180 dias para auditoria de acessos; requer ativação manual da política TTL no Cloud Firestore Console (campo expireAt).
export const PORTAL_ACCESS_LOG_RETENTION_DAYS = 180;
const PORTAL_ACCESS_LOG_RETENTION_MS = PORTAL_ACCESS_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000;

interface ParsedServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

function parseServiceAccountFromEnv(env: NodeJS.ProcessEnv = process.env): ParsedServiceAccount {
  const rawJson = env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();

  if (rawJson) {
    let jsonText = rawJson;
    if (!jsonText.startsWith('{')) {
      try {
        jsonText = Buffer.from(rawJson, 'base64').toString('utf-8').trim();
      } catch {
        throw new PortalConfigurationError(
          'INVALID_SERVICE_ACCOUNT_JSON',
          'FIREBASE_SERVICE_ACCOUNT_JSON inválido: formato não reconhecido como JSON ou Base64.'
        );
      }
    }

    let parsed: any;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      throw new PortalConfigurationError(
        'INVALID_SERVICE_ACCOUNT_JSON',
        'FIREBASE_SERVICE_ACCOUNT_JSON inválido: falha ao interpretar JSON da conta de serviço.'
      );
    }

    const envProjectId = env.FIREBASE_PROJECT_ID?.trim() || '';
    const saProjectId = String(parsed?.project_id || '').trim();
    const clientEmail = String(parsed?.client_email || '').trim();
    const privateKey = String(parsed?.private_key || '').replace(/\\n/g, '\n').trim();

    if (!saProjectId || !clientEmail || !privateKey) {
      throw new PortalConfigurationError(
        'INCOMPLETE_SERVICE_ACCOUNT',
        'FIREBASE_SERVICE_ACCOUNT_JSON incompleto: project_id, client_email e private_key são obrigatórios.'
      );
    }

    if (envProjectId && envProjectId !== saProjectId) {
      throw new PortalConfigurationError(
        'PROJECT_ID_MISMATCH',
        'Inconsistência entre FIREBASE_PROJECT_ID e o projeto da conta de serviço configurada.'
      );
    }

    const projectId = envProjectId || saProjectId;
    return { projectId, clientEmail, privateKey };
  }

  // Alternativa explícita via variáveis server-side separadas (nunca VITE_*)
  const projectId = env.FIREBASE_PROJECT_ID?.trim() || '';
  const clientEmail = env.FIREBASE_CLIENT_EMAIL?.trim() || '';
  const privateKey = (env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();

  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey };
  }

  throw new PortalConfigurationError(
    'MISSING_FIREBASE_CREDENTIALS',
    'Credenciais server-side do Firebase Admin não configuradas (defina FIREBASE_SERVICE_ACCOUNT_JSON no painel da Netlify).'
  );
}

export interface ResolvedPortalFirestoreConfig {
  databaseId: string;
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

const NAMED_FIRESTORE_DB_ID_REGEX = /^[a-zA-Z0-9_-]{3,128}$/;

export function resolvePortalFirestoreConfig(
  env: NodeJS.ProcessEnv = process.env
): ResolvedPortalFirestoreConfig {
  const rawDatabaseId = env.FIRESTORE_DATABASE_ID;
  if (typeof rawDatabaseId !== 'string' || !rawDatabaseId.trim()) {
    throw new PortalConfigurationError(
      'MISSING_FIRESTORE_DATABASE_ID',
      'Variável server-side FIRESTORE_DATABASE_ID não configurada.'
    );
  }

  if (rawDatabaseId !== rawDatabaseId.trim() || /\s/.test(rawDatabaseId)) {
    throw new PortalConfigurationError(
      'INVALID_FIRESTORE_DATABASE_ID',
      'Variável server-side FIRESTORE_DATABASE_ID contém espaços inválidos.'
    );
  }

  const databaseId = rawDatabaseId.trim();
  const normalizedLower = databaseId.toLowerCase();
  if (normalizedLower === '(default)' || normalizedLower === 'default') {
    throw new PortalConfigurationError(
      'INVALID_FIRESTORE_DATABASE_ID',
      'O banco (default) não é permitido para o Portal do Cliente; configure explicitamente o databaseId nomeado.'
    );
  }

  if (!NAMED_FIRESTORE_DB_ID_REGEX.test(databaseId)) {
    throw new PortalConfigurationError(
      'INVALID_FIRESTORE_DATABASE_ID',
      'Variável server-side FIRESTORE_DATABASE_ID possui formato inválido.'
    );
  }

  const creds = parseServiceAccountFromEnv(env);
  return {
    databaseId,
    ...creds
  };
}

export function getOrInitPortalFirestore(env: NodeJS.ProcessEnv = process.env): Firestore {
  const config = resolvePortalFirestoreConfig(env);
  const existingApp = getApps().find((app) => app.name === PORTAL_ADMIN_APP_NAME);

  let adminApp: App;
  if (existingApp) {
    const existingProjectId =
      typeof existingApp.options?.projectId === 'string'
        ? existingApp.options.projectId.trim()
        : '';
    if (!existingProjectId || existingProjectId !== config.projectId) {
      throw new PortalConfigurationError(
        'PROJECT_ID_MISMATCH',
        'Instância Firebase Admin já inicializada com projeto incompatível com a configuração atual.'
      );
    }
    adminApp = existingApp;
  } else {
    const serviceAccount: ServiceAccount = {
      projectId: config.projectId,
      clientEmail: config.clientEmail,
      privateKey: config.privateKey
    };
    adminApp = initializeApp(
      {
        credential: cert(serviceAccount),
        projectId: config.projectId
      },
      PORTAL_ADMIN_APP_NAME
    );
  }

  return getFirestore(adminApp, config.databaseId);
}

export class FirestorePortalRepository implements PortalRepository {
  private readonly db: Firestore;

  constructor(db: Firestore) {
    this.db = db;
  }

  async checkAndConsumeRateLimit(
    ipHash: string,
    nowMs: number,
    maxRequests: number,
    windowMs: number
  ): Promise<PortalRateLimitResult> {
    const docRef = this.db.collection('portal_rate_limits').doc(ipHash);

    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const data = snap.exists ? snap.data() : undefined;
      const resetAt = typeof data?.resetAt === 'number' ? data.resetAt : 0;
      const count = typeof data?.count === 'number' ? data.count : 0;

      if (!snap.exists || nowMs > resetAt) {
        const nextResetAt = nowMs + windowMs;
        // expireAt preparado para política TTL do Firestore (requer ativação manual da coleção portal_rate_limits no Console)
        tx.set(docRef, {
          count: 1,
          resetAt: nextResetAt,
          updatedAt: new Date(nowMs).toISOString(),
          expireAt: new Date(nextResetAt + windowMs * 5)
        });
        return { allowed: true };
      }

      if (count >= maxRequests) {
        const retryAfter = Math.max(1, Math.ceil((resetAt - nowMs) / 1000));
        return { allowed: false, retryAfter };
      }

      tx.update(docRef, {
        count: count + 1,
        updatedAt: new Date(nowMs).toISOString()
      });
      return { allowed: true };
    });
  }

  async findPortalLinksByToken(token: string): Promise<ClientPortalLink[]> {
    const snap = await this.db
      .collection('portal_links')
      .where('token', '==', token)
      .limit(2)
      .get();

    return snap.docs.map((docSnap) => ({
      ...(docSnap.data() as ClientPortalLink),
      id: docSnap.id
    }));
  }

  async getProcessById(processId: string): Promise<Process | null> {
    const snap = await this.db.collection('processes').doc(processId).get();
    if (!snap.exists) return null;
    return { ...(snap.data() as Process), id: snap.id };
  }

  async getClientById(clientId: string): Promise<Client | null> {
    const snap = await this.db.collection('clients').doc(clientId).get();
    if (!snap.exists) return null;
    return { ...(snap.data() as Client), id: snap.id };
  }

  async getMovementsByProcessId(processId: string): Promise<ProcessMovement[]> {
    // Consulta indexada por campo único processId; filtragem visibleToClient ocorre no servidor antes da construção do DTO
    const snap = await this.db
      .collection('movements')
      .where('processId', '==', processId)
      .get();

    return snap.docs.map((docSnap) => ({
      ...(docSnap.data() as ProcessMovement),
      id: docSnap.id
    }));
  }

  async getUserById(userId: string): Promise<User | null> {
    const snap = await this.db.collection('users').doc(userId).get();
    if (!snap.exists) return null;
    return { ...(snap.data() as User), id: snap.id };
  }

  async getOfficeSettings(): Promise<OfficeSettings | null> {
    const snap = await this.db.collection('office_settings').doc('default').get();
    if (!snap.exists) return null;
    return snap.data() as OfficeSettings;
  }

  async incrementLinkAccessMetrics(linkId: string, accessedAtIso: string): Promise<void> {
    await this.db
      .collection('portal_links')
      .doc(linkId)
      .update({
        accessCount: FieldValue.increment(1),
        lastAccessedAt: accessedAtIso
      });
  }

  async recordPortalAccessLog(entry: PortalAccessLogEntry): Promise<void> {
    const accessedAtMs = Date.parse(entry.accessedAt);
    const expireAt = new Date(
      (Number.isFinite(accessedAtMs) ? accessedAtMs : Date.now()) + PORTAL_ACCESS_LOG_RETENTION_MS
    );
    // expireAt preparado para política TTL do Firestore (requer ativação manual da coleção portal_access_logs no Console)
    await this.db.collection('portal_access_logs').add({
      linkId: entry.linkId,
      processId: entry.processId,
      ipHash: entry.ipHash,
      accessedAt: entry.accessedAt,
      expireAt,
      outcome: entry.outcome,
      ...(entry.userAgentSummary ? { userAgentSummary: entry.userAgentSummary } : {})
    });
  }
}

export function createFirestorePortalRepository(
  env: NodeJS.ProcessEnv = process.env
): PortalRepository {
  const firestore = getOrInitPortalFirestore(env);
  return new FirestorePortalRepository(firestore);
}
