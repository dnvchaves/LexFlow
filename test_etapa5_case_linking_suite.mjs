import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
// O resolvedor vive em um serviço puro (extraído de App.tsx): o teste o chama diretamente.
const { resolveRecordRelations } = await import('./src/services/recordRelations.ts');
const app = read('./src/App.tsx');
assert.ok(app.includes("from './services/recordRelations'"), 'App usa o serviço de vínculos');

const client = { id: 'cli-1' };
const caseA = { id: 'case-A', clientId: 'cli-1', processIds: ['proc-A'] };
const caseB = { id: 'case-B', clientId: 'cli-1', processIds: [] };
const procA = { id: 'proc-A', caseId: 'case-A', clientId: 'cli-1' };
const procUnlinked = { id: 'proc-X', clientId: 'cli-1' };
const ctx = { cases: [caseA, caseB], processes: [procA, procUnlinked], clients: [client] };
const resolve = (input) => resolveRecordRelations(input, ctx);

let result = resolve({ caseId: 'case-A', processId: 'proc-A', clientId: 'cli-1' });
assert.equal(result.value.caseId, 'case-A', 'aceita processo vinculado ao caso informado');
assert.equal(result.value.clientId, 'cli-1', 'preserva cliente titular do caso');

result = resolve({ caseId: 'case-B', processId: 'proc-A', clientId: 'cli-1' });
assert.match(result.error, /outro caso/, 'rejeita processo pertencente a outro caso');

result = resolve({ caseId: 'case-A', processId: 'proc-X', clientId: 'cli-1' });
assert.match(result.error, /não está vinculado a um caso/, 'rejeita processo sem vínculo com o caso informado');

result = resolve({ caseId: 'case-A', clientId: 'cli-inexistente' });
assert.match(result.error, /cliente relacionado não existe/, 'rejeita cliente inexistente');

result = resolve({ processId: 'proc-A' });
assert.equal(result.value.caseId, 'case-A', 'infere o caso a partir do processo');
assert.equal(result.value.clientId, 'cli-1', 'infere o cliente a partir do processo');

result = resolve({ caseId: 'case-B', clientId: 'cli-1' });
assert.equal(result.value.caseId, 'case-B', 'permite registro diretamente vinculado ao caso sem processo');

for (const [file, expected] of [
  ['./src/components/Tasks.tsx', ['cases: CaseFolder[]', 'caseId: caseId || undefined', 'Caso Vinculado']],
  ['./src/components/CalendarView.tsx', ['cases: CaseFolder[]', 'caseId: caseId || undefined', 'Caso Vinculado']],
  ['./src/components/Financial.tsx', ['cases: CaseFolder[]', 'caseId: caseId || undefined', 'Caso Vinculado']]
]) {
  const source = read(file);
  for (const fragment of expected) assert.ok(source.includes(fragment), `${file}: ${fragment}`);
}

console.log('Etapa 5 — vínculo direto de Caso');
console.log('Suíte de vínculos aprovada.');
