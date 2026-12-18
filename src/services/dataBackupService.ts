import {
  User, Client, Process, ProcessMovement, ClientPortalLink,
  Task, CalendarEvent, FinancialTransaction, HonorariumContract, LegalDocument,
  Notification, AuditLog, OfficeSettings, CaseFolder
} from '../types';
import { getStoredEntity, persistenceManager } from './db';
import { getToday } from './clock';
import { LocalStorageAdapter } from './persistence/LocalStorageAdapter';

// ============================================================================
// CONTRATOS E TIPOS DO SISTEMA DE BACKUP E MIGRAÇÃO
// ============================================================================

export const CURRENT_SCHEMA_VERSION = '2.2.0';
export const SYSTEM_NAME = 'LexFlow - Gestão Jurídica Integrada';

// Limite máximo de tamanho por arquivo de backup (15 Megabytes)
export const MAX_BACKUP_SIZE_BYTES = 15 * 1024 * 1024;

export function validateBackupFileSize(fileSizeBytes: number): { isValid: boolean; error?: string } {
  if (typeof fileSizeBytes !== 'number' || isNaN(fileSizeBytes) || fileSizeBytes < 0) {
    return { isValid: false, error: 'Tamanho de arquivo inválido ou corrompido.' };
  }
  if (fileSizeBytes > MAX_BACKUP_SIZE_BYTES) {
    const sizeInMb = (fileSizeBytes / (1024 * 1024)).toFixed(2);
    const maxMb = (MAX_BACKUP_SIZE_BYTES / (1024 * 1024)).toFixed(0);
    return {
      isValid: false,
      error: `O arquivo selecionado possui ${sizeInMb} MB e excede o limite máximo permitido de ${maxMb} MB. A importação foi rejeitada antes da leitura em memória.`
    };
  }
  return { isValid: true };
}


export interface DatabaseSnapshot {
  settings?: OfficeSettings;
  users: User[];
  clients: Client[];
  cases: CaseFolder[];
  processes: Process[];
  movements: ProcessMovement[];
  portalLinks: ClientPortalLink[];
  tasks: Task[];
  events: CalendarEvent[];
  transactions: FinancialTransaction[];
  honorariumContracts?: HonorariumContract[];
  documents: LegalDocument[];
  logs: AuditLog[];
  notifications?: Notification[];
}

export interface BackupMetadata {
  system: string;
  schemaVersion: string;
  exportedAt: string;
  exportedBy: string;
  entityCounts: Record<string, number>;
  checksum: string;
}

export interface LexFlowBackupPackage {
  metadata: BackupMetadata;
  data: DatabaseSnapshot;
}

export interface BackupValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  metadata?: BackupMetadata;
  entityCounts: Record<string, number>;
  checksumVerified: boolean;
  snapshot?: DatabaseSnapshot;
}

// Chaves para o backup de segurança automático antes da importação
export const SAFETY_BACKUP_STORAGE_KEY = 'lexflow_pre_import_safety_backup';
export const SAFETY_BACKUP_META_KEY = 'lexflow_pre_import_safety_backup_meta';

// ============================================================================
// ALGORITMO CRIPTOGRÁFICO DETERMINÍSTICO (SHA-256)
// Executável de modo idêntico tanto no Browser quanto no Node.js/Testes
// ============================================================================

