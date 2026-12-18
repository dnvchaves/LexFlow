/**
 * LEXFLOW — SCRIPT ADMINISTRATIVO DE PROVISIONAMENTO DO PROPRIETÁRIO
 * ETAPA 4.1.25 — ENDURECIMENTO E SALVAGUARDAS REFORÇADAS (FAIL-CLOSED)
 * 
 * Finalidade:
 * Atribuir a Custom Claim `owner: true` exclusivamente à conta prioritária
 * 'davidvieira.advocacia@gmail.com', preservando eventuais claims legítimas existentes,
 * sob o princípio de Zero-Trust e com checagem rigorosa de projeto, e-mail verificado,
 * conta ativa e confirmação deliberada de linha de comando.
 * 
 * Regras Obrigatórias e Salvaguardas:
 * 1. E-mail-alvo é uma constante interna imutável (PRIORITY_OWNER_EMAIL).
 * 2. Nenhuma gravação ocorre sem `--apply` E `--confirm-email=davidvieira.advocacia@gmail.com`.
 * 3. Validação estrita do projectId ('gen-lang-client-0231897226') antes de qualquer consulta ou alteração.
 * 4. Recusa absoluta de contas desativadas (disabled === true).
 * 5. Recusa de e-mail não verificado ou provedor incompatível com google.com.
 * 6. Preservação integral de claims legítimas existentes ({ ...existingClaims, owner: true }).
 * 7. Modo de simulação (dry-run) é o padrão obrigatório se qualquer condição de gravação faltar.
 * 8. Falha segura (fail-closed) sem vazamento de segredos, tokens ou chaves em logs.
 */

import fs from 'fs';
import path from 'path';
import { initializeApp, getApps, getApp, cert, applicationDefault, App } from 'firebase-admin/app';
import { getAuth, Auth, UserRecord } from 'firebase-admin/auth';

export const EXPECTED_PROJECT_ID = 'gen-lang-client-0231897226';
export const PRIORITY_OWNER_EMAIL = 'davidvieira.advocacia@gmail.com';
export const DISQUALIFIED_EMAILS = Object.freeze([
  'davidnascimento.v@gmail.com'
]);

export interface ValidationResult {
  valid: boolean;
  reason?: string;
  user?: {
    uid: string;
    email: string;
    emailVerified: boolean;
    disabled: boolean;
    providers: string[];
    existingClaims: Record<string, any>;
    targetClaims: Record<string, any>;
  };
}

export interface AdminInitResult {
  success: boolean;
  app?: App;
  auth?: Auth;
  projectId?: string;
  credentialSource?: string;
  error?: string;
}

/**
 * Inicializa o Firebase Admin SDK com verificação estrita de projeto e credenciais.
 * Suporta arquivo de Conta de Serviço dedicado ou Application Default Credentials (ADC)
 * gerenciadas em ambiente confiável (ex.: Google Cloud Shell ou CLI local).
 */
