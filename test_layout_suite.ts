import fs from 'fs';
import path from 'path';

function assert(condition: boolean, description: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${description}`);
    process.exit(1);
  } else {
    console.log(`✅ PASSED: ${description}`);
  }
}

function runLayoutTests() {
  console.log("=================================================");
  console.log("LEXFLOW - SUÍTE DE TESTES DE LAYOUT E ROLAGEM");
  console.log("=================================================\n");

  const appTsxPath = path.resolve('src/App.tsx');
  const indexCssPath = path.resolve('src/index.css');

  const appTsx = fs.readFileSync(appTsxPath, 'utf-8');
  const indexCss = fs.readFileSync(indexCssPath, 'utf-8');

  // Teste 1: Configuração global no CSS
  console.log("--- 1. Configuração Global de Viewport no CSS ---");
  assert(indexCss.includes('html, body, #root'), "index.css define regras para html, body, #root");
  assert(indexCss.includes('height: 100%'), "index.css garante height: 100% no container raiz");

  // Teste 2: Container principal da aplicação
  console.log("\n--- 2. Container Principal da Aplicação ---");
  assert(appTsx.includes('h-screen') && appTsx.includes('overflow-hidden') && appTsx.includes('flex-col'), 
    "Container principal possui h-screen, overflow-hidden e flex-col para impedir rolagem da janela inteira");
  assert(appTsx.includes('h-[100dvh]'), "Container principal inclui h-[100dvh] para compatibilidade dinâmica em navegadores modernos");

  // Teste 3: Cabeçalho com altura fixa e sem encolhimento
  console.log("\n--- 3. Cabeçalho Corporativo ---");
  assert(appTsx.includes('h-16') && appTsx.includes('shrink-0'), 
    "Cabeçalho corporativo possui altura fixa (h-16) e shrink-0 para não ser espremido ou deslocado");

  // Teste 4: Layout wrapper com min-h-0 e flex-1
  console.log("\n--- 4. Container de Conteúdo (Sidebar + Viewport) ---");
  assert(appTsx.includes('flex-1 flex overflow-hidden min-h-0'), 
    "Container flex-1 possui min-h-0 e overflow-hidden para isolamento estrito de rolagem");

  // Teste 5: Menu Lateral Desktop (Posicionamento e Rolagem Interna)
  console.log("\n--- 5. Menu Lateral Desktop (Sidebar) ---");
  assert(appTsx.includes('h-full min-h-0') && appTsx.includes('shrink-0') && appTsx.includes('hidden sm:flex'), 
    "Menu lateral desktop possui h-full, min-h-0 e shrink-0, garantindo permanência estável e altura total disponível");
  assert(appTsx.includes('py-3 flex-1 overflow-y-auto min-h-0 space-y-1'), 
    "Lista de opções do menu possui overflow-y-auto e min-h-0 para rolagem interna independente caso haja muitas opções");
  assert(appTsx.includes("sidebarOpen ? 'w-60' : 'w-16'"), 
    "Preserva controle de largura colapsada (w-16) e expandida (w-60)");
  assert(appTsx.includes('settings.tradeName') && appTsx.includes('shrink-0'), 
    "Rodapé do menu lateral possui shrink-0 para se manter fixado na base do menu");

  // Teste 6: Área de Conteúdo Principal (Main Viewport)
  console.log("\n--- 6. Área de Conteúdo Principal (Main) ---");
  assert(appTsx.includes('<main className="flex-1 overflow-y-auto min-h-0 min-w-0 p-4 sm:p-6 lg:p-8">'), 
    "Área de conteúdo principal <main> possui flex-1, overflow-y-auto, min-h-0 e min-w-0 para rolagem vertical independente");

  // Teste 7: Menu Mobile Responsivo
  console.log("\n--- 7. Menu Mobile Responsivo ---");
  assert(appTsx.includes('fixed inset-0 bg-slate-950/60 z-50 sm:hidden'), 
    "Menu mobile preservado como overlay fixo para telas menores que sm");
  assert(appTsx.includes('overflow-y-auto flex-1 min-h-0'), 
    "Menu mobile conta com rolagem interna de opções para telas compactas");

  // Teste 8: Compatibilidade de todas as rotas e abas
  console.log("\n--- 8. Verificação das Telas Internas Suportadas no Viewport ---");
  const expectedTabs = [
    'dashboard', 'casos', 'clientes', 'processos',
    'tarefas', 'calendario', 'financeiro',
    'relatorios', 'configuracoes'
  ];
  for (const tab of expectedTabs) {
    assert(appTsx.includes(`activeTab === '${tab}'`), `Aba '${tab}' está presente e renderizada dentro do viewport rolável`);
  }

  assert(!appTsx.includes("activeTab === 'documentos'"), "Aba 'documentos' foi removida do App");
  assert(!appTsx.includes("activeTab === 'usuarios'"), "Aba 'usuarios' (Equipe & Permissões) foi removida: sistema de usuário único");

  console.log("\n=================================================");
  console.log("TODOS OS TESTES DE LAYOUT E ROLAGEM PASSARAM! 🎉");
  console.log("=================================================");
}

runLayoutTests();
