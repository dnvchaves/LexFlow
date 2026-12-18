/**
 * LEXFLOW — SERVIÇO DE CARGA CONTROLADA DE DADOS DE DEMONSTRAÇÃO (ETAPA 4.1.43)
 * 
 * Implementa a injeção estritamente controlada de dados fictícios no Cloud Firestore
 * do Ambiente de Demonstração (Homologação), em consonância com as diretrizes das
 * Etapas 4.1.41.1 e 4.1.42.
 * 
 * REGRAS DE SEGURANÇA E DEFESA EM PROFUNDIDADE:
 * 1. Execução permitida exclusivamente em VITE_APP_ENV === 'demo'.
 * 2. Validação estrita do Project ID autorizado: 'gen-lang-client-0231897226'.
 * 3. Validação estrita do Firestore Database ID autorizado: 'ai-studio-lexflowgestojurd-a4daeeff-8614-48e1-84b7-66a50df4c206'.
 * 4. Validação criptográfica de token Firebase Auth: claim 'owner === true' e 'email_verified === true'.
 * 5. Validação de perfil administrativo no LexFlow: role === 'Administrador'.
 * 6. Preservação integral do documento do administrador autenticado (/users/{uid}) — usr-1 nunca substitui o admin real.
 * 7. Preservação integral de office_settings/default quando já existente — sem merge destrutivo.
 * 8. Geração de tokens exclusivos e criptograficamente seguros para o Portal do Cliente.
 * 9. Bloqueio absoluto de escrita em pje_credentials, portal_access_logs e portal_token_revocations.
 * 10. Exclusão de INITIAL_AUDIT_LOGS e gravação de um único registro real de auditoria append-only.
 * 11. Gravação em lotes (writeBatch) respeitando o limite de operações do Firestore.
 * 12. Trava de concorrência impedindo disparos simultâneos.
 */

import { 
  Firestore, 
  doc, 
  getDoc, 
  writeBatch, 
  setDoc 
} from 'firebase/firestore';
import { db as defaultDb, auth as defaultAuth, resolvedFirebaseConfig } from './firebaseAuth';
import { getRawEnvVar, isDemoEnvironment, isProductionEnvironment } from './appEnv';
import { 
  User, 
  Client, 
  CaseFolder, 
  Process, 
  ProcessMovement, 
  ClientPortalLink, 
  Task, 
  CalendarEvent, 
  FinancialTransaction, 
  Notification, 
  OfficeSettings 
} from '../types';
import { 
  INITIAL_SETTINGS, 
  INITIAL_USERS, 
  INITIAL_CLIENTS, 
  INITIAL_CASES, 
  INITIAL_PROCESSES, 
  INITIAL_MOVEMENTS, 
  INITIAL_PORTAL_LINKS, 
  INITIAL_TASKS, 
  INITIAL_EVENTS, 
  INITIAL_TRANSACTIONS, 
  INITIAL_NOTIFICATIONS 
} from './db';

// Identificadores canônicos autorizados para o Ambiente de Demonstração
export const AUTHORIZED_DEMO_ENV = 'demo';
export const AUTHORIZED_PROJECT_ID = 'gen-lang-client-0231897226';
export const AUTHORIZED_DATABASE_ID = 'ai-studio-lexflowgestojurd-a4daeeff-8614-48e1-84b7-66a50df4c206';

// ============================================================================
// CONTROLE DE CONCORRÊNCIA EM MEMÓRIA (MUTEX LOCAL)
// 
// NOTA ARQUITETURAL SOBRE O MUTEX 'isSeedExecuting':
// A trava isSeedExecuting protege estritamente contra execuções simultâneas
// ou disparos acidentais repetidos dentro do MESMO contexto JavaScript (mesma aba/instância).
// LIMITAÇÃO DECLARADA: Este mutex não constitui bloqueio distribuído entre múltiplas
// abas de navegador ou dispositivos concorrentes distintos. Em conformidade com o
// escopo desta etapa, não são utilizados mecanismos de lock distribuído remoto nem
// novas escritas em coleções do Firestore para este fim.
// ============================================================================
let isSeedExecuting = false;

export interface SeedValidationContext {
  envVal?: string;
  isDemoEnv?: boolean;
  isProdEnv?: boolean;
  projectId?: string;
  databaseId?: string;
  firebaseUser?: {
    uid: string;
    email?: string | null;
    emailVerified?: boolean;
    getIdTokenResult?: (forceRefresh?: boolean) => Promise<{ claims?: Record<string, any> }>;
  } | null;
  currentUser?: User | null;
  confirmationText?: string;
}

