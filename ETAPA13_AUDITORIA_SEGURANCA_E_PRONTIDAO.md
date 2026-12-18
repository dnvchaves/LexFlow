# LexFlow — Etapa 13: Auditoria de segurança e prontidão de ambiente

## Objetivo
Criar uma verificação local, reproduzível e sem exposição de segredos para conferir se as configurações essenciais do Firebase e do Portal do Cliente estão coerentes antes da publicação.

## Entregas
- `scripts/preflight.mjs`: verifica variáveis obrigatórias do frontend, credencial server-side do Firebase Admin, correspondência de projeto e databaseId, databaseId nomeado, sal de rate limit, regras essenciais do Firestore e redirecionamento da Netlify.
- `scripts/preflight.test.mjs`: quatro cenários automatizados, incluindo configuração válida, credenciais ausentes, divergência de projeto e databaseId default.
- Comandos adicionados ao `package.json`: `npm run audit:config`, `npm run audit:production` e `npm run test:preflight`.
- O diagnóstico nunca imprime API keys, private keys, JSON de service account ou o valor do sal criptográfico.

## Como executar
Após instalar dependências (os scripts de auditoria não dependem de pacotes externos):

```bash
npm run test:preflight
npm run audit:config
npm run audit:production
```

`audit:config` é adequado para diagnóstico local e pode apresentar avisos quando os segredos de produção não estão presentes. `audit:production` aplica os requisitos estritos de publicação.

## Resultado da auditoria estática desta cópia
- As regras do Firestore exigem a Custom Claim `owner: true` e e-mail verificado.
- As regras possuem negação padrão e bloqueio de acesso cliente às credenciais PJe.
- A coleção de auditoria impede update/delete via SDK cliente.
- O Portal do Cliente utiliza uma função server-side e exige credenciais Admin, databaseId nomeado e sal de rate limit.
- O frontend e o backend devem apontar para o mesmo projeto e o mesmo databaseId.
- O provisionamento da claim do proprietário permanece uma operação administrativa externa, executada com Firebase Admin SDK; o app não concede a própria autorização.

## Pendências que exigem acesso ao ambiente real
Esta etapa não autentica no Firebase de produção, não consulta o Console Firebase/Netlify e não executa o emulador Firestore. Para concluir a homologação real ainda será necessário executar o teste de login Google, confirmar a claim da conta proprietária, validar as regras no emulador/Firestore e realizar uma consulta controlada ao Portal do Cliente com credenciais server-side configuradas.

## Limites
A auditoria é estática e de configuração. Ela não substitui pentest, revisão independente das regras, teste ponta a ponta em navegador ou validação operacional com dados reais.
