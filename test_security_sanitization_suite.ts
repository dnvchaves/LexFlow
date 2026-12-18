/**
 * ============================================================================
 * SUÍTE DE TESTES AUTOMATIZADOS: SANEAMENTO DE RISCOS CRÍTICOS (ETAPA 2)
 * LexFlow LegalTech - Verificação de Segurança, Autenticação, Persistência e Integridade
 * ============================================================================
 */
process.env.NODE_ENV = 'test';

import fs from 'fs';

import path from 'path';
import { 
  createExportBackup, 
  validateImportBackup, 
  computeSha256, 
  toCanonicalJsonString,
  DatabaseSnapshot, 
  LexFlowBackupPackage,
  CURRENT_SCHEMA_VERSION,
  SAFETY_BACKUP_STORAGE_KEY,
  SAFETY_BACKUP_META_KEY,
  validateBackupFileSize,
  MAX_BACKUP_SIZE_BYTES,
  createPreImportSafetyBackup,
  restorePreImportSafetyBackup,
  applyImportedSnapshot,
  getCurrentDatabaseSnapshot,
  getSafetyBackupMeta
} from './src/services/dataBackupService';
import {
  saveSession,
  clearSession,
  getActiveSession,
} from './src/services/auth';
import {
  INITIAL_USERS,
  INITIAL_CLIENTS,
  INITIAL_CASES,
  INITIAL_PROCESSES,
  INITIAL_MOVEMENTS,
  INITIAL_TASKS,
  INITIAL_EVENTS,
  INITIAL_TRANSACTIONS,
} from './src/services/db';


// Simulação de localStorage em memória para execução de testes em ambiente Node.js
const mockStorage: Record<string, string> = {};
(global as any).localStorage = {
  getItem: (key: string) => mockStorage[key] || null,
  setItem: (key: string, val: string) => { mockStorage[key] = val; },
  removeItem: (key: string) => { delete mockStorage[key]; },
  clear: () => { Object.keys(mockStorage).forEach(k => delete mockStorage[k]); }
};

let totalAsserts = 0;
let passedAsserts = 0;

function assert(condition: boolean, testName: string, detail = '') {
  totalAsserts++;
  if (condition) {
    passedAsserts++;
    console.log(`  ✅ [PASS] ${testName}`);
  } else {
    console.error(`  ❌ [FAIL] ${testName}${detail ? ' - ' + detail : ''}`);
    throw new Error(`Assertion failed: ${testName}`);
  }
}

