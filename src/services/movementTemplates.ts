import { addBusinessDays, formatDateBR } from './brazilianCalendar';
import { validateAndDetectCourtFromCnj, getBranchLabel } from './courtRegistry';
import { CalendarEvent, ProcessMovement } from '../types';

/**
 * MODELOS DE ANDAMENTO PROCESSUAL (entrada manual)
 *
 * Cada modelo pré-preenche tipo, título e descrição e pode sugerir prazos do CPC (dias úteis,
 * art. 219). As sugestões partem da data informada no andamento e NÃO substituem a conferência
 * do advogado: o juiz pode fixar prazo diverso, e o CPC não rege todos os ritos.
 */

export interface DeadlineRule {
  id: string;
  /** Nome do ato a praticar. Ex.: "Apelação". */
  label: string;
  /** Quantidade de dias úteis. */
  days: number;
  /** Base legal exibida ao advogado. */
  basis: string;
}

export interface MovementTemplate {
  id: string;
  label: string;
  /** Deve existir nos selects de tipo de ato de CaseFolderView e Processes. */
  type: string;
  title: string;
  description: string;
  deadlines: DeadlineRule[];
}

export const MOVEMENT_TEMPLATES: MovementTemplate[] = [
  {
    id: 'citacao',
    label: 'Citação',
    type: 'Intimação',
    title: 'Citação da parte ré',
    description: 'Parte ré citada para responder à ação. Comprovante de citação juntado aos autos.',
    deadlines: [{ id: 'contestacao', label: 'Contestação', days: 15, basis: 'CPC, art. 335' }]
  },
  {
    id: 'intimacao-manifestacao',
    label: 'Intimação para manifestação',
    type: 'Intimação',
    title: 'Intimação para manifestação',
    description: 'Parte intimada para se manifestar nos autos.',
    deadlines: [
      { id: 'manifestacao-5', label: 'Manifestação (prazo supletivo)', days: 5, basis: 'CPC, art. 218, §3º' },
      { id: 'manifestacao-docs-15', label: 'Manifestação sobre documentos', days: 15, basis: 'CPC, art. 437, §1º' }
    ]
  },
  {
    id: 'despacho',
    label: 'Despacho',
    type: 'Despacho',
    title: 'Despacho de mero expediente',
    description: 'Despacho proferido pelo juízo, sem conteúdo decisório.',
    deadlines: []
  },
  {
    id: 'decisao-interlocutoria',
    label: 'Decisão interlocutória',
    type: 'Decisão',
    title: 'Decisão interlocutória',
    description: 'Decisão interlocutória proferida nos autos.',
    deadlines: [
      { id: 'agravo', label: 'Agravo de instrumento', days: 15, basis: 'CPC, arts. 1.015 e 1.003, §5º' },
      { id: 'ed-decisao', label: 'Embargos de declaração', days: 5, basis: 'CPC, art. 1.023' }
    ]
  },
  {
    id: 'sentenca',
    label: 'Sentença',
    type: 'Sentença',
    title: 'Sentença publicada',
    description: 'Sentença proferida e publicada.',
    deadlines: [
      { id: 'apelacao', label: 'Apelação', days: 15, basis: 'CPC, arts. 1.009 e 1.003, §5º' },
      { id: 'ed-sentenca', label: 'Embargos de declaração', days: 5, basis: 'CPC, art. 1.023' }
    ]
  },
  {
    id: 'juntada-contestacao',
    label: 'Juntada de contestação',
    type: 'Petição',
    title: 'Juntada de contestação',
    description: 'Contestação apresentada pela parte ré e juntada aos autos.',
    deadlines: [{ id: 'replica', label: 'Réplica', days: 15, basis: 'CPC, art. 351' }]
  },
  {
    id: 'recurso-interposto',
    label: 'Recurso da parte contrária',
    type: 'Petição',
    title: 'Interposição de recurso pela parte contrária',
    description: 'Recurso interposto pela parte contrária e juntado aos autos.',
    deadlines: [{ id: 'contrarrazoes', label: 'Contrarrazões', days: 15, basis: 'CPC, arts. 1.010, §1º e 1.003, §5º' }]
  },
  {
    id: 'laudo-pericial',
    label: 'Laudo pericial juntado',
    type: 'Movimentação',
    title: 'Juntada de laudo pericial',
    description: 'Laudo pericial apresentado e juntado aos autos.',
    deadlines: [{ id: 'laudo-manifestacao', label: 'Manifestação sobre o laudo', days: 15, basis: 'CPC, art. 477, §1º' }]
  },
  {
    id: 'cumprimento-sentenca',
    label: 'Intimação para cumprimento de sentença',
    type: 'Intimação',
    title: 'Intimação para cumprimento de sentença',
    description: 'Executado intimado para pagamento voluntário do débito.',
    deadlines: [{ id: 'pagamento-voluntario', label: 'Pagamento voluntário', days: 15, basis: 'CPC, art. 523' }]
  },
  {
    id: 'audiencia-designada',
    label: 'Audiência designada',
    type: 'Audiência',
    title: 'Audiência designada',
    description: 'Audiência designada pelo juízo. Conferir data, horário e modalidade (presencial ou virtual).',
    deadlines: []
  },
  {
    id: 'transito-julgado',
    label: 'Trânsito em julgado',
    type: 'Movimentação',
    title: 'Certificado o trânsito em julgado',
    description: 'Certificado o trânsito em julgado da decisão.',
    deadlines: []
  }
];

