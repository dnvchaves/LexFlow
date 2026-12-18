/**
 * ============================================================================
 * SUÍTE: ASSISTENTE DE ANDAMENTO MANUAL (calendário forense, modelos e prazos)
 * ============================================================================
 * Datas de referência calculadas à mão, de forma independente do código testado.
 */
import fs from 'fs';
import path from 'path';
import {
  addBusinessDays,
  formatDateBR,
  getEasterSunday,
  getNationalHolidays,
  isBusinessDay,
  isRecessoForense,
  parseISODate,
  todayLocalISO,
  toLocalISODate,
  weekdayPT
} from './src/services/brazilianCalendar';
import {
  MOVEMENT_TEMPLATES,
  checkDeadlineApplicability,
  findDeadlineRule,
  findDuplicateMovement,
  findTemplate,
  suggestDeadlineDate
} from './src/services/movementTemplates';
import { ProcessMovement } from './src/types';

let passed = 0;
let failed = 0;
function assert(condition: boolean, name: string) {
  if (condition) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ FAIL: ${name}`);
  }
}

function run() {
  console.log('\n1. Datas locais (sem o desvio de UTC)');
  {
    // 23h30 locais de 26/11: a data local deve permanecer 26/11, independentemente do fuso da máquina.
    assert(todayLocalISO(new Date(2026, 10, 26, 23, 30)) === '2026-11-26', 'todayLocalISO usa a data local às 23h30');
    assert(toLocalISODate(new Date(2027, 0, 5, 0, 5)) === '2027-01-05', 'toLocalISODate preserva o dia logo após a meia-noite');
    assert(parseISODate('2026-02-30') === null, 'parseISODate rejeita data inexistente (30/02)');
    assert(parseISODate('') === null && parseISODate('abc') === null, 'parseISODate rejeita vazio e texto livre');
    assert(formatDateBR('2026-12-03') === '03/12/2026', 'formatDateBR formata DD/MM/AAAA');
    assert(weekdayPT('2026-12-03') === 'quinta-feira', 'weekdayPT identifica quinta-feira');
  }

  console.log('\n2. Páscoa e feriados nacionais');
  {
    assert(toLocalISODate(getEasterSunday(2026)) === '2026-04-05', 'Páscoa 2026 = 05/04');
    assert(toLocalISODate(getEasterSunday(2027)) === '2027-03-28', 'Páscoa 2027 = 28/03');
    assert(toLocalISODate(getEasterSunday(2025)) === '2025-04-20', 'Páscoa 2025 = 20/04');
    assert(toLocalISODate(getEasterSunday(2024)) === '2024-03-31', 'Páscoa 2024 = 31/03');
    assert(getNationalHolidays(2026).get('2026-04-03') === 'Sexta-feira Santa', 'Sexta-feira Santa 2026 = 03/04');
    assert(getNationalHolidays(2027).has('2027-03-26'), 'Sexta-feira Santa 2027 = 26/03');
    assert(getNationalHolidays(2026).has('2026-11-20'), 'Consciência Negra é feriado nacional em 2026');
    assert(!getNationalHolidays(2023).has('2023-11-20'), 'Consciência Negra NÃO era feriado nacional em 2023');
    assert(getNationalHolidays(2026).size === 10, '2026 tem 9 feriados fixos + Sexta-feira Santa');
  }

  console.log('\n3. Recesso forense (20/12 a 20/01, inclusive)');
  {
    assert(!isRecessoForense(new Date(2026, 11, 19, 12)), '19/12 não é recesso');
    assert(isRecessoForense(new Date(2026, 11, 20, 12)), '20/12 é recesso');
    assert(isRecessoForense(new Date(2027, 0, 20, 12)), '20/01 é recesso');
    assert(!isRecessoForense(new Date(2027, 0, 21, 12)), '21/01 não é recesso');
    assert(!isBusinessDay(new Date(2027, 0, 4, 12)), 'segunda 04/01 em recesso não é dia útil');
    assert(isBusinessDay(new Date(2027, 0, 21, 12)), 'quinta 21/01 é dia útil');
    assert(!isBusinessDay(new Date(2026, 10, 28, 12)), 'sábado não é dia útil');
  }

  console.log('\n4. Soma de dias úteis (vencimentos calculados à mão)');
  {
    assert(addBusinessDays('2026-11-26', 0) === '2026-11-26', '0 dia útil mantém a data-base');
    assert(addBusinessDays('2026-11-26', 5) === '2026-12-03', 'quinta 26/11 + 5 úteis = quinta 03/12');
    assert(addBusinessDays('2026-11-27', 1) === '2026-11-30', 'sexta + 1 útil pula o fim de semana');
    assert(addBusinessDays('2026-11-19', 1) === '2026-11-23', 'pula feriado (20/11) e fim de semana');
    assert(addBusinessDays('2026-04-02', 1) === '2026-04-06', 'pula Sexta-feira Santa e fim de semana');
    assert(addBusinessDays('2026-04-20', 1) === '2026-04-22', 'pula Tiradentes (terça 21/04)');
    assert(addBusinessDays('2026-11-26', 15) === '2026-12-17', 'apelação a partir de 26/11 vence 17/12 (antes do recesso)');
    assert(addBusinessDays('2026-12-10', 15) === '2027-02-02', '15 úteis a partir de 10/12 atravessam o recesso e vencem 02/02/2027');
    assert(addBusinessDays('2026-02-30', 5) === null, 'data-base inválida retorna null');
    assert(addBusinessDays('2026-11-26', -1) === null, 'dias negativos retornam null');
    assert(addBusinessDays('2026-11-26', 1.5) === null, 'dias fracionados retornam null');
    assert(addBusinessDays('2026-11-26', 401) === null, 'limite de 400 dias úteis respeitado');
  }

  console.log('\n5. Integridade do catálogo de modelos');
  {
    const ids = MOVEMENT_TEMPLATES.map(t => t.id);
    assert(new Set(ids).size === ids.length, 'ids de modelos são únicos');
    const ruleIds = MOVEMENT_TEMPLATES.flatMap(t => t.deadlines.map(d => d.id));
    assert(new Set(ruleIds).size === ruleIds.length, 'ids de regras de prazo são únicos');
    assert(
      MOVEMENT_TEMPLATES.every(t => t.label.trim() && t.title.trim() && t.description.trim()),
      'todo modelo tem rótulo, título e descrição'
    );
    assert(
      MOVEMENT_TEMPLATES.flatMap(t => t.deadlines).every(d => Number.isInteger(d.days) && d.days > 0 && d.basis.includes('CPC')),
      'todo prazo tem dias inteiros positivos e base legal do CPC'
    );

    // O tipo de cada modelo precisa existir nos selects reais das duas telas
    const caseFolderSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/CaseFolderView.tsx'), 'utf-8');
    const processesSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Processes.tsx'), 'utf-8');
    const types = Array.from(new Set(MOVEMENT_TEMPLATES.map(t => t.type)));
    assert(
      types.every(ty => caseFolderSrc.includes(`<option value="${ty}">`)),
      'todos os tipos dos modelos existem no select de CaseFolderView'
    );
    assert(
      types.every(ty => processesSrc.includes(`<option value="${ty}">`)),
      'todos os tipos dos modelos existem no select de Processes'
    );
  }

  console.log('\n6. Prazos sugeridos por modelo');
  {
    const sentenca = findTemplate('sentenca');
    const apelacao = findDeadlineRule(sentenca, 'apelacao');
    const ed = findDeadlineRule(sentenca, 'ed-sentenca');
    assert(apelacao?.days === 15 && ed?.days === 5, 'Sentença: apelação 15 e embargos de declaração 5 dias úteis');
    assert(suggestDeadlineDate('2026-11-26', apelacao!) === '2026-12-17', 'Apelação de sentença de 26/11 vence 17/12');
    assert(suggestDeadlineDate('2026-11-26', ed!) === '2026-12-03', 'Embargos de declaração de 26/11 vencem 03/12');
    assert(findTemplate('citacao')?.deadlines[0].days === 15, 'Citação: contestação em 15 dias úteis');
    assert(findTemplate('juntada-contestacao')?.deadlines[0].label === 'Réplica', 'Juntada de contestação sugere réplica');
    assert(findTemplate('despacho')?.deadlines.length === 0, 'Despacho de mero expediente não sugere prazo');
    assert(findTemplate('inexistente') === undefined && findTemplate(null) === undefined, 'findTemplate tolera id inexistente/nulo');
    assert(findDeadlineRule(undefined, 'apelacao') === undefined, 'findDeadlineRule tolera modelo ausente');
  }

  console.log('\n7. Aplicabilidade por ramo da Justiça (número CNJ)');
  {
    assert(checkDeadlineApplicability('0001234-56.2026.8.08.0001').applicable, 'TJES (estadual) aplica prazos do CPC');
    assert(checkDeadlineApplicability('0001234-56.2026.4.02.5001').applicable, 'TRF2 (federal) aplica prazos do CPC');
    const trt = checkDeadlineApplicability('0001234-56.2026.5.17.0001');
    assert(!trt.applicable && /Trabalho/.test(trt.reason || ''), 'TRT17 (trabalhista) NÃO calcula prazo do CPC e explica o motivo');
    assert(!checkDeadlineApplicability('0001234-56.2026.6.08.0001').applicable, 'Justiça Eleitoral não calcula prazo do CPC');
    assert(!checkDeadlineApplicability('0001234-56.2026.7.00.0001').applicable, 'Justiça Militar não calcula prazo do CPC');
    assert(checkDeadlineApplicability('PRC-DEMO-1').applicable, 'número fora do padrão CNJ não bloqueia a sugestão');
    assert(checkDeadlineApplicability(undefined).applicable, 'sem número de processo não bloqueia a sugestão');

    // Segunda checagem: nome do tribunal cadastrado (protege contra número CNJ mal cadastrado)
    const tjspNumber = '1004567-12.2026.8.26.0100'; // número de justiça estadual
    const trtByName = checkDeadlineApplicability(tjspNumber, 'Tribunal Regional do Trabalho da 2ª Região (TRT-2)');
    assert(!trtByName.applicable && /tribunal cadastrado/.test(trtByName.reason || ''), 'número estadual + tribunal "do Trabalho" => bloqueia e cita o tribunal cadastrado');
    assert(!checkDeadlineApplicability(tjspNumber, 'TRT2').applicable, 'sigla "TRT2" bloqueia');
    assert(!checkDeadlineApplicability(tjspNumber, '3ª Vara do Trabalho de Vitória').applicable, '"Vara do Trabalho" bloqueia');
    assert(!checkDeadlineApplicability(tjspNumber, 'Tribunal Regional Eleitoral do ES').applicable, '"Eleitoral" bloqueia');
    assert(!checkDeadlineApplicability(tjspNumber, 'Tribunal de Justiça Militar de São Paulo').applicable, '"Militar" bloqueia');
    assert(!checkDeadlineApplicability(undefined, 'Tribunal Superior do Trabalho').applicable, 'só o nome (sem número) também bloqueia');
    assert(checkDeadlineApplicability(tjspNumber, 'Tribunal de Justiça do Estado de São Paulo').applicable, 'TJSP não é bloqueado');
    assert(checkDeadlineApplicability('0001234-56.2026.4.02.5001', 'Tribunal Regional Federal da 2ª Região').applicable, 'TRF2 não é bloqueado');
    assert(checkDeadlineApplicability(tjspNumber, 'Tribunal de Justiça do Espírito Santo').applicable, 'TJES não é bloqueado');
    assert(checkDeadlineApplicability(tjspNumber, '').applicable && checkDeadlineApplicability(tjspNumber, undefined).applicable, 'nome vazio/ausente não bloqueia');
  }

  console.log('\n8. Detecção de andamento duplicado');
  {
    const base: ProcessMovement = {
      id: 'm1',
      processId: 'p1',
      date: '2026-11-26',
      title: 'Juntada de Contestação',
      description: 'x',
      type: 'Petição',
      registeredByUserId: 'u1',
      registeredByName: 'Teste',
      visibleToClient: false,
      createdAt: '2026-11-26T10:00:00Z'
    };
    assert(
      findDuplicateMovement([base], { processId: 'p1', date: '2026-11-26', title: '  juntada   de contestação ' })?.id === 'm1',
      'ignora caixa e espaços repetidos'
    );
    assert(
      findDuplicateMovement([{ ...base, date: '2026-11-26T08:00:00-03:00' }], { processId: 'p1', date: '2026-11-26', title: 'Juntada de Contestação' }) !== undefined,
      'compara apenas a parte de data (ignora horário)'
    );
    assert(!findDuplicateMovement([base], { processId: 'p2', date: '2026-11-26', title: 'Juntada de Contestação' }), 'outro processo não é duplicidade');
    assert(!findDuplicateMovement([base], { processId: 'p1', date: '2026-11-27', title: 'Juntada de Contestação' }), 'outra data não é duplicidade');
    assert(!findDuplicateMovement([base], { processId: 'p1', date: '2026-11-26', title: '   ' }), 'título vazio nunca é duplicidade');
    assert(!findDuplicateMovement([base], { processId: 'p1', date: '2026-11-26', title: 'Juntada de Contestação' }, 'm1'), 'ignora o próprio andamento ao editar');
  }

  console.log('\n===================================================================');
  console.log(`RESULTADO FINAL (ASSISTENTE DE ANDAMENTO): ${passed} aprovados | ${failed} falharam`);
  console.log('===================================================================');
  if (failed > 0) process.exit(1);
}

run();