export function computeSha256(dataString: string): string {
  function rightRotate(value: number, amount: number): number {
    return (value >>> amount) | (value << (32 - amount));
  }

  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  const lengthProperty = 'length';

  const K: number[] = [];
  const H: number[] = [];

  let isPrime: boolean;
  let candidate = 2;
  while (H[lengthProperty] < 8) {
    isPrime = true;
    for (let factor = 2; factor <= Math.sqrt(candidate); factor++) {
      if (candidate % factor === 0) {
        isPrime = false;
        break;
      }
    }
    if (isPrime) {
      H.push((mathPow(candidate, 1 / 2) * maxWord) | 0);
    }
    candidate++;
  }

  candidate = 2;
  while (K[lengthProperty] < 64) {
    isPrime = true;
    for (let factor = 2; factor <= Math.sqrt(candidate); factor++) {
      if (candidate % factor === 0) {
        isPrime = false;
        break;
      }
    }
    if (isPrime) {
      K.push((mathPow(candidate, 1 / 3) * maxWord) | 0);
    }
    candidate++;
  }

  // Pre-processamento
  const words: number[] = [];
  const asciiBitLength = dataString[lengthProperty] * 8;

  for (let i = 0; i < dataString[lengthProperty]; i++) {
    const code = dataString.charCodeAt(i);
    const wordIndex = i >>> 2;
    words[wordIndex] = (words[wordIndex] || 0) | ((code & 0xff) << (24 - (i % 4) * 8));
  }

  const appendIndex = dataString[lengthProperty] >>> 2;
  words[appendIndex] = (words[appendIndex] || 0) | (0x80 << (24 - (dataString[lengthProperty] % 4) * 8));

  const totalLengthWords = (((dataString[lengthProperty] + 8) >> 6) + 1) * 16;
  while (words[lengthProperty] < totalLengthWords - 1) {
    words.push(0);
  }
  words.push(asciiBitLength);

  // Processa blocos de 512 bits (16 palavras de 32 bits)
  const W = new Array(64);
  for (let i = 0; i < words[lengthProperty]; i += 16) {
    for (let t = 0; t < 16; t++) {
      W[t] = words[i + t] || 0;
    }
    for (let t = 16; t < 64; t++) {
      const s0 = rightRotate(W[t - 15], 7) ^ rightRotate(W[t - 15], 18) ^ (W[t - 15] >>> 3);
      const s1 = rightRotate(W[t - 2], 17) ^ rightRotate(W[t - 2], 19) ^ (W[t - 2] >>> 10);
      W[t] = (((W[t - 16] + s0) | 0) + ((W[t - 7] + s1) | 0)) | 0;
    }

    let a = H[0];
    let b = H[1];
    let c = H[2];
    let d = H[3];
    let e = H[4];
    let f = H[5];
    let g = H[6];
    let h = H[7];

    for (let t = 0; t < 64; t++) {
      const S1 = rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (((h + S1) | 0) + ((ch + K[t]) | 0) + W[t]) | 0;
      const S0 = rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }

    H[0] = (H[0] + a) | 0;
    H[1] = (H[1] + b) | 0;
    H[2] = (H[2] + c) | 0;
    H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0;
    H[5] = (H[5] + f) | 0;
    H[6] = (H[6] + g) | 0;
    H[7] = (H[7] + h) | 0;
  }

  let result = '';
  for (let i = 0; i < 8; i++) {
    const hex = (H[i] >>> 0).toString(16).padStart(8, '0');
    result += hex;
  }
  return result;
}

// Canonicalização JSON para cálculo de hash determinístico
export function toCanonicalJsonString(obj: any): string {
  if (obj === null || typeof obj !== 'object') {
    return JSON.stringify(obj);
  }
  if (Array.isArray(obj)) {
    return '[' + obj.map(toCanonicalJsonString).join(',') + ']';
  }
  const keys = Object.keys(obj).sort();
  return '{' + keys.map(k => `${JSON.stringify(k)}:${toCanonicalJsonString(obj[k])}`).join(',') + '}';
}

// ============================================================================
// CONTAGEM E EXTRAÇÃO DE SNAPSHOT
// ============================================================================

export function countSnapshotEntities(snapshot: Partial<DatabaseSnapshot>): Record<string, number> {
  return {
    clientes: snapshot.clients?.length || 0,
    casos: snapshot.cases?.length || 0,
    processos: snapshot.processes?.length || 0,
    andamentos: snapshot.movements?.length || 0,
    tarefas: snapshot.tasks?.length || 0,
    eventos: snapshot.events?.length || 0,
    transacoes: snapshot.transactions?.length || 0,
    contratosHonorarios: snapshot.honorariumContracts?.length || 0,
    documentos: snapshot.documents?.length || 0,
    usuarios: snapshot.users?.length || 0,
    linksPortal: snapshot.portalLinks?.length || 0,
    logsAuditoria: snapshot.logs?.length || 0
  };
}

