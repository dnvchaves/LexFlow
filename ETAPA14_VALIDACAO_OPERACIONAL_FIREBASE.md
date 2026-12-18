# LexFlow — Etapa 14: Validação operacional do Firebase

## Objetivo
Disponibilizar uma auditoria de leitura que confirme, no ambiente escolhido pelo responsável, se o Firebase Admin consegue localizar a conta proprietária e acessar o banco Firestore nomeado correto. Esta etapa não provisiona claims, não cria/edita/exclui documentos e não altera regras.

## Verificações automatizadas
- Projeto Firebase esperado: `gen-lang-client-0231897226`.
- Banco nomeado esperado: `ai-studio-lexflowgestojurd-a4daeeff-8614-48e1-84b7-66a50df4c206`.
- Correspondência entre projeto/banco do frontend e backend.
- Existência da conta proprietária `davidvieira.advocacia@gmail.com` no Firebase Authentication.
- Conta ativa, e-mail verificado, provedor `google.com` e Custom Claim `owner: true`.
- Conexão administrativa de leitura ao Firestore nomeado e listagem apenas da quantidade de coleções, sem exibir nomes ou documentos.

## Como executar em ambiente local seguro
1. Descompacte o projeto e instale as dependências com `npm install`.
2. Configure as variáveis de ambiente localmente, sem enviar credenciais por chat e sem incluí-las no repositório.
3. Defina `FIREBASE_PROJECT_ID` e `FIRESTORE_DATABASE_ID` com os identificadores oficiais descritos acima.
4. Disponibilize uma credencial administrativa por `FIREBASE_SERVICE_ACCOUNT_JSON` (JSON ou Base64) ou configure Application Default Credentials (`GOOGLE_APPLICATION_CREDENTIALS`/ADC) no terminal seguro.
5. Execute `npm run test:firebase-runtime` para os testes unitários sem rede.
6. Execute `npm run audit:firebase:runtime` para a consulta real, somente leitura.

A conta de serviço deve ter somente as permissões administrativas necessárias à leitura de Authentication e Firestore para esta auditoria. Nunca coloque a chave privada em variável `VITE_*`, arquivo público ou frontend.

## Provisionamento da claim
O script existente `provision_owner_claim.ts` continua separado. Ele opera em dry-run por padrão. Não execute `--apply` nesta etapa sem confirmar primeiro que o dry-run identificou a conta correta, que o e-mail está verificado, que o provedor Google está vinculado e que a credencial pertence ao projeto oficial. A gravação exige também `--confirm-email=davidvieira.advocacia@gmail.com`.

## Limites desta etapa
A auditoria real depende de credenciais e conectividade disponíveis no computador/ambiente do responsável. Ela não foi executada nesta cópia porque não foram fornecidas credenciais administrativas nem autorização para acessar o projeto Firebase. Testes unitários e verificações estáticas não equivalem a homologação real. Login via navegador, regras no emulador, portal publicado e restauração de backup continuam exigindo testes separados.
