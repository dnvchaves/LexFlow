# LexFlow — Etapa 12: Estabilidade e validação de regressão

## Objetivo
Consolidar uma forma reproduzível de executar os testes centrais das etapas anteriores e registrar o estado técnico da versão após o Dashboard Executivo, sem alterar funcionalidades ou identidade visual.

## Entregas
- Adicionado `scripts/run-regression.mjs`, que executa em sequência as suítes centrais das etapas 5 a 10.
- Adicionado o comando `npm run test:regression` ao `package.json`.
- Mantidos os módulos, dados e regras funcionais da Etapa 11 sem alterações nesta etapa.

## Execução
Após instalar as dependências do projeto (`npm install`), executar:

```bash
npm run test:regression
```

O executor utiliza o pacote `tsx`, já declarado em `devDependencies`, para carregar os módulos TypeScript utilizados pelas suítes.

## Verificações realizadas nesta cópia

| Verificação | Resultado |
|---|---:|
| Etapa 5 — vínculos diretos de casos | 1 suíte aprovada |
| Etapa 6 — integridade relacional | 8/8 |
| Etapa 7 — superfície pública do Portal do Cliente | 10/10 |
| Etapa 8 — revisão financeira | 7/7 |
| Etapa 9 — contratos de honorários | 15/15 |
| Etapa 10 — relatórios financeiros | 6/6 |
| Regras estáticas do Firestore | 60 verificações aprovadas |
| Remoção do módulo Documentos e compatibilidade legada | 12 verificações aprovadas |

As suítes acima foram executadas nesta cópia usando o suporte de carregamento TypeScript disponível no ambiente. O novo comando padroniza a execução futura com `tsx`, dependência já prevista no projeto.

## Limitações identificadas
- `node_modules` não está presente nesta cópia; portanto, não foi possível executar `npm run build` nem a verificação integral `tsc --noEmit`.
- A verificação de tipos foi tentada e interrompida pela ausência de `vite/client`, dependência disponibilizada pela instalação do projeto.
- Não foi executado teste integrado contra um projeto Firebase/Firestore real nem teste de navegação ponta a ponta em navegador.
- Algumas suítes antigas não foram executadas neste ambiente por dependerem de resolução de módulos TypeScript/JSX e dependências não instaladas.

## Resultado
A etapa entrega um comando único e reproduzível para a regressão funcional principal. Não representa homologação de produção, validação completa de tipos, build ou certificação de segurança. Essas verificações devem ser realizadas após instalar as dependências e configurar o ambiente Firebase de teste.