export function getCurrentDatabaseSnapshot(): DatabaseSnapshot {
  return {
    settings: getStoredEntity('settings', undefined),
    users: getStoredEntity('users', []),
    clients: getStoredEntity('clients', []),
    cases: getStoredEntity('cases', []),
    processes: getStoredEntity('processes', []),
    movements: getStoredEntity('movements', []),
    portalLinks: getStoredEntity('portal_links', []),
    tasks: getStoredEntity('tasks', []),
    events: getStoredEntity('events', []),
    transactions: getStoredEntity('transactions', []),
    honorariumContracts: getStoredEntity('honorarium_contracts', []),
    documents: getStoredEntity('documents', []),
    logs: getStoredEntity('logs', []),
    notifications: getStoredEntity('notifications', [])
  };
}

// ============================================================================
// GERAÇÃO DE PACOTE DE BACKUP SEGURO
// ============================================================================

export function createExportBackup(
  snapshot: DatabaseSnapshot,
  currentUser: User | null
): LexFlowBackupPackage {
  const entityCounts = countSnapshotEntities(snapshot);
  const canonicalData = toCanonicalJsonString(snapshot);
  const checksum = computeSha256(canonicalData);

  const metadata: BackupMetadata = {
    system: SYSTEM_NAME,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    exportedBy: currentUser ? `${currentUser.name} (${currentUser.role})` : 'Sistema',
    entityCounts,
    checksum
  };

  return {
    metadata,
    data: snapshot
  };
}

