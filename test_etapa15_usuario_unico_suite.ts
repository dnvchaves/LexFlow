/**
 * Etapa 15 — Sistema de usuário único, limpeza de funcionalidades excluídas,
 * link simples do Google Drive e correção do "hoje" em UTC.
 */
import fs from 'node:fs';
import path from 'node:path';
import { normalizeDriveUrl } from './src/services/driveLink';
import { buildStrictPublicPortalDto } from './netlify/functions/portalCore';

let passed = 0;
let failed = 0;
function ok(cond: boolean, msg: string) {
  if (cond) { passed++; console.log(`  ✓ ${msg}`); }
  else { failed++; console.error(`  ✗ ${msg}`); }
}
const read = (f: string) => fs.readFileSync(path.resolve(process.cwd(), f), 'utf8');
const exists = (f: string) => fs.existsSync(path.resolve(process.cwd(), f));

console.log('\n1. Gestão de usuários e papéis removida');
{
  const app = read('src/App.tsx');
  const auth = read('src/services/auth.ts');
  ok(!exists('src/components/UsersPermissions.tsx'), 'Tela UsersPermissions removida');
  ok(!/activeTab === 'usuarios'/.test(app), "Aba 'usuarios' ausente do App");
  ok(!/handleAddUser|handleUpdateUser|UsersPermissions/.test(app), 'Handlers de usuário ausentes do App');
  ok(!/hasPermission|assertPermission|ROLE_PERMISSIONS/.test(app + auth), 'Matriz RBAC removida (App e auth)');
  ok(!/Equipe & Permissões/.test(app), 'Menu "Equipe & Permissões" removido');
  for (const f of ['Processes', 'Tasks', 'CalendarView', 'CaseFolderView', 'Clients', 'Financial', 'HonorariumContracts', 'FinancialReports', 'Configuracoes']) {
    ok(!/hasPermission|users\.map\(/.test(read(`src/components/${f}.tsx`)), `${f}: sem checagem de papel nem seletor de usuários`);
  }
  ok(/saveSession|getActiveSession|clearSession/.test(auth), 'Sessão do titular preservada em auth.ts');
}

console.log('\n2. Restos de PJe / DataJud / documentos removidos');
{
  const rules = read('firestore.rules');
  ok(!/match \/(pje_credentials|pje_tracking_rules|datajud_sync_records|documents)\//.test(rules), 'firestore.rules sem regras das funcionalidades excluídas');
  const blueprint = read('firebase-blueprint.json');
  ok(!/PJe|datajud|integracao_pje|LegalDocument/i.test(blueprint), 'blueprint sem PJe, DataJud ou documentos');
  const cfv = read('src/components/CaseFolderView.tsx');
  ok(!/integracao_pje|Integração PJe|Sincronização Tribunal/.test(cfv), 'Histórico do caso sem origem PJe');
  ok(!/pje_credentials|pje_tracking_rules/.test(read('src/services/persistence/types.ts') + read('src/services/persistence/FirestoreAdapter.ts')), 'Camada de persistência sem coleções PJe');
}

console.log('\n3. Link do Google Drive (apenas endereço)');
{
  const good = normalizeDriveUrl('https://drive.google.com/drive/folders/abc123');
  ok(good.ok && good.value === 'https://drive.google.com/drive/folders/abc123', 'Link válido do Drive é aceito');
  ok(normalizeDriveUrl('https://docs.google.com/document/d/xyz/edit').ok, 'Link do Google Docs é aceito');
  const empty = normalizeDriveUrl('   ');
  ok(empty.ok && empty.value === undefined, 'Campo vazio é válido (opcional)');
  ok(!normalizeDriveUrl('http://drive.google.com/x').ok, 'http:// é recusado');
  ok(!normalizeDriveUrl('https://evil.example.com/drive.google.com').ok, 'Domínio de terceiros é recusado');
  ok(!normalizeDriveUrl('https://drive.google.com.evil.com/x').ok, 'Domínio parecido é recusado');
  ok(!normalizeDriveUrl('javascript:alert(1)').ok, 'javascript: é recusado');
  ok(!normalizeDriveUrl('texto qualquer').ok, 'Texto que não é URL é recusado');
  ok(!normalizeDriveUrl('https://drive.google.com/' + 'a'.repeat(600)).ok, 'Link excessivamente longo é recusado');
  ok(/rel="noopener noreferrer"/.test(read('src/components/Clients.tsx')) && /rel="noopener noreferrer"/.test(read('src/components/Processes.tsx')), 'Links abrem com noopener noreferrer');

  const dto = buildStrictPublicPortalDto({
    processRecord: { id: 'p1', number: '0001', clientId: 'c1', distributionDate: '2026-01-01', driveUrl: 'https://drive.google.com/drive/folders/segredo', observations: 'nota' } as any,
    clientRecord: { id: 'c1', name: 'Cliente', driveUrl: 'https://drive.google.com/drive/folders/segredo2' } as any,
    movements: [],
    lawyerRecord: null,
    settings: null,
  } as any);
  ok(!JSON.stringify(dto).includes('drive.google.com'), 'Portal do cliente NÃO expõe o link do Drive');
}

console.log('\n4. Correções de integridade');
{
  const fr = read('src/components/FinancialReports.tsx');
  ok(!/horizon\.toISOString\(\)/.test(fr) && /localDateISO\(horizon\)/.test(fr), 'Relatórios financeiros: "hoje"/horizonte em data local, não UTC');
  const app = read('src/App.tsx');
  ok(/\.\.\.relation\.value,\n\s+paidAmount: normalizedPaidAmount,\n\s+status: normalizedStatus,/.test(app), 'Edição de lançamento: status e valor pago normalizados não são sobrescritos');
  ok(/"engines"/.test(read('package.json')) && /NODE_VERSION/.test(read('netlify.toml')), 'Versão do Node fixada (engines + Netlify)');
  ok(/"start": "tsx server\.ts"/.test(read('package.json')), 'Script start não depende de TypeScript nativo do Node');
}

console.log('\n5. Cabeçalhos de segurança e carregamento sob demanda');
{
  const toml = read('netlify.toml');
  ok(/X-Frame-Options = "DENY"/.test(toml), 'X-Frame-Options: DENY');
  ok(/Strict-Transport-Security/.test(toml), 'HSTS configurado');
  ok(/Permissions-Policy/.test(toml), 'Permissions-Policy configurada');
  ok(/Cross-Origin-Opener-Policy = "same-origin-allow-popups"/.test(toml), 'COOP compatível com login Google por popup');
  ok(/Content-Security-Policy-Report-Only = "[^"]*object-src 'none'[^"]*frame-ancestors 'none'/.test(toml), 'CSP em modo relatório (não bloqueia; promover depois de validar no navegador)');
  const app = read('src/App.tsx');
  for (const c of ['Clients', 'Processes', 'CaseFolderView', 'Tasks', 'CalendarView', 'Financial', 'HonorariumContracts', 'FinancialReports', 'AuditLogs', 'Configuracoes', 'PortalPublicRoute', 'SeedDemoModal']) {
    ok(new RegExp(`const ${c} = lazy\\(\\(\\) => import\\('./components/${c}'\\)\\)`).test(app), `${c} carregado sob demanda`);
  }
  ok(/<Suspense fallback=\{<ScreenLoading \/>\}>/.test(app), 'Suspense com indicador de carregamento nas telas');
  ok(!/Responsável: Advogado/.test(read('src/components/Dashboard.tsx')), 'Dashboard sem texto fixo "Responsável: Advogado"');
}

console.log('\n6. Agenda integrada, visões semanal/diária e indicadores de tarefas');
{
  const cal = read('src/components/CalendarView.tsx');
  ok(/'mes' \| 'semana' \| 'dia' \| 'agenda'/.test(cal), 'Agenda tem visões Mês, Semana, Dia e Agenda');
  ok(/buildAgendaEntries\(/.test(cal), 'Agenda usa tarefas e providências (itens derivados)');
  ok(!/Ir para Hoje \(Out\/2026\)/.test(cal) && !/month !== 9/.test(cal), 'Botão "Ir para Hoje" não tem mês fixo (Out/2026)');
  ok(/selectedEvent\.origin \? \(/.test(cal), 'Itens derivados abrem somente leitura (sem "Excluir Evento")');
  ok(/tasks=\{tasks\}/.test(read('src/App.tsx')) && /movements=\{movements\}/.test(read('src/App.tsx')), 'App entrega tarefas e andamentos à agenda');
  ok(/data-testid="task-indicators"/.test(read('src/components/Tasks.tsx')), 'Tarefas exibem indicadores de prazo');
}

console.log(`\nResultado: ${passed} aprovados, ${failed} reprovados.`);
if (failed > 0) process.exit(1);
