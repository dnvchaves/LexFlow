/**
 * LEXFLOW — GERENCIAMENTO CENTRALIZADO DE AMBIENTE (ETAPA 4.1.40)
 * 
 * Define e resolve de forma segura o ambiente em que o sistema está operando:
 * - 'demo': Ambiente de Demonstração / Homologação (habilita banner e dados simulados).
 * - 'production': Ambiente de Produção real do escritório (dados reais, sem dados fictícios).
 * - 'unknown': Ambiente não especificado ou inválido (comportamento estritamente seguro).
 * 
 * Regra de Segurança: Nenhum valor ausente, vazio ou desconhecido é tratado como 'demo'.
 */

export type AppEnvironment = 'demo' | 'production' | 'unknown';

/**
 * Obtém o valor de uma variável de ambiente compatível com Vite (import.meta.env)
 * e ambientes Node.js (process.env para testes unitários).
 */
export function getRawEnvVar(key: string): string | undefined {
  if (typeof import.meta !== 'undefined' && (import.meta as any).env && (import.meta as any).env[key] !== undefined) {
    const val = String((import.meta as any).env[key]).trim();
    return val.length > 0 ? val : undefined;
  }
  if (typeof process !== 'undefined' && process.env && process.env[key] !== undefined) {
    const val = String(process.env[key]).trim();
    return val.length > 0 ? val : undefined;
  }
  return undefined;
}

/**
 * Identifica o ambiente da aplicação com base estrita na variável VITE_APP_ENV.
 */
export function getAppEnvironment(): AppEnvironment {
  const envVal = (getRawEnvVar('VITE_APP_ENV') || '').toLowerCase().trim();
  if (envVal === 'demo') {
    return 'demo';
  }
  if (envVal === 'production') {
    return 'production';
  }
  return 'unknown';
}

/**
 * Retorna true exclusivamente se o ambiente estiver explicitamente configurado como 'demo'.
 */
export function isDemoEnvironment(): boolean {
  return getAppEnvironment() === 'demo';
}

/**
 * Retorna true exclusivamente se o ambiente estiver explicitamente configurado como 'production'.
 */
export function isProductionEnvironment(): boolean {
  return getAppEnvironment() === 'production';
}

/**
 * Determina se a execução está ocorrendo em ambiente de desenvolvimento local
 * (dev server, execução local ou testes unitários locais), diferenciando-a de builds publicados.
 * Em builds de produção (Vite PROD ou NODE_ENV === 'production'), retorna false.
 */
export function isLocalDevelopment(): boolean {
  if (typeof import.meta !== 'undefined' && (import.meta as any).env) {
    if ((import.meta as any).env.PROD === true) {
      return false;
    }
    if ((import.meta as any).env.DEV === true) {
      return true;
    }
  }
  if (typeof process !== 'undefined' && process.env) {
    if (process.env.NODE_ENV === 'production') {
      return false;
    }
    if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') {
      return true;
    }
  }
  return true;
}

/**
 * Rótulo amigável para exibição em diagnósticos e auditorias.
 */
export function getEnvironmentLabel(): string {
  const env = getAppEnvironment();
  switch (env) {
    case 'demo':
      return 'Demonstração / Homologação';
    case 'production':
      return 'Produção Oficial';
    default:
      return 'Ambiente Não Definido (Modo Seguro)';
  }
}