export function downloadBackupPackage(backupPackage: LexFlowBackupPackage): void {
  const jsonString = JSON.stringify(backupPackage, null, 2);
  const blob = new Blob([jsonString], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStr = getToday();
  a.href = url;
  a.download = `lexflow_backup_completo_v${CURRENT_SCHEMA_VERSION}_${dateStr}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// ============================================================================
// VALIDAÇÃO ESTRUTURAL E DE INTEGRIDADE REFERENCIAL
// ============================================================================

export function validateImportBackup(rawInput: string | unknown): BackupValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // 1. Validação de formato JSON
  let parsed: any;
  if (typeof rawInput === 'string') {
    try {
      parsed = JSON.parse(rawInput);
    } catch (e: any) {
      return {
        isValid: false,
        errors: [`Arquivo corrompido ou formato JSON inválido: ${e.message}`],
        warnings: [],
        checksumVerified: false,
        entityCounts: {}
      };
    }
  } else {
    parsed = rawInput;
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      isValid: false,
      errors: ['O arquivo de backup deve conter um objeto JSON raiz válido.'],
      warnings: [],
      checksumVerified: false,
      entityCounts: {}
    };
  }

  // 2. Extração de pacote (suporta formato v2.1 estruturado com metadata ou v2.0 legado com data)
  let metadata: BackupMetadata | undefined = parsed.metadata;
  let data: DatabaseSnapshot | undefined = parsed.data;

  // Se veio no formato legado (onde a raiz continha system e data)
  if (!metadata && parsed.system && parsed.data) {
    warnings.push('Formato de backup legado (v2.0) detectado. Metadados modernos foram inferidos.');
    metadata = {
      system: parsed.system,
      schemaVersion: parsed.version || '2.0.0',
      exportedAt: parsed.exportedAt || new Date().toISOString(),
      exportedBy: parsed.exportedBy || 'Importação Legada',
      entityCounts: countSnapshotEntities(parsed.data),
      checksum: ''
    };
    data = parsed.data;
  }

  if (!data || typeof data !== 'object') {
    return {
      isValid: false,
      errors: ['Estrutura inválida: bloco de dados "data" ausente ou malformado.'],
      warnings,
      checksumVerified: false,
      entityCounts: {}
    };
  }

  // 3. Validação do Checksum de Integridade (se presente nos metadados)
  let checksumVerified = false;
  if (metadata?.checksum) {
    const canonicalPayload = toCanonicalJsonString(data);
    const calculatedChecksum = computeSha256(canonicalPayload);
    if (calculatedChecksum === metadata.checksum) {
      checksumVerified = true;
    } else {
      errors.push(
        `Falha de integridade criptográfica: o checksum do payload (${calculatedChecksum.substring(0, 8)}...) não confere com o registrado no arquivo (${metadata.checksum.substring(0, 8)}...). O arquivo pode ter sido adulterado ou corrompido.`
      );
    }
  } else {
    warnings.push('Backup sem hash criptográfico (checksum). Validação executada apenas por integridade relacional.');
  }

  // 4. Verificação de coleções essenciais
  const requiredArrays = ['users', 'clients', 'cases', 'processes', 'movements', 'tasks', 'events', 'transactions'] as const;
  if (data.honorariumContracts !== undefined && !Array.isArray(data.honorariumContracts)) errors.push('Coleção de contratos de honorários inválida: deve ser uma lista.');
  for (const key of requiredArrays) {
    if (!Array.isArray(data[key])) {
      errors.push(`Coleção obrigatória ausente ou não é uma lista: "${key}".`);
    }
  }

  if (errors.length > 0) {
    return {
      isValid: false,
      errors,
      warnings,
      metadata,
      entityCounts: countSnapshotEntities(data || {}),
      checksumVerified
    };
  }

  // 5. Verificação de Usuários e Permissões Administrativas
  const users = data.users || [];
  const activeAdmins = users.filter(u => u.role === 'Administrador' && u.status === 'Ativo');
  if (activeAdmins.length === 0) {
    errors.push('Rejeição de segurança: o backup deve conter pelo menos 1 usuário Administrador com status "Ativo" para não travar o acesso ao sistema.');
  }

  // 6. Mapas de Entidades Primárias para Verificação de Integridade Referencial
  const clientMap = new Map<string, Client>();
  for (const c of data.clients) {
    if (!c.id || !c.name) {
      errors.push(`Cliente inválido ou sem identificador primário: ${JSON.stringify(c).substring(0, 60)}.`);
    } else {
      clientMap.set(c.id, c);
    }
  }

  const caseMap = new Map<string, CaseFolder>();
  for (const cs of data.cases) {
    if (!cs.id || !cs.title) {
      errors.push(`Caso inválido ou sem título: ${JSON.stringify(cs).substring(0, 60)}.`);
    } else {
      caseMap.set(cs.id, cs);
    }
  }

  const processMap = new Map<string, Process>();
  for (const p of data.processes) {
    if (!p.id || !p.number) {
      errors.push(`Processo inválido ou sem número CNJ: ${JSON.stringify(p).substring(0, 60)}.`);
    } else {
      processMap.set(p.id, p);
    }
  }

  // 7. Integridade Referencial Estrita: Casos -> Clientes
  for (const cs of data.cases) {
    if (!cs.clientId || !clientMap.has(cs.clientId)) {
      errors.push(`Caso órfão detectado: Caso "${cs.title}" (ID: ${cs.id}) referencia um cliente inexistente (ID: ${cs.clientId}).`);
    }
  }

  // 8. Integridade Referencial Estrita: Processos -> Clientes e Casos
  for (const p of data.processes) {
    if (!p.clientId || !clientMap.has(p.clientId)) {
      errors.push(`Processo desconectado: Processo nº ${p.number} (ID: ${p.id}) referencia um cliente inexistente (ID: ${p.clientId}).`);
    }
    if (p.caseId && !caseMap.has(p.caseId)) {
      errors.push(`Processo com caso inválido: Processo nº ${p.number} referencia um caso jurídico inexistente (ID: ${p.caseId}).`);
    }
  }

  // 9. Integridade Referencial Estrita: Andamentos -> Processos
  for (const mov of data.movements) {
    if (!mov.processId || !processMap.has(mov.processId)) {
      errors.push(`Andamento órfão: Andamento "${mov.title}" referencia processo inexistente (ID: ${mov.processId}).`);
    }
  }

  // 10. Integridade Referencial: Tarefas -> Casos e Processos
  for (const t of data.tasks) {
    if (t.caseId && !caseMap.has(t.caseId)) {
      errors.push(`Tarefa órfã: Tarefa "${t.title}" referencia caso jurídico inexistente (ID: ${t.caseId}).`);
    }
    if (t.processId && !processMap.has(t.processId)) {
      errors.push(`Tarefa desconectada: Tarefa "${t.title}" referencia processo inexistente (ID: ${t.processId}).`);
    }
  }

  // 11. Integridade Referencial: Eventos da Agenda -> Casos e Processos
  for (const ev of data.events) {
    if (ev.caseId && !caseMap.has(ev.caseId)) {
      errors.push(`Compromisso órfão: Evento "${ev.title}" referencia caso inexistente (ID: ${ev.caseId}).`);
    }
    if (ev.processId && !processMap.has(ev.processId)) {
      errors.push(`Compromisso desconectado: Evento "${ev.title}" referencia processo inexistente (ID: ${ev.processId}).`);
    }
  }

  // 12. Integridade Referencial: Financeiro -> Casos e Clientes
  for (const tr of data.transactions) {
    if (tr.caseId && !caseMap.has(tr.caseId)) {
      errors.push(`Lançamento financeiro órfão: Transação "${tr.description}" referencia caso inexistente (ID: ${tr.caseId}).`);
    }
    if (tr.clientId && !clientMap.has(tr.clientId)) {
      errors.push(`Lançamento financeiro com cliente inexistente: Transação "${tr.description}" (ID: ${tr.id}).`);
    }
  }

  // 13. Integridade Referencial: Contratos de Honorários -> Clientes, Casos e Parcelas
  const transactionMap = new Map((data.transactions || []).map(transaction => [transaction.id, transaction]));
  for (const contract of (Array.isArray(data.honorariumContracts) ? data.honorariumContracts : [])) {
    if (!contract.id || !contract.title || !clientMap.has(contract.clientId)) {
      errors.push(`Contrato de honorários inválido ou vinculado a cliente inexistente: ${contract.title || contract.id}.`);
    }
    if (contract.caseId && (!caseMap.has(contract.caseId) || caseMap.get(contract.caseId)?.clientId !== contract.clientId)) {
      errors.push(`Contrato de honorários "${contract.title}" possui caso inexistente ou pertencente a outro cliente.`);
    }
    const installmentSum = (contract.installments || []).reduce((sum, installment) => sum + installment.amount, 0);
    const awaitingSuccess = contract.feeType === 'Êxito' && (contract.installments || []).length === 0 && !contract.successFeeConfirmedAt;
    if (!Array.isArray(contract.installments) || (!awaitingSuccess && Math.abs(installmentSum - contract.totalAmount) > 0.01)) {
      errors.push(`As parcelas do contrato de honorários "${contract.title}" não correspondem ao valor total contratado.`);
    }
    for (const installment of contract.installments || []) {
      const transaction = transactionMap.get(installment.transactionId);
      if (!transaction || transaction.contractId !== contract.id) {
        errors.push(`Parcela ${installment.number} do contrato "${contract.title}" não possui lançamento financeiro correspondente.`);
      } else {
        if (Math.abs(transaction.value - installment.amount) > 0.01) {
          errors.push(`O valor da parcela ${installment.number} do contrato "${contract.title}" diverge do lançamento financeiro.`);
        }
        const paymentHistoryTotal = (installment.paymentHistory || []).reduce((sum, payment) => sum + payment.amount, 0);
        const recordedPaidAmount = transaction.paidAmount ?? (transaction.status === 'Pago' ? transaction.value : 0);
        if ((installment.paymentHistory || []).length > 0 && Math.abs(paymentHistoryTotal - recordedPaidAmount) > 0.01) {
          errors.push(`O histórico de recebimentos da parcela ${installment.number} do contrato "${contract.title}" não confere com o valor recebido registrado no Financeiro.`);
        }
      }
    }
  }

  // 14. Integridade Referencial: Documentos -> Casos e Processos
  // Backups antigos podem trazer 'documents' (módulo removido): validados se existirem, mas nunca restaurados.
  for (const doc of data.documents || []) {
    const docLabel = doc.name || (doc as any).title || doc.id;
    if (doc.caseId && !caseMap.has(doc.caseId)) {
      errors.push(`Documento órfão: Documento "${docLabel}" referencia caso inexistente (ID: ${doc.caseId}).`);
    }
    if (doc.processId && !processMap.has(doc.processId)) {
      errors.push(`Documento desconectado: Documento "${docLabel}" referencia processo inexistente (ID: ${doc.processId}).`);
    }
  }

  // 14. Integridade Referencial: Links do Portal do Cliente
  for (const link of (data.portalLinks || [])) {
    if (link.clientId && !clientMap.has(link.clientId)) {
      warnings.push(`Link do portal referencia cliente removido ou inexistente (ID: ${link.clientId}).`);
    }
  }

  const entityCounts = countSnapshotEntities(data);
  const isValid = errors.length === 0;

  return {
    isValid,
    errors,
    warnings,
    metadata,
    entityCounts,
    checksumVerified,
    snapshot: isValid ? data : undefined
  };
}

// ============================================================================
// BACKUP DE SEGURANÇA PRÉ-IMPORTAÇÃO E RESTAURAÇÃO
// ============================================================================

export function createPreImportSafetyBackup(): {
  timestamp: string;
  recordCounts: Record<string, number>;
} {
  const currentSnapshot = getCurrentDatabaseSnapshot();
  const recordCounts = countSnapshotEntities(currentSnapshot);
  const timestamp = new Date().toISOString();

  try {
    localStorage.setItem(SAFETY_BACKUP_STORAGE_KEY, JSON.stringify(currentSnapshot));
    localStorage.setItem(
      SAFETY_BACKUP_META_KEY,
      JSON.stringify({ timestamp, recordCounts })
    );
  } catch (err) {
    console.error('Falha ao gravar backup de segurança pré-importação:', err);
    throw err;
  }

  return { timestamp, recordCounts };
}

export function getSafetyBackupMeta(): {
  timestamp: string;
  recordCounts: Record<string, number>;
} | null {
  try {
    const raw = localStorage.getItem(SAFETY_BACKUP_META_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function restorePreImportSafetyBackup(): boolean {
  try {
    const raw = localStorage.getItem(SAFETY_BACKUP_STORAGE_KEY);
    if (!raw) return false;
    const snapshot: DatabaseSnapshot = JSON.parse(raw);
    if (!snapshot || typeof snapshot !== 'object') {
      return false;
    }
    // Aplica o snapshot anterior restaurando todas as coleções sem disparar novo backup de segurança
    applyImportedSnapshot(snapshot, false);
    return true;
  } catch (err) {
    console.error('Erro ao restaurar backup pré-importação:', err);
    return false;
  }
}

// ============================================================================
// APLICAÇÃO DE SNAPSHOT IMPORTADO COM TENTATIVA DE REVERSÃO POR GRAVAÇÕES COMPENSATÓRIAS
// ============================================================================

export function applyImportedSnapshot(
  snapshot: DatabaseSnapshot,
  triggerSafetyBackup = true
): void {
  const activeAdapter = persistenceManager.getAdapter();
  if (activeAdapter instanceof LocalStorageAdapter) {
    activeAdapter.assertIdleForSyncSnapshot();
  }

  let preState: DatabaseSnapshot | null = null;

  // Cria backup de segurança pré-importação do estado atual
  if (triggerSafetyBackup) {
    preState = getCurrentDatabaseSnapshot();
    createPreImportSafetyBackup();
  }

  // Função auxiliar de gravação com garantia de lançamento de exceção em caso de falha física/quota
  const writeEntity = (key: string, val: any) => {
    localStorage.setItem(`lexflow_${key}`, JSON.stringify(val));
  };

  try {
    // 1. Aplicação das entidades relacionais
    writeEntity('clients', snapshot.clients || []);
    writeEntity('cases', snapshot.cases || []);
    writeEntity('processes', snapshot.processes || []);
    writeEntity('movements', snapshot.movements || []);
    writeEntity('portal_links', snapshot.portalLinks || []);
    writeEntity('tasks', snapshot.tasks || []);
    writeEntity('events', snapshot.events || []);
    writeEntity('transactions', snapshot.transactions || []);
    writeEntity('honorarium_contracts', snapshot.honorariumContracts || []);
    writeEntity('users', snapshot.users || []);

    if (snapshot.settings) {
      writeEntity('settings', snapshot.settings);
    }
    if (snapshot.notifications) {
      writeEntity('notifications', snapshot.notifications);
    }

    if (!triggerSafetyBackup && snapshot.logs) {
      // Quando for restauração do backup de segurança, restabelece os logs anteriores integrais
      writeEntity('logs', snapshot.logs);
    } else {
      // Registra auditoria da operação
      const auditEntry: AuditLog = {
        id: `log-import-${Date.now()}`,
        userId: 'admin-import',
        userName: 'Sistema de Importação Segura',
        userRole: 'Administrador',
        action: 'Restauração de Backup Validado',
        entity: 'BancoDeDados',
        entityId: 'backup-restore',
        details: `Backup completo validado e restaurado. Clientes: ${snapshot.clients?.length || 0}, Casos: ${snapshot.cases?.length || 0}, Processos: ${snapshot.processes?.length || 0}, Andamentos: ${snapshot.movements?.length || 0}.`,
        timestamp: new Date().toISOString()
      };

      const existingLogs = getStoredEntity<AuditLog[]>('logs', []);
      writeEntity('logs', [auditEntry, ...existingLogs]);
    }
  } catch (writeErr: any) {
    console.error('Falha crítica durante a gravação das coleções do snapshot:', writeErr);

    const failedCompensatingKeys: string[] = [];

    // Tentativa de reversão por gravações compensatórias (best-effort compensating writes)
    // O localStorage é chave-valor síncrono e não possui garantias transacionais ACID nativas.
    if (triggerSafetyBackup && preState) {
      const compensatingCollections: Array<[string, any]> = [
        ['clients', preState.clients],
        ['cases', preState.cases],
        ['processes', preState.processes],
        ['movements', preState.movements],
        ['portal_links', preState.portalLinks || []],
        ['tasks', preState.tasks],
        ['events', preState.events],
        ['transactions', preState.transactions],
        ['honorarium_contracts', preState.honorariumContracts || []],
        ['users', preState.users],
        ['settings', preState.settings],
        ['notifications', preState.notifications],
        ['logs', preState.logs]
      ];

      for (const [key, val] of compensatingCollections) {
        if (val !== undefined) {
          try {
            writeEntity(key, val);
          } catch (rErr) {
            console.error(`Falha ao reverter coleção ${key} durante gravação compensatória:`, rErr);
            failedCompensatingKeys.push(key);
          }
        }
      }
    }

    if (failedCompensatingKeys.length > 0) {
      throw new Error(
        `Falha na importação (${writeErr.message || 'Erro de escrita'}). AVISO CRÍTICO: A tentativa de reversão por gravações compensatórias NÃO foi integral; falha ao restaurar as seguintes coleções: [${failedCompensatingKeys.join(', ')}]. Preserve imediatamente o arquivo de backup original em local seguro e não tente novas importações antes de liberar espaço.`
      );
    }

    throw new Error(
      `Falha na gravação do snapshot (${writeErr.message || 'Erro desconhecido'}). Tentativa de reversão por gravações compensatórias concluída: dados anteriores restaurados no armazenamento local. O localStorage não possui garantias transacionais ACID.`
    );
  }
}

const SNAPSHOT_SYNC_KEYS = [
  'clients',
  'cases',
  'processes',
  'movements',
  'portal_links',
  'tasks',
  'events',
  'transactions',
  'honorarium_contracts',
  'users',
  'settings',
  'notifications',
  'logs'
];

/**
 * Versão coordenada com a writeQueue do LocalStorageAdapter para aplicação de snapshot
 * sem intercalação ou corrida com mutações assíncronas individuais.
 */
export async function applyImportedSnapshotAsync(
  snapshot: DatabaseSnapshot,
  triggerSafetyBackup = true
): Promise<void> {
  const activeAdapter = persistenceManager.getAdapter();
  if (activeAdapter instanceof LocalStorageAdapter) {
    await activeAdapter.runExclusiveSerialized(async () => {
      applyImportedSnapshotUnsafeCore(snapshot, triggerSafetyBackup);
    }, SNAPSHOT_SYNC_KEYS);
    return;
  }

  applyImportedSnapshot(snapshot, triggerSafetyBackup);
}

function applyImportedSnapshotUnsafeCore(
  snapshot: DatabaseSnapshot,
  triggerSafetyBackup: boolean
): void {
  let preState: DatabaseSnapshot | null = null;

  if (triggerSafetyBackup) {
    preState = getCurrentDatabaseSnapshot();
    createPreImportSafetyBackup();
  }

  const writeEntity = (key: string, val: any) => {
    localStorage.setItem(`lexflow_${key}`, JSON.stringify(val));
  };

  try {
    writeEntity('clients', snapshot.clients || []);
    writeEntity('cases', snapshot.cases || []);
    writeEntity('processes', snapshot.processes || []);
    writeEntity('movements', snapshot.movements || []);
    writeEntity('portal_links', snapshot.portalLinks || []);
    writeEntity('tasks', snapshot.tasks || []);
    writeEntity('events', snapshot.events || []);
    writeEntity('transactions', snapshot.transactions || []);
    writeEntity('honorarium_contracts', snapshot.honorariumContracts || []);
    writeEntity('users', snapshot.users || []);

    if (snapshot.settings) {
      writeEntity('settings', snapshot.settings);
    }
    if (snapshot.notifications) {
      writeEntity('notifications', snapshot.notifications);
    }

    if (!triggerSafetyBackup && snapshot.logs) {
      writeEntity('logs', snapshot.logs);
    } else {
      const auditEntry: AuditLog = {
        id: `log-import-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        userId: 'admin-import',
        userName: 'Sistema de Importação Segura',
        userRole: 'Administrador',
        action: 'Restauração de Backup Validado',
        entity: 'BancoDeDados',
        entityId: 'backup-restore',
        details: `Backup completo validado e restaurado. Clientes: ${snapshot.clients?.length || 0}, Casos: ${snapshot.cases?.length || 0}, Processos: ${snapshot.processes?.length || 0}, Andamentos: ${snapshot.movements?.length || 0}.`,
        timestamp: new Date().toISOString()
      };

      const existingLogs = getStoredEntity<AuditLog[]>('logs', []);
      writeEntity('logs', [auditEntry, ...existingLogs]);
    }
  } catch (writeErr: any) {
    const failedCompensatingKeys: string[] = [];
    if (triggerSafetyBackup && preState) {
      const compensatingCollections: Array<[string, any]> = [
        ['clients', preState.clients],
        ['cases', preState.cases],
        ['processes', preState.processes],
        ['movements', preState.movements],
        ['portal_links', preState.portalLinks || []],
        ['tasks', preState.tasks],
        ['events', preState.events],
        ['transactions', preState.transactions],
        ['honorarium_contracts', preState.honorariumContracts || []],
        ['users', preState.users],
        ['settings', preState.settings],
        ['notifications', preState.notifications],
        ['logs', preState.logs]
      ];
      for (const [key, val] of compensatingCollections) {
        if (val !== undefined) {
          try {
            writeEntity(key, val);
          } catch {
            failedCompensatingKeys.push(key);
          }
        }
      }
    }

    if (failedCompensatingKeys.length > 0) {
      throw new Error(
        `Falha na importação (${writeErr.message || 'Erro de escrita'}). Reversão por gravações compensatórias incompleta para: [${failedCompensatingKeys.join(', ')}].`
      );
    }
    throw new Error(
      `Falha na gravação do snapshot (${writeErr.message || 'Erro desconhecido'}). Tentativa de reversão por gravações compensatórias concluída; o localStorage não possui transações ACID.`
    );
  }
}
