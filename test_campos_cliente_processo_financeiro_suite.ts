/**
 * Campos das seções 3.2, 3.3 e 3.7: profissão e situação do cliente; CPF/CNPJ da parte contrária,
 * fase processual e link de consulta no processo; data de competência no financeiro.
 */
import fs from 'node:fs';
import path from 'node:path';
import { normalizeExternalUrl } from './src/services/externalLink';
import { competenceMonthlyRows, getCompetenceDate } from './src/services/financialCompetence';
import { clearedOptionalProcessFields } from './src/services/portalService';
import { buildStrictPublicPortalDto } from './netlify/functions/portalCore';

let passed = 0, failed = 0;
const ok = (c: boolean, m: string) => { if (c) { passed++; console.log(`  ✓ ${m}`); } else { failed++; console.error(`  ✗ ${m}`); } };
const read = (f: string) => fs.readFileSync(path.resolve(process.cwd(), f), 'utf8');

console.log('\n1. Link de consulta processual (informado manualmente)');
{
  const good = normalizeExternalUrl('https://pje.tjes.jus.br/consulta?numero=123');
  ok(good.ok && !!good.value && good.value.startsWith('https://pje.tjes.jus.br/'), 'Link https de tribunal é aceito (qualquer domínio, uso manual)');
  const empty = normalizeExternalUrl('');
  ok(empty.ok && empty.value === undefined, 'Campo vazio é válido');
  ok(!normalizeExternalUrl('javascript:alert(1)').ok, 'javascript: é recusado');
  ok(!normalizeExternalUrl('data:text/html,<script>1</script>').ok, 'data: é recusado');
  ok(!normalizeExternalUrl('ftp://x.com/a').ok, 'Outros esquemas são recusados');
  ok(!normalizeExternalUrl('não é url').ok, 'Texto que não é URL é recusado');
  ok(!normalizeExternalUrl('https://x.com/' + 'a'.repeat(600)).ok, 'Link muito longo é recusado');
}

console.log('\n2. Data de competência');
{
  const base: any = { id: 'x', description: 'd', category: 'c', registeredByUserId: 'u', createdAt: '' };
  const trs: any[] = [
    { ...base, id: '1', type: 'receita', value: 1000, dueDate: '2026-12-10', competenceDate: '2026-11-30', status: 'Pendente' },
    { ...base, id: '2', type: 'despesa', value: 300, dueDate: '2026-12-05', status: 'Pago' },
    { ...base, id: '3', type: 'receita', value: 500, dueDate: '2026-12-20', competenceDate: '2026-12-20', status: 'Cancelado' },
    { ...base, id: '4', type: 'receita', value: 200, dueDate: '2027-02-01', status: 'Pendente' },
  ];
  ok(getCompetenceDate(trs[1]) === '2026-12-05', 'Sem competência, usa a data de vencimento (lançamentos antigos)');
  ok(getCompetenceDate(trs[0]) === '2026-11-30', 'Com competência, ela prevalece sobre o vencimento');
  const rows = competenceMonthlyRows(trs, '2026-01-01', '2026-12-31');
  ok(rows.length === 2 && rows[0].month === '2026-11' && rows[1].month === '2026-12', 'Agrupa por mês de competência e respeita o período');
  ok(rows[0].revenue === 1000 && rows[0].result === 1000, 'Receita vai para o mês de competência (nov), não para o do vencimento (dez)');
  ok(rows[1].expense === 300 && rows[1].result === -300, 'Despesa sem competência cai no mês do vencimento');
  ok(!rows.some((r) => r.revenue === 500), 'Lançamento cancelado fica de fora');
  ok(!rows.some((r) => r.month === '2027-02'), 'Fora do período não entra');
}

console.log('\n3. Campos limpos são removidos do banco (e não voltam ao recarregar)');
{
  const full: any = { id: 'p', driveUrl: 'https://drive.google.com/x', contraryPartyDocument: '1', phase: 'Recursal', externalUrl: 'https://a.b' };
  ok(clearedOptionalProcessFields(full) === undefined, 'Nada a remover quando todos os campos estão preenchidos');
  const cleared = clearedOptionalProcessFields({ id: 'p' } as any) || [];
  ok(['driveUrl', 'contraryPartyDocument', 'phase', 'externalUrl'].every((f) => cleared.includes(f)), 'Campos esvaziados no formulário são marcados para remoção');
  const partial = clearedOptionalProcessFields({ ...full, driveUrl: undefined } as any) || [];
  ok(partial.length === 1 && partial[0] === 'driveUrl', 'Somente o campo esvaziado é removido');
  const svc = read('src/services/portalService.ts');
  ok((svc.match(/deleteFields: clearedOptionalProcessFields\(procWithMeta\)/g) || []).length === 3, 'As três rotas de gravação do processo enviam os campos a remover');
  const app = read('src/App.tsx');
  ok(/clientWithMeta\.driveUrl === undefined\) deleteFields\.push\('driveUrl'\)/.test(app) && /clientWithMeta\.profession === undefined\) deleteFields\.push\('profession'\)/.test(app), 'Cliente: link do Drive e profissão esvaziados são removidos do banco');
}

console.log('\n4. Portal do cliente não expõe os campos internos novos');
{
  const dto = buildStrictPublicPortalDto({
    processRecord: { id: 'p1', number: '0001', clientId: 'c1', distributionDate: '2026-01-01', contraryPartyDocument: '111.222.333-96', phase: 'FASE-INTERNA', externalUrl: 'https://tribunal.example/consulta-secreta', driveUrl: 'https://drive.google.com/x' } as any,
    clientRecord: { id: 'c1', name: 'Cliente', profession: 'PROFISSAO-INTERNA', status: 'Inativo', driveUrl: 'https://drive.google.com/y' } as any,
    movements: [], lawyerRecord: null, settings: null,
  } as any);
  const json = JSON.stringify(dto);
  ok(!/111\.222\.333-96|FASE-INTERNA|consulta-secreta|PROFISSAO-INTERNA|drive\.google\.com/.test(json), 'DTO público não contém CPF/CNPJ da parte contrária, fase, links nem profissão');
}

console.log('\n5. Telas');
{
  const clients = read('src/components/Clients.tsx');
  ok(/Situação do cliente/.test(clients) && /Profissão/.test(clients) && /statusFilter/.test(clients), 'Clientes: profissão, situação e filtro por situação');
  const procs = read('src/components/Processes.tsx');
  ok((procs.match(/Fase Processual/g) || []).length >= 3 && (procs.match(/CPF\/CNPJ da Parte Contrária/g) || []).length >= 3, 'Processos: fase e CPF/CNPJ da parte contrária nos formulários e no detalhe');
  ok(/isValidCPF\(partyDoc\)/.test(procs) && /isValidCNPJ\(partyDoc\)/.test(procs), 'CPF/CNPJ da parte contrária é validado quando informado');
  ok(/rel="noopener noreferrer"/.test(procs) && /Abrir consulta processual/.test(procs), 'Link de consulta abre com noopener noreferrer');
  ok(/Data de Competência/.test(read('src/components/Financial.tsx')) && /resultado-competencia/.test(read('src/components/FinancialReports.tsx')), 'Financeiro: campo de competência e relatório por competência');
}

console.log(`\nResultado: ${passed} aprovados, ${failed} reprovados.`);
if (failed > 0) process.exit(1);
