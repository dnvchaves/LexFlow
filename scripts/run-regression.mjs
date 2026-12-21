import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Suítes que dependem de infraestrutura externa. Só rodam com RUN_EXTERNAL_SUITES=1
// (emulador do Firestore em execução / projeto Firebase real configurado).
const externalSuites = new Set([
  'test_firestore_rules_emulator.ts',
  'test_portal_real_firebase_integration.ts',
]);
const runExternal = process.env.RUN_EXTERNAL_SUITES === '1';

// Descobre todas as suítes automaticamente, para que nenhuma fique de fora da regressão.
const discovered = readdirSync(projectRoot)
  .filter((name) => /^test_.*\.(ts|tsx|mjs)$/.test(name))
  .sort();
const suites = discovered.filter((name) => runExternal || !externalSuites.has(name));
const skipped = discovered.filter((name) => !suites.includes(name));

// O build é pré-requisito da regressão. Se falhar, interrompe a execução para
// impedir falso positivo causado por artefatos antigos em dist/.
console.log('Gerando build de verificação (vite build)...');
const build = spawnSync('npx', ['vite', 'build'], {
  cwd: projectRoot,
  stdio: 'inherit',
  env: process.env,
});
if (build.error || build.status !== 0) {
  console.error('FALHOU: vite build. A regressão foi interrompida; as suítes não serão executadas.');
  if (build.error) {
    console.error('Não foi possível iniciar o build:', build.error.message);
  } else {
    console.error(`Código de saída: ${build.status ?? 'indisponível'}; sinal: ${build.signal ?? 'nenhum'}`);
  }
  process.exit(1);
}

let failed = 0;
const failedNames = [];
console.log(`\nLexFlow — Suíte de regressão completa (${suites.length} suítes)\n`);
for (const suite of suites) {
  console.log(`\n===== ${suite} =====`);
  const result = spawnSync(process.execPath, ['--import', 'tsx', suite], {
    cwd: projectRoot,
    stdio: 'inherit',
    env: process.env,
  });
  if (result.error) {
    console.error(`Não foi possível iniciar ${suite}:`, result.error.message);
    failed += 1;
    failedNames.push(suite);
  } else if (result.status !== 0) {
    console.error(`FALHOU: ${suite} (código ${result.status ?? 'indisponível'})`);
    failed += 1;
    failedNames.push(suite);
  }
}

if (skipped.length > 0) {
  console.log(`\nIgnoradas (exigem infraestrutura externa; use RUN_EXTERNAL_SUITES=1): ${skipped.join(', ')}`);
}
console.log(`\nResultado: ${suites.length - failed}/${suites.length} suítes aprovadas.`);
if (failedNames.length > 0) console.log(`Reprovadas: ${failedNames.join(', ')}`);
if (failed > 0) process.exitCode = 1;