export interface SeedValidationResult {
  isValid: boolean;
  errors: string[];
  details: {
    envValid: boolean;
    projectValid: boolean;
    databaseValid: boolean;
    authValid: boolean;
    ownerClaimValid: boolean;
    emailVerifiedValid: boolean;
    adminRoleValid: boolean;
    confirmationValid: boolean;
  };
}

export interface SeedExecutionResult {
  success: boolean;
  insertedCount: number;
  updatedCount: number;
  collectionsProcessed: string[];
  auditStatus: 'registrado' | 'pendente' | 'ignorado';
  auditError?: string;
  failures: string[];
  timestamp: string;
}

export interface SeedFirestoreOperations {
  getDoc: (col: string, id: string) => Promise<{ exists: boolean; data?: any }>;
  setDoc: (col: string, id: string, data: any, options?: { merge?: boolean }) => Promise<void>;
  commitBatch: (items: Array<{ col: string; id: string; data: any; options?: { merge?: boolean } }>) => Promise<void>;
}

export interface SeedExecutionOptions {
  confirmationText: string;
  currentUser: User;
  customFirestore?: Firestore;
  customAuth?: typeof defaultAuth;
  customContext?: SeedValidationContext;
  customOperations?: SeedFirestoreOperations;
  onProgress?: (step: string) => void;
}

/**
 * Gera um token exclusivo e criptograficamente seguro para o Portal do Cliente de demonstração.
 * Garante que os tokens não sejam previsíveis, não reutilizem credenciais reais e fiquem
 * estritamente isolados no escopo de demonstração.
 */
export function generateSecureDemoToken(prefix: string = 'demo_portal'): string {
  const cryptoProvider =
    typeof globalThis !== 'undefined' ? (globalThis as { crypto?: Crypto }).crypto : undefined;
  if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== 'function') {
    throw new Error(
      'Gerador criptográfico seguro indisponível neste ambiente para geração de token de demonstração.'
    );
  }
  const bytes = new Uint8Array(20);
  cryptoProvider.getRandomValues(bytes);
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

/**
 * Validação rigorosa em profundidade (Defense-in-Depth) antes de qualquer I/O com o Firestore.
 * Bloqueia imediatamente a execução se qualquer um dos 9 critérios de segurança falhar.
 */
