# Etapa 15 — Usuário único, limpeza de funcionalidades excluídas e correções

## Alterado
- **"Hoje" em UTC corrigido** (`FinancialReports.tsx`): o horizonte dos relatórios usa data local (`localDateISO`). Antes, após 21h em Brasília, o sistema já considerava o dia seguinte.
- **Node fixado**: `engines >=24.12.0` no `package.json`, `NODE_VERSION = "24"` no `netlify.toml`; `start` usa `tsx server.ts` (`tsx` movido para `dependencies`; `bun.lock` ajustado).
- **Zero erros de `tsc`** (src e testes). Ao tipar `resolveRecordRelations`, surgiu e foi corrigido um bug real: na edição de lançamento financeiro, `...relation.value` sobrescrevia `status` e `paidAmount` normalizados.
- **Gestão de usuários removida**: tela `UsersPermissions`, aba/menu "Equipe & Permissões", handlers, matriz RBAC (`auth.ts`), tipos `AppModule/AppAction`, checagens de papel e seletores de responsável (Tarefas, Agenda, Caso, Processos). Mantidos: sessão do titular e os campos antigos nos dados (`responsibleId`, `registeredByUserId`, `userRole`, coleção `users` no backup).
  - Processos: "Advogado responsável" virou campo de texto livre (padrão: o titular), útil para histórico.
- **PJe / DataJud / documentos removidos**: regras `documents`, `pje_credentials`, `pje_tracking_rules`, `datajud_sync_records` do `firestore.rules`; entidades correspondentes do `firebase-blueprint.json`; coleções e bloqueios no adaptador e nos tipos; origem "Integração PJe" no histórico do caso; textos "equipe". Backups antigos que tragam `documents` continuam importáveis (o campo é validado e ignorado).
- **Link do Google Drive** (cliente e processo): campo opcional `driveUrl`, validado (somente https em drive.google.com / docs.google.com), aberto com `noopener noreferrer`. Não é exposto ao portal do cliente.
- **Testes**: `run-regression.mjs` agora descobre todas as suítes (38; as 2 que exigem emulador/Firebase real ficam fora, salvo `RUN_EXTERNAL_SUITES=1`); testes defasados atualizados; nova suíte `test_etapa15_usuario_unico_suite.ts`.