export function findTemplate(id: string | null | undefined): MovementTemplate | undefined {
  return MOVEMENT_TEMPLATES.find(t => t.id === id);
}

export function findDeadlineRule(template: MovementTemplate | undefined, ruleId: string | null | undefined): DeadlineRule | undefined {
  return template?.deadlines.find(d => d.id === ruleId);
}

/**
 * Os prazos acima são do CPC. Justiça do Trabalho (CLT), Eleitoral e Militar têm regimes próprios,
 * então, quando o número CNJ OU o nome do tribunal cadastrado indicam um desses ramos, não calculamos
 * datas. Olhar os dois evita aplicar o CPC a um processo mal cadastrado (ex.: número de justiça
 * estadual em um processo que está no TRT). Se os dois discordarem, prevalece a cautela.
 * Números fora do padrão CNJ e nomes comuns não bloqueiam (o aviso de conferência continua).
 */
const OWN_REGIME_COURT_NAME = /trabalho|\bTRT\s?\d*\b|\bTST\b|eleitoral|\bTRE(?:-[A-Z]{2})?\b|\bTSE\b|militar|\bSTM\b/i;

export function checkDeadlineApplicability(processNumber?: string, courtName?: string): { applicable: boolean; reason?: string } {
  if (processNumber) {
    const detected = validateAndDetectCourtFromCnj(processNumber);
    if (detected.valid && detected.branch && ['trabalho', 'eleitoral', 'militar'].includes(detected.branch)) {
      return {
        applicable: false,
        reason: `${getBranchLabel(detected.branch)} segue regime de prazos próprio (não o CPC). Confira o prazo manualmente.`
      };
    }
  }
  if (courtName && OWN_REGIME_COURT_NAME.test(courtName)) {
    return {
      applicable: false,
      reason: `O tribunal cadastrado ("${courtName}") segue regime de prazos próprio (não o CPC). Confira o prazo manualmente.`
    };
  }
  return { applicable: true };
}

/** Data de vencimento sugerida (YYYY-MM-DD) ou null. */
export function suggestDeadlineDate(baseISO: string, rule: DeadlineRule): string | null {
  return addBusinessDays(baseISO, rule.days);
}

/** Texto padrão exibido sob toda sugestão de prazo. */
export const DEADLINE_DISCLAIMER =
  'Sugestão com base no CPC (dias úteis, a partir do dia útil seguinte à data informada). ' +
  'Não considera feriados estaduais/municipais nem suspensões por portaria, e não vale para prazos ' +
  'fixados pelo juiz, Juizados Especiais ou processo penal. Confira antes de confiar.';

function normalizeTitle(s: string): string {
  return (s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Detecta possível lançamento em duplicidade (mesmo processo, data e título). */
export function findDuplicateMovement(
  existing: ProcessMovement[],
  candidate: { processId?: string; date: string; title: string },
  ignoreId?: string
): ProcessMovement | undefined {
  const title = normalizeTitle(candidate.title);
  if (!title || !candidate.processId) return undefined;
  return existing.find(
    m =>
      m.id !== ignoreId &&
      m.processId === candidate.processId &&
      (m.date || '').slice(0, 10) === (candidate.date || '').slice(0, 10) &&
      normalizeTitle(m.title) === title
  );
}

/**
 * Resultado de aplicar um modelo ao formulário. Tipo e título são sempre substituídos (são curtos
 * e é o que "aplicar modelo" significa); a descrição só é substituída se estiver vazia ou ainda for
 * o texto do modelo anterior, para nunca apagar um texto que o advogado já escreveu.
 */
export function applyTemplateToForm(
  template: MovementTemplate,
  currentDescription: string,
  previousTemplateId?: string | null
): { type: string; title: string; description: string } {
  const previous = findTemplate(previousTemplateId);
  const current = (currentDescription || '').trim();
  const keepDescription = current !== '' && !(previous && current === previous.description.trim());
  return {
    type: template.type,
    title: template.title,
    description: keepDescription ? currentDescription : template.description
  };
}

export interface DeadlineEventContext {
  template: MovementTemplate;
  rule: DeadlineRule;
  dueISO: string;
  baseISO: string;
  processNumber?: string;
  caseId?: string;
  processId?: string;
  clientId?: string;
  responsibleId: string;
  responsibleName: string;
}

/** Evento de agenda do tipo "prazo" correspondente à sugestão aceita pelo advogado. */
export function buildDeadlineEventPayload(ctx: DeadlineEventContext): Omit<CalendarEvent, 'id' | 'createdAt'> {
  const processLabel = ctx.processNumber ? ` — Proc. ${ctx.processNumber}` : '';
  return {
    title: `Prazo: ${ctx.rule.label}${processLabel}`,
    type: 'prazo',
    date: ctx.dueISO,
    time: '09:00',
    duration: 30,
    description:
      `${ctx.rule.label}: ${ctx.rule.days} dias úteis (${ctx.rule.basis}), contados a partir de ` +
      `${formatDateBR(ctx.baseISO)} (andamento "${ctx.template.title}"). ` +
      'Prazo sugerido automaticamente: confira antes de confiar. O vencimento é ao final do expediente forense.',
    caseId: ctx.caseId,
    processId: ctx.processId,
    clientId: ctx.clientId,
    responsibleId: ctx.responsibleId,
    responsibleName: ctx.responsibleName
  };
}
