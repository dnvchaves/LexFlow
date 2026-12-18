# LexFlow — Etapa 11: Dashboard Executivo

## Objetivo
Evoluir o Dashboard existente para oferecer uma visão operacional e financeira resumida do escritório, sem substituir os módulos especializados e sem alterar a identidade visual já adotada.

## Entregas
- Indicador de pastas de casos em acompanhamento, desconsiderando pastas arquivadas administrativamente e casos encerrados/arquivados.
- Lista das próximas providências registradas nas pastas de casos, priorizadas pela data prevista.
- Agenda dos próximos sete dias, incluindo prazos, audiências e demais compromissos.
- Lista resumida de tarefas atrasadas, com acesso direto ao módulo de tarefas.
- Indicadores financeiros do mês: receitas recebidas, despesas pagas, resultado de caixa, receitas em aberto e receitas vencidas.
- Indicadores próprios de honorários a receber e honorários vencidos, calculados como subconjunto dos lançamentos financeiros vinculados a contratos, sem somá-los novamente ao caixa.
- Atividades recentes com data e horário, mantendo o histórico de auditoria como fonte.
- Acessos rápidos aos módulos de Casos, Calendário, Tarefas, Financeiro e Honorários.

## Regras de apuração
- Receitas recebidas no mês são consideradas pela data efetiva de recebimento (`paymentDate`). Para parcelas de honorários com histórico de recebimentos, são somados os pagamentos individualizados (`paymentHistory`) dentro do mês.
- Despesas pagas são consideradas pela data efetiva de pagamento (`paymentDate`), com fallback para o vencimento nos registros sem data de pagamento.
- Valores em aberto descontam o valor já pago (`paidAmount`).
- Honorários a receber e vencidos são identificados pelos lançamentos com `contractId`; portanto, são detalhamento do Financeiro, não receitas adicionais.
- Contratos de êxito sem parcelas geradas não aparecem como valor a receber, pois ainda não possuem lançamento financeiro exigível.
- O Dashboard não altera registros nem automatiza providências; apenas apresenta dados existentes.

## Arquivos alterados
- `src/components/Dashboard.tsx`
- `src/App.tsx`

## Validação
- Transpilação sintática dos dois arquivos TSX alterados: aprovada.
- Suíte da Etapa 10 executada novamente: 6/6 testes aprovados.
- Verificação integral de tipos e build Vite não executados nesta cópia porque as dependências do projeto (`node_modules`, incluindo `vite/client`) não estão instaladas.
- Não foi realizada integração real com Firebase.
