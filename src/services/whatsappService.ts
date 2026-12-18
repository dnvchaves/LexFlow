/**
 * LexFlow - Utilitários de Integração com WhatsApp
 * Normalização de telefones, sanitização de mensagens Unicode e geração de links diretos
 * para WhatsApp Web e API oficial (sem o bug de redirecionamento do wa.me que corrompe emojis).
 */

export interface PhoneValidationResult {
  isValid: boolean;
  cleanDigits: string;
  formattedInternational: string; // Ex: "5531988887777"
  displayFormat: string; // Ex: "+55 (31) 98888-7777"
  errorMessage?: string;
}

/**
 * Normaliza e valida um telefone brasileiro ou internacional.
 * Não presume DDD caso não tenha sido informado.
 */
export function normalizeAndValidatePhone(phone: string | undefined | null): PhoneValidationResult {
  if (!phone || !phone.trim()) {
    return {
      isValid: false,
      cleanDigits: '',
      formattedInternational: '',
      displayFormat: '',
      errorMessage: 'Número de WhatsApp do cliente não informado.'
    };
  }

  const rawDigits = phone.replace(/\D/g, '');

  if (!rawDigits) {
    return {
      isValid: false,
      cleanDigits: '',
      formattedInternational: '',
      displayFormat: phone,
      errorMessage: 'Número inválido. Insira apenas números com DDD.'
    };
  }

  // Já começa com código do Brasil (55)
  if (rawDigits.startsWith('55')) {
    const without55 = rawDigits.slice(2);
    if (without55.length === 10 || without55.length === 11) {
      const ddd = without55.slice(0, 2);
      const num = without55.slice(2);
      const dddNum = parseInt(ddd, 10);
      if (dddNum < 11 || dddNum > 99) {
        return {
          isValid: false,
          cleanDigits: rawDigits,
          formattedInternational: '',
          displayFormat: phone,
          errorMessage: `DDD (${ddd}) é inválido.`
        };
      }
      return {
        isValid: true,
        cleanDigits: rawDigits,
        formattedInternational: rawDigits,
        displayFormat: `+55 (${ddd}) ${num.length === 9 ? num.slice(0, 5) + '-' + num.slice(5) : num.slice(0, 4) + '-' + num.slice(4)}`
      };
    }
  }

  // Telefone nacional brasileiro padrão (DDD de 2 dígitos + 8 ou 9 dígitos)
  if (rawDigits.length === 10 || rawDigits.length === 11) {
    const ddd = rawDigits.slice(0, 2);
    const num = rawDigits.slice(2);
    const dddNum = parseInt(ddd, 10);
    if (dddNum < 11 || dddNum > 99) {
      return {
        isValid: false,
        cleanDigits: rawDigits,
        formattedInternational: '',
        displayFormat: phone,
        errorMessage: `DDD (${ddd}) é inválido.`
      };
    }
    const intl = `55${rawDigits}`;
    return {
      isValid: true,
      cleanDigits: rawDigits,
      formattedInternational: intl,
      displayFormat: `+55 (${ddd}) ${num.length === 9 ? num.slice(0, 5) + '-' + num.slice(5) : num.slice(0, 4) + '-' + num.slice(4)}`
    };
  }

  // Número com 8 ou 9 dígitos (sem DDD)
  if (rawDigits.length === 8 || rawDigits.length === 9) {
    return {
      isValid: false,
      cleanDigits: rawDigits,
      formattedInternational: '',
      displayFormat: phone,
      errorMessage: 'DDD ausente. Digite o código de área (ex: 31, 11, 21) antes do número.'
    };
  }

  // Menor que 8 dígitos
  return {
    isValid: false,
    cleanDigits: rawDigits,
    formattedInternational: '',
    displayFormat: phone,
    errorMessage: 'Número incompleto. Verifique se o telefone contém DDD e os dígitos corretos.'
  };
}

