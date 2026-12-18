/**
 * RELÓGIO ÚNICO DA APLICAÇÃO
 *
 * Toda tela que precisa saber "que dia é hoje" (prazos vencidos, próximos prazos, mês atual,
 * data padrão de formulários, destaque do calendário) DEVE usar `getToday()`, nunca uma data
 * escrita no código nem `new Date().toISOString()` (que é UTC e, no Brasil, já devolve o dia
 * seguinte a partir das 21h).
 *
 * Comportamento:
 *  - Padrão (e SEMPRE em produção): data real, no fuso local do navegador.
 *  - Somente em VITE_APP_ENV="demo": se VITE_DEMO_TODAY=AAAA-MM-DD estiver definida e for uma
 *    data válida, ela substitui o "hoje". Serve para os dados fictícios de apresentação continuarem
 *    coerentes (eles têm datas fixas). Em produção a variável é ignorada de propósito.
 */
import { getRawEnvVar, isDemoEnvironment } from './appEnv';
import { parseISODate, todayLocalISO } from './brazilianCalendar';

function pinnedDemoDate(): string | null {
  if (!isDemoEnvironment()) return null;
  const raw = getRawEnvVar('VITE_DEMO_TODAY');
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || !parseISODate(raw)) return null;
  return raw;
}

/** Indica se o "hoje" está fixado pela configuração de demonstração. */
export function isDemoClockPinned(): boolean {
  return pinnedDemoDate() !== null;
}

/** "Hoje" no formato AAAA-MM-DD. */
export function getToday(now: Date = new Date()): string {
  return pinnedDemoDate() ?? todayLocalISO(now);
}

/** "Hoje" como Date local ao meio-dia (seguro contra saltos de fuso). */
export function getTodayDate(now: Date = new Date()): Date {
  return parseISODate(getToday(now)) as Date;
}

/** Prefixo AAAA-MM do mês atual, para filtrar lançamentos por mês. */
export function getCurrentMonthPrefix(now: Date = new Date()): string {
  return getToday(now).slice(0, 7);
}

/** Vencida se a data (AAAA-MM-DD, ignora horário) for anterior a hoje. Datas inválidas nunca são "vencidas". */
export function isPastDate(dateISO: string | undefined, now: Date = new Date()): boolean {
  const d = (dateISO || '').slice(0, 10);
  if (!parseISODate(d)) return false;
  return d < getToday(now);
}