export async function validateSeedPreconditions(
  context?: SeedValidationContext
): Promise<SeedValidationResult> {
  const errors: string[] = [];

  // 1. Resolução do Ambiente
  const envVal = context?.envVal !== undefined ? context.envVal : (getRawEnvVar('VITE_APP_ENV') || '');
  const isDemo = context?.isDemoEnv !== undefined ? context.isDemoEnv : isDemoEnvironment();
  const isProd = context?.isProdEnv !== undefined ? context.isProdEnv : isProductionEnvironment();

  const envValid = envVal === AUTHORIZED_DEMO_ENV && isDemo === true && isProd === false;
  if (!envValid) {
    errors.push(
      `Ambiente não autorizado para carga de demonstração: VITE_APP_ENV='${envVal}', ` +
      `isDemoEnvironment=${isDemo}, isProductionEnvironment=${isProd}. A carga é permitida exclusivamente em '${AUTHORIZED_DEMO_ENV}'.`
    );
  }

  // 2. Resolução do Project ID
  const projectId = context?.projectId !== undefined 
    ? context.projectId 
    : (resolvedFirebaseConfig?.projectId || '');
  const projectValid = projectId === AUTHORIZED_PROJECT_ID;
  if (!projectValid) {
    errors.push(
      `Project ID divergente do projeto de demonstração autorizado: esperado '${AUTHORIZED_PROJECT_ID}', obtido '${projectId}'. Operação abortada por segurança.`
    );
  }

  // 3. Resolução do Firestore Database ID
  const databaseId = context?.databaseId !== undefined 
    ? context.databaseId 
    : (resolvedFirebaseConfig?.firestoreDatabaseId || '');
  const databaseValid = databaseId === AUTHORIZED_DATABASE_ID;
  if (!databaseValid) {
    errors.push(
      `Database ID divergente do banco de demonstração autorizado: esperado '${AUTHORIZED_DATABASE_ID}', obtido '${databaseId}'. Operação abortada por segurança.`
    );
  }

  // 4. Usuário Autenticado no Firebase Auth
  const fbUser = context?.firebaseUser !== undefined ? context.firebaseUser : defaultAuth.currentUser;
  const authValid = Boolean(fbUser && fbUser.uid);
  if (!authValid) {
    errors.push('Nenhum usuário autenticado no Firebase Authentication. Faça login com a conta de proprietário para prosseguir.');
  }

  // 5 e 6. Avaliação de Custom Claims criptográficas e E-mail Verificado
  let ownerClaimValid = false;
  let emailVerifiedValid = false;

  if (fbUser) {
    emailVerifiedValid = Boolean(fbUser.emailVerified === true);
    if (!emailVerifiedValid) {
      errors.push('A conta autenticada não possui e-mail verificado (email_verified: false).');
    }

    try {
      if (typeof fbUser.getIdTokenResult === 'function') {
        const tokenResult = await fbUser.getIdTokenResult(true);
        ownerClaimValid = tokenResult?.claims?.owner === true;
      }
    } catch (tokenErr: any) {
      errors.push(`Falha ao obter token criptográfico do usuário: ${tokenErr?.message || String(tokenErr)}`);
    }

    if (!ownerClaimValid) {
      errors.push('A conta autenticada não possui a credencial criptográfica de proprietário (claim owner: true).');
    }
  }

  // 7. Perfil Administrativo no LexFlow
  const currentUser = context?.currentUser;
  const adminRoleValid = currentUser?.role === 'Administrador';
  if (!adminRoleValid) {
    errors.push(`Perfil de usuário '${currentUser?.role || 'Indefinido'}' não autorizado. Apenas administradores do LexFlow podem carregar dados de demonstração.`);
  }

  // 8. Confirmação Explícita por Digitação Manual
  const confirmationValid = context?.confirmationText === 'DEMO';
  if (!confirmationValid && context?.confirmationText !== undefined) {
    errors.push("Confirmação inválida. É obrigatório digitar exatamente 'DEMO' para autorizar a carga.");
  }

  const isValid = errors.length === 0;

  return {
    isValid,
    errors,
    details: {
      envValid,
      projectValid,
      databaseValid,
      authValid,
      ownerClaimValid,
      emailVerifiedValid,
      adminRoleValid,
      confirmationValid: Boolean(confirmationValid)
    }
  };
}

/**
 * Executa a carga controlada de dados fictícios no Cloud Firestore com idempotência e gravação em lotes.
 */