export function initializeAdminSdk(serviceAccountPath?: string): AdminInitResult {
  try {
    const credPath = serviceAccountPath || 
      process.env.FIREBASE_SERVICE_ACCOUNT_KEY || 
      process.env.GOOGLE_APPLICATION_CREDENTIALS;

    const appName = `lexflow-admin-provisioning-${Date.now()}`;

    // Se foi fornecido um caminho explícito de arquivo e ele não existe
    if (serviceAccountPath && !fs.existsSync(serviceAccountPath)) {
      return {
        success: false,
        projectId: EXPECTED_PROJECT_ID,
        error: `O arquivo de credencial especificado em '${serviceAccountPath}' não foi encontrado.`
      };
    }

    // Opção 1: Arquivo de Conta de Serviço explícito em disco
    if (credPath && fs.existsSync(credPath)) {
      let credContent: any;
      try {
        credContent = JSON.parse(fs.readFileSync(credPath, 'utf8'));
      } catch {
        return {
          success: false,
          error: `O arquivo de credencial em '${credPath}' não é um JSON válido.`
        };
      }

      if (credContent.project_id && credContent.project_id !== EXPECTED_PROJECT_ID) {
        return {
          success: false,
          error: `Credencial inválida: a chave aponta para o projeto '${credContent.project_id}', mas o projeto esperado é '${EXPECTED_PROJECT_ID}'. Operação bloqueada.`
        };
      }

      const app = initializeApp({
        credential: cert(credPath),
        projectId: EXPECTED_PROJECT_ID
      }, appName);

      return {
        success: true,
        app,
        auth: getAuth(app),
        projectId: EXPECTED_PROJECT_ID,
        credentialSource: `Service Account File (${path.basename(credPath)})`
      };
    }

    // Opção 2: Application Default Credentials (ADC) canônico (gcloud auth application-default login ou Cloud Shell)
    try {
      const app = initializeApp({
        credential: applicationDefault(),
        projectId: EXPECTED_PROJECT_ID
      }, appName);

      return {
        success: true,
        app,
        auth: getAuth(app),
        projectId: EXPECTED_PROJECT_ID,
        credentialSource: 'Application Default Credentials (ADC)'
      };
    } catch (adcErr: any) {
      return {
        success: false,
        projectId: EXPECTED_PROJECT_ID,
        error: `Credenciais administrativas para o projeto '${EXPECTED_PROJECT_ID}' não encontradas. Configure ADC via 'gcloud auth application-default login' ou defina FIREBASE_SERVICE_ACCOUNT_KEY. Detalhes: ${adcErr.message}`
      };
    }
  } catch (err: any) {
    return {
      success: false,
      error: `Falha ao inicializar Firebase Admin SDK: ${err.message}`
    };
  }
}

/**
 * Calcula a fusão segura de claims, garantindo que claims existentes sejam preservadas
 * e apenas a claim 'owner' seja definida como true.
 */
export function mergeOwnerClaims(existingClaims: Record<string, any> | undefined): Record<string, any> {
  const current = existingClaims ? { ...existingClaims } : {};
  return {
    ...current,
    owner: true
  };
}

/**
 * Validação não destrutiva da conta alvo contra todos os requisitos Zero-Trust.
 * O e-mail-alvo é estritamente comparado com a constante imutável PRIORITY_OWNER_EMAIL.
 */
export function validateTargetAccount(user: UserRecord): ValidationResult {
  const normalizedUserEmail = (user.email || '').trim().toLowerCase();
  const normalizedExpected = PRIORITY_OWNER_EMAIL.trim().toLowerCase();

  // 1. Verificação de correspondência exata do e-mail prioritário (imutável)
  if (normalizedUserEmail !== normalizedExpected) {
    return {
      valid: false,
      reason: `E-mail informado ('${user.email}') não corresponde à conta prioritária exclusiva autorizada ('${PRIORITY_OWNER_EMAIL}').`
    };
  }

  // 2. Verificação de contas desqualificadas
  if (DISQUALIFIED_EMAILS.includes(normalizedUserEmail)) {
    return {
      valid: false,
      reason: `A conta '${user.email}' está expressamente desqualificada e não pode receber a titularidade de proprietário.`
    };
  }

  // 3. Verificação de usuário ativo (não desativado/suspenso)
  if (user.disabled === true) {
    return {
      valid: false,
      reason: `A conta '${user.email}' está desativada (disabled === true) no Firebase Authentication. Não é permitido provisionar conta desativada.`
    };
  }

  // 4. Verificação de e-mail confirmado no Firebase Auth
  if (user.emailVerified !== true) {
    return {
      valid: false,
      reason: `A conta '${user.email}' possui email_verified = false. Por regra Zero-Trust e exigência do firestore.rules, o e-mail deve estar verificado pelo provedor.`
    };
  }

  // 5. Verificação de provedor Google
  const providers = (user.providerData || []).map(p => p.providerId);
  if (!providers.includes('google.com')) {
    return {
      valid: false,
      reason: `A conta '${user.email}' não está vinculada ao provedor oficial 'google.com'. Provedores encontrados: ${providers.join(', ') || 'nenhum'}.`
    };
  }

  const existingClaims = (user.customClaims || {}) as Record<string, any>;
  const targetClaims = mergeOwnerClaims(existingClaims);

  return {
    valid: true,
    user: {
      uid: user.uid,
      email: user.email!,
      emailVerified: user.emailVerified,
      disabled: user.disabled,
      providers,
      existingClaims,
      targetClaims
    }
  };
}

