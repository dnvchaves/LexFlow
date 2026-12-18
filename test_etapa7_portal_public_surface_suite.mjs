import fs from 'node:fs';
import assert from 'node:assert/strict';
const portal = fs.readFileSync('src/components/PortalCliente.tsx', 'utf8');
const route = fs.readFileSync('src/components/PortalPublicRoute.tsx', 'utf8');
const core = fs.readFileSync('netlify/functions/portalCore.ts', 'utf8');
const rules = fs.readFileSync('firestore.rules', 'utf8');

assert.match(portal, /portalData:\s*PublicPortalData/, 'componente exige DTO público sanitizado');
assert.doesNotMatch(portal, /process\?:\s*Process|client\?:\s*Client|movements\?:\s*ProcessMovement|lawyer\?:\s*User/, 'componente não aceita dados brutos internos por props');
assert.match(portal, /const visibleMovements = portalData\.movements/, 'histórico exibido vem exclusivamente do DTO');
assert.match(route, /credentials:\s*'omit'/, 'consulta pública não envia cookies/credenciais do navegador');
assert.match(route, /cache:\s*'no-store'/, 'consulta pública solicita resposta sem cache');
assert.match(route, /referrerPolicy:\s*'no-referrer'/, 'token não é enviado como referenciador a destinos subsequentes');
assert.match(core, /m\.visibleToClient === true/, 'backend filtra andamentos explicitamente autorizados');
assert.match(core, /processRecord\.confidential === true \|\| processRecord\.portalRevocationPending === true/, 'backend bloqueia segredo de justiça e revogação pendente');
assert.match(core, /linkAuthVersion < processAuthVersion/, 'backend impede reativação de links com versão antiga');
assert.match(rules, /match \/portal_links\/\{linkId\}[\s\S]*?allow read, write: if isOwner\(\);/, 'Firestore limita gerenciamento de links ao proprietário');
console.log('Etapa 7 — superfície pública do portal: 10/10 verificações aprovadas.');
