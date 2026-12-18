/**
 * CALENDÁRIO FORENSE BRASILEIRO (cálculo de prazos em dias úteis)
 *
 * Considera:
 *  - sábados e domingos;
 *  - feriados NACIONAIS fixos (Lei 662/49 e Lei 14.759/23) e a Sexta-feira Santa;
 *  - recesso forense de 20/12 a 20/01, inclusive (CPC, art. 220).
 *
 * NÃO considera feriados estaduais/municipais, pontos facultativos (Carnaval, Corpus Christi),
 * nem suspensões de prazo decretadas por portaria de cada tribunal. Toda data calculada aqui
 * é uma SUGESTÃO que o advogado deve conferir.
 */

const pad = (n: number): string => String(n).padStart(2, '0');

/** Data local (não UTC) no formato YYYY-MM-DD. */
export function toLocalISODate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * "Hoje" no fuso do usuário. Diferente de `toISOString()`, que é UTC e, no Brasil,
 * já devolve o dia seguinte a partir das 21h.
 */
export function todayLocalISO(now: Date = new Date()): string {
  return toLocalISODate(now);
}

/** Converte YYYY-MM-DD em Date local ao meio-dia (evita saltos de horário de verão). Retorna null se inválida. */
export function parseISODate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(year, month - 1, day, 12, 0, 0);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return d;
}

/** Domingo de Páscoa (algoritmo anônimo gregoriano de Meeus/Jones/Butcher). */
export function getEasterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day, 12, 0, 0);
}

const holidayCache = new Map<number, Map<string, string>>();

/** Feriados nacionais do ano: chave YYYY-MM-DD → nome. */
export function getNationalHolidays(year: number): Map<string, string> {
  const cached = holidayCache.get(year);
  if (cached) return cached;

  const map = new Map<string, string>();
  const fixed: Array<[number, number, string]> = [
    [1, 1, 'Confraternização Universal'],
    [4, 21, 'Tiradentes'],
    [5, 1, 'Dia do Trabalho'],
    [9, 7, 'Independência do Brasil'],
    [10, 12, 'Nossa Senhora Aparecida'],
    [11, 2, 'Finados'],
    [11, 15, 'Proclamação da República'],
    [11, 20, 'Consciência Negra'], // feriado nacional desde 2024 (Lei 14.759/2023)
    [12, 25, 'Natal']
  ];
  for (const [month, day, name] of fixed) {
    if (month === 11 && day === 20 && year < 2024) continue;
    map.set(`${year}-${pad(month)}-${pad(day)}`, name);
  }

  const goodFriday = getEasterSunday(year);
  goodFriday.setDate(goodFriday.getDate() - 2);
  map.set(toLocalISODate(goodFriday), 'Sexta-feira Santa');

  holidayCache.set(year, map);
  return map;
}

/** Recesso forense: de 20 de dezembro a 20 de janeiro, inclusive (CPC, art. 220). */
export function isRecessoForense(d: Date): boolean {
  const month = d.getMonth() + 1;
  const day = d.getDate();
  return (month === 12 && day >= 20) || (month === 1 && day <= 20);
}

export function isBusinessDay(d: Date): boolean {
  const weekday = d.getDay();
  if (weekday === 0 || weekday === 6) return false;
  if (isRecessoForense(d)) return false;
  return !getNationalHolidays(d.getFullYear()).has(toLocalISODate(d));
}

const MAX_BUSINESS_DAYS = 400;

/**
 * Soma `days` dias ÚTEIS à data-base: o dia da data-base é excluído da contagem
 * (CPC, art. 224) e o dia 1 é o primeiro dia útil seguinte. Retorna YYYY-MM-DD,
 * ou null se a data-base for inválida ou `days` estiver fora de 0..400.
 */
export function addBusinessDays(baseISO: string, days: number): string | null {
  const base = parseISODate(baseISO);
  if (!base || !Number.isInteger(days) || days < 0 || days > MAX_BUSINESS_DAYS) return null;

  const cursor = new Date(base);
  let counted = 0;
  while (counted < days) {
    cursor.setDate(cursor.getDate() + 1);
    if (isBusinessDay(cursor)) counted++;
  }
  return toLocalISODate(cursor);
}

/** DD/MM/AAAA */
export function formatDateBR(iso: string): string {
  const d = parseISODate(iso);
  if (!d) return iso;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

const WEEKDAYS_PT = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

export function weekdayPT(iso: string): string {
  const d = parseISODate(iso);
  return d ? WEEKDAYS_PT[d.getDay()] : '';
}

/** Diferença em dias de calendário (toISO − fromISO). Imune a fuso/horário de verão. Null se alguma data for inválida. */
export function daysBetween(fromISO: string, toISO: string): number | null {
  const a = parseISODate(fromISO);
  const b = parseISODate(toISO);
  if (!a || !b) return null;
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86400000);
}

const MONTHS_PT = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

/** "Novembro/2026" */
export function monthYearLabelPT(iso: string): string {
  const d = parseISODate(iso);
  return d ? `${MONTHS_PT[d.getMonth()]}/${d.getFullYear()}` : iso;
}

/** "27 de Novembro de 2026" */
export function longDatePT(iso: string): string {
  const d = parseISODate(iso);
  return d ? `${d.getDate()} de ${MONTHS_PT[d.getMonth()]} de ${d.getFullYear()}` : iso;
}
