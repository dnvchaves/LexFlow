import { initializeApp, getApps, getApp } from 'firebase/app';
import { 
  getAuth, 
  GoogleAuthProvider, 
  signInWithPopup, 
  signOut as firebaseSignOut,
  onAuthStateChanged,
  User as FirebaseUser,
  IdTokenResult
} from 'firebase/auth';
import { getFirestore, Firestore } from 'firebase/firestore';

import { getRawEnvVar, getAppEnvironment, isLocalDevelopment } from './appEnv';

// Carrega as configurações de fallback do applet geradas na etapa de provisionamento
import fallbackFirebaseConfig from '../../firebase-applet-config.json';

export interface ResolvedFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  firestoreDatabaseId: string;
  appId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
  source: 'env' | 'fallback';
}

/**
 * Resolve a configuração oficial do Firebase com política de segurança estrita (Etapa 4.1.40.1):
 * 
 * 1. AMBIENTE DE DEMONSTRAÇÃO (VITE_APP_ENV === 'demo'):
 *    - Exige todas as variáveis VITE_FIREBASE_* obrigatórias.
 *    - Bloqueia terminantemente qualquer fallback para firebase-applet-config.json.
 * 
 * 2. AMBIENTE DE PRODUÇÃO (VITE_APP_ENV === 'production'):
 *    - Exige todas as variáveis VITE_FIREBASE_* obrigatórias.
 *    - Bloqueia terminantemente qualquer fallback para firebase-applet-config.json.
 * 
 * 3. BUILDS PUBLICADOS (isLocalDevelopment() === false):
 *    - Bloqueia fallback automático caso o ambiente seja ausente ou inválido.
 * 
 * 4. DESENVOLVIMENTO LOCAL (isLocalDevelopment() === true && VITE_APP_ENV não é demo/prod):
 *    - Permite firebase-applet-config.json exclusivamente se nenhuma variável conflitante/parcial for fornecida.
 *    - Se houver configuração parcial por variáveis, aborta e exige configuração completa.
 */