export async function executeDemoSeed(options: SeedExecutionOptions): Promise<SeedExecutionResult> {
  const { 
    confirmationText, 
    currentUser, 
    customFirestore, 
    customAuth, 
    customContext, 
    customOperations,
    onProgress 
  } = options;

  // 1. Verificação da trava de concorrência (adquirida de forma síncrona imediata)
  if (isSeedExecuting) {
    throw new Error('Uma operação de carga de dados de demonstração já está em andamento. Aguarde a conclusão da execução atual.');
  }
  isSeedExecuting = true;

  try {
    // 2. Validação obrigatória de segurança (Defense-in-Depth)
    onProgress?.('Validando credenciais e ambiente...');
    const validation = await validateSeedPreconditions({
      ...(customContext || {}),
      currentUser,
      confirmationText,
      firebaseUser: customContext?.firebaseUser !== undefined ? customContext.firebaseUser : (customAuth || defaultAuth).currentUser
    });

    if (!validation.isValid) {
      const errorMsg = `[LexFlow Seed Abortado] Violação nas travas de segurança:\n• ${validation.errors.join('\n• ')}`;
      console.error(errorMsg);
      throw new Error(errorMsg);
    }

    const dbInstance = customFirestore || defaultDb;
  const ops: SeedFirestoreOperations = customOperations || {
    getDoc: async (col: string, id: string) => {
      const snap = await getDoc(doc(dbInstance, col, id));
      return { exists: snap.exists(), data: snap.data() };
    },
    setDoc: async (col: string, id: string, data: any, opt?: { merge?: boolean }) => {
      await setDoc(doc(dbInstance, col, id), data, opt || {});
    },
    commitBatch: async (items: Array<{ col: string; id: string; data: any; options?: { merge?: boolean } }>) => {
      const BATCH_CHUNK_SIZE = 400;
      for (let i = 0; i < items.length; i += BATCH_CHUNK_SIZE) {
        const chunk = items.slice(i, i + BATCH_CHUNK_SIZE);
        const batch = writeBatch(dbInstance);
        for (const it of chunk) {
          batch.set(doc(dbInstance, it.col, it.id), it.data, it.options || {});
        }
        await batch.commit();
      }
    }
  };

  let insertedCount = 0;
  let updatedCount = 0;
  const collectionsProcessed: string[] = [];
  const failures: string[] = [];
  let auditStatus: 'registrado' | 'pendente' | 'ignorado' = 'ignorado';
  let auditError: string | undefined = undefined;

  // -------------------------------------------------------------------------
  // 1. office_settings/default (Preservação estrita dos dados institucionais)
    // -------------------------------------------------------------------------
    onProgress?.('Verificando configurações institucionais...');
    let settingsExist = false;
    try {
      const snap = await ops.getDoc('office_settings', 'default');
      settingsExist = snap.exists;
    } catch (err: any) {
      console.warn('[LexFlow Seed] Não foi possível verificar office_settings/default, será preservado:', err);
      settingsExist = true; // Por precaução, trata como existente para não alterar
    }

    if (!settingsExist) {
      // Se não existia nenhum documento de configurações, inicializa com INITIAL_SETTINGS
      await ops.setDoc('office_settings', 'default', { ...INITIAL_SETTINGS, id: 'default', updatedAt: new Date().toISOString() });
      insertedCount += 1;
      collectionsProcessed.push('office_settings');
    } else {
      // Documento já existe: preservação 100% integral! Não executa merge que altere dados institucionais.
      collectionsProcessed.push('office_settings (preservado)');
    }

    // -------------------------------------------------------------------------
    // 2. users (Colaboradores secundários - usr-2, usr-3, usr-4)
    // PRESERVAÇÃO INTEGRAL: usr-1 NÃO substitui o admin autenticado
    // O documento /users/{currentUser.id} NÃO é tocado sob nenhuma hipótese
    // -------------------------------------------------------------------------
    onProgress?.('Preparando colaboradores da equipe...');
    const secondaryUsers = INITIAL_USERS.filter(u => {
      // Exclui qualquer registro com ID do usuário atual logado
      if (u.id === currentUser.id) return false;
      // Exclui o perfil fictício usr-1 para não mascarar o administrador real
      if (u.id === 'usr-1') return false;
      return true;
    });

    // -------------------------------------------------------------------------
    // 3. portal_links (Tratamento especial: geração de tokens criptográficos)
    // -------------------------------------------------------------------------
    onProgress?.('Gerando tokens seguros para o Portal do Cliente...');
    const securedPortalLinks: ClientPortalLink[] = INITIAL_PORTAL_LINKS.map(link => ({
      ...link,
      isActive: true,
      // Gera token seguro e imprevisível exclusivo para a demonstração com prefixo padronizado
      // Formato: demo_portal_{clientId}_{hex} (ex: demo_portal_cli-1_4f89a...)
      // Preserva crypto.getRandomValues com 20 bytes de entropia e conformidade total com o regex do backend
      token: generateSecureDemoToken(`demo_portal_${link.clientId}`),
      updatedAt: new Date().toISOString()
    }));

    // =========================================================================
    // 4. Montagem das entidades a serem inseridas com verificação de idempotência
    //
    // DOCUMENTAÇÃO TÉCNICA DA POLÍTICA DE RESTAURAÇÃO E PRESERVAÇÃO DE DADOS:
    // 1. RESTAURAÇÃO DE DADOS FICTÍCIOS: Os documentos com identificadores fixos
    //    pertencentes ao dataset de demonstração (ex: cli-1..3, case-1..4, prc-1..4, etc.)
    //    são restaurados aos valores definidos nas constantes canônicas INITIAL_* a cada
    //    nova execução do seed. Portanto, alterações manuais realizadas previamente
    //    nestes documentos fictícios específicos poderão ser sobrescritas pelo seed.
    // 2. PRESERVAÇÃO DE DADOS CRIADOS PELO USUÁRIO: Documentos criados posteriormente
    //    pelo usuário durante testes práticos, dotados de IDs próprios e distintos dos
    //    identificadores fixos de demonstração, NÃO são sobrescritos nem alterados.
    // 3. NÃO-EXCLUSÃO DE DOCUMENTOS: O serviço de seed opera estritamente por adição
    //    e merge de documentos específicos. O seed NÃO executa nenhuma operação de
    //    exclusão (deleteDoc/deleteManyDocs) no Cloud Firestore.
    // =========================================================================
    interface SeedItem {
      collection: string;
      id: string;
      data: any;
    }

    const allSeedItems: SeedItem[] = [
      ...secondaryUsers.map(u => ({ collection: 'users', id: u.id, data: u })),
      ...INITIAL_CLIENTS.map(c => ({ collection: 'clients', id: c.id, data: c })),
      ...INITIAL_CASES.map(c => ({ collection: 'cases', id: c.id, data: c })),
      ...INITIAL_PROCESSES.map(p => ({ collection: 'processes', id: p.id, data: p })),
      ...INITIAL_MOVEMENTS.map(m => ({ collection: 'movements', id: m.id, data: m })),
      ...securedPortalLinks.map(l => ({ collection: 'portal_links', id: l.id, data: l })),
      ...INITIAL_TASKS.map(t => ({ collection: 'tasks', id: t.id, data: t })),
      ...INITIAL_EVENTS.map(e => ({ collection: 'calendar_events', id: e.id, data: e })),
      ...INITIAL_TRANSACTIONS.map(t => ({ collection: 'financial_transactions', id: t.id, data: t })),
      ...INITIAL_NOTIFICATIONS.map(n => ({ collection: 'notifications', id: n.id, data: n }))
    ];

    // Checagem prévia de existência de cada documento para contabilização exata
    onProgress?.('Contabilizando documentos operacionais...');
    const existenceChecks = await Promise.allSettled(
      allSeedItems.map(item => ops.getDoc(item.collection, item.id))
    );

    const docExistsMap = new Map<string, boolean>();
    existenceChecks.forEach((res, idx) => {
      const item = allSeedItems[idx];
      const key = `${item.collection}/${item.id}`;
      if (res.status === 'fulfilled') {
        docExistsMap.set(key, res.value.exists);
      } else {
        docExistsMap.set(key, false);
      }
    });

    // -------------------------------------------------------------------------
    // 5. Gravação em Lotes (writeBatch) respeitando limite do Firestore (máx 450)
    // -------------------------------------------------------------------------
    onProgress?.('Gravando lotes no Cloud Firestore...');
    const batchPayloads = allSeedItems.map(item => {
      const key = `${item.collection}/${item.id}`;
      if (docExistsMap.get(key)) {
        updatedCount += 1;
      } else {
        insertedCount += 1;
      }
      if (!collectionsProcessed.includes(item.collection)) {
        collectionsProcessed.push(item.collection);
      }
      return {
        col: item.collection,
        id: item.id,
        data: {
          ...item.data,
          id: item.id,
          updatedAt: new Date().toISOString()
        },
        options: { merge: true }
      };
    });

    await ops.commitBatch(batchPayloads);

    // -------------------------------------------------------------------------
    // 6. Trilha de Auditoria (Registro real único na coleção audit_logs)
    // O evento é inserido exclusivamente por criação com ID determinístico único
    // -------------------------------------------------------------------------
    onProgress?.('Registrando evento oficial na trilha de auditoria...');
    const auditDocId = `log-seed-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const auditPayload = {
      id: auditDocId,
      userId: currentUser.id,
      userName: currentUser.name,
      userRole: currentUser.role,
      action: 'Carga de Dados de Demonstração',
      category: 'SISTEMA',
      entity: 'Sistema',
      entityId: 'seed-demo',
      details: `Carga de demonstração executada com sucesso. Inseridos: ${insertedCount}, Atualizados: ${updatedCount}.`,
      timestamp: new Date().toISOString()
    };

    try {
      // audit_logs é append-only: inserção sem merge para satisfazer 'allow create: if isOwner()'
      await ops.setDoc('audit_logs', auditDocId, auditPayload);
      auditStatus = 'registrado';
      collectionsProcessed.push('audit_logs');
    } catch (auditErr: any) {
      console.warn('[LexFlow Seed] Carga principal concluída, porém gravação do log de auditoria falhou:', auditErr);
      auditStatus = 'pendente';
      auditError = auditErr?.message || String(auditErr);
      failures.push(`Registro de auditoria: ${auditError}`);
    }

    onProgress?.('Carga de dados de demonstração concluída com sucesso.');

    return {
      success: true,
      insertedCount,
      updatedCount,
      collectionsProcessed,
      auditStatus,
      auditError,
      failures,
      timestamp: new Date().toISOString()
    };
  } finally {
    isSeedExecuting = false;
  }
}

/**
 * Retorna se há uma execução de seed em andamento.
 */
export function isSeedInProgress(): boolean {
  return isSeedExecuting;
}
