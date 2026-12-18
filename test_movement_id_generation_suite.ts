/**
 * LEXFLOW — SUÍTE DE TESTES: GERAÇÃO ÚNICA E PRESERVAÇÃO DE IDs DE ANDAMENTOS (ETAPA 4.1.48.4)
 *
 * Valida:
 *  1. Unicidade absoluta via `crypto.randomUUID()`, fallback `crypto.getRandomValues` e fallback puro no mesmo milissegundo.
 *  2. Importação de 451 e 900 andamentos em lote sem colisões ou perdas no FirestoreAdapter.
 *  3. Geração única por andamento e preservação idêntica dos IDs durante retentativas (falha total e falha parcial 450/900).
 *  4. Preservação da deduplicação por `(processId, date, title)` contra existentes e duplicatas internas no lote.
 *  5. Ausência do padrão legado `mov-${Date.now()}` em `src/App.tsx`.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  generateUniqueMovementId,
  preparePJeMovementsForImport,
  releaseConfirmedMovementIds
} from './src/services/movementIdGenerator';
import {
  FirestoreAdapter,
  FirestoreSdkDriver,
  isPartialBatchExecutionError
} from './src/services/persistence/FirestoreAdapter';
import { PersistenceManager } from './src/services/persistence/PersistenceManager';
import { BatchWriteOperation } from './src/services/persistence/types';
import { db } from './src/services/firebaseAuth';
import { INITIAL_SETTINGS } from './src/services/db';

class MockLocalStorage {
  private store: Record<string, string> = {};
  getItem(key: string): string | null {
    return Object.prototype.hasOwnProperty.call(this.store, key) ? this.store[key] : null;
  }
  setItem(key: string, value: string): void {
    this.store[key] = String(value);
  }
  removeItem(key: string): void {
    delete this.store[key];
  }
  clear(): void {
    this.store = {};
  }
  key(index: number): string | null {
    return Object.keys(this.store)[index] ?? null;
  }
  get length(): number {
    return Object.keys(this.store).length;
  }
}

if (typeof globalThis.localStorage === 'undefined') {
  (globalThis as any).localStorage = new MockLocalStorage();
}

let passed = 0;
let failed = 0;

function assert(condition: boolean, name: string, details?: string) {
  if (condition) {
    console.log(`  ✓ ${name}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${name}${details ? ` (${details})` : ''}`);
    failed++;
  }
}

const DELETE_SENTINEL = Symbol('deleteField');

function createHarness() {
  const store = new Map<string, Record<string, any>>();
  let failOnBatchCall: number | null = null;
  let batchCallCount = 0;

  const sdkDriver: FirestoreSdkDriver = {
    doc: ((_db: any, col: string, id: string) => ({ path: `${col}/${id}`, id, col })) as any,
    collection: ((_db: any, col: string) => ({ path: col })) as any,
    deleteField: (() => DELETE_SENTINEL) as any,
    getDoc: (async (ref: any) => {
      const val = store.get(ref.path);
      return {
        exists: () => val !== undefined,
        id: ref.id,
        data: () => (val ? JSON.parse(JSON.stringify(val)) : undefined)
      };
    }) as any,
    getDocs: (async (colRef: any) => {
      const prefix = `${colRef.path}/`;
      const docs: any[] = [];
      for (const [p, val] of store.entries()) {
        if (p.startsWith(prefix)) {
          docs.push({ id: p.slice(prefix.length), data: () => JSON.parse(JSON.stringify(val)) });
        }
      }
      return { docs };
    }) as any,
    setDoc: (async (ref: any, data: any, options?: { merge?: boolean }) => {
      const base = options?.merge && store.has(ref.path) ? { ...store.get(ref.path)! } : {};
      for (const [k, v] of Object.entries(data)) {
        if (v === DELETE_SENTINEL) delete base[k];
        else base[k] = JSON.parse(JSON.stringify(v));
      }
      store.set(ref.path, base);
    }) as any,
    deleteDoc: (async (ref: any) => {
      store.delete(ref.path);
    }) as any,
    writeBatch: (() => {
      const queued: Array<() => void> = [];
      return {
        set: (ref: any, data: any, options?: { merge?: boolean }) => {
          queued.push(() => {
            const base = options?.merge && store.has(ref.path) ? { ...store.get(ref.path)! } : {};
            for (const [k, v] of Object.entries(data)) {
              if (v === DELETE_SENTINEL) delete base[k];
              else base[k] = JSON.parse(JSON.stringify(v));
            }
            store.set(ref.path, base);
          });
        },
        delete: (ref: any) => {
          queued.push(() => store.delete(ref.path));
        },
        commit: async () => {
          batchCallCount += 1;
          if (failOnBatchCall !== null && batchCallCount === failOnBatchCall) {
            failOnBatchCall = null;
            throw Object.assign(new Error('Simulated chunk failure'), { code: 'unavailable' });
          }
          for (const fn of queued) fn();
        }
      } as any;
    }) as any
  };

  return {
    store,
    sdkDriver,
    injectBatchFailure(callNumber: number) {
      batchCallCount = 0;
      failOnBatchCall = callNumber;
    }
  };
}

function makeRawPJeMovements(count: number, processId = 'prc-1') {
  return Array.from({ length: count }, (_, idx) => ({
    processId,
    date: `2026-04-${String((idx % 28) + 1).padStart(2, '0')}`,
    title: `Movimentação Processual #${idx + 1}`,
    description: `Descrição detalhada da movimentação ${idx + 1}`,
    type: 'Andamento' as const,
    registeredByUserId: 'usr-1',
    registeredByName: 'Dr. David',
    visibleToClient: true
  }));
}

async function runSuite() {
  console.log('===================================================================');
  console.log('LEXFLOW — SUÍTE DE TESTES: GERAÇÃO E PRESERVAÇÃO DE IDs');
  console.log('===================================================================\n');

  console.log('1. Unicidade no Mesmo Milissegundo (randomUUID, getRandomValues, fallback)');
  {
    const SAME_MS = 1712345678901;

    // 1a. Via crypto.randomUUID()
    const uuidIds = new Set<string>();
    for (let i = 0; i < 1500; i++) {
      uuidIds.add(generateUniqueMovementId({ now: () => SAME_MS }));
    }
    assert(uuidIds.size === 1500, '1.500 IDs gerados via crypto.randomUUID() sem nenhuma colisão');
    assert(
      Array.from(uuidIds).every((id) => /^mov-[0-9a-f-]{36}$/i.test(id)),
      'Formato mov-<uuid> válido para todos os IDs gerados'
    );

    // 1b. Via fallback crypto.getRandomValues (quando randomUUID não existe)
    const grvIds = new Set<string>();
    for (let i = 0; i < 1500; i++) {
      grvIds.add(
        generateUniqueMovementId({
          crypto: { getRandomValues: (arr) => globalThis.crypto.getRandomValues(arr as any) as any },
          now: () => SAME_MS
        })
      );
    }
    assert(grvIds.size === 1500, '1.500 IDs gerados via fallback getRandomValues no mesmo ms sem colisão');

    // 1c. Via fallback puro sem crypto (no mesmo milissegundo constante)
    const fallbackIds = new Set<string>();
    for (let i = 0; i < 1500; i++) {
      fallbackIds.add(
        generateUniqueMovementId({
          crypto: {},
          now: () => SAME_MS
        })
      );
    }
    assert(fallbackIds.size === 1500, '1.500 IDs gerados via fallback puro no mesmo ms sem colisão');
  }

  console.log('\n2. Importação em Lote de 451 e 900 Andamentos (Sem Colisões ou Perdas)');
  {
    for (const total of [451, 900]) {
      const harness = createHarness();
      const adapter = new FirestoreAdapter(db, harness.sdkDriver);
      const manager = new PersistenceManager(adapter);
      await adapter.hydrateAll(INITIAL_SETTINGS);

      const cache = new Map<string, string>();
      const raw = makeRawPJeMovements(total, `prc-${total}`);
      const { newMovements, fingerprintsById } = preparePJeMovementsForImport({
        processId: `prc-${total}`,
        processKey: `0000${total}-00.2026.8.08.0001`,
        importedMovements: raw,
        existingMovements: [],
        pendingIdCache: cache
      });

      const idSet = new Set(newMovements.map((m) => m.id));
      assert(newMovements.length === total && idSet.size === total, `Importação ${total}: todos os ${total} IDs são únicos`);

      const ops: BatchWriteOperation[] = newMovements.map((m) => ({
        type: 'create',
        collection: 'movements',
        docId: m.id,
        data: m
      }));
      await manager.commitBatchAsync(ops);
      releaseConfirmedMovementIds(cache, fingerprintsById);

      const persistedCount = Array.from(harness.store.keys()).filter((k) => k.startsWith('movements/')).length;
      assert(persistedCount === total, `Importação ${total}: todos os ${total} registros gravados no Firestore sem sobrescrita`);
      assert(cache.size === 0, `Importação ${total}: cache de pendentes limpo após confirmação total`);
    }
  }

  console.log('\n3. Preservação de IDs em Retentativas (Falha Total e Falha Parcial 450/900)');
  {
    // 3a. Falha no 1º chunk -> retentativa deve reutilizar exatamente os mesmos IDs sem gerar novos
    {
      const harness = createHarness();
      const adapter = new FirestoreAdapter(db, harness.sdkDriver);
      const manager = new PersistenceManager(adapter);
      const cache = new Map<string, string>();
      let generatorCalls = 0;
      const countingGen = () => {
        generatorCalls += 1;
        return generateUniqueMovementId();
      };

      const raw = makeRawPJeMovements(500, 'prc-retry1');
      const attempt1 = preparePJeMovementsForImport({
        processId: 'prc-retry1',
        processKey: '0000111-11.2026.8.08.0001',
        importedMovements: raw,
        existingMovements: [],
        pendingIdCache: cache,
        idGenerator: countingGen
      });
      assert(generatorCalls === 500, '1ª tentativa gerou exatamente 1 ID por andamento inédito (500)');

      harness.injectBatchFailure(1);
      let failedAttempt1 = false;
      try {
        await manager.commitBatchAsync(
          attempt1.newMovements.map((m) => ({ type: 'create', collection: 'movements', docId: m.id, data: m }))
        );
      } catch {
        failedAttempt1 = true;
      }
      assert(failedAttempt1 && cache.size === 500, 'Após falha no chunk 1, todos os 500 IDs permaneceram no cache');

      // Retentativa: não deve gerar nenhum novo ID
      const attempt2 = preparePJeMovementsForImport({
        processId: 'prc-retry1',
        processKey: '0000111-11.2026.8.08.0001',
        importedMovements: raw,
        existingMovements: [],
        pendingIdCache: cache,
        idGenerator: countingGen
      });
      assert(generatorCalls === 500, 'Retentativa após falha gerou 0 novos IDs (reutilizou cache)');
      const exactSameOrderAndIds = attempt1.newMovements.every((m, idx) => attempt2.newMovements[idx].id === m.id);
      assert(exactSameOrderAndIds, 'Todos os 500 IDs na retentativa são idênticos aos da 1ª tentativa');

      await manager.commitBatchAsync(
        attempt2.newMovements.map((m) => ({ type: 'create', collection: 'movements', docId: m.id, data: m }))
      );
      releaseConfirmedMovementIds(cache, attempt2.fingerprintsById);
      assert(harness.store.size === 500 && cache.size === 0, 'Retentativa confirmou todos os 500 docs sem duplicação');
    }

    // 3b. Falha parcial (450/900) -> limpa os 450 confirmados, preserva os 450 pendentes com mesmos IDs na retentativa
    {
      const harness = createHarness();
      const adapter = new FirestoreAdapter(db, harness.sdkDriver);
      const manager = new PersistenceManager(adapter);
      await adapter.hydrateAll(INITIAL_SETTINGS);
      const cache = new Map<string, string>();
      let generatorCalls = 0;
      const countingGen = () => {
        generatorCalls += 1;
        return generateUniqueMovementId();
      };

      const raw = makeRawPJeMovements(900, 'prc-partial-retry');
      const prep1 = preparePJeMovementsForImport({
        processId: 'prc-partial-retry',
        processKey: '0000900-99.2026.8.08.0001',
        importedMovements: raw,
        existingMovements: [],
        pendingIdCache: cache,
        idGenerator: countingGen
      });

      const originalSecondHalfIds = prep1.newMovements.slice(450).map((m) => m.id);
      harness.injectBatchFailure(2);

      let partialDetails: any = null;
      try {
        await manager.commitBatchAsync(
          prep1.newMovements.map((m) => ({ type: 'create', collection: 'movements', docId: m.id, data: m }))
        );
      } catch (err) {
        if (isPartialBatchExecutionError(err)) {
          partialDetails = err.details;
          const confirmedIds = new Set(err.details.confirmedOperations.map((o) => o.docId));
          releaseConfirmedMovementIds(cache, prep1.fingerprintsById, confirmedIds);
        }
      }

      assert(partialDetails !== null && partialDetails.confirmedCount === 450, 'Falha parcial no 2º chunk confirmou 450 docs');
      assert(cache.size === 450, 'Exatamente os 450 IDs pendentes permaneceram em cache após release seletivo');

      // Simula estado existente atualizado apenas com os 450 confirmados
      const existingConfirmed = prep1.newMovements.slice(0, 450);
      const prepRetry = preparePJeMovementsForImport({
        processId: 'prc-partial-retry',
        processKey: '0000900-99.2026.8.08.0001',
        importedMovements: raw,
        existingMovements: existingConfirmed,
        pendingIdCache: cache,
        idGenerator: countingGen
      });

      assert(prepRetry.newMovements.length === 450, 'Retentativa processa apenas os 450 andamentos ainda não persistidos');
      assert(generatorCalls === 900, 'Retentativa de falha parcial gerou 0 novos IDs');
      const preservedRemainingIds = prepRetry.newMovements.every((m, idx) => m.id === originalSecondHalfIds[idx]);
      assert(preservedRemainingIds, 'IDs dos 450 andamentos restantes foram preservados de forma idêntica');

      await manager.commitBatchAsync(
        prepRetry.newMovements.map((m) => ({ type: 'create', collection: 'movements', docId: m.id, data: m }))
      );
      releaseConfirmedMovementIds(cache, prepRetry.fingerprintsById);
      const persistedFinal = Array.from(harness.store.keys()).filter((k) => k.startsWith('movements/')).length;
      assert(persistedFinal === 900 && cache.size === 0, 'Total final no banco é exatamente 900 documentos sem duplicações');
    }
  }

  console.log('\n4. Deduplicação por (processId, date, title)');
  {
    const cache = new Map<string, string>();
    const existing = [
      { processId: 'prc-dedup', date: '2026-04-01', title: 'Audiência Designada' }
    ];
    const incoming = [
      {
        processId: 'prc-dedup',
        date: '2026-04-01',
        title: '  audiência designada ',
        description: 'Duplicata de existente',
        type: 'Audiência' as const,
        registeredByUserId: 'usr-1',
        registeredByName: 'Dr. David',
        visibleToClient: true
      },
      {
        processId: 'prc-dedup',
        date: '2026-04-02',
        title: 'Despacho Publicado',
        description: 'Novo 1',
        type: 'Despacho' as const,
        registeredByUserId: 'usr-1',
        registeredByName: 'Dr. David',
        visibleToClient: true
      },
      {
        processId: 'prc-dedup',
        date: '2026-04-02',
        title: 'DESPACHO PUBLICADO',
        description: 'Duplicata interna no lote',
        type: 'Despacho' as const,
        registeredByUserId: 'usr-1',
        registeredByName: 'Dr. David',
        visibleToClient: true
      }
    ];

    const { newMovements } = preparePJeMovementsForImport({
      processId: 'prc-dedup',
      importedMovements: incoming,
      existingMovements: existing,
      pendingIdCache: cache
    });

    assert(newMovements.length === 1 && newMovements[0].title === 'Despacho Publicado', 'Deduplicação removeu duplicata existente e duplicata interna no mesmo lote');
  }

  console.log('\n5. Verificação Estática em src/App.tsx');
  {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');
    assert(!appSrc.includes('mov-${Date.now()}'), 'Nenhum padrão legado mov-${Date.now()} permanece em src/App.tsx');
    assert(appSrc.includes('generateUniqueMovementId'), 'src/App.tsx importa e utiliza generateUniqueMovementId');
    assert(!appSrc.includes('preparePJeMovementsForImport'), 'src/App.tsx não depende mais da importação automática de andamentos (entrada 100% manual)');
  }

  console.log('\n===================================================================');
  console.log(`RESULTADO FINAL (IDs DE ANDAMENTOS): ${passed} aprovados | ${failed} falharam`);
  console.log('===================================================================');
  if (failed > 0) process.exit(1);
}

runSuite().catch((err) => {
  console.error('Erro inesperado na suíte de geração de IDs:', err);
  process.exit(1);
});