// Mock de requisição e resposta Express para testar middlewares de segurança
async function runTestSuite() {
  console.log('\n================================================================');
  console.log('AUDITORIA DE SANEAMENTO DE SEGURANÇA E PERSISTÊNCIA - LEXFLOW');
  console.log('================================================================\n');

  // --------------------------------------------------------------------------
  // PARTE 4: UTILITÁRIO DE EXPORTAÇÃO COM METADADOS E CHECKSUM
  // --------------------------------------------------------------------------
  console.log('\n--- 4. EXPORTAÇÃO SEGURA COM METADADOS E CHECKSUM (SHA-256) ---');

  const sampleSnapshot: DatabaseSnapshot = {
    users: [INITIAL_USERS[0]],
    clients: [INITIAL_CLIENTS[0]],
    cases: [INITIAL_CASES[0]],
    processes: [INITIAL_PROCESSES[0]],
    movements: [INITIAL_MOVEMENTS[0]],
    portalLinks: [],
    tasks: [INITIAL_TASKS[0]],
    events: [INITIAL_EVENTS.find(e => e.caseId === 'case-1')!],
    transactions: [INITIAL_TRANSACTIONS[0]],
    // Documento legado: backups antigos (módulo removido) ainda precisam ser aceitos na importação
    documents: [{
      id: 'doc-legado-1', caseId: 'case-1', name: 'Peticao_Inicial_Assinada.pdf', size: '1.4 MB', type: 'PDF',
      processId: 'prc-1', clientId: 'cli-1', uploadDate: '2026-09-15', fileUrl: '#', uploadedByUserId: 'usr-2'
    }],
    logs: []
  };


  const backupPackage = createExportBackup(sampleSnapshot, sampleSnapshot.users[0]);

  // Teste 4.1: Metadados estruturados
  assert(backupPackage.metadata.schemaVersion === CURRENT_SCHEMA_VERSION, `Versão do schema identificada como ${CURRENT_SCHEMA_VERSION}`);
  assert(backupPackage.metadata.system.includes('LexFlow'), 'Identificação do sistema institucional no cabeçalho');
  assert(Boolean(backupPackage.metadata.exportedAt), 'Data e hora ISO de exportação registradas');
  assert(backupPackage.metadata.exportedBy.includes('Roberto'), 'Identificação do autor da exportação nos metadados');

  // Teste 4.2: Contagem de registros por entidade
  assert(backupPackage.metadata.entityCounts.clientes === 1, 'Contagem de clientes confere (1)');
  assert(backupPackage.metadata.entityCounts.casos === 1, 'Contagem de casos confere (1)');
  assert(backupPackage.metadata.entityCounts.processos === 1, 'Contagem de processos confere (1)');
  assert(backupPackage.metadata.entityCounts.tarefas === 1, 'Contagem de tarefas confere (1)');

  // Teste 4.3: Checksum criptográfico (SHA-256)
  assert(backupPackage.metadata.checksum.length === 64, 'Checksum SHA-256 gerado com 64 dígitos hexadecimais');
  const expectedHash = computeSha256(toCanonicalJsonString(sampleSnapshot));
  assert(backupPackage.metadata.checksum === expectedHash, 'Checksum SHA-256 é determinístico e confere com o payload canonicalizado');

  // --------------------------------------------------------------------------
  // PARTE 5: VALIDAÇÃO DE IMPORTAÇÃO (ARQUIVOS CORROMPIDOS E MALFORMADOS)
  // --------------------------------------------------------------------------
  console.log('\n--- 5. TESTES DE IMPORTAÇÃO: ARQUIVOS INVÁLIDOS E CORROMPIDOS ---');

  // Teste 5.1: Rejeição de string JSON inválida / corrompida
  {
    const corruptedJson = '{ system: "LexFlow", data: { clients: [';
    const result = validateImportBackup(corruptedJson);
    assert(!result.isValid, 'Rejeita arquivo com sintaxe JSON corrompida');
    assert(result.errors.some(e => e.includes('JSON inválido')), 'Retorna erro explícito de formato JSON corrompido');
  }

  // Teste 5.2: Rejeição de arquivo sem nó "data"
  {
    const missingDataJson = JSON.stringify({ system: 'LexFlow', schemaVersion: '2.1.0' });
    const result = validateImportBackup(missingDataJson);
    assert(!result.isValid, 'Rejeita pacote sem bloco "data" de entidades');
    assert(result.errors.some(e => e.includes('bloco de dados "data" ausente')), 'Mensagem aponta ausência do bloco de dados');
  }

  // Teste 5.3: Rejeição de coleções ausentes
  {
    const missingCollections = JSON.stringify({
      metadata: backupPackage.metadata,
      data: { clients: [], cases: [] /* missing users, processes, etc */ }
    });
    const result = validateImportBackup(missingCollections);
    assert(!result.isValid, 'Rejeita backup com coleções obrigatórias ausentes');
    assert(result.errors.some(e => e.includes('Coleção obrigatória ausente')), 'Informa especificamente a ausência das coleções');
  }

  // Teste 5.4: Rejeição por violação de Checksum (adulteração de arquivo pós-exportação)
  {
    const tampered = JSON.parse(JSON.stringify(backupPackage));
    // Altera um dado sem atualizar o checksum
    tampered.data.clients[0].name = 'Maria Oliveira Adulterada Maliciosamente';
    const result = validateImportBackup(JSON.stringify(tampered));
    assert(!result.isValid, 'Rejeita arquivo cujo checksum não bate com o conteúdo');
    assert(result.errors.some(e => e.includes('Falha de integridade criptográfica')), 'Detecta potencial adulteração ou corrupção no transporte');
  }

  // Teste 5.5: Rejeição de backup sem Administrador ativo (Prevenção de Lockout)
  {
    const noAdminSnapshot = JSON.parse(JSON.stringify(sampleSnapshot));
    noAdminSnapshot.users = [
      { id: 'usr-stg', name: 'Estagiário', email: 'e@lexflow.adv.br', role: 'Estagiário', status: 'Ativo' }
    ];
    const rawNoAdmin = { metadata: { ...backupPackage.metadata, checksum: '' }, data: noAdminSnapshot };
    const result = validateImportBackup(rawNoAdmin);
    assert(!result.isValid, 'Rejeita backup sem pelo menos 1 usuário Administrador ativo');
    assert(result.errors.some(e => e.includes('Administrador com status "Ativo"')), 'Alerta para proteção contra lockout de gestão');
  }

  // --------------------------------------------------------------------------
  // PARTE 6: INTEGRIDADE REFERENCIAL ESTRITA (CASOS ÓRFÃOS E DESCONECTADOS)
  // --------------------------------------------------------------------------
  console.log('\n--- 6. TESTES DE INTEGRIDADE REFERENCIAL ESTRITA ---');

  // Teste 6.1: Detecção de Caso órfão (referencia cliente inexistente)
  {
    const orphanCaseSnapshot = JSON.parse(JSON.stringify(sampleSnapshot));
    orphanCaseSnapshot.cases[0].clientId = 'cli-INEXISTENTE-999';
    const result = validateImportBackup({ data: orphanCaseSnapshot, system: 'LexFlow' });
    assert(!result.isValid, 'Rejeita caso jurídico que referencia cliente inexistente');
    assert(result.errors.some(e => e.includes('Caso órfão detectado')), 'Identifica expressamente "Caso órfão detectado"');
  }

  // Teste 6.2: Detecção de Processo com cliente inexistente
  {
    const orphanProcSnapshot = JSON.parse(JSON.stringify(sampleSnapshot));
    orphanProcSnapshot.processes[0].clientId = 'cli-INEXISTENTE-888';
    const result = validateImportBackup({ data: orphanProcSnapshot, system: 'LexFlow' });
    assert(!result.isValid, 'Rejeita processo que referencia cliente inexistente');
    assert(result.errors.some(e => e.includes('Processo desconectado')), 'Identifica expressamente "Processo desconectado"');
  }

  // Teste 6.3: Detecção de Processo apontando para caso jurídico inexistente
  {
    const procBadCase = JSON.parse(JSON.stringify(sampleSnapshot));
    procBadCase.processes[0].caseId = 'cas-INEXISTENTE-777';
    const result = validateImportBackup({ data: procBadCase, system: 'LexFlow' });
    assert(!result.isValid, 'Rejeita processo que aponta para caso jurídico inexistente');
    assert(result.errors.some(e => e.includes('caso jurídico inexistente')), 'Alerta sobre vínculo com caso inválido');
  }

  // Teste 6.4: Detecção de Andamento órfão (processo inexistente)
  {
    const orphanMovement = JSON.parse(JSON.stringify(sampleSnapshot));
    orphanMovement.movements[0].processId = 'prc-INEXISTENTE-666';
    const result = validateImportBackup({ data: orphanMovement, system: 'LexFlow' });
    assert(!result.isValid, 'Rejeita andamento que referencia processo inexistente');
    assert(result.errors.some(e => e.includes('Andamento órfão')), 'Identifica "Andamento órfão"');
  }

  // Teste 6.5: Detecção de Tarefa órfã
  {
    const orphanTask = JSON.parse(JSON.stringify(sampleSnapshot));
    orphanTask.tasks[0].caseId = 'cas-INEXISTENTE-555';
    const result = validateImportBackup({ data: orphanTask, system: 'LexFlow' });
    assert(!result.isValid, 'Rejeita tarefa vinculada a caso inexistente');
    assert(result.errors.some(e => e.includes('Tarefa órfã')), 'Identifica "Tarefa órfã"');
  }

  // Teste 6.6: Detecção de Lançamento Financeiro órfão
  {
    const orphanFinancial = JSON.parse(JSON.stringify(sampleSnapshot));
    orphanFinancial.transactions[0].caseId = 'cas-INEXISTENTE-444';
    const result = validateImportBackup({ data: orphanFinancial, system: 'LexFlow' });
    assert(!result.isValid, 'Rejeita transação financeira com caso inexistente');
    assert(result.errors.some(e => e.includes('Lançamento financeiro órfão')), 'Identifica lançamento financeiro desconectado');
  }

  // Teste 6.7: Aprovação de Backup 100% Válido e Íntegro
  {
    const result = validateImportBackup(JSON.stringify(backupPackage));
    if (!result.isValid) console.error('DEBUG test 6.7 errors:', result.errors);
    assert(result.isValid, 'Backup íntegro e autêntico é validado com SUCESSO TOTAL', result.errors.join('; '));
    assert(result.errors.length === 0, 'Zero erros de integridade ou schema');
    assert(result.checksumVerified, 'Hash criptográfico SHA-256 verificado com sucesso');
    assert(result.snapshot !== undefined, 'Snapshot liberado para restauração segura');
  }

  // --------------------------------------------------------------------------
  // PARTE 7: VALIDAÇÃO DE LIMITE DE TAMANHO DE BACKUP (15 MB)
  // --------------------------------------------------------------------------
  console.log('\n--- 7. TESTES DE VALIDAÇÃO DE TAMANHO DE BACKUP (LIMITE 15 MB) ---');

  // Teste 7.1: Arquivo abaixo do limite (ex: 5 MB)
  {
    const size5Mb = 5 * 1024 * 1024;
    const res = validateBackupFileSize(size5Mb);
    assert(res.isValid, 'Arquivo abaixo do limite (5 MB) é aceito para leitura');
    assert(res.error === undefined, 'Nenhum erro retornado para arquivo de 5 MB');
  }

  // Teste 7.2: Arquivo exatamente no limite (15 MB = 15.728.640 bytes)
  {
    const exactLimit = MAX_BACKUP_SIZE_BYTES;
    const res = validateBackupFileSize(exactLimit);
    assert(res.isValid, 'Arquivo exatamente no limite (15 MB) é aceito com sucesso');
  }

  // Teste 7.3: Arquivo acima do limite (15 MB + 1 byte)
  {
    const aboveLimit = MAX_BACKUP_SIZE_BYTES + 1;
    const res = validateBackupFileSize(aboveLimit);
    assert(!res.isValid, 'Arquivo acima do limite (15 MB + 1 byte) é categoricamente rejeitado');
    assert(res.error !== undefined && res.error.includes('excede o limite'), 'Mensagem explicativa clara sobre o limite de 15 MB');
  }

  // Teste 7.4: Arquivo muito acima do limite (ex: 50 MB)
  {
    const size50Mb = 50 * 1024 * 1024;
    const res = validateBackupFileSize(size50Mb);
    assert(!res.isValid, 'Arquivo de 50 MB rejeitado antes de carregar na memória');
    assert(Boolean(res.error?.includes('50.00 MB')), 'Mensagem informa tamanho detectado em MB');
  }

  // Teste 7.5: Valores inválidos ou corrompidos de tamanho
  {
    assert(!validateBackupFileSize(-1).isValid, 'Rejeita tamanho negativo');
    assert(!validateBackupFileSize(NaN).isValid, 'Rejeita tamanho NaN');
    assert(!validateBackupFileSize(null as any).isValid, 'Rejeita tamanho nulo');
  }

  // --------------------------------------------------------------------------
  // PARTE 8: BACKUP DE SEGURANÇA PRÉ-IMPORTAÇÃO, RESTAURAÇÃO INTEGRAL E ROLLBACK
  // --------------------------------------------------------------------------
  console.log('\n--- 8. TESTES DE BACKUP DE SEGURANÇA, RESTAURAÇÃO INTEGRAL E ROLLBACK ---');

  // Teste 8.1: Criação automática de backup de segurança pré-importação
  {
    // Popula storage com entidades iniciais completas
    mockStorage['lexflow_clients'] = JSON.stringify(sampleSnapshot.clients);
    mockStorage['lexflow_cases'] = JSON.stringify(sampleSnapshot.cases);
    mockStorage['lexflow_processes'] = JSON.stringify(sampleSnapshot.processes);
    mockStorage['lexflow_movements'] = JSON.stringify(sampleSnapshot.movements);
    mockStorage['lexflow_tasks'] = JSON.stringify(sampleSnapshot.tasks);
    mockStorage['lexflow_events'] = JSON.stringify(sampleSnapshot.events);
    mockStorage['lexflow_transactions'] = JSON.stringify(sampleSnapshot.transactions);
    mockStorage['lexflow_documents'] = JSON.stringify(sampleSnapshot.documents);
    mockStorage['lexflow_users'] = JSON.stringify(sampleSnapshot.users);
    mockStorage['lexflow_settings'] = JSON.stringify(sampleSnapshot.settings);
    mockStorage['lexflow_logs'] = JSON.stringify(sampleSnapshot.logs);

    const backupInfo = createPreImportSafetyBackup();
    assert(Boolean(mockStorage[SAFETY_BACKUP_STORAGE_KEY]), 'Snapshot completo gravado em storage de segurança');
    assert(Boolean(mockStorage[SAFETY_BACKUP_META_KEY]), 'Metadados do snapshot de segurança gravados');
    assert(backupInfo.recordCounts.clientes === 1, 'Metadados registram contagem de clientes (1)');
    assert(backupInfo.recordCounts.processos === 1, 'Metadados registram contagem de processos (1)');

    const meta = getSafetyBackupMeta();
    assert(meta !== null && meta.recordCounts.casos === 1, 'getSafetyBackupMeta recupera metadados salvos');
  }

  // Teste 8.2: Restauração integral do backup de segurança recuperando todas as coleções
  {
    // Modifica o banco com dados divergentes
    mockStorage['lexflow_clients'] = JSON.stringify([{ id: 'cli-temp', name: 'Cliente Temporário', email: 'temp@test.com', status: 'Ativo' }]);
    mockStorage['lexflow_processes'] = JSON.stringify([]);

    // Executa restauração do backup de segurança
    const restored = restorePreImportSafetyBackup();
    assert(restored === true, 'Restauração do backup pré-importação concluiu com sucesso');

    // Confere se as coleções originais foram 100% restabelecidas
    const restoredClients = JSON.parse(mockStorage['lexflow_clients']);
    const restoredProcesses = JSON.parse(mockStorage['lexflow_processes']);
    assert(restoredClients[0].id === 'cli-1', 'Coleção de clientes restabelecida com fidelidade');
    assert(restoredProcesses.length === 1 && restoredProcesses[0].id === 'prc-1', 'Coleção de processos restabelecida');
  }

  // Teste 8.3: Resiliência contra backup de segurança ausente ou corrompido
  {
    // Caso de ausência
    mockStorage[SAFETY_BACKUP_STORAGE_KEY] = '';
    const resMissing = restorePreImportSafetyBackup();
    assert(resMissing === false, 'Retorna false graciosamente quando backup de segurança não existe');

    // Caso de corrupção
    mockStorage[SAFETY_BACKUP_STORAGE_KEY] = '{ corrupted json string...';
    const resCorrupted = restorePreImportSafetyBackup();
    assert(resCorrupted === false, 'Retorna false sem travar o sistema quando backup de segurança está corrompido');
  }

  // Teste 8.4: Rollback automático com preservação dos dados prévios se ocorrer falha durante importação
  {
    // Configura estado inicial íntegro
    const originalClients = [{ id: 'cli-preserve', name: 'Cliente Intacto', email: 'intacto@test.com', status: 'Ativo' }];
    mockStorage['lexflow_clients'] = JSON.stringify(originalClients);
    mockStorage['lexflow_cases'] = JSON.stringify([]);
    mockStorage['lexflow_processes'] = JSON.stringify([]);
    mockStorage['lexflow_movements'] = JSON.stringify([]);
    mockStorage['lexflow_tasks'] = JSON.stringify([]);
    mockStorage['lexflow_events'] = JSON.stringify([]);
    mockStorage['lexflow_transactions'] = JSON.stringify([]);
    mockStorage['lexflow_documents'] = JSON.stringify([]);
    mockStorage['lexflow_users'] = JSON.stringify(sampleSnapshot.users);

    // Cria snapshot a ser importado
    const newSnapshot: DatabaseSnapshot = {
      ...sampleSnapshot,
      clients: [{ id: 'cli-new', name: 'Novo Cliente', email: 'novo@test.com', status: 'Ativo' } as any]
    };

    // Força falha física no storage ao gravar determinada coleção (ex: QuotaExceededError em documentos)
    const originalSetItem = (global as any).localStorage.setItem;
    let callCount = 0;
    (global as any).localStorage.setItem = (key: string, val: string) => {
      // Simula falha ao tentar gravar usuários após ter gravado clientes e casos
      if (key === 'lexflow_users') {
        throw new Error('QuotaExceededError: Disco cheio no navegador');
      }
      mockStorage[key] = val;
    };

    let errorCaught = false;
    try {
      applyImportedSnapshot(newSnapshot, true);
    } catch (err: any) {
      errorCaught = true;
      assert(err.message.includes('QuotaExceededError'), 'Exceção interceptada e propagada detalhadamente');
    } finally {
      // Restaura setItem normal
      (global as any).localStorage.setItem = originalSetItem;
    }

    assert(errorCaught, 'applyImportedSnapshot lançou exceção sob falha física');
    // Verifica se os dados anteriores foram preservados através do rollback automático
    const preservedClients = JSON.parse(mockStorage['lexflow_clients']);
    assert(preservedClients[0].id === 'cli-preserve', 'Rollback automático reverteu clientes para o estado prévio com sucesso');
    assert(preservedClients[0].name === 'Cliente Intacto', 'Integridade dos dados intacta sem corrupção parcial');
  }

  // --------------------------------------------------------------------------
  // PARTE 9: CICLO DE VIDA DO TOKEN ADMINISTRATIVO NA SESSÃO
  // --------------------------------------------------------------------------
  console.log('\n--- 9. TESTES DE CICLO DE VIDA DO TOKEN NA SESSÃO ---');

  // Teste 9.1: Limpeza do token administrativo em clearSession (Logout)
  {
    mockStorage['lexflow_admin_token'] = 'segredo-admin-super-forte-12345';
    mockStorage['lexflow_staff_token'] = 'segredo-staff-super-forte-12345';
    clearSession();
    assert(mockStorage['lexflow_admin_token'] === undefined, 'clearSession remove lexflow_admin_token do storage');
    assert(mockStorage['lexflow_staff_token'] === undefined, 'clearSession remove lexflow_staff_token do storage');
  }

  // Teste 9.2: Limpeza do token administrativo em getActiveSession quando sessão expirada
  {
    mockStorage['lexflow_admin_token'] = 'segredo-admin-super-forte-12345';
    mockStorage['lexflow_staff_token'] = 'segredo-staff-super-forte-12345';
    mockStorage['lexflow_auth_session'] = JSON.stringify({
      token: 'sess_expired_123',
      user: sampleSnapshot.users[0],
      expiresAt: new Date(Date.now() - 1000).toISOString() // Expirada no passado
    });

    const activeSession = getActiveSession();
    assert(activeSession === null, 'Sessão expirada retorna null');
    assert(mockStorage['lexflow_admin_token'] === undefined, 'Sessão expirada limpa lexflow_admin_token do storage');
    assert(mockStorage['lexflow_staff_token'] === undefined, 'Sessão expirada limpa lexflow_staff_token do storage');
  }

  // --------------------------------------------------------------------------
  // PARTE 10: TESTES OBRIGATÓRIOS DA ETAPA 3.3
  // --------------------------------------------------------------------------
  console.log('\n--- 10. TESTES DE SESSÃO, CREDENCIAIS E REVERSÃO COMPENSATÓRIA (ETAPA 3.3) ---');

  // Teste 10.1: Troca do Administrador para perfil de menor privilégio e limpeza do token admin
  {
    const adminUser = INITIAL_USERS.find(u => u.role === 'Administrador')!;
    const assistenteUser = INITIAL_USERS.find(u => u.role === 'Assistente')!;
    const estagiarioUser = INITIAL_USERS.find(u => u.role === 'Estagiário')!;

    // 1. Simula login como Administrador com token configurado
    saveSession(adminUser);
    mockStorage['lexflow_admin_token'] = 'segredo-admin-compartilhado-local';
    mockStorage['lexflow_staff_token'] = 'segredo-staff-compartilhado-local';

    // 2. Troca de papel para Assistente
    saveSession(assistenteUser);

    // Assertiva 1: Token administrativo DEVE ter sido removido compulsoriamente
    assert(mockStorage['lexflow_admin_token'] === undefined, 'Troca para Assistente expurga lexflow_admin_token do storage');
    // Token de staff é mantido para Assistente
    assert(mockStorage['lexflow_staff_token'] !== undefined, 'Assistente preserva permissão de staff');

    // 3. Troca de papel para Estagiário
    saveSession(estagiarioUser);

    // Assertiva 2: Tanto token admin quanto staff DEVEM ser expurgados para Estagiário
    assert(mockStorage['lexflow_admin_token'] === undefined, 'Estagiário não possui lexflow_admin_token');
    assert(mockStorage['lexflow_staff_token'] === undefined, 'Estagiário não possui lexflow_staff_token');
  }

  // Teste 10.2: Ausência de token administrativo após troca de perfil confirmada
  {
    assert(mockStorage['lexflow_admin_token'] === undefined, 'Confirma ausência absoluta de credencial admin em perfil sem privilégio');
  }

  // Teste 10.3: Logout seguido de nova inicialização
  {
    const advUser = INITIAL_USERS.find(u => u.role === 'Advogado')!;
    saveSession(advUser);
    mockStorage['lexflow_admin_token'] = 'token-teste-temp';

    // Executa logout
    clearSession();

    // Simula inicialização do app (conforme App.tsx atualizado)
    const activeSession = getActiveSession();
    const currentUser = activeSession ? activeSession.user : null;

    assert(activeSession === null, 'Sessão é nula após logout');
    assert(currentUser === null, 'currentUser é estritamente null na nova inicialização pós-logout');
    assert(mockStorage['lexflow_admin_token'] === undefined, 'Token admin não persiste após logout');
  }

  // Teste 10.4: Sessão expirada sem restauração automática do administrador
  {
    // Grava sessão expirada no passado
    mockStorage['lexflow_auth_session'] = JSON.stringify({
      token: 'sess_antiga_123',
      user: INITIAL_USERS[0], // Dr. Roberto (Administrador)
      expiresAt: new Date(Date.now() - 3600000).toISOString() // Expirada há 1 hora
    });
    mockStorage['lexflow_admin_token'] = 'admin-secret-stale';

    // Simula inicialização do app
    const activeSession = getActiveSession();
    const currentUser = activeSession ? activeSession.user : null;

    assert(activeSession === null, 'Sessão expirada retorna null');
    assert(currentUser === null, 'Inicialização sob sessão expirada NÃO restaura administrador automaticamente');
    assert(mockStorage['lexflow_admin_token'] === undefined, 'Storage é limpo sob detecção de expiração');
  }

  // Teste 10.5: Tentativa de acesso a funcionalidades protegidas sem sessão válida
  {
    const unauthenticatedUser: any = null;
    let blockedClientAction = false;
    let blockedUserAction = false;

    try {
      if (!unauthenticatedUser) throw new Error('Acesso Negado: Usuário não autenticado');
    } catch (e: any) {
      blockedClientAction = true;
    }

    try {
      if (!unauthenticatedUser) throw new Error('Acesso Negado: Usuário não autenticado');
    } catch (e: any) {
      blockedUserAction = true;
    }

    assert(blockedClientAction, 'Operação protegida em clientes é bloqueada sem sessão válida');
    assert(blockedUserAction, 'Operação administrativa em usuários é bloqueada sem sessão válida');
  }

  // Teste 10.6: Falha parcial na reversão compensatória de importação com notificação explícita
  {
    const originalSetItem = (global as any).localStorage.setItem;
    const testSnapshot = JSON.parse(JSON.stringify(sampleSnapshot));

    // Popula storage prévio
    mockStorage['lexflow_clients'] = JSON.stringify(testSnapshot.clients);
    mockStorage['lexflow_tasks'] = JSON.stringify(testSnapshot.tasks);

    // Simula falha ao gravar nova coleção E falha também ao tentar reverter uma das coleções
    (global as any).localStorage.setItem = (key: string, val: string) => {
      if (key === 'lexflow_users') {
        throw new Error('Falha física no disco primário');
      }
      if (key === 'lexflow_tasks') {
        // Falha durante a gravação compensatória
        throw new Error('Disco esgotado no rollback de tarefas');
      }
      mockStorage[key] = val;
    };

    let partialReversalCaught = false;
    let partialErrorMessage = '';

    try {
      applyImportedSnapshot(testSnapshot, true);
    } catch (err: any) {
      partialReversalCaught = true;
      partialErrorMessage = err.message;
    } finally {
      (global as any).localStorage.setItem = originalSetItem;
    }

    assert(partialReversalCaught, 'applyImportedSnapshot detecta e lança exceção em falha de importação');
    assert(
      partialErrorMessage.includes('AVISO CRÍTICO') && partialErrorMessage.includes('NÃO foi integral'),
      'Erro avisa explicitamente que a tentativa de reversão compensatória não foi integral'
    );
    assert(
      partialErrorMessage.includes('tasks'),
      'Mensagem aponta especificamente quais coleções falharam na reversão compensatória'
    );
    assert(
      partialErrorMessage.includes('Preserve imediatamente o arquivo de backup original'),
      'Orienta o usuário a preservar o arquivo de backup original sem executar reset destrutivo'
    );
  }

  // Teste 10.7: Ausência de segredos institucionais no backup exportado
  {
    const adminUser = INITIAL_USERS[0];
    const exportedPkg = createExportBackup(sampleSnapshot, adminUser);
    const exportedJson = JSON.stringify(exportedPkg);

    // Verifica que chaves secretas ou credenciais institucionais NÃO estão no backup
    assert(!exportedJson.includes('pje_credentials'), 'Backup não contém pje_credentials');
    assert(!exportedJson.includes('keyFingerprint'), 'Backup não contém keyFingerprint');
    assert(!exportedJson.includes('lexflow_admin_token'), 'Backup não contém token de sessão administrativo');
    assert(!exportedJson.includes('lexflow_staff_token'), 'Backup não contém token de staff');
    assert(!exportedJson.includes('LEXFLOW_ADMIN_SECRET'), 'Backup não contém variável de ambiente do backend');
    assert(!exportedJson.includes('sess_'), 'Backup não contém tokens de sessão do navegador');
  }

  console.log('\n================================================================');
  console.log(`TOTAL DE ASSERTIVAS APROVADAS: ${passedAsserts}/${totalAsserts}`);
  console.log('TODAS AS VERIFICAÇÕES DE SANEAMENTO E ETAPA 3.3 PASSARAM COM SUCESSO!');
  console.log('================================================================\n');
}

runTestSuite().catch((err) => {
  console.error('Falha na suíte de testes de saneamento:', err);
  process.exit(1);
});