/**
 * Procedimento de auditoria e provisionamento endurecido.
 * A gravação exige expressamente:
 * 1. options.apply === true
 * 2. options.confirmEmail === PRIORITY_OWNER_EMAIL
 * 3. Validação do projectId da instância Admin
 * 4. Validação completa de conta e de claims
 */
export async function runProvisioningFlow(options: {
  apply?: boolean;
  confirmEmail?: string;
  serviceAccountPath?: string;
  authInstance?: Auth; // Injeção de dependência para testes
}): Promise<{
  success: boolean;
  dryRun: boolean;
  message: string;
  details?: any;
}> {
  // Salvaguarda 1: Exige que ambas as condições de gravação estejam presentes e válidas
  const isApplyRequested = options.apply === true;
  const isEmailConfirmationValid = options.confirmEmail?.trim().toLowerCase() === PRIORITY_OWNER_EMAIL.toLowerCase();
  
  // O modo de gravação efetiva exige AMBAS as condições; caso falte alguma, opera estritamente em simulação (dryRun: true)
  const isExecutionMode = isApplyRequested && isEmailConfirmationValid;
  const isDryRun = !isExecutionMode;

  let adminAuth = options.authInstance;

  if (!adminAuth) {
    const initRes = initializeAdminSdk(options.serviceAccountPath);
    if (!initRes.success || !initRes.auth) {
      return {
        success: false,
        dryRun: isDryRun,
        message: 'Falha nos pré-requisitos administrativos de inicialização.',
        details: { error: initRes.error, projectId: initRes.projectId }
      };
    }
    adminAuth = initRes.auth;
  }

  // Salvaguarda 2: Verificação do projectId efetivo da instância do Firebase Admin SDK
  const effectiveProjectId = adminAuth.app?.options?.projectId;
  if (effectiveProjectId !== EXPECTED_PROJECT_ID) {
    return {
      success: false,
      dryRun: isDryRun,
      message: `Projeto Firebase divergente: a instância do Admin SDK está vinculada a '${effectiveProjectId || 'indefinido'}', mas o projeto esperado é '${EXPECTED_PROJECT_ID}'. Operação abortada por segurança.`,
      details: { effectiveProjectId, expectedProjectId: EXPECTED_PROJECT_ID }
    };
  }

  // Salvaguarda 3: Busca segura exclusivamente da conta prioritária imutável
  let user: UserRecord;
  try {
    user = await adminAuth.getUserByEmail(PRIORITY_OWNER_EMAIL);
  } catch (err: any) {
    if (err.code === 'auth/user-not-found') {
      return {
        success: false,
        dryRun: isDryRun,
        message: `A conta prioritária '${PRIORITY_OWNER_EMAIL}' não foi encontrada no Firebase Authentication do projeto '${EXPECTED_PROJECT_ID}'. A conta precisa realizar o primeiro login no aplicativo antes do provisionamento.`,
        details: { code: err.code }
      };
    }
    if (err.message && err.message.includes('255159436861')) {
      return {
        success: false,
        dryRun: isDryRun,
        message: `Falha de autorização cross-project (IAM / ADC): As credenciais do ambiente atual pertencem ao projeto hospedeiro '255159436861', e não possuem autorização sobre o projeto alvo '${EXPECTED_PROJECT_ID}'. Execute a consulta em um terminal local ou Google Cloud Shell autenticado no projeto '${EXPECTED_PROJECT_ID}'.`,
        details: { code: err.code, expectedProjectId: EXPECTED_PROJECT_ID }
      };
    }
    return {
      success: false,
      dryRun: isDryRun,
      message: `Erro ao consultar usuário no Firebase Authentication: ${err.message}`,
      details: { code: err.code }
    };
  }

  // Salvaguarda 4: Validação estrita da conta
  const validation = validateTargetAccount(user);
  if (!validation.valid || !validation.user) {
    return {
      success: false,
      dryRun: isDryRun,
      message: `Validação de segurança reprovada: ${validation.reason}`,
      details: { email: user.email, emailVerified: user.emailVerified, disabled: user.disabled }
    };
  }

  // Salvaguarda 5: Modo de simulação (padrão) ou Recusa de Gravação
  if (isDryRun) {
    // Se o usuário solicitou gravação (--apply), mas falhou na confirmação literal, recusa com erro explícito
    if (isApplyRequested && !isEmailConfirmationValid) {
      return {
        success: false,
        dryRun: true,
        message: `GRAVAÇÃO RECUSADA: O argumento --apply foi informado, mas a confirmação literal de segurança (--confirm-email=${PRIORITY_OWNER_EMAIL}) está ausente ou divergente. Nenhuma gravação foi permitida.`,
        details: {
          providedConfirmation: options.confirmEmail || null,
          requiredConfirmation: PRIORITY_OWNER_EMAIL
        }
      };
    }

    // Caso contrário, é uma simulação intencional padrão (sem --apply)
    return {
      success: true,
      dryRun: true,
      message: `[SIMULAÇÃO / DRY-RUN] Validações aprovadas. Nenhuma claim foi gravada. Motivo do dry-run: Execução padrão em modo de simulação (flag --apply não informada).`,
      details: {
        uid: validation.user.uid,
        email: validation.user.email,
        emailVerified: validation.user.emailVerified,
        disabled: validation.user.disabled,
        providers: validation.user.providers,
        existingClaims: validation.user.existingClaims,
        plannedClaims: validation.user.targetClaims
      }
    };
  }

  // Salvaguarda 6: Execução de gravação estritamente autorizada
  try {
    await adminAuth.setCustomUserClaims(validation.user.uid, validation.user.targetClaims);
    return {
      success: true,
      dryRun: false,
      message: `[PROVISIONAMENTO CONCLUÍDO] Custom Claim 'owner: true' atribuída com sucesso à conta '${PRIORITY_OWNER_EMAIL}'.`,
      details: {
        uid: validation.user.uid,
        email: validation.user.email,
        updatedClaims: validation.user.targetClaims
      }
    };
  } catch (err: any) {
    return {
      success: false,
      dryRun: false,
      message: `Falha ao gravar Custom Claims no Firebase Authentication: ${err.message}`,
      details: { code: err.code }
    };
  }
}

