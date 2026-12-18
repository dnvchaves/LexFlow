# LexFlow — Etapa 10: Relatórios Financeiros

## Entregas
- Novo item de navegação **Relatórios Financeiros**, separado dos relatórios gerenciais e do log de auditoria.
- Filtros por intervalo de datas, cliente e caso.
- Visão geral de recebimentos, despesas pagas, resultado de caixa, valores a receber, valores a pagar e receitas vencidas.
- Resultado mensal com base nas datas efetivas dos pagamentos/recebimentos.
- Previsão de receitas abertas com vencimento nos próximos 90 dias.
- Consolidação por cliente e por caso.
- Relatório de contratos de honorários, com valor contratado/estimado, recebido, saldo de parcelas e filtro por situação, incluindo identificação de inadimplência por parcelas vencidas.
- Exportação CSV condicionada à permissão `financial.export` e impressão pelo navegador.

## Regras de apuração
- Lançamentos cancelados não integram os indicadores.
- Valores efetivamente recebidos/pagos usam a data de pagamento.
- Valores ainda em aberto usam o vencimento.
- Recebimentos parciais de parcelas de honorários utilizam cada item do `paymentHistory`, evitando atribuir o total acumulado à data do último recebimento.
- Para registros antigos sem histórico de pagamentos, o relatório utiliza `paidAmount` e `paymentDate`; quando ambos não existem e o lançamento está Pago, usa o vencimento como referência histórica.
- Contratos são filtrados pela data de assinatura. Recebimentos e saldo são apurados pelas parcelas financeiras relacionadas.
- Contratos de êxito sem parcelas geradas são apresentados como valor contratado/estimado, mas não são contabilizados como saldo vencido ou a receber até a geração das parcelas.

## Arquivos
- `src/components/FinancialReports.tsx`
- `src/services/financialReportRules.ts`
- `src/App.tsx`
- `test_etapa10_financial_reports_suite.mjs`

## Validação
- Suíte específica da Etapa 10: 6/6 aprovada.
- Suíte de honorários da Etapa 9: 15/15 aprovada.
- Suíte de revisão financeira da Etapa 8: 7/7 aprovada.
- Suíte de integridade relacional da Etapa 6: 8/8 aprovada.
- Suíte da superfície pública do portal da Etapa 7: 10/10 aprovada.
- Transpilação sintática dos arquivos TSX/TS alterados: aprovada.
- Build integral e integração real com Firebase não executados nesta cópia.