export interface BuildWhatsAppMessageParams {
  clientName: string;
  caseTitle?: string;
  caseCode?: string;
  processNumber?: string;
  movementType: string;
  movementDate: string; // 'YYYY-MM-DD' ou string formatada
  movementDescription: string;
  complementaryNote?: string;
  lawyerName?: string;
  officeName?: string;
  includeEmojis?: boolean; // Padrão: true (mantém emojis intactos)
}

/**
 * Garante que a string seja tratada como Unicode válido (NFC e bem-formada),
 * preservando emojis compostos, seletores de apresentação e caracteres acentuados.
 */
export function sanitizeUnicodeMessage(message: string): string {
  if (!message) return '';
  // Normaliza na forma canônica NFC
  let normalized = message.normalize('NFC');
  // Se suportado no ambiente, assegura que não há sequências isoladas de surrogates
  if (typeof (normalized as any).toWellFormed === 'function') {
    normalized = (normalized as any).toWellFormed();
  }
  return normalized;
}

/**
 * Remove emojis da mensagem apenas caso o usuário escolha expressamente
 * uma versão formal sem emojis. Preserva acentuação e pontuação.
 */
export function removeEmojisFromMessage(message: string): string {
  if (!message) return '';
  // Remove sequências de Extended_Pictographic, seletores de apresentação (\uFE0E / \uFE0F) e ZWJ (\u200D)
  return message
    .replace(/\p{Extended_Pictographic}(\uFE0F|\uFE0E)?(\u200D\p{Extended_Pictographic}(\uFE0F|\uFE0E)?)*/gu, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n[ \t]+\n/g, '\n\n')
    .trim();
}

/**
 * Monta o texto profissional pré-preenchido para o cliente.
 * ATENÇÃO: Nunca inclui anotações internas (`observations`) ou estratégias confidenciais.
 */
export function buildDefaultWhatsAppMessage(params: BuildWhatsAppMessageParams): string {
  const formattedDate = params.movementDate.includes('-')
    ? new Date(params.movementDate + 'T12:00:00').toLocaleDateString('pt-BR')
    : params.movementDate;

  const withEmojis = params.includeEmojis !== false;

  let msg = `Olá, ${params.clientName.trim()}!\n\n`;
  msg += `Aqui é do escritório de advocacia responsável pelo acompanhamento do seu caso no LexFlow.\n`;
  msg += `Gostaríamos de compartilhar uma nova movimentação:\n\n`;

  if (params.caseTitle || params.caseCode) {
    const caseRef = [params.caseCode, params.caseTitle].filter(Boolean).join(' - ');
    msg += `${withEmojis ? '📁 ' : ''}*Caso*: ${caseRef}\n`;
  }

  if (params.processNumber) {
    msg += `${withEmojis ? '⚖️ ' : ''}*Processo*: ${params.processNumber}\n`;
  }

  msg += `${withEmojis ? '📌 ' : ''}*Tipo de Andamento*: ${params.movementType}\n`;
  msg += `${withEmojis ? '📅 ' : ''}*Data*: ${formattedDate}\n\n`;

  msg += `${withEmojis ? '📋 ' : ''}*Resumo da Atualização*:\n`;
  msg += `${params.movementDescription.trim()}\n`;

  if (params.complementaryNote && params.complementaryNote.trim()) {
    msg += `\n${withEmojis ? '💬 ' : ''}*Informação Adicional*:\n`;
    msg += `${params.complementaryNote.trim()}\n`;
  }

  msg += `\nSeguimos à inteira disposição para esclarecer qualquer dúvida.\n\n`;
  msg += `Atenciosamente,\n`;
  msg += `${params.lawyerName ? params.lawyerName : (params.officeName || 'Equipe Jurídica')}`;

  return sanitizeUnicodeMessage(msg);
}

/**
 * Gera o link direto para WhatsApp Web (https://web.whatsapp.com/send).
 * Evita o bug dos servidores de redirecionamento HTTP 302 do wa.me, que substituem
 * bytes de emojis por U+FFFD (o caractere de substituição ).
 * Aplica uma única codificação URL limpa via encodeURIComponent.
 */