## Rodada 2 (Médias)
- **Bundle dividido**: telas carregadas sob demanda (`React.lazy` + `Suspense`) e chunks separados para React e Firebase. Carga inicial do app: de 1,45 MB para ~172 KB de código próprio (+ React 213 KB e Firebase 548 KB, em cache separado). O pacote do Firebase ainda gera o aviso de >500 KB do Vite, o que é esperado para o SDK.
- **Cabeçalhos de segurança** (`netlify.toml`): `X-Frame-Options: DENY`, HSTS, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin-allow-popups` (necessário para o login Google por popup) e CSP em modo **somente relatório**. Para passar a bloquear, depois de usar o sistema sem violações no console, renomeie o cabeçalho para `Content-Security-Policy`.
- **Verificação em navegador (Chromium)**: o build carrega a tela de login sem erros e sem violações de CSP; as telas Dashboard, Clientes, Processos, Casos, Tarefas e Agenda renderizam sem erro com dados de exemplo; formulários de processo, caso, cliente, tarefa e agenda abrem. Corrigida a grade de filtros de Casos (sobrava espaço após remover o filtro de advogado) e o texto fixo "Responsável: Advogado" do Dashboard. O login real (Google) não pôde ser exercitado.
- `run-regression.mjs` agora gera o build antes das suítes.

## Rodada 3 (Tarefas e Agenda)
- **Tarefas (3.5)**: cartões no topo (Pendentes, Atrasadas, Vencem em 7 dias, Concluídas), clicáveis como filtro rápido. Lógica em `src/services/taskIndicators.ts` (datas locais).
- **Agenda (3.6)**: novas visões **Semana** e **Dia** (`AgendaPeriodView.tsx`); navegação anterior/próximo por mês, semana ou dia.
- **Agenda integrada** (`src/services/agendaItems.ts`): tarefas em aberto com vencimento e providências pendentes de andamentos aparecem na agenda como itens derivados, somente leitura. Providência que já virou tarefa aparece só como tarefa (sem duplicidade). Nada é gravado em duplicidade.
- Corrigido o botão "Ir para Hoje", que tinha "Out/2026" fixo no código, e a lista da agenda, que ordenava o array de eventos recebido por prop (mutação).
- Testes: `test_agenda_integrada_suite.ts` (26 verificações) e seção 6 da suíte da etapa 15.

## Rodada 4 (campos que faltavam: seções 3.2, 3.3 e 3.7)
- **Clientes**: campos *profissão* (PF) e *situação* (Ativo/Inativo; cadastros antigos contam como Ativo), selo "Inativo" na lista e filtro por situação.
- **Processos**: *CPF/CNPJ da parte contrária* (validado quando informado), *fase processual* e *link de consulta processual* (manual; só http/https; sem consulta automática a tribunais).
- **Financeiro**: *data de competência* no lançamento (em branco = vencimento; lançamentos antigos usam o vencimento) e relatório **Resultado por competência** em Relatórios.
- **Correção de erro da rodada 1**: o link do Drive e os campos novos do processo, quando esvaziados no formulário, não eram removidos do banco (o valor antigo voltava ao recarregar). Processos e clientes agora enviam a lista de campos a remover.
- **Dashboard (3.1)**: a lacuna apontada na auditoria não existia; "processos encerrados" e "em providência" já aparecem no cartão "Processos Ativos".
- Textos da agenda e dos relatórios: mês/dia da semana com só a primeira letra maiúscula ("novembro de 2026").
- Testes: `test_campos_cliente_processo_financeiro_suite.ts` (25 verificações, inclusive que o portal do cliente não expõe nenhum dos campos novos).

## Revisão final
- **Exclusões do prompt (seção 4)**: sem DataJud/PJe/robôs, sem upload de documentos (o único campo de arquivo é a restauração de backup em Configurações), sem gestão de usuários/equipe, sem módulo de documentos. O Drive é só um link opcional.
- **Botões**: 269 botões analisados; nenhum sem ação (os 4 sem `onClick` são envios de formulário ou o botão propositalmente desabilitado do WhatsApp).
- **Exclusões**: todas passam por tela de confirmação. A *revogação de link do portal*, que cortava o acesso do cliente sem confirmar, agora pede confirmação.
- **Datas**: nenhuma data fixa no código fora dos dados de demonstração.
- Menu "Novo Registro" do Caso agora também abre por foco/teclado (antes só por mouse).

## Itens Baixos (concluídos)
- **Sobras do AI Studio removidas**: dependência `@google/genai`, `GEMINI_API_KEY` e `APP_URL` do `.env.example`, capacidade Gemini do `metadata.json`, plugin do Vite que escondia artefatos internos e a pasta `public/assets/aistudio`. Os dois textos colados ali foram **preservados** em `docs/arquivo-ai-studio/` (fora de `public/`, nunca publicados). Pacote renomeado para `lexflow` (`package.json` e `bun.lock`, edição mínima; as entradas transitivas do genai no `bun.lock` serão podadas no próximo `bun install`).
- **Refatoração pontual, sem reescrita**:
  - `CaseFolderView.tsx` (3.858 → 3.667 linhas): resumo financeiro e linha do tempo do caso viraram funções puras em `src/services/caseSummaries.ts`; formatadores de moeda/data em `src/services/formatters.ts`.
  - `App.tsx` (2.961 → 2.894 linhas): validação de vínculos em `src/services/recordRelations.ts` (agora testada chamando a função direto, sem ler o código-fonte por regex); `ScreenLoading` e `SidebarBtn` em `src/components/AppChrome.tsx`.
  - Conferido no navegador: a Pasta do Caso renderiza igual (linha do tempo, finanças, abas). Testes novos: `test_case_summaries_suite.ts` (12 verificações).

## Pendências
- Rodar `npm run audit:firebase:runtime` e o teste de regras no emulador com seu Firebase.
- `seedService` (demonstração) ainda cria colaboradores fictícios usr-2..4 só em ambiente demo.
- E-mail do titular fixo em `firebaseAuth.ts` (mudar de e-mail exige alterar o código; a proteção real é a claim `owner` + regras do Firestore).
- Pequenas diferenças de vocabulário contra o prompt: não há "tipo de ação" separado de "classe processual"/"assunto"; os tipos de evento da agenda não têm "sessão de julgamento" nem "consulta" (usar "audiência"/"atendimento" ou "outro").
- `preparePJeMovementsForImport` (código morto, não usado pelo app) segue em `movementIdGenerator.ts` por ter testes próprios.
- Conferir visualmente no navegador as telas alteradas (filtros do Caso, formulários).
- `bun.lock` já estava defasado em relação ao `package.json` (ex.: esbuild).
