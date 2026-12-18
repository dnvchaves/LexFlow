import { ClientPortalLink, PublicPortalData, PublicPortalOfficeInfo, Process, ProcessMovement, Client, User, OfficeSettings, AuditLog } from '../types';
import { PersistenceManager } from './persistence/PersistenceManager';
import { executeConfirmedMutation } from './persistence/mutationController';
import { BatchWriteOperation } from './persistence/types';

function getSecureCryptoProvider(): Crypto {
  const cryptoProvider =
    typeof globalThis !== 'undefined' ? (globalThis as { crypto?: Crypto }).crypto : undefined;
  if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== 'function') {
    throw new Error(
      'Gerador criptográfico seguro indisponível neste ambiente para emissão de link do portal.'
    );
  }
  return cryptoProvider;
}

// Gerador de token criptograficamente seguro e não previsível (fail-closed sem fallback fraco)
export function generateSecureToken(): string {
  const cryptoProvider = getSecureCryptoProvider();
  const array = new Uint8Array(16);
  cryptoProvider.getRandomValues(array);
  return Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
}

function generateSecurePortalLinkId(): string {
  const cryptoProvider = getSecureCryptoProvider();
  if (typeof cryptoProvider.randomUUID === 'function') {
    return `lnk_${cryptoProvider.randomUUID()}`;
  }
  const bytes = new Uint8Array(12);
  cryptoProvider.getRandomValues(bytes);
  return `lnk_${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

export function canGeneratePortalLinkForProcess(
  process?: Pick<Process, 'confidential' | 'portalRevocationPending'> | null
): boolean {
  return process?.confidential !== true && process?.portalRevocationPending !== true;
}

// Criação de link exclusivo com validade configurável (ex: 30 dias) e versão monotônica de autorização
export function createPortalLink(
  processId: string, 
  clientId: string, 
  expirationDays: number = 30,
  authorizationVersion: number = 0
): ClientPortalLink {
  const id = generateSecurePortalLinkId();
  const token = generateSecureToken();
  const expiresAt = new Date(Date.now() + expirationDays * 24 * 60 * 60 * 1000).toISOString();
  const normalizedVersion =
    typeof authorizationVersion === 'number' && Number.isFinite(authorizationVersion) && authorizationVersion > 0
      ? Math.floor(authorizationVersion)
      : 0;
  return {
    id,
    processId,
    clientId,
    token,
    authorizationVersion: normalizedVersion,
    isActive: true,
    createdAt: new Date().toISOString(),
    expiresAt,
    accessCount: 0
  };
}

// Revogação imediata de link
export function revokePortalLink(
  link: ClientPortalLink,
  userId: string,
  revokedByAuthorizationVersion?: number
): ClientPortalLink {
  return {
    ...link,
    isActive: false,
    revokedAt: new Date().toISOString(),
    revokedByUserId: userId,
    ...(typeof revokedByAuthorizationVersion === 'number'
      ? { revokedByAuthorizationVersion }
      : {})
  };
}

function safeDecodeRouteToken(rawToken: string): string | null {
  try {
    const decoded = decodeURIComponent(rawToken).trim();
    return decoded || null;
  } catch {
    return null;
  }
}

/**
 * Extrai com segurança o token do Portal do Cliente a partir de hash, pathname ou query string.
 * Nunca lança URIError em URLs malformadas e aplica fallback seguro (null) caso o encoding seja inválido.
 */
export function extractPortalTokenFromBrowserLocation(locationLike: {
  hash?: string;
  pathname?: string;
  search?: string;
}): string | null {
  const hash = typeof locationLike.hash === 'string' ? locationLike.hash : '';
  if (hash.startsWith('#/portal/')) {
    const raw = hash.slice('#/portal/'.length).trim().split('?')[0].split('#')[0].replace(/\/+$/, '');
    return raw ? safeDecodeRouteToken(raw) : null;
  }
  if (hash.startsWith('#/acompanhar/')) {
    const raw = hash.slice('#/acompanhar/'.length).trim().split('?')[0].split('#')[0].replace(/\/+$/, '');
    return raw ? safeDecodeRouteToken(raw) : null;
  }

  const pathname = typeof locationLike.pathname === 'string' ? locationLike.pathname : '';
  const pathMatch = pathname.match(/^\/(?:acompanhar|portal)\/([^/?#]+)/);
  if (pathMatch && pathMatch[1]) {
    return safeDecodeRouteToken(pathMatch[1]);
  }

  try {
    const search = typeof locationLike.search === 'string' ? locationLike.search : '';
    const searchParams = new URLSearchParams(search);
    const queryToken = searchParams.get('token') || searchParams.get('portal');
    if (queryToken && queryToken.trim()) {
      return safeDecodeRouteToken(queryToken.trim());
    }
  } catch {
    return null;
  }

  return null;
}

export interface ConfidentialProcessUpdateParams {
  manager: PersistenceManager;
  isHydrated: boolean;
  procWithMeta: Process;
  existingProcess?: Process;
  portalLinks: ClientPortalLink[];
  currentUser: Pick<User, 'id' | 'name' | 'role'>;
  onProcessPersisted: (proc: Process) => void;
  onLinksRevoked: (
    revokedLinkIds: Set<string>,
    revokedAt: string,
    revokedByUserId: string,
    revokedByAuthorizationVersion?: number
  ) => void;
  onAuditPersisted?: (log: AuditLog) => void;
  onToast?: (message: string, type?: 'success' | 'info' | 'error') => void;
}

const activeConfidentialProcessUpdates = new Set<string>();

export function isConfidentialProcessUpdateInFlight(processId: string): boolean {
  return activeConfidentialProcessUpdates.has(processId);
}

function isValidAuthorizationVersion(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0
  );
}

interface MergedPortalLinkForProcess {
  link: ClientPortalLink;
  isUnrevoked: boolean;
  effectiveAuthVersion: number | null;
}

function mergeLinksForProcess(
  processId: string,
  persistedLinks: ClientPortalLink[],
  propLinks: ClientPortalLink[]
): MergedPortalLinkForProcess[] {
  const byId = new Map<string, { persisted?: ClientPortalLink; prop?: ClientPortalLink }>();

  for (const l of persistedLinks) {
    if (l && l.processId === processId && l.id) {
      byId.set(l.id, { persisted: l });
    }
  }
  for (const l of propLinks) {
    if (l && l.processId === processId && l.id) {
      const prev = byId.get(l.id) || {};
      byId.set(l.id, { ...prev, prop: l });
    }
  }

  const merged: MergedPortalLinkForProcess[] = [];
  for (const { persisted, prop } of byId.values()) {
    const chosen = persisted ?? prop!;
    const persistedUnrevoked = persisted ? persisted.isActive === true || !persisted.revokedAt : false;
    const propUnrevoked = prop ? prop.isActive === true || !prop.revokedAt : false;
    const isUnrevoked = persistedUnrevoked || propUnrevoked;

    // Se houver divergência entre persisted e prop, utiliza a versão válida mais conservadora
    const pVer = persisted && isValidAuthorizationVersion(persisted.authorizationVersion)
      ? persisted.authorizationVersion
      : null;
    const rVer = prop && isValidAuthorizationVersion(prop.authorizationVersion)
      ? prop.authorizationVersion
      : null;

    let effectiveAuthVersion: number | null = null;
    if (persisted && pVer === null) {
      effectiveAuthVersion = null;
    } else if (prop && rVer === null) {
      effectiveAuthVersion = null;
    } else if (pVer !== null && rVer !== null) {
      effectiveAuthVersion = Math.min(pVer, rVer);
    } else {
      effectiveAuthVersion = pVer ?? rVer;
    }

    merged.push({
      link: chosen,
      isUnrevoked,
      effectiveAuthVersion
    });
  }

  return merged;
}

/**
 * Atualiza um processo com proteção fail-closed e revogação monotônica irreversível do Portal do Cliente:
 * - Impede execuções simultâneas concorrentes sobre o mesmo processo via trava síncrona por ID.
 * - Consulta estado autoritativo persistido de `processes` e `portal_links` antes de decidir qualquer alteração,
 *   bloqueando de forma fail-closed se a leitura falhar ou houver links ativos/pendentes fora do estado React.
 * - Ao ativar Segredo de Justiça (`confidential: true`), incrementa `portalAuthorizationVersion` de forma
 *   monotônica e revoga permanentemente todos os links vinculados não revogados.
 * - Para lotes > 450 ops, marca `portalRevocationPending: true` no primeiro lote e limpa apenas após confirmação integral.
 * - Impede remoção de `confidential` enquanto existir revogação pendente ou links desatualizados não revogados.
 * - Preserva `portalAuthorizationVersion` ao liberar o processo posteriormente, garantindo que links antigos jamais reativem.
 */
/**
 * Campos opcionais do processo que o usuário pode esvaziar no formulário. Como a atualização só grava as chaves
 * presentes, campos limpos precisam ser removidos explicitamente do banco (senão o valor antigo reaparece ao recarregar).
 */
const CLEARABLE_PROCESS_FIELDS = ['driveUrl', 'contraryPartyDocument', 'phase', 'externalUrl'] as const;
export function clearedOptionalProcessFields(proc: Process): string[] | undefined {
  const cleared = CLEARABLE_PROCESS_FIELDS.filter((f) => proc[f] === undefined);
  return cleared.length > 0 ? [...cleared] : undefined;
}

export async function updateProcessWithConfidentialRevocationAsync(
  params: ConfidentialProcessUpdateParams
) {
  const {
    manager,
    isHydrated,
    procWithMeta,
    existingProcess,
    portalLinks,
    currentUser,
    onProcessPersisted,
    onLinksRevoked,
    onAuditPersisted,
    onToast
  } = params;

  if (activeConfidentialProcessUpdates.has(procWithMeta.id)) {
    const busyMsg = 'Já existe uma atualização ou revogação em andamento para este processo. Aguarde a conclusão.';
    onToast?.(busyMsg, 'error');
    return { ok: false, errorMessage: busyMsg };
  }

  activeConfidentialProcessUpdates.add(procWithMeta.id);

  try {
    // 1. Consulta autoritativa da persistência (fail-closed caso falhe ou retorne estrutura inválida)
    let persistedProc: Process | null = null;
    let persistedLinks: ClientPortalLink[] = [];
    try {
      const [fetchedProc, fetchedLinks] = await Promise.all([
        manager.getDocAsync<Process>('processes', procWithMeta.id, null as any),
        manager.getCollectionAsync<ClientPortalLink>('portal_links')
      ]);
      if (!Array.isArray(fetchedLinks)) {
        throw new Error('Coleção portal_links indisponível na camada de persistência.');
      }
      persistedProc = fetchedProc ?? null;
      persistedLinks = fetchedLinks;
    } catch {
      const readErrMsg =
        'Não foi possível validar o estado autoritativo do processo e dos links do portal na persistência. Operação bloqueada por segurança.';
      onToast?.(readErrMsg, 'error');
      return { ok: false, errorMessage: readErrMsg };
    }

    // Validação estrita de integridade das versões monotônicas (sem aceitar NaN, float ou negativo)
    for (const candidateVer of [
      persistedProc?.portalAuthorizationVersion,
      existingProcess?.portalAuthorizationVersion,
      procWithMeta.portalAuthorizationVersion
    ]) {
      if (candidateVer !== undefined && !isValidAuthorizationVersion(candidateVer)) {
        const corruptedMsg =
          'Versão de autorização do portal inconsistente ou corrompida. Operação bloqueada por segurança.';
        onToast?.(corruptedMsg, 'error');
        return { ok: false, errorMessage: corruptedMsg };
      }
    }

    const persistedVersion = persistedProc?.portalAuthorizationVersion ?? 0;
    const existingVersion = existingProcess?.portalAuthorizationVersion ?? 0;
    const requestedVersion = procWithMeta.portalAuthorizationVersion ?? 0;

    if (persistedProc && procWithMeta.portalAuthorizationVersion !== undefined && requestedVersion < persistedVersion) {
      const downgradeMsg =
        'Não é permitido reduzir a versão monotônica de autorização do portal. Atualize a tela e tente novamente.';
      onToast?.(downgradeMsg, 'error');
      return { ok: false, errorMessage: downgradeMsg };
    }

    const baseVersion = Math.max(0, persistedVersion, existingVersion, requestedVersion);
    const mergedLinks = mergeLinksForProcess(procWithMeta.id, persistedLinks, portalLinks);
    const linksToRevokeMeta = mergedLinks.filter((entry) => entry.isUnrevoked);
    const linksToRevoke = linksToRevokeMeta.map((entry) => entry.link);

    const isConfidential = procWithMeta.confidential === true;

    if (!isConfidential) {
      const hasPendingFlag =
        persistedProc?.portalRevocationPending === true ||
        existingProcess?.portalRevocationPending === true ||
        procWithMeta.portalRevocationPending === true;
      const wasConfidentialBefore =
        persistedProc?.confidential === true || existingProcess?.confidential === true;
      const hadConfidentialUnrevokedLinks =
        wasConfidentialBefore && linksToRevokeMeta.length > 0;
      const hasInvalidOrOutdatedUnrevokedLinks =
        linksToRevokeMeta.some(
          (entry) =>
            entry.effectiveAuthVersion === null ||
            (baseVersion > 0 && entry.effectiveAuthVersion < baseVersion)
        );

      if (hasPendingFlag || hadConfidentialUnrevokedLinks || hasInvalidOrOutdatedUnrevokedLinks) {
        const pendingErrorMsg =
          'Não é possível retirar o Segredo de Justiça enquanto existirem links ativos, não versionados ou com revogação pendente. Conclua a revogação mantendo o Segredo de Justiça antes de liberar o processo.';
        onToast?.(pendingErrorMsg, 'error');
        return { ok: false, errorMessage: pendingErrorMsg };
      }

      // Revalidação pré-gravação contra alteração concorrente em outra sessão
      if (persistedProc) {
        const latestBeforeWrite = await manager
          .getDocAsync<Process>('processes', procWithMeta.id, null as any)
          .catch(() => undefined);
        if (latestBeforeWrite === undefined) {
          const recheckErr =
            'Falha ao revalidar estado persistido do processo antes da gravação.';
          onToast?.(recheckErr, 'error');
          return { ok: false, errorMessage: recheckErr };
        }
        const latestVer = latestBeforeWrite?.portalAuthorizationVersion ?? 0;
        if (
          latestBeforeWrite?.portalRevocationPending === true ||
          latestVer > baseVersion
        ) {
          const raceErr =
            'Conflito detectado: o estado de sigilo ou versão do portal deste processo foi alterado concorrentemente. Recarregue os dados e tente novamente.';
          onToast?.(raceErr, 'error');
          return { ok: false, errorMessage: raceErr };
        }
      }

      const procToPersist: Process = {
        ...procWithMeta,
        confidential: false,
        portalAuthorizationVersion: baseVersion,
        portalRevocationPending: false
      };

      return await executeConfirmedMutation({
        manager,
        isHydrated,
        executePersistence: () => manager.updateDocAsync('processes', procToPersist.id, procToPersist, { deleteFields: clearedOptionalProcessFields(procWithMeta) }),
        applyLocalState: () => {
          onProcessPersisted(procToPersist);
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Alteração de Processo',
          entity: 'Processo',
          entityId: procToPersist.id,
          details: `Atualizou dados do processo nº ${procToPersist.number}`
        },
        onAuditPersisted,
        onToast,
        successToast: 'Processo atualizado com sucesso.',
        failureContext: 'Não foi possível atualizar o processo no Cloud Firestore.'
      });
    }

    const authoritativePriorConfidential =
      persistedProc !== null
        ? persistedProc.confidential === true
        : existingProcess?.confidential === true;
    const hasLinksAtOrAboveBase = linksToRevokeMeta.some(
      (entry) =>
        entry.effectiveAuthVersion === null ||
        entry.effectiveAuthVersion >= baseVersion
    );
    const shouldBumpVersion =
      baseVersion === 0 ||
      !authoritativePriorConfidential ||
      hasLinksAtOrAboveBase;
    const nextAuthVersion = Math.max(1, shouldBumpVersion ? baseVersion + 1 : baseVersion);

    if (linksToRevoke.length === 0) {
      const procToPersist: Process = {
        ...procWithMeta,
        confidential: true,
        portalAuthorizationVersion: nextAuthVersion,
        portalRevocationPending: false
      };

      return await executeConfirmedMutation({
        manager,
        isHydrated,
        executePersistence: () => manager.updateDocAsync('processes', procToPersist.id, procToPersist, { deleteFields: clearedOptionalProcessFields(procWithMeta) }),
        applyLocalState: () => {
          onProcessPersisted(procToPersist);
        },
        auditLog: {
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          action: 'Alteração de Processo',
          entity: 'Processo',
          entityId: procToPersist.id,
          details: `Atualizou dados do processo nº ${procToPersist.number} [Segredo de Justiça]`
        },
        onAuditPersisted,
        onToast,
        successToast: 'Processo atualizado com sucesso.',
        failureContext: 'Não foi possível atualizar o processo no Cloud Firestore.'
      });
    }

    const revokedAt = new Date().toISOString();
    const revocationIds = new Set(linksToRevoke.map((l) => l.id));
    const requiresMultiChunk = 1 + linksToRevoke.length > 450;

    const procChunkStart: Process = {
      ...procWithMeta,
      confidential: true,
      portalAuthorizationVersion: nextAuthVersion,
      portalRevocationPending: requiresMultiChunk
    };
    const procFinalized: Process = {
      ...procWithMeta,
      confidential: true,
      portalAuthorizationVersion: nextAuthVersion,
      portalRevocationPending: false
    };

    const ops: BatchWriteOperation[] = [
      {
        type: 'update',
        collection: 'processes',
        docId: procWithMeta.id,
        data: procChunkStart,
        deleteFields: clearedOptionalProcessFields(procWithMeta)
      },
      ...linksToRevoke.map((l) => ({
        type: 'update' as const,
        collection: 'portal_links',
        docId: l.id,
        data: {
          isActive: false,
          revokedAt,
          revokedByUserId: currentUser.id,
          revokedByAuthorizationVersion: nextAuthVersion
        }
      })),
      ...(requiresMultiChunk
        ? [
            {
              type: 'update' as const,
              collection: 'processes',
              docId: procWithMeta.id,
              data: {
                portalAuthorizationVersion: nextAuthVersion,
                portalRevocationPending: false
              }
            }
          ]
        : [])
    ];

    return await executeConfirmedMutation({
      manager,
      isHydrated,
      executePersistence: () => manager.commitBatchAsync(ops),
      applyLocalState: () => {
        onProcessPersisted(procFinalized);
        onLinksRevoked(revocationIds, revokedAt, currentUser.id, nextAuthVersion);
      },
      applyPartialState: (details) => {
        const procConfirmed = details.confirmedOperations.some(
          (op) => op.type === 'update' && op.collection === 'processes' && op.docId === procWithMeta.id
        );
        const confirmedLinkIds = new Set(
          details.confirmedOperations
            .filter((op) => op.type === 'update' && op.collection === 'portal_links')
            .map((op) => op.docId)
        );
        const allLinksConfirmed =
          confirmedLinkIds.size >= linksToRevoke.length &&
          !details.failedOperations.some((op) => op.collection === 'portal_links');

        if (procConfirmed) {
          onProcessPersisted({
            ...procFinalized,
            portalRevocationPending: !allLinksConfirmed
          });
        }
        if (confirmedLinkIds.size > 0) {
          onLinksRevoked(confirmedLinkIds, revokedAt, currentUser.id, nextAuthVersion);
        }
      },
      auditLog: {
        userId: currentUser.id,
        userName: currentUser.name,
        userRole: currentUser.role,
        action: 'Alteração de Processo',
        entity: 'Processo',
        entityId: procWithMeta.id,
        details: `Atualizou dados do processo nº ${procWithMeta.number} (Segredo de Justiça ativado e ${linksToRevoke.length} link(s) do portal revogado(s) permanentemente)`
      },
      onAuditPersisted,
      onToast,
      successToast: `Processo atualizado para Segredo de Justiça e ${linksToRevoke.length} link(s) do portal revogado(s) permanentemente.`,
      failureContext: 'Não foi possível atualizar o processo e revogar os links do portal no Cloud Firestore.'
    });
  } finally {
    activeConfidentialProcessUpdates.delete(procWithMeta.id);
  }
}

function formatOfficeAddress(settings?: Partial<OfficeSettings> | null): string | undefined {
  const addr = settings?.address;
  if (!addr) return undefined;
  const streetLine = [addr.street?.trim(), addr.number?.trim()].filter(Boolean).join(', ');
  const complementLine = addr.complement?.trim();
  const districtLine = addr.district?.trim();
  const cityState = [addr.city?.trim(), addr.state?.trim()].filter(Boolean).join(' - ');
  const cep = addr.cep?.trim() ? `CEP ${addr.cep.trim()}` : '';
  const parts = [streetLine, complementLine, districtLine, cityState, cep].filter(Boolean);
  return parts.length > 0 ? parts.join(' • ') : undefined;
}

export function buildPublicOfficeInfo(settings?: Partial<OfficeSettings> | null): PublicPortalOfficeInfo | undefined {
  if (!settings) return undefined;
  const officeName = settings.tradeName?.trim() || settings.officeName?.trim() || '';
  const formattedAddress = formatOfficeAddress(settings);
  const phone = settings.phone?.trim() || undefined;
  const whatsapp = settings.whatsapp?.trim() || undefined;
  const email = settings.email?.trim() || undefined;
  const oabRegistration = settings.oabRegistration?.trim() || undefined;
  const welcomeMessage = settings.portalWelcomeMessage?.trim() || undefined;
  const privacyPolicyUrl = settings.lgpdPrivacyPolicyUrl?.trim() || undefined;

  if (!officeName && !formattedAddress && !phone && !whatsapp && !email && !oabRegistration && !welcomeMessage && !privacyPolicyUrl) {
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

// Sanitização e geração do DTO Seguro para o Portal do Cliente (LGPD Compliant)
export function buildSanitizedPublicData(
  link: ClientPortalLink,
  process: Process,
  client: Client,
  movements: ProcessMovement[],
  responsibleLawyer?: User,
  settings?: Partial<OfficeSettings> | null
): { success: boolean; data?: PublicPortalData; error?: string } {
  // 1. Validação de ativação e revogação
  if (!link.isActive || link.revokedAt) {
    return { success: false, error: 'Link de acompanhamento inválido, expirado ou indisponível.' };
  }

  // 2. Validação de expiração
  const expiresAtMs = new Date(link.expiresAt).getTime();
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
    return { success: false, error: 'Link de acompanhamento inválido, expirado ou indisponível.' };
  }

  // 3. Integridade referencial, sigilo processual e revogação monotônica irreversível (fail-closed)
  const rawProcAuthVer = process.portalAuthorizationVersion;
  const procAuthVer = rawProcAuthVer === undefined ? 0 : rawProcAuthVer;
  const linkAuthVer = link.authorizationVersion;

  if (
    process.clientId !== link.clientId ||
    client.id !== link.clientId ||
    process.confidential === true ||
    process.portalRevocationPending === true ||
    !isValidAuthorizationVersion(procAuthVer) ||
    !isValidAuthorizationVersion(linkAuthVer) ||
    linkAuthVer < procAuthVer
  ) {
    return { success: false, error: 'Link de acompanhamento inválido, expirado ou indisponível.' };
  }

  // 4. Filtrar somente andamentos marcados como visíveis
  const visibleMovements = movements
    .filter(m => m.processId === process.id && m.visibleToClient === true)
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
    .map(m => ({
      id: m.id,
      date: m.date,
      title: m.title,
      description: m.description,
      type: m.type
    }));

  const lastUpdate = visibleMovements[0]?.date || process.distributionDate;
  const officeInfo = buildPublicOfficeInfo(settings);

  // 5. Retornar somente dados autorizados (contatos institucionais sem expor dados pessoais)
  const publicData: PublicPortalData = {
    processNumber: process.number,
    area: process.area,
    court: process.court,
    office: process.office,
    comarca: process.comarca,
    ...(process.instance ? { instance: process.instance } : {}),
    ...(process.subject ? { subject: process.subject } : {}),
    status: process.status,
    distributionDate: process.distributionDate,
    clientName: client.name,
    lastUpdatedDate: lastUpdate,
    responsibleLawyer: {
      name: responsibleLawyer?.name || process.responsibleLawyerName || 'Advogado Responsável',
      email: officeInfo?.email || '',
      phone: officeInfo?.phone || '',
      ...(responsibleLawyer?.oabNumber || officeInfo?.oabRegistration
        ? { oab: responsibleLawyer?.oabNumber || officeInfo?.oabRegistration }
        : {})
    },
    ...(officeInfo ? { officeInfo } : {}),
    movements: visibleMovements
  };

  return { success: true, data: publicData };
}