export function generateWhatsAppWebLink(internationalPhone: string, message: string): string {
  const cleanPhone = internationalPhone.replace(/\D/g, '');
  const sanitized = sanitizeUnicodeMessage(message);
  const encodedText = encodeURIComponent(sanitized);
  return `https://web.whatsapp.com/send?phone=${cleanPhone}&text=${encodedText}`;
}

/**
 * Gera o link da API oficial do WhatsApp (https://api.whatsapp.com/send/).
 * Utilizado para abertura universal no app nativo (desktop/celular) com preservação
 * total dos emojis no deep-link.
 */
export function generateWhatsAppApiLink(internationalPhone: string, message: string): string {
  const cleanPhone = internationalPhone.replace(/\D/g, '');
  const sanitized = sanitizeUnicodeMessage(message);
  const encodedText = encodeURIComponent(sanitized);
  return `https://api.whatsapp.com/send/?phone=${cleanPhone}&text=${encodedText}`;
}

/**
 * Link padrão para WhatsApp.
 * Redireciona diretamente para o WhatsApp Web (web.whatsapp.com) garantindo que
 * nenhum caractere de emoji ou acentuação seja corrompido em trânsito.
 */
export function generateWhatsAppLink(internationalPhone: string, message: string): string {
  return generateWhatsAppWebLink(internationalPhone, message);
}

export interface WhatsAppConfirmedOpenParams {
  targetUrl: string;
  shouldUpdateClient: boolean;
  persistClient?: () => Promise<boolean | void> | void;
  persistMovementSent?: () => Promise<boolean | void> | void;
  openExternalUrl: (url: string) => unknown;
}

export type WhatsAppConfirmedOpenStatus =
  | 'opened'
  | 'popup_blocked'
  | 'persistence_failed';

export interface WhatsAppConfirmedOpenResult {
  status: WhatsAppConfirmedOpenStatus;
  persisted: boolean;
  opened: boolean;
  popupBlocked: boolean;
  errorMessage?: string;
}

/**
 * Controla o fluxo confirmado de abertura do WhatsApp:
 * 1. Executa e aguarda atualização cadastral (quando habilitada) e registro do envio no histórico.
 * 2. Se qualquer persistência retornar `false` ou lançar erro, aborta sem abrir o WhatsApp.
 * 3. Somente após confirmação, tenta abrir a URL externa e detecta bloqueio de pop-up pelo navegador.
 */
export async function executeWhatsAppConfirmedOpen(
  params: WhatsAppConfirmedOpenParams
): Promise<WhatsAppConfirmedOpenResult> {
  const {
    targetUrl,
    shouldUpdateClient,
    persistClient,
    persistMovementSent,
    openExternalUrl
  } = params;

  try {
    if (shouldUpdateClient && persistClient) {
      const clientResult = await persistClient();
      if (clientResult === false) {
        return {
          status: 'persistence_failed',
          persisted: false,
          opened: false,
          popupBlocked: false,
          errorMessage: 'Não foi possível salvar o telefone atualizado do cliente no banco de dados. O WhatsApp não foi aberto.'
        };
      }
    }

    if (persistMovementSent) {
      const sentResult = await persistMovementSent();
      if (sentResult === false) {
        return {
          status: 'persistence_failed',
          persisted: false,
          opened: false,
          popupBlocked: false,
          errorMessage: 'Não foi possível confirmar o registro de envio no histórico do processo. O WhatsApp não foi aberto.'
        };
      }
    }
  } catch (err: any) {
    return {
      status: 'persistence_failed',
      persisted: false,
      opened: false,
      popupBlocked: false,
      errorMessage: err?.message || 'Falha ao gravar os dados antes de abrir o WhatsApp. Tente novamente.'
    };
  }

  let openedWindow: any = null;
  try {
    openedWindow = openExternalUrl(targetUrl);
  } catch {
    openedWindow = null;
  }

  const wasBlocked = !openedWindow || (typeof openedWindow === 'object' && openedWindow.closed === true);
  if (wasBlocked) {
    return {
      status: 'popup_blocked',
      persisted: true,
      opened: false,
      popupBlocked: true
    };
  }

  return {
    status: 'opened',
    persisted: true,
    opened: true,
    popupBlocked: false
  };
}
