import fs from 'fs';
import path from 'path';

function runStaticValidationSuite() {
  console.log('================================================================');
  console.log('LEXFLOW — ETAPA 4.1.17: AUDITORIA ESTÁTICA DO BLUEPRINT E REGRAS HARDENED');
  console.log('Alvos: firebase-blueprint.json e firestore.rules');
  console.log('================================================================\n');

  // 1. Validar firebase-blueprint.json
  const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
  if (!fs.existsSync(blueprintPath)) {
    console.error('❌ [FAIL] Arquivo firebase-blueprint.json não encontrado.');
    process.exit(1);
  }
  const blueprintRaw = fs.readFileSync(blueprintPath, 'utf8');
  let blueprint: any;
  try {
    blueprint = JSON.parse(blueprintRaw);
    console.log('✅ [PASS] firebase-blueprint.json é um JSON válido.');
  } catch (err: any) {
    console.error('❌ [FAIL] Erro de sintaxe JSON no firebase-blueprint.json:', err.message);
    process.exit(1);
  }

  // Verificar seção entities e firestore
  const entities = blueprint.entities || {};
  const firestorePaths = blueprint.firestore || {};

  const requiredEntities = [
    'User', 'Client', 'CaseFolder', 'Process', 'ProcessMovement',
    'ClientPortalLink', 'Task', 'CalendarEvent', 'FinancialTransaction',
    'Notification', 'AuditLog', 'OfficeSettings'
  ];

  let entitiesPassed = 0;
  for (const ent of requiredEntities) {
    if (entities[ent] && entities[ent].properties && entities[ent].required) {
      entitiesPassed++;
      console.log(`  ✅ [PASS] Entidade mapeada no blueprint: ${ent}`);
    } else {
      console.error(`  ❌ [FAIL] Entidade ausente ou incompleta no blueprint: ${ent}`);
    }
  }

  // Verificar classificações de segurança nos paths
  let securityMetaPassed = 0;
  const pathsToCheck = Object.keys(firestorePaths);
  for (const p of pathsToCheck) {
    if (firestorePaths[p].securityClassification && firestorePaths[p].accessChannel) {
      securityMetaPassed++;
    } else {
      console.error(`  ❌ [FAIL] Path ${p} sem metadados de segurança completos.`);
    }
  }
  console.log(`  ✅ [PASS] Metadados de segurança e canal de acesso presentes em ${securityMetaPassed}/${pathsToCheck.length} caminhos do Firestore.`);

  // 2. Validar firestore.rules
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  if (!fs.existsSync(rulesPath)) {
    console.error('❌ [FAIL] Arquivo firestore.rules não encontrado.');
    process.exit(1);
  }
  const rulesContent = fs.readFileSync(rulesPath, 'utf8');

  const hasVersionHeader = rulesContent.includes("rules_version = '2';");
  const hasCloudFirestoreService = rulesContent.includes("service cloud.firestore");
  const hasNoPermissiveForks = !rulesContent.includes(": if true;");
  const hasCatchAllDeny = rulesContent.includes("match /{document=**}") && rulesContent.includes("allow read, write: if false;");
  const hasAuditImmutability = rulesContent.includes("match /audit_logs/{logId}") && rulesContent.includes("allow update, delete: if false;");
  const hasNoExcludedFeatureRules = !/match \/(pje_credentials|pje_tracking_rules|datajud_sync_records|documents)\//.test(rulesContent);
  const hasOwnerVerification = rulesContent.includes("function isOwner()");
  const hasCustomClaimCheck = rulesContent.includes("request.auth.token.owner == true");
  const hasEmailVerifiedCheck = rulesContent.includes("request.auth.token.email_verified == true");
  const hasCanonicalOwnerEmailCheck = rulesContent.includes("request.auth.token.email == 'davidvieira.advocacia@gmail.com'");
  const hasNoLegacyRoleSpoofing = !rulesContent.includes("request.auth.token.role == 'Administrador'");
  const hasNoHardcodedUid = !rulesContent.includes("lexflow_owner_uid");

  console.log('\n--- VERIFICAÇÃO ESTRUTURAL DAS REGRAS DO FIRESTORE (HARDENING) ---');
  console.log(`  ${hasVersionHeader ? '✅ [PASS]' : '❌ [FAIL]'} rules_version = '2' declarado`);
  console.log(`  ${hasCloudFirestoreService ? '✅ [PASS]' : '❌ [FAIL]'} Serviço cloud.firestore declarado`);
  console.log(`  ${hasOwnerVerification ? '✅ [PASS]' : '❌ [FAIL]'} Função isOwner() declarada`);
  console.log(`  ${hasCustomClaimCheck ? '✅ [PASS]' : '❌ [FAIL]'} Validação estrita por Custom Claim criptográfica (token.owner == true)`);
  console.log(`  ${hasEmailVerifiedCheck ? '✅ [PASS]' : '❌ [FAIL]'} Validação de e-mail verificado (token.email_verified == true)`);
  console.log(`  ${hasCanonicalOwnerEmailCheck ? '✅ [PASS]' : '❌ [FAIL]'} Validação do e-mail prioritário exato no token`);
  console.log(`  ${hasNoLegacyRoleSpoofing ? '✅ [PASS]' : '❌ [FAIL]'} Remoção de brecha de role="Administrador" client-side (spoofing eliminado)`);
  console.log(`  ${hasNoHardcodedUid ? '✅ [PASS]' : '❌ [FAIL]'} Remoção de UID estático hardcoded`);
  console.log(`  ${hasNoExcludedFeatureRules ? '✅ [PASS]' : '❌ [FAIL]'} Sem regras para funcionalidades excluídas (PJe, DataJud, documentos): default deny cobre essas coleções`);
  console.log(`  ${hasAuditImmutability ? '✅ [PASS]' : '❌ [FAIL]'} Imutabilidade de auditoria declarada (update/delete false)`);
  console.log(`  ${hasCatchAllDeny ? '✅ [PASS]' : '❌ [FAIL]'} Catch-all /{document=**} com default deny configurado`);
  console.log(`  ${hasNoPermissiveForks ? '✅ [PASS]' : '❌ [FAIL]'} Ausência de cláusulas permissivas incondicionais (if true)`);

  // 3. Verificar cobertura das coleções do blueprint em firestore.rules
  console.log('\n--- CONFORMIDADE ENTRE BLUEPRINT E FIRESTORE.RULES ---');
  const collectionMatches = [
    'users', 'clients', 'cases', 'processes', 'movements', 'tasks',
    'calendar_events', 'financial_transactions', 'portal_links',
    'notifications', 'office_settings', 'honorarium_contracts', 'audit_logs'
  ];

  let collectionsMapped = 0;
  for (const col of collectionMatches) {
    if (rulesContent.includes(`match /${col}/`)) {
      collectionsMapped++;
      console.log(`  ✅ [PASS] Coleção '${col}' protegida explicitamente em firestore.rules`);
    } else {
      console.error(`  ❌ [FAIL] Coleção '${col}' não possui regra explícita em firestore.rules`);
    }
  }

  const structuralChecksPassed = [
    hasVersionHeader, hasCloudFirestoreService, hasOwnerVerification,
    hasCustomClaimCheck, hasEmailVerifiedCheck, hasCanonicalOwnerEmailCheck, hasNoLegacyRoleSpoofing,
    hasNoHardcodedUid, hasNoExcludedFeatureRules, hasAuditImmutability,
    hasCatchAllDeny, hasNoPermissiveForks
  ].filter(Boolean).length;

  const allPassed = (entitiesPassed === requiredEntities.length) &&
                    (securityMetaPassed === pathsToCheck.length) &&
                    (structuralChecksPassed === 12) &&
                    (collectionsMapped === collectionMatches.length);

  console.log('\n================================================================');
  console.log(`TOTAL: ${entitiesPassed + securityMetaPassed + collectionsMapped + structuralChecksPassed} VERIFICAÇÕES ESTÁTICAS EXECUTADAS`);
  if (allPassed) {
    console.log('STATUS: AUDITORIA ESTÁTICA E HARDENING 100% HOMOLOGADOS COM SUCESSO!');
  } else {
    console.error('STATUS: FALHA NA VALIDAÇÃO ESTÁTICA');
    process.exit(1);
  }
  console.log('================================================================');
}

runStaticValidationSuite();

