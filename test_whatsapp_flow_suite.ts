/**
 * LEXFLOW — SUÍTE DE TESTES: FLUXO WHATSAPP CONFIRMADO E BLOQUEADORES DE UI (ETAPA 4.1.48.4)
 *
 * Valida:
 *  1. Fluxo WhatsApp com persistência confirmada (atualização de telefone + registro de envio antes da abertura).
 *  2. Bloqueio de abertura externa quando `onUpdateClient` falha ou retorna `false`.
 *  3. Bloqueio de abertura externa quando `onRecordSent` falha ou retorna `false`.
 *  4. Tratamento gracioso quando o navegador bloqueia pop-up (`window.open` retorna null ou closed) sem falsificar conclusão.
 *  5. Verificações estruturais nos componentes React alterados:
 *     - `WhatsAppShareModal.tsx` (`preventDefault`, trava de clique duplo, bloqueio de fechamento durante persistência, fallback manual).
 *     - `CaseFolderView.tsx` (limpeza de `modalError` nos 6 botões inline + bloqueio do botão `X` em `isCaseModalOpen` durante `isSubmittingModal`).
 *     - `Configuracoes.tsx` e `dataBackupService.ts` (não fechar modal de restauração quando `onApplyImport` retorna `false`, remoção de import morto `setStoredEntity`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { executeWhatsAppConfirmedOpen } from './src/services/whatsappService';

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

async function runSuite() {
  console.log('===================================================================');
  console.log('LEXFLOW — SUÍTE DE TESTES: FLUXO WHATSAPP & BLOQUEADORES DE MODAL');
  console.log('===================================================================\n');

  const testUrl = 'https://web.whatsapp.com/send?phone=5531999998888&text=Teste';

  console.log('1. Fluxo WhatsApp — Persistência Confirmada');
  {
    const callOrder: string[] = [];
    let openedUrl: string | null = null;

    const result = await executeWhatsAppConfirmedOpen({
      targetUrl: testUrl,
      shouldUpdateClient: true,
      persistClient: async () => {
        await new Promise((r) => setTimeout(r, 5));
        callOrder.push('persistClient');
        return true;
      },
      persistMovementSent: async () => {
        await new Promise((r) => setTimeout(r, 5));
        callOrder.push('persistMovementSent');
        return true;
      },
      openExternalUrl: (url) => {
        callOrder.push('openExternalUrl');
        openedUrl = url;
        return { closed: false };
      }
    });

    assert(result.status === 'opened' && result.persisted && result.opened && !result.popupBlocked, 'Retorna status opened após persistência confirmada');
    assert(openedUrl === testUrl, 'Abre exatamente a URL sanitizada após confirmação');
    assert(
      callOrder.join(' -> ') === 'persistClient -> persistMovementSent -> openExternalUrl',
      `Ordem sequencial garantida antes da abertura (${callOrder.join(' -> ')})`
    );
  }

  console.log('\n2. Fluxo WhatsApp — Falha / Retorno false em onUpdateClient');
  {
    // 2a. Retorno false
    let sentCalled = false;
    let openCalled = false;
    const resFalse = await executeWhatsAppConfirmedOpen({
      targetUrl: testUrl,
      shouldUpdateClient: true,
      persistClient: async () => false,
      persistMovementSent: async () => {
        sentCalled = true;
        return true;
      },
      openExternalUrl: () => {
        openCalled = true;
        return { closed: false };
      }
    });
    assert(resFalse.status === 'persistence_failed' && !resFalse.persisted && !resFalse.opened, 'Retorno false em persistClient aborta fluxo');
    assert(!sentCalled && !openCalled, 'Nem onRecordSent nem openExternalUrl são chamados quando cliente falha');
    assert(Boolean(resFalse.errorMessage), 'Mensagem de erro clara fornecida quando onUpdateClient retorna false');

    // 2b. Exceção lançada
    openCalled = false;
    const resThrow = await executeWhatsAppConfirmedOpen({
      targetUrl: testUrl,
      shouldUpdateClient: true,
      persistClient: async () => {
        throw new Error('Permissão negada no cliente');
      },
      persistMovementSent: async () => true,
      openExternalUrl: () => {
        openCalled = true;
        return { closed: false };
      }
    });
    assert(resThrow.status === 'persistence_failed' && !openCalled && resThrow.errorMessage === 'Permissão negada no cliente', 'Exceção em persistClient bloqueia abertura e preserva mensagem');
  }

  console.log('\n3. Fluxo WhatsApp — Falha / Retorno false em onRecordSent');
  {
    let openCalled = false;
    const resFalse = await executeWhatsAppConfirmedOpen({
      targetUrl: testUrl,
      shouldUpdateClient: false,
      persistMovementSent: async () => false,
      openExternalUrl: () => {
        openCalled = true;
        return { closed: false };
      }
    });
    assert(resFalse.status === 'persistence_failed' && !resFalse.persisted && !openCalled, 'Retorno false em onRecordSent bloqueia abertura do WhatsApp');

    openCalled = false;
    const resThrow = await executeWhatsAppConfirmedOpen({
      targetUrl: testUrl,
      shouldUpdateClient: false,
      persistMovementSent: async () => {
        throw new Error('Rede indisponível ao registrar envio');
      },
      openExternalUrl: () => {
        openCalled = true;
        return { closed: false };
      }
    });
    assert(resThrow.status === 'persistence_failed' && !openCalled && Boolean(resThrow.errorMessage?.includes('Rede indisponível')), 'Exceção em onRecordSent bloqueia abertura e informa erro');
  }

  console.log('\n4. Fluxo WhatsApp — Bloqueio de Pop-up Pelo Navegador');
  {
    const resNull = await executeWhatsAppConfirmedOpen({
      targetUrl: testUrl,
      shouldUpdateClient: false,
      persistMovementSent: async () => true,
      openExternalUrl: () => null
    });
    assert(resNull.status === 'popup_blocked' && resNull.persisted && !resNull.opened && resNull.popupBlocked, 'Pop-up bloqueado (retorno null) reporta popup_blocked mantendo persisted=true e opened=false');

    const resClosed = await executeWhatsAppConfirmedOpen({
      targetUrl: testUrl,
      shouldUpdateClient: false,
      persistMovementSent: async () => true,
      openExternalUrl: () => ({ closed: true })
    });
    assert(resClosed.status === 'popup_blocked' && resClosed.popupBlocked && !resClosed.opened, 'Pop-up imediatamente fechado reporta popup_blocked sem falsificar conclusão');
  }

  console.log('\n5. Verificações Estruturais dos Componentes (WhatsApp, CaseFolder, Configuracoes, PJe)');
  {
    const readSrc = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf-8');

    // WhatsAppShareModal.tsx
    const waSrc = readSrc('src/components/WhatsAppShareModal.tsx');
    assert(waSrc.includes('e.preventDefault();'), 'WhatsAppShareModal intercepta navegação imediata do <a> via e.preventDefault()');
    assert(waSrc.includes('isPersistingOpen') && waSrc.includes('persistInFlightRef.current'), 'WhatsAppShareModal implementa trava contra duplo clique e estado isPersistingOpen');
    assert(waSrc.includes('disabled={isPersistingOpen}') && waSrc.includes('handleRequestClose'), 'WhatsAppShareModal bloqueia botões de fechamento durante persistência');
    assert(waSrc.includes('popupBlockedUrl') && waSrc.includes('Continuar Manualmente'), 'WhatsAppShareModal exibe fallback manual quando pop-up é bloqueado');
    assert(waSrc.includes('persistError') && !waSrc.includes("catch {\n      // Fallback\n      setCopied(true)"), 'WhatsAppShareModal exibe persistError e não falsifica cópia no catch');

    // CaseFolderView.tsx
    const cfSrc = readSrc('src/components/CaseFolderView.tsx');
    const quickOpenMatches = cfSrc.match(/onClick=\{\(\) => \{\s*setModalError\(''\);\s*setIsNew/g) || [];
    const expectedSubmodalSetters = [
      'setIsNewTaskModalOpen(true)',
      'setIsNewMovementModalOpen(true)',
      'setIsNewEventModalOpen(true)',
      'setIsNewTransactionModalOpen(true)',
      'setIsNewNoteModalOpen(true)'
    ];
    const allSixClearError = expectedSubmodalSetters.every((setter) =>
      new RegExp(`setModalError\\(''\\);\\s*${setter.replace(/[()]/g, '\\$&')}`).test(cfSrc)
    );
    assert(
      quickOpenMatches.length >= 5 && allSixClearError,
      `CaseFolderView limpa setModalError('') em todos os botões de abertura dos 5 submodais (${quickOpenMatches.length} ocorrências)`
    );
    assert(
      cfSrc.includes('disabled={isSubmittingModal}') &&
        cfSrc.includes('!isSubmittingModal && setIsCaseModalOpen(false)'),
      'CaseFolderView bloqueia o botão X e Cancelar do modal de Caso (isCaseModalOpen) durante envio'
    );

    // Configuracoes.tsx & dataBackupService.ts
    const cfgSrc = readSrc('src/components/Configuracoes.tsx');
    const backupSrc = readSrc('src/services/dataBackupService.ts');
    assert(cfgSrc.includes('const applied = await onApplyImport('), 'Configuracoes verifica retorno booleano de onApplyImport');
    assert(
      cfgSrc.includes('if (applied) {') &&
        cfgSrc.includes('setValidationModalOpen(false);') &&
        cfgSrc.includes('} else {\n                        setImportApplyError('),
      'Configuracoes mantém modal aberto e exibe erro ao falhar onApplyImport'
    );
    assert(cfgSrc.includes('disabled={isProcessingBackup}'), 'Configuracoes bloqueia fechamento do modal de validação durante aplicação');
    assert(!backupSrc.includes('setStoredEntity'), 'dataBackupService.ts não possui mais import ou referência a setStoredEntity');
  }

  console.log('\n===================================================================');
  console.log(`RESULTADO FINAL (WHATSAPP & MODAIS): ${passed} aprovados | ${failed} falharam`);
  console.log('===================================================================');
  if (failed > 0) process.exit(1);
}

runSuite().catch((err) => {
  console.error('Erro inesperado na suíte WhatsApp & Modais:', err);
  process.exit(1);
});
