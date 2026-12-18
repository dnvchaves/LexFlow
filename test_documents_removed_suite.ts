import * as fs from 'fs';
import * as path from 'path';

let passed = 0, failed = 0;
const ok = (c: boolean, m: string) => { if (c) { passed++; console.log(`  ✓ ${m}`); } else { failed++; console.error(`  ✗ ${m}`); } };
const read = (p: string) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf-8');

console.log('1. Módulo Documentos removido da aplicação');
ok(!fs.existsSync(path.resolve(process.cwd(), 'src/components/Documents.tsx')), 'Documents.tsx não existe mais');
const app = read('src/App.tsx');
const proc = read('src/components/Processes.tsx');
const cas = read('src/components/CaseFolderView.tsx');
ok(!/components\/Documents'/.test(app), 'App não importa Documents');
ok(!app.includes("activeTab === 'documentos'"), "App não tem aba/menu 'documentos'");
ok(!/handleAddDocument|handleDeleteDocument|setDocuments|useState<LegalDocument/.test(app), 'App sem estado nem handlers de documentos');
ok(!/onAddDocument|documents:\s*LegalDocument/.test(proc + cas), 'Processes e CaseFolderView sem props de documentos');
ok(!/setDetailTab\('documentos'\)|setActiveTab\('documentos'\)/.test(proc + cas), 'sem abas de documentos nas telas de processo e caso');
ok(!/Simulação de Upload|handleQuickAddDocument|isNewDocumentModalOpen/.test(cas), 'sem modal de upload simulado na Pasta do Caso');

console.log('2. Seed de demonstração sem documentos');
const db = read('src/services/db.ts');
const seed = read('src/services/seedService.ts');
ok(!db.includes('INITIAL_DOCUMENTS') && !seed.includes('INITIAL_DOCUMENTS'), 'INITIAL_DOCUMENTS removido do db e do seed');
ok(!seed.includes("collection: 'documents'"), 'seed não grava mais a coleção documents');

console.log('3. Compatibilidade com dados e backups antigos (migração não destrutiva)');
ok(/export interface LegalDocument/.test(read('src/types.ts')) && read('src/types.ts').includes('@deprecated'), 'tipo LegalDocument mantido como legado (@deprecated)');
ok(!read('firestore.rules').includes('match /documents/'), 'regra da coleção documents removida (default deny; documentos ficam no Google Drive)');
ok(/documents:\s*\[\]/.test(app), 'backup exportado mantém o campo documents (formato compatível)');

console.log(`\nRESULTADO FINAL: ${passed} aprovados | ${failed} falharam`);
process.exit(failed ? 1 : 0);