export function resolveFirebaseConfig(): ResolvedFirebaseConfig {
  const env = getAppEnvironment();
  const isLocal = isLocalDevelopment();

  const envApiKey = getRawEnvVar('VITE_FIREBASE_API_KEY');
  const envAuthDomain = getRawEnvVar('VITE_FIREBASE_AUTH_DOMAIN');
  const envProjectId = getRawEnvVar('VITE_FIREBASE_PROJECT_ID');
  const envDatabaseId = getRawEnvVar('VITE_FIREBASE_DATABASE_ID');
  const envAppId = getRawEnvVar('VITE_FIREBASE_APP_ID');
  const envStorageBucket = getRawEnvVar('VITE_FIREBASE_STORAGE_BUCKET');
  const envMessagingSenderId = getRawEnvVar('VITE_FIREBASE_MESSAGING_SENDER_ID');
  const envOAuthClientId = getRawEnvVar('VITE_FIREBASE_OAUTH_CLIENT_ID');

  const anyEnvVarSet = Boolean(
    envApiKey || envAuthDomain || envProjectId || envDatabaseId || envAppId ||
    envStorageBucket || envMessagingSenderId || envOAuthClientId
  );

  // 1. AMBIENTE DE DEMONSTRAÇÃO
  if (env === 'demo') {
    const missing: string[] = [];
    if (!envApiKey) missing.push('VITE_FIREBASE_API_KEY');
    if (!envAuthDomain) missing.push('VITE_FIREBASE_AUTH_DOMAIN');
    if (!envProjectId) missing.push('VITE_FIREBASE_PROJECT_ID');
    if (!envDatabaseId) missing.push('VITE_FIREBASE_DATABASE_ID');
    if (!envAppId) missing.push('VITE_FIREBASE_APP_ID');

    if (missing.length > 0) {
      throw new Error(
        `[LexFlow Firebase] Erro crítico no Ambiente de Demonstração: Parâmetros obrigatórios ausentes: ${missing.join(', ')}. ` +
        `O fallback para firebase-applet-config.json é terminantemente proibido no Ambiente de Demonstração para evitar conexões acidentais.`
      );
    }

    return {
      apiKey: envApiKey!,
      authDomain: envAuthDomain!,
      projectId: envProjectId!,
      firestoreDatabaseId: envDatabaseId!,
      appId: envAppId!,
      storageBucket: envStorageBucket || `${envProjectId}.firebasestorage.app`,
      messagingSenderId: envMessagingSenderId || '',
      oAuthClientId: envOAuthClientId || '',
      source: 'env'
    };
  }

  // 2. AMBIENTE DE PRODUÇÃO
  if (env === 'production') {
    const missing: string[] = [];
    if (!envApiKey) missing.push('VITE_FIREBASE_API_KEY');
    if (!envAuthDomain) missing.push('VITE_FIREBASE_AUTH_DOMAIN');
    if (!envProjectId) missing.push('VITE_FIREBASE_PROJECT_ID');
    if (!envDatabaseId) missing.push('VITE_FIREBASE_DATABASE_ID');
    if (!envAppId) missing.push('VITE_FIREBASE_APP_ID');

    if (missing.length > 0) {
      throw new Error(
        `[LexFlow Firebase] Erro crítico no Ambiente de Produção: Parâmetros obrigatórios ausentes: ${missing.join(', ')}. ` +
        `O fallback para firebase-applet-config.json é terminantemente proibido no Ambiente de Produção para garantir o isolamento total dos dados reais.`
      );
    }

    return {
      apiKey: envApiKey!,
      authDomain: envAuthDomain!,
      projectId: envProjectId!,
      firestoreDatabaseId: envDatabaseId!,
      appId: envAppId!,
      storageBucket: envStorageBucket || `${envProjectId}.firebasestorage.app`,
      messagingSenderId: envMessagingSenderId || '',
      oAuthClientId: envOAuthClientId || '',
      source: 'env'
    };
  }

  // 3. AMBIENTE DESCONHECIDO OU NÃO ESPECIFICADO
  // Se for um build publicado/produção, bloqueia fallback automático
  if (!isLocal) {
    throw new Error(
      `[LexFlow Firebase] Erro de configuração em build publicado: VITE_APP_ENV não está definido como 'demo' ou 'production'. ` +
      `Em ambientes publicados, a definição explícita do ambiente e suas respectivas variáveis de conexão Firebase são obrigatórias. Fallback bloqueado.`
    );
  }

  // Se estiver em desenvolvimento local mas alguma variável de ambiente tiver sido definida (configuração parcial/conflitante)
  if (anyEnvVarSet) {
    const missing: string[] = [];
    if (!envApiKey) missing.push('VITE_FIREBASE_API_KEY');
    if (!envAuthDomain) missing.push('VITE_FIREBASE_AUTH_DOMAIN');
    if (!envProjectId) missing.push('VITE_FIREBASE_PROJECT_ID');
    if (!envDatabaseId) missing.push('VITE_FIREBASE_DATABASE_ID');
    if (!envAppId) missing.push('VITE_FIREBASE_APP_ID');

    if (missing.length > 0) {
      throw new Error(
        `[LexFlow Firebase] Configuração parcial de variáveis detectada em desenvolvimento local: ${missing.join(', ')} ausentes. ` +
        `Para utilizar variáveis de ambiente, forneça todos os parâmetros obrigatórios. O fallback silencioso foi bloqueado por segurança.`
      );
    }

    return {
      apiKey: envApiKey!,
      authDomain: envAuthDomain!,
      projectId: envProjectId!,
      firestoreDatabaseId: envDatabaseId!,
      appId: envAppId!,
      storageBucket: envStorageBucket || `${envProjectId}.firebasestorage.app`,
      messagingSenderId: envMessagingSenderId || '',
      oAuthClientId: envOAuthClientId || '',
      source: 'env'
    };
  }

  // 4. DESENVOLVIMENTO LOCAL PURO (sem variáveis e sem ambiente publicado configurado)
  const fallback = fallbackFirebaseConfig as any;
  if (!fallback || !fallback.apiKey || !fallback.projectId || !fallback.appId) {
    throw new Error(
      `[LexFlow Firebase] Arquivo de fallback firebase-applet-config.json inválido ou incompleto.`
    );
  }

  return {
    apiKey: fallback.apiKey,
    authDomain: fallback.authDomain || `${fallback.projectId}.firebaseapp.com`,
    projectId: fallback.projectId,
    firestoreDatabaseId: fallback.firestoreDatabaseId || '(default)',
    appId: fallback.appId,
    storageBucket: fallback.storageBucket || `${fallback.projectId}.firebasestorage.app`,
    messagingSenderId: fallback.messagingSenderId || '',
    measurementId: fallback.measurementId || '',
    oAuthClientId: fallback.oAuthClientId || '',
    recaptchaSiteKey: fallback.recaptchaSiteKey || '',
    source: 'fallback'
  };
}

/**
 * Inicialização controlada da instância do Firebase,
 * impedindo a reutilização acidental de instâncias de outros projetos.
 */
export function getOrInitializeFirebaseApp(config: ResolvedFirebaseConfig) {
  const existingApps = getApps();
  if (existingApps.length === 0) {
    return initializeApp(config);
  }

  const existingApp = getApp();
  const existingProjectId = existingApp.options.projectId;

  if (existingProjectId && existingProjectId !== config.projectId) {
    throw new Error(
      `[LexFlow Firebase] Conflito crítico de instâncias Firebase: Foi detectada uma instância ativa vinculada ao projeto '${existingProjectId}', ` +
      `enquanto a configuração do ambiente atual exige o projeto '${config.projectId}'. A reutilização de instâncias entre projetos distintos é proibida.`
    );
  }

  return existingApp;
}

