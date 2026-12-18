/**
 * SUÍTE: RELÓGIO ÚNICO DA APLICAÇÃO ("hoje" real, sem datas fixas no código)
 */
import fs from 'fs';
import path from 'path';
import { getToday, getTodayDate, getCurrentMonthPrefix, isPastDate, isDemoClockPinned } from './src/services/clock';
import { daysBetween, monthYearLabelPT, longDatePT } from './src/services/brazilianCalendar';

let passed = 0, failed = 0;
const assert = (c: boolean, n: string) => { if (c) { passed++; console.log(`  ✓ ${n}`); } else { failed++; console.log(`  ✗ FAIL: ${n}`); } };
const setEnv = (env?: string, pin?: string) => {
  if (env === undefined) delete process.env.VITE_APP_ENV; else process.env.VITE_APP_ENV = env;
  if (pin === undefined) delete process.env.VITE_DEMO_TODAY; else process.env.VITE_DEMO_TODAY = pin;
};

console.log('\n1. Data real (sem configuração de demo)');
{
  setEnv(undefined, undefined);
  assert(getToday(new Date(2026, 10, 27, 23, 59)) === '2026-11-27', 'getToday usa a data local às 23h59 (não vira o dia por causa do UTC)');
  assert(getToday(new Date(2027, 0, 1, 0, 1)) === '2027-01-01', 'getToday logo após a meia-noite');
  assert(getToday(new Date(2026, 10, 27)) !== '2026-10-07', 'não devolve mais 07/10/2026 fixo');
  assert(getCurrentMonthPrefix(new Date(2026, 10, 27)) === '2026-11', 'mês corrente acompanha a data real (novembro)');
  assert(getCurrentMonthPrefix(new Date(2027, 1, 3)) === '2027-02', 'mês corrente vira com o calendário (fevereiro/2027)');
  assert(getTodayDate(new Date(2026, 10, 27, 3, 0)).getDate() === 27, 'getTodayDate devolve o dia local');
  assert(!isDemoClockPinned(), 'relógio não está fixado');
}

console.log('\n2. Fixação de data: SOMENTE em demonstração');
{
  setEnv('demo', '2026-10-07');
  assert(isDemoClockPinned() && getToday(new Date(2030, 5, 1)) === '2026-10-07', 'demo + VITE_DEMO_TODAY válida fixa o "hoje"');
  assert(getCurrentMonthPrefix(new Date(2030, 5, 1)) === '2026-10', 'mês corrente acompanha a data fixada na demo');
  setEnv('production', '2026-10-07');
  assert(!isDemoClockPinned() && getToday(new Date(2026, 10, 27)) === '2026-11-27', 'PRODUÇÃO ignora VITE_DEMO_TODAY (relógio real)');
  setEnv(undefined, '2026-10-07');
  assert(getToday(new Date(2026, 10, 27)) === '2026-11-27', 'ambiente indefinido ignora VITE_DEMO_TODAY');
  setEnv('demo', '2026-02-30');
  assert(getToday(new Date(2026, 10, 27)) === '2026-11-27', 'demo com data inexistente (30/02) cai para a data real');
  setEnv('demo', 'amanhã');
  assert(getToday(new Date(2026, 10, 27)) === '2026-11-27', 'demo com texto livre cai para a data real');
  setEnv('demo', undefined);
  assert(getToday(new Date(2026, 10, 27)) === '2026-11-27', 'demo sem VITE_DEMO_TODAY usa a data real');
  setEnv(undefined, undefined);
}

console.log('\n3. Vencimento (isPastDate)');
{
  const now = new Date(2026, 10, 27, 15, 0);
  assert(isPastDate('2026-11-26', now), 'ontem está vencido');
  assert(!isPastDate('2026-11-27', now), 'hoje NÃO está vencido');
  assert(!isPastDate('2026-11-28', now), 'amanhã não está vencido');
  assert(isPastDate('2026-11-26T10:00:00Z', now), 'ignora o horário ao comparar');
  assert(!isPastDate('', now) && !isPastDate(undefined, now) && !isPastDate('xx', now), 'data vazia/inválida nunca é "vencida"');
}

console.log('\n4. daysBetween e rótulos');
{
  assert(daysBetween('2026-11-27', '2026-12-04') === 7, '7 dias de calendário');
  assert(daysBetween('2026-12-04', '2026-11-27') === -7, 'diferença negativa');
  assert(daysBetween('2026-11-27', '2026-11-27') === 0, 'mesmo dia = 0');
  assert(daysBetween('2026-10-24', '2026-11-01') === 8, 'atravessa mudança de mês');
  assert(daysBetween('2026-11-27', 'x') === null, 'data inválida retorna null');
  assert(monthYearLabelPT('2026-11-27') === 'Novembro/2026', 'rótulo de mês');
  assert(longDatePT('2026-10-07') === '7 de Outubro de 2026', 'data por extenso');
}

console.log('\n5. Regressão estática: nenhuma tela com data fixa ou UTC');
{
  const files: string[] = [];
  const walk = (d: string) => fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(e.name)) files.push(p);
  });
  walk(path.resolve(process.cwd(), 'src'));
  const offenders: string[] = [];
  for (const f of files) {
    if (f.endsWith(path.join('services', 'db.ts'))) continue; // dados fictícios de demonstração têm datas fixas
    const src = fs.readFileSync(f, 'utf-8');
    if (/2026-10-0\d/.test(src)) offenders.push(`${f}: data 2026-10-0x fixa`);
    if (/new Date\(2026,/.test(src)) offenders.push(`${f}: new Date(2026, ...) fixo`);
    if (/startsWith\('20\d\d-\d\d'\)/.test(src)) offenders.push(`${f}: mês fixo em startsWith`);
    if (/SIMULATED_TODAY/.test(src)) offenders.push(`${f}: SIMULATED_TODAY`);
    if (/toISOString\(\)\.(split\('T'\)\[0\]|slice\(0,\s?10\))/.test(src)) offenders.push(`${f}: data de hoje via toISOString() (UTC)`);
  }
  assert(offenders.length === 0, 'src/ (exceto dados de demo) sem datas fixas nem "hoje" em UTC' + (offenders.length ? ' -> ' + offenders.join('; ') : ''));
  const envEx = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf-8');
  assert(envEx.includes('VITE_DEMO_TODAY'), '.env.example documenta VITE_DEMO_TODAY');
}

console.log('\n===================================================================');
console.log(`RESULTADO FINAL (RELÓGIO ÚNICO): ${passed} aprovados | ${failed} falharam`);
console.log('===================================================================');
if (failed > 0) process.exit(1);
