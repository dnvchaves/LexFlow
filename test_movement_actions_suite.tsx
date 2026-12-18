import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  EMPTY_MOVEMENT_ACTION_FORM, movementToActionForm, buildActionFields, actionFieldsToDelete,
  validateActionForm, isActionOverdue, buildActionTaskPayload, actionStatusFromTaskStatus,
  taskStatusFromActionStatus, openTasksForMovement
} from './src/services/movementActions';
import { isValidCPF } from './src/services/businessRules';
import { getToday } from './src/services/clock';
import MovementActionFields from './src/components/MovementActionFields';
import type { Task } from './src/types';

let passed = 0, failed = 0;
const ok = (c: boolean, m: string) => { if (c) { passed++; console.log(`  ✓ ${m}`); } else { failed++; console.error(`  ✗ ${m}`); } };
const addDays = (iso: string, n: number) => { const [y, m, d] = iso.split('-').map(Number); const dt = new Date(y, m - 1, d + n); return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`; };
const today = getToday();

console.log('1. Campos gravados (sem undefined)');
ok(Object.keys(buildActionFields(EMPTY_MOVEMENT_ACTION_FORM)).length === 0, 'sem providência: nenhum campo é gravado');
const f = buildActionFields({ ...EMPTY_MOVEMENT_ACTION_FORM, actionRequired: '  Manifestar-se  ', actionDueDate: addDays(today, 5) });
ok(f.actionRequired === 'Manifestar-se' && f.actionStatus === 'Pendente' && !!f.actionDueDate, 'providência é aparada e nasce Pendente');
const noDate = buildActionFields({ ...EMPTY_MOVEMENT_ACTION_FORM, actionRequired: 'Juntar documento' });
ok(!('actionDueDate' in noDate), 'sem data-limite: a chave não existe');
ok(JSON.stringify(actionFieldsToDelete(EMPTY_MOVEMENT_ACTION_FORM)) === JSON.stringify(['actionRequired', 'actionDueDate', 'actionStatus']), 'limpar o texto remove os três campos');
ok(actionFieldsToDelete({ ...EMPTY_MOVEMENT_ACTION_FORM, actionRequired: 'x' }).join() === 'actionDueDate', 'limpar só a data remove apenas a data');
ok(movementToActionForm({}).createTask === false, 'edição não regera tarefa');

console.log('2. Validação');
ok(validateActionForm(EMPTY_MOVEMENT_ACTION_FORM) === null, 'formulário vazio é válido');
ok(validateActionForm({ ...EMPTY_MOVEMENT_ACTION_FORM, actionDueDate: today }) !== null, 'data sem providência é inválido');
ok(validateActionForm({ ...EMPTY_MOVEMENT_ACTION_FORM, actionRequired: 'x', createTask: true }) !== null, 'gerar tarefa exige data-limite');
ok(validateActionForm({ ...EMPTY_MOVEMENT_ACTION_FORM, actionRequired: 'x', createTask: false }) === null, 'providência sem tarefa e sem data é válida');
ok(validateActionForm({ ...EMPTY_MOVEMENT_ACTION_FORM, actionRequired: 'x', actionDueDate: '31/12/2026' }) !== null, 'data fora do formato é inválida');

console.log('3. Atraso');
ok(isActionOverdue({ actionRequired: 'x', actionStatus: 'Pendente', actionDueDate: addDays(today, -1) }), 'pendente vencida = atrasada');
ok(!isActionOverdue({ actionRequired: 'x', actionStatus: 'Pendente', actionDueDate: today }), 'vence hoje não é atrasada');
ok(!isActionOverdue({ actionRequired: 'x', actionStatus: 'Cumprida', actionDueDate: addDays(today, -9) }), 'cumprida nunca é atrasada');
ok(!isActionOverdue({ actionStatus: 'Pendente', actionDueDate: addDays(today, -9) }), 'sem providência não é atrasada');

console.log('4. Tarefa gerada e sincronização');
const t = buildActionTaskPayload({ movement: { id: 'mov-1', title: 'Laudo juntado', date: '2026-12-01', processId: 'p1' }, actionRequired: 'Manifestar-se', actionDueDate: addDays(today, 15), processNumber: '0001234-56.2026.8.08.0024', clientId: 'c1', user: { id: 'u1', name: 'Adv' } });
ok(t.movementId === 'mov-1' && t.processId === 'p1' && t.clientId === 'c1' && t.status === 'A fazer' && t.category === 'Prazo processual', 'tarefa vinculada ao andamento, processo e cliente');
ok(!('caseId' in t), 'sem caso: chave caseId não existe');
ok(t.description.includes('01/12/2026') && t.description.includes('Conferir a contagem'), 'descrição cita a data do andamento e pede conferência da contagem');
ok(actionStatusFromTaskStatus('Concluída') === 'Cumprida' && actionStatusFromTaskStatus('Cancelada') === 'Dispensada' && actionStatusFromTaskStatus('A fazer') === null, 'status da tarefa → providência');
ok(taskStatusFromActionStatus('Cumprida') === 'Concluída' && taskStatusFromActionStatus('Dispensada') === 'Cancelada' && taskStatusFromActionStatus('Pendente') === null, 'status da providência → tarefa');
const mk = (id: string, mv: string | undefined, st: Task['status']): Task => ({ ...(t as any), id, movementId: mv, status: st, createdAt: '' });
ok(openTasksForMovement([mk('a', 'mov-1', 'A fazer'), mk('b', 'mov-1', 'Concluída'), mk('c', 'mov-2', 'A fazer'), mk('d', undefined, 'Em andamento')], 'mov-1').map(x => x.id).join() === 'a', 'só tarefas abertas do andamento são encerradas');

console.log('5. Componente');
const html0 = renderToStaticMarkup(<MovementActionFields value={EMPTY_MOVEMENT_ACTION_FORM} onChange={() => {}} />);
ok(html0.includes('Providência necessária') && !html0.includes('Data-limite'), 'vazio: só o campo de texto aparece');
const html1 = renderToStaticMarkup(<MovementActionFields value={{ ...EMPTY_MOVEMENT_ACTION_FORM, actionRequired: 'x' }} onChange={() => {}} suggestedDueDate="2026-12-22" />);
ok(html1.includes('Data-limite') && html1.includes('Gerar tarefa') && html1.includes('22/12/2026') && html1.includes('não aparece no portal'), 'com texto: data, tarefa, sugestão e aviso de privacidade');
const html2 = renderToStaticMarkup(<MovementActionFields value={{ ...EMPTY_MOVEMENT_ACTION_FORM, actionRequired: 'x' }} onChange={() => {}} allowCreateTask={false} showStatus />);
ok(!html2.includes('Gerar tarefa') && html2.includes('Cumprida'), 'edição: sem gerar tarefa, com situação');

console.log('6. CPF (fora do demo)');
const prev = process.env.VITE_APP_ENV;
process.env.VITE_APP_ENV = 'production';
ok(!isValidCPF('000.000.000-00') && !isValidCPF('123.456.789-00') && !isValidCPF('111.222.333-44'), 'produção: CPFs de teste rejeitados');
ok(isValidCPF('111.444.777-35'), 'produção: CPF matematicamente válido continua aceito');
process.env.VITE_APP_ENV = 'demo';
ok(isValidCPF('123.456.789-00') && isValidCPF('000.000.000-00'), 'demo: CPFs de teste aceitos');
ok(!isValidCPF('111.111.111-11'), 'demo: repetidos continuam inválidos');
if (prev === undefined) delete process.env.VITE_APP_ENV; else process.env.VITE_APP_ENV = prev;

console.log(`\nRESULTADO FINAL: ${passed} aprovados | ${failed} falharam`);
process.exit(failed ? 1 : 0);