// Execução via linha de comando
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const isApply = args.includes('--apply');
  
  // Extrai confirmação de e-mail: --confirm-email=<email>
  const confirmArg = args.find(a => a.startsWith('--confirm-email='));
  const confirmEmail = confirmArg ? confirmArg.split('=')[1] : undefined;

  const isExecutionPermitted = isApply && confirmEmail === PRIORITY_OWNER_EMAIL;

  console.log('================================================================');
  console.log('LEXFLOW — SCRIPT ADMINISTRATIVO DE PROVISIONAMENTO DE PROPRIETÁRIO');
  console.log(`Projeto Alvo: ${EXPECTED_PROJECT_ID}`);
  console.log(`Conta Prioritária Imutável: ${PRIORITY_OWNER_EMAIL}`);
  console.log(`Modo: ${isExecutionPermitted ? 'APLICAÇÃO REAL (--apply + confirmação válida)' : 'SIMULAÇÃO SEGURA (DRY-RUN)'}`);
  if (isApply && !isExecutionPermitted) {
    console.log(`❌ BLOQUEIO DE SEGURANÇA: --apply foi informado mas a confirmação literal (--confirm-email=${PRIORITY_OWNER_EMAIL}) não confere. Gravação categoricamente RECUSADA.`);
  }
  console.log('================================================================\n');

  runProvisioningFlow({ 
    apply: isApply,
    confirmEmail
  }).then(result => {
    console.log(`Resultado: ${result.success ? 'SUCESSO' : 'FALHA'}`);
    console.log(`Mensagem: ${result.message}`);
    if (result.details) {
      console.log('Detalhes:', JSON.stringify(result.details, null, 2));
    }
    process.exit(result.success ? 0 : 1);
  }).catch(err => {
    console.error('Erro inesperado na execução:', err);
    process.exit(1);
  });
}