// Configuração resolvida
export const resolvedFirebaseConfig = resolveFirebaseConfig();

// Inicialização idempotente do Firebase Client SDK com checagem de projeto
export const firebaseApp = getOrInitializeFirebaseApp(resolvedFirebaseConfig);
export const auth = getAuth(firebaseApp);

// Inicialização oficial do Cloud Firestore vinculado ao databaseId configurado
export const db: Firestore = resolvedFirebaseConfig.firestoreDatabaseId && resolvedFirebaseConfig.firestoreDatabaseId !== '(default)'
  ? getFirestore(firebaseApp, resolvedFirebaseConfig.firestoreDatabaseId)
  : getFirestore(firebaseApp);


export interface AuthAuthorizationState {
  isAuthenticated: boolean;
  isOwner: boolean;
  emailVerified: boolean;
  uid: string | null;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  claims: Record<string, any>;
}

/**
 * Traduz erros do Firebase Authentication para mensagens claras em português,
 * evitando expor stack traces ou detalhes sensíveis ao usuário.
 */
export function formatAuthErrorMessage(error: any): string {
  if (!error) return 'Ocorreu um erro desconhecido durante a autenticação.';

  const code = error.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'A janela de autenticação do Google foi fechada antes da conclusão do login.';
    case 'auth/cancelled-popup-request':
      return 'A solicitação de login foi cancelada porque outra tentativa foi iniciada.';
    case 'auth/popup-blocked':
      return 'A janela pop-up de login foi bloqueada pelo navegador. Permita pop-ups para autenticar.';
    case 'auth/network-request-failed':
      return 'Falha na conexão de rede com o serviço de autenticação do Google. Verifique sua conexão à internet.';
    case 'auth/unauthorized-domain':
      return 'O domínio atual não está autorizado para autenticação no console do Firebase.';
    case 'auth/operation-not-allowed':
      return 'O provedor de login com Google ainda não está ativado no projeto Firebase.';
    case 'auth/account-exists-with-different-credential':
      return 'Já existe uma conta cadastrada com este e-mail utilizando outro método de autenticação.';
    default:
      return error.message || 'Falha ao autenticar com o Google. Tente novamente.';
  }
}

/**
 * Inicia o fluxo de autenticação com o provedor oficial Google via Popup.
 */
export async function loginWithGoogle(): Promise<FirebaseUser> {
  const provider = new GoogleAuthProvider();
  // Solicita permissões básicas de perfil e e-mail
  provider.addScope('profile');
  provider.addScope('email');
  provider.setCustomParameters({
    prompt: 'select_account'
  });

  const credential = await signInWithPopup(auth, provider);
  return credential.user;
}

/**
 * Realiza o encerramento da sessão real no Firebase Auth.
 */
export async function logoutUser(): Promise<void> {
  await firebaseSignOut(auth);
}

/**
 * Avalia o token e as Custom Claims criptográficas do usuário autenticado.
 * NÃO concede nem simula privilégios: verifica estritamente o que foi emitido pelo Firebase.
 */
export async function evaluateUserClaims(user: FirebaseUser | null): Promise<AuthAuthorizationState> {
  if (!user) {
    return {
      isAuthenticated: false,
      isOwner: false,
      emailVerified: false,
      uid: null,
      email: null,
      displayName: null,
      photoURL: null,
      claims: {}
    };
  }

  // Força atualização de token para refletir claims recém-atribuídas sem delay
  const tokenResult: IdTokenResult = await user.getIdTokenResult(true);
  const claims = tokenResult.claims || {};
  
  // A autorização de proprietário exige cumulativamente:
  // 1. Custom Claim canônica owner: true emitida pelo Firebase
  // 2. E-mail verificado (emailVerified === true)
  // 3. Correspondência exata com o e-mail prioritário 'davidvieira.advocacia@gmail.com'
  // 4. Rejeição incondicional da conta não autorizada 'davidnascimento.v@gmail.com'
  const emailLower = (user.email || '').toLowerCase().trim();
  const isUnauthorized = emailLower === 'davidnascimento.v@gmail.com';
  const isOwner = Boolean(
    !isUnauthorized &&
    claims.owner === true && 
    user.emailVerified === true &&
    emailLower === 'davidvieira.advocacia@gmail.com'
  );

  return {
    isAuthenticated: true,
    isOwner,
    emailVerified: user.emailVerified,
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
    claims
  };
}

/**
 * Monitora o ciclo de vida da autenticação através do observador nativo.
 */
export function subscribeToAuthState(callback: (user: FirebaseUser | null) => void) {
  return onAuthStateChanged(auth, callback);
}
