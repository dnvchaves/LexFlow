/**
 * ============================================================================
 * SUÍTE DE UI: ASSISTENTE DE ANDAMENTO MANUAL
 * Componente isolado + integração real em CaseFolderView e Processes (jsdom)
 * ============================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { JSDOM } from 'jsdom';
import React, { act, useState } from 'react';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'https://lexflow.local/' });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLButtonElement: dom.window.HTMLButtonElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
  HTMLSelectElement: dom.window.HTMLSelectElement,
  HTMLFormElement: dom.window.HTMLFormElement,
  Node: dom.window.Node,
  Element: dom.window.Element,
  MouseEvent: dom.window.MouseEvent,
  Event: dom.window.Event,
  InputEvent: dom.window.InputEvent,
  KeyboardEvent: dom.window.KeyboardEvent
});
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
if (!globalThis.crypto) (globalThis as any).crypto = crypto.webcrypto;

import type { CalendarEvent, Process, ProcessMovement } from './src/types';

let passed = 0;
let failed = 0;
function check(condition: boolean, name: string) {
  if (condition) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ FAIL: ${name}`);
  }
}

const flush = () => new Promise<void>(r => setTimeout(r, 0));

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = Object.getPrototypeOf(el);
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new window.Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

function keydown(el: Element, key: string, opts: { ctrlKey?: boolean } = {}) {
  el.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts }));
}

const buttonsOf = (root: ParentNode) => Array.from(root.querySelectorAll('button')) as HTMLButtonElement[];
const findButton = (root: ParentNode, text: string) => buttonsOf(root).find(b => b.textContent?.includes(text));
const textOf = (root: ParentNode) => root.textContent || '';

async function main() {
  const { createRoot } = await import('react-dom/client');
  const MovementAssistant = (await import('./src/components/MovementAssistant')).default;
  const { INITIAL_MOVEMENT_ASSISTANT_STATE } = await import('./src/components/MovementAssistant');
  const CaseFolderView = (await import('./src/components/CaseFolderView')).default;
  const Processes = (await import('./src/components/Processes')).default;
  const { MOVEMENT_TEMPLATES, applyTemplateToForm, buildDeadlineEventPayload, findTemplate } = await import(
    './src/services/movementTemplates'
  );
  const { INITIAL_USERS, INITIAL_CASES, INITIAL_CLIENTS, INITIAL_PROCESSES } = await import('./src/services/db');

  const admin = INITIAL_USERS.find(u => u.role === 'Administrador')!;
  const sampleCase = INITIAL_CASES.find(c => c.id === 'case-3')!;
  const sampleClient = INITIAL_CLIENTS.find(c => c.id === sampleCase.clientId)!;
  const seedProcess: Process = INITIAL_PROCESSES.find(p => p.id === 'prc-3')!;
  // O processo-semente tem número estadual (8.26) mas tribunal "Regional do Trabalho": inconsistência real dos dados de exemplo.
  // Os cenários do CPC usam um tribunal comum; a inconsistência vira cenário próprio (4i).
  const sampleProcess: Process = { ...seedProcess, court: 'Tribunal de Justiça do Estado de São Paulo' };

  const container = document.getElementById('root')!;
  let root = createRoot(container);
  const remountAsync = async () => {
    await act(async () => {
      root.unmount();
      await flush();
    });
    container.innerHTML = '';
    root = createRoot(container);
  };

  // ---------------------------------------------------------------------------
  console.log('\n1. MovementAssistant isolado');
  // ---------------------------------------------------------------------------
  {
    const applied: string[] = [];
    function Harness(props: { processNumber?: string; processCourt?: string; date?: string; duplicate?: ProcessMovement; canCreateEvent?: boolean }) {
      const [state, setState] = useState(INITIAL_MOVEMENT_ASSISTANT_STATE);
      return (
        <MovementAssistant
          state={state}
          onChange={setState}
          onApplyTemplate={t => applied.push(t.id)}
          processNumber={props.processNumber}
          processCourt={props.processCourt}
          movementDate={props.date ?? '2026-11-26'}
          duplicateOf={props.duplicate}
          canCreateEvent={props.canCreateEvent}
        />
      );
    }

    await act(async () => {
      root.render(<Harness processNumber="1004567-12.2026.8.26.0100" canCreateEvent />);
      await flush();
    });
    const chips = buttonsOf(container).filter(b => b.getAttribute('aria-pressed') !== null);
    check(chips.length === MOVEMENT_TEMPLATES.length, `renderiza um chip para cada um dos ${MOVEMENT_TEMPLATES.length} modelos`);
    check(!textOf(container).includes('Prazo sugerido'), 'sem modelo selecionado não há bloco de prazo');

    await act(async () => {
      findButton(container, 'Sentença')!.click();
      await flush();
    });
    check(applied.length === 1 && applied[0] === 'sentenca', 'clicar em "Sentença" dispara onApplyTemplate com o modelo certo');
    check(textOf(container).includes('Vence em 17/12/2026 (quinta-feira)'), 'Apelação de 26/11/2026 mostra vencimento 17/12/2026 (quinta-feira)');
    check(textOf(container).includes('Vence em 03/12/2026'), 'Embargos de declaração de 26/11/2026 mostram vencimento 03/12/2026');
    check(textOf(container).includes('CPC, arts. 1.009 e 1.003'), 'a base legal aparece junto do prazo');
    check(textOf(container).includes('Confira antes de confiar'), 'o aviso de conferência aparece sob a sugestão');
    check(!!container.querySelector('input[type="checkbox"]'), 'com canCreateEvent aparece "Criar este prazo na agenda"');

    await act(async () => {
      findButton(container, 'Sentença')!.click(); // segundo clique desfaz
      await flush();
    });
    check(!textOf(container).includes('Prazo sugerido'), 'segundo clique no mesmo chip desfaz a seleção');

    await act(async () => {
      findButton(container, 'Despacho')!.click();
      await flush();
    });
    check(!textOf(container).includes('Prazo sugerido'), 'modelo sem prazo (Despacho) não exibe bloco de prazo');

    // Justiça do Trabalho: não calcula
    await act(async () => {
      root.render(<Harness processNumber="0001234-56.2026.5.17.0001" canCreateEvent key="trt" />);
      await flush();
    });
    await act(async () => {
      findButton(container, 'Sentença')!.click();
      await flush();
    });
    check(textOf(container).includes('Justiça do Trabalho') && !textOf(container).includes('Vence em'), 'processo trabalhista mostra aviso e NÃO calcula vencimento');
    check(!container.querySelector('input[type="checkbox"]'), 'processo trabalhista não oferece criar prazo na agenda');

    // Sem canCreateEvent (tela de Processos)
    await act(async () => {
      root.render(<Harness processNumber="1004567-12.2026.8.26.0100" key="noevent" />);
      await flush();
    });
    await act(async () => {
      findButton(container, 'Citação')!.click();
      await flush();
    });
    check(textOf(container).includes('Vence em') && !container.querySelector('input[type="checkbox"]'), 'sem canCreateEvent mostra o vencimento mas não oferece criar evento');

    // Data inválida
    await act(async () => {
      root.render(<Harness processNumber="1004567-12.2026.8.26.0100" date="" key="nodate" />);
      await flush();
    });
    await act(async () => {
      findButton(container, 'Citação')!.click();
      await flush();
    });
    check(textOf(container).includes('Informe a data do andamento'), 'sem data o assistente pede a data em vez de calcular');

    // Duplicidade
    const dup: ProcessMovement = {
      id: 'm-dup', processId: sampleProcess.id, date: '2026-11-26', title: 'Sentença publicada', description: 'x', type: 'Sentença',
      registeredByUserId: admin.id, registeredByName: admin.name, visibleToClient: false, createdAt: '2026-11-26T10:00:00Z'
    };
    await act(async () => {
      root.render(<Harness duplicate={dup} key="dup" />);
      await flush();
    });
    check(!!container.querySelector('[role="alert"]') && textOf(container).includes('Possível duplicidade'), 'duplicidade exibe alerta não bloqueante');
    await remountAsync();
  }

  // ---------------------------------------------------------------------------
  console.log('\n2. applyTemplateToForm (proteção do texto digitado)');
  // ---------------------------------------------------------------------------
  {
    const sent = findTemplate('sentenca')!;
    const cit = findTemplate('citacao')!;
    check(applyTemplateToForm(sent, '', null).description === sent.description, 'descrição vazia recebe o texto do modelo');
    check(applyTemplateToForm(sent, 'Meu texto próprio', null).description === 'Meu texto próprio', 'descrição digitada pelo advogado NÃO é sobrescrita');
    check(applyTemplateToForm(cit, sent.description, 'sentenca').description === cit.description, 'descrição que ainda é a do modelo anterior é trocada pela do novo');
    check(applyTemplateToForm(cit, 'x', null).title === cit.title && applyTemplateToForm(cit, 'x', null).type === 'Intimação', 'título e tipo sempre seguem o modelo');
    const ev = buildDeadlineEventPayload({
      template: sent, rule: sent.deadlines[0], dueISO: '2026-12-17', baseISO: '2026-11-26', processNumber: 'P-1', caseId: 'c1',
      processId: 'p1', clientId: 'cl1', responsibleId: 'u1', responsibleName: 'Fulano'
    });
    check(ev.type === 'prazo' && ev.date === '2026-12-17' && ev.title === 'Prazo: Apelação — Proc. P-1', 'evento de prazo tem tipo, data e título corretos');
    check(ev.description!.includes('26/11/2026') && ev.description!.includes('confira'), 'descrição do evento registra a data-base e o pedido de conferência');
  }

  // ---------------------------------------------------------------------------
  console.log('\n3. CaseFolderView: fluxo completo (modelo + Ctrl+Enter + prazo na agenda)');
  // ---------------------------------------------------------------------------
  type Harness = {
    added: Array<Omit<ProcessMovement, 'id' | 'createdAt'>>;
    events: Array<Omit<CalendarEvent, 'id' | 'createdAt'>>;
  };
  async function renderCase(opts: { eventResult?: boolean | 'throw'; movements?: ProcessMovement[]; processNumber?: string; useSeedAsIs?: boolean } = {}): Promise<Harness> {
    const h: Harness = { added: [], events: [] };
    const proc: Process = { ...(opts.useSeedAsIs ? seedProcess : sampleProcess), number: opts.processNumber ?? seedProcess.number };
    await act(async () => {
      root.render(
        <CaseFolderView
          cases={[sampleCase]}
          clients={[sampleClient]}
          processes={[proc]}
          movements={opts.movements ?? []}
          tasks={[]}
          events={[]}
          transactions={[]}
          currentUser={admin}
          selectedCaseId={sampleCase.id}
          onSelectCase={() => {}}
          onAddCase={async () => true}
          onUpdateCase={async () => true}
          onDeleteCase={async () => true}
          onAddMovement={async m => {
            h.added.push(m);
            return { ...m, id: `mov-${h.added.length}`, createdAt: new Date().toISOString() } as ProcessMovement;
          }}
          onAddTask={async () => true}
          onUpdateTask={async () => true}
          onAddEvent={async e => {
            h.events.push(e);
            if (opts.eventResult === 'throw') throw new Error('falha de rede');
            return opts.eventResult === undefined ? true : opts.eventResult;
          }}
          onAddTransaction={async () => true}
          onNavigate={() => {}}
        />
      );
      await flush();
    });
    // Aba Andamentos → Novo Andamento
    await act(async () => {
      findButton(container, 'Andamentos (')!.click();
      await flush();
    });
    const openers = buttonsOf(container).filter(b => b.textContent?.includes('Novo Andamento'));
    await act(async () => {
      openers[openers.length - 1].click();
      await flush();
    });
    return h;
  }

  const modal = () => (Array.from(container.querySelectorAll('form')).find(f => textOf(f).includes('Processo Destino')) as HTMLFormElement | undefined);
  const dateInput = () => modal()!.querySelector('input[type="date"]') as HTMLInputElement;
  const titleInput = () => modal()!.querySelector('input[placeholder^="Ex: Juntada"]') as HTMLInputElement;

  {
    const h = await renderCase();
    check(!!modal(), 'modal "Novo Andamento Processual" abre');
    check(titleInput() === document.activeElement, 'o título recebe o foco ao abrir (digitação imediata)');

    await act(async () => {
      setNativeValue(dateInput(), '2026-11-26');
      await flush();
    });
    await act(async () => {
      findButton(modal()!, 'Sentença')!.click();
      await flush();
    });
    check(titleInput().value === 'Sentença publicada', 'modelo preenche o título');
    check((modal()!.querySelector('select:not([required])') as HTMLSelectElement).value === 'Sentença', 'modelo seleciona o tipo de ato "Sentença"');
    check(textOf(modal()!).includes('Vence em 17/12/2026'), 'prazo de apelação aparece no modal');

    await act(async () => {
      keydown(titleInput(), 'Enter', { ctrlKey: true });
      await flush();
      await flush();
    });
    check(h.added.length === 1, 'Ctrl+Enter registra o andamento (uma única vez)');
    check(h.added[0]?.title === 'Sentença publicada' && h.added[0]?.type === 'Sentença' && h.added[0]?.date === '2026-11-26', 'andamento salvo com título, tipo e data do modelo');
    check(h.added[0]?.visibleToClient === false, 'andamento nasce privado (visibleToClient=false)');
    check(h.events.length === 1, 'prazo aceito cria exatamente um evento na agenda');
    check(
      h.events[0]?.type === 'prazo' && h.events[0]?.date === '2026-12-17' && h.events[0]?.processId === sampleProcess.id && h.events[0]?.caseId === sampleCase.id,
      'evento criado: tipo prazo, vence 17/12/2026, vinculado ao processo e ao caso'
    );
    check(h.events[0]?.title.includes('Apelação') && h.events[0]?.title.includes(sampleProcess.number), 'título do evento cita o ato e o número do processo');
    check(!modal(), 'modal fecha após registrar');
    check(textOf(container).includes('criado na agenda para 17/12/2026'), 'aviso confirma o prazo criado e a data');
    await remountAsync();
  }

  console.log('\n4. CaseFolderView: variações e falhas');
  {
    // 4a. Desmarcar a criação do prazo
    let h = await renderCase();
    await act(async () => { setNativeValue(dateInput(), '2026-11-26'); await flush(); });
    await act(async () => { findButton(modal()!, 'Citação')!.click(); await flush(); });
    await act(async () => { (modal()!.querySelector('input[type="checkbox"]:not(#visClient)') as HTMLInputElement).click(); await flush(); });
    await act(async () => { keydown(titleInput(), 'Enter', { ctrlKey: true }); await flush(); await flush(); });
    check(h.added.length === 1 && h.events.length === 0, 'desmarcar "Criar na agenda" salva o andamento SEM criar evento');
    await remountAsync();

    // 4b. Falha na agenda: andamento fica salvo e o aviso é de alerta
    h = await renderCase({ eventResult: false });
    await act(async () => { setNativeValue(dateInput(), '2026-11-26'); await flush(); });
    await act(async () => { findButton(modal()!, 'Sentença')!.click(); await flush(); });
    await act(async () => { keydown(titleInput(), 'Enter', { ctrlKey: true }); await flush(); await flush(); });
    check(h.added.length === 1 && textOf(container).includes('NÃO foi criado na agenda'), 'agenda recusou: andamento salvo e aviso claro de que o prazo NÃO foi criado');
    await remountAsync();

    // 4c. Exceção na agenda
    h = await renderCase({ eventResult: 'throw' });
    await act(async () => { setNativeValue(dateInput(), '2026-11-26'); await flush(); });
    await act(async () => { findButton(modal()!, 'Sentença')!.click(); await flush(); });
    await act(async () => { keydown(titleInput(), 'Enter', { ctrlKey: true }); await flush(); await flush(); });
    check(h.added.length === 1 && !modal() && textOf(container).includes('NÃO foi criado na agenda'), 'exceção na agenda não perde o andamento nem trava o modal');
    await remountAsync();

    // 4d. Processo trabalhista: nada de prazo
    h = await renderCase({ processNumber: '0001234-56.2026.5.17.0001' });
    await act(async () => { setNativeValue(dateInput(), '2026-11-26'); await flush(); });
    await act(async () => { findButton(modal()!, 'Sentença')!.click(); await flush(); });
    check(textOf(modal()!).includes('regime de prazos próprio'), 'processo trabalhista exibe o aviso de regime próprio');
    await act(async () => { keydown(titleInput(), 'Enter', { ctrlKey: true }); await flush(); await flush(); });
    check(h.added.length === 1 && h.events.length === 0, 'processo trabalhista registra o andamento sem criar prazo automático');
    await remountAsync();

    // 4e. Esc fecha; Ctrl+Enter com campos obrigatórios vazios não registra
    h = await renderCase();
    await act(async () => { keydown(titleInput(), 'Enter', { ctrlKey: true }); await flush(); await flush(); });
    check(h.added.length === 0 && !!modal(), 'Ctrl+Enter com título/descrição vazios NÃO registra (validação do formulário vale)');
    await act(async () => { keydown(titleInput(), 'Escape'); await flush(); });
    check(!modal(), 'Esc fecha o modal');
    await remountAsync();

    // 4i. Dados inconsistentes: número estadual, mas tribunal cadastrado é do Trabalho => prevalece a cautela
    h = await renderCase({ useSeedAsIs: true });
    await act(async () => { setNativeValue(dateInput(), '2026-11-26'); await flush(); });
    await act(async () => { findButton(modal()!, 'Sentença')!.click(); await flush(); });
    check(textOf(modal()!).includes('tribunal cadastrado') && !textOf(modal()!).includes('Vence em'), 'número estadual + tribunal "do Trabalho": NÃO calcula e cita o tribunal cadastrado');
    await act(async () => { keydown(titleInput(), 'Enter', { ctrlKey: true }); await flush(); await flush(); });
    check(h.added.length === 1 && h.events.length === 0, 'com dados inconsistentes o andamento é salvo e nenhum prazo automático é criado');
    await remountAsync();

    // 4f. Duplicidade
    const dup: ProcessMovement = {
      id: 'm-dup', processId: sampleProcess.id, date: '2026-11-26', title: 'Sentença publicada', description: 'x', type: 'Sentença',
      registeredByUserId: admin.id, registeredByName: admin.name, visibleToClient: false, createdAt: '2026-11-26T10:00:00Z'
    };
    h = await renderCase({ movements: [dup] });
    await act(async () => { setNativeValue(dateInput(), '2026-11-26'); await flush(); });
    await act(async () => { findButton(modal()!, 'Sentença')!.click(); await flush(); });
    check(textOf(modal()!).includes('Possível duplicidade'), 'mesmo processo + data + título já existente exibe o alerta de duplicidade');
    await act(async () => { keydown(titleInput(), 'Enter', { ctrlKey: true }); await flush(); await flush(); });
    check(h.added.length === 1, 'o alerta de duplicidade NÃO bloqueia o registro (pode ser outro ato)');
    await remountAsync();

    // 4g. Descrição digitada é preservada ao escolher modelo
    h = await renderCase();
    const desc = () => modal()!.querySelector('textarea') as HTMLTextAreaElement;
    await act(async () => { setNativeValue(desc(), 'Texto que eu mesmo escrevi'); await flush(); });
    await act(async () => { findButton(modal()!, 'Sentença')!.click(); await flush(); });
    check(desc().value === 'Texto que eu mesmo escrevi' && titleInput().value === 'Sentença publicada', 'escolher modelo preserva a descrição digitada e preenche o título');
    await remountAsync();

    // 4h. Data padrão = hoje (local)
    h = await renderCase();
    const t = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    check(dateInput().value === `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`, 'data padrão do andamento é o dia de hoje no fuso local');
    await remountAsync();
  }

  // ---------------------------------------------------------------------------
  console.log('\n5. Processes: mesmo assistente, sem agenda');
  // ---------------------------------------------------------------------------
  {
    const added: Array<Omit<ProcessMovement, 'id' | 'createdAt'>> = [];
    await act(async () => {
      root.render(
        <Processes
          processes={[sampleProcess]}
          clients={[sampleClient]}
          movements={[]}
          transactions={[]}
          portalLinks={[]}
          currentUser={admin}
          onAddProcess={async () => true}
          onUpdateProcess={async () => true}
          onDeleteProcess={async () => true}
          onAddMovement={async m => {
            added.push(m);
            return { ...m, id: 'mov-p', createdAt: new Date().toISOString() } as ProcessMovement;
          }}
          onUpdateMovement={async () => true}
          onDeleteMovement={async () => true}
          onGeneratePortalLink={async () => true}
          onRevokePortalLink={async () => true}
          onNavigateToPortal={() => {}}
        />
      );
      await flush();
    });
    const card = Array.from(container.querySelectorAll('div')).find(d => d.textContent?.includes(sampleProcess.number) && d.className.includes('cursor-pointer')) as HTMLElement;
    await act(async () => { card.click(); await flush(); });
    await act(async () => { findButton(container, 'Andamentos (')!.click(); await flush(); });
    await act(async () => { findButton(container, 'Novo Andamento')!.click(); await flush(); });

    const form = Array.from(container.querySelectorAll('form')).find(f => textOf(f).includes('Data da Ocorrência')) as HTMLFormElement;
    check(!!form && !!form.querySelector('[data-testid="movement-assistant"]'), 'modal de Processes exibe o assistente de modelos');
    const t = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const today = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
    const dateEl = form.querySelector('input[type="date"]') as HTMLInputElement;
    check(dateEl.value === today && dateEl.value !== '2026-10-07', 'data padrão é hoje (e não mais 07/10/2026 fixo)');

    await act(async () => { setNativeValue(dateEl, '2026-11-26'); await flush(); });
    await act(async () => { findButton(form, 'Citação')!.click(); await flush(); });
    check(textOf(form).includes('Contestação') && textOf(form).includes('Vence em 17/12/2026'), 'Citação sugere contestação com vencimento calculado (15 dias úteis a partir de 26/11)');
    check(!textOf(form).includes('Criar este prazo na agenda'), 'Processes não oferece criar evento (não recebe onAddEvent)');

    const titleEl = form.querySelector('input[type="text"]') as HTMLInputElement;
    check(titleEl.value === 'Citação da parte ré', 'modelo preenche o título em Processes');
    await act(async () => { keydown(titleEl, 'Enter', { ctrlKey: true }); await flush(); await flush(); });
    check(added.length === 1 && added[0].type === 'Intimação' && added[0].date === '2026-11-26', 'Ctrl+Enter salva o andamento em Processes');
    check(!Array.from(container.querySelectorAll('form')).some(f => textOf(f).includes('Data da Ocorrência')), 'modal de Processes fecha após salvar');
    await remountAsync();
  }

  // ---------------------------------------------------------------------------
  console.log('\n6. Verificações estáticas');
  // ---------------------------------------------------------------------------
  {
    const caseSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/CaseFolderView.tsx'), 'utf-8');
    const procSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Processes.tsx'), 'utf-8');
    check(!caseSrc.includes("toISOString().split('T')[0]"), 'CaseFolderView não usa mais toISOString() (UTC) para datas de formulário');
    check(!/useState\('2026-10-07'\)/.test(procSrc.split('const [movDate')[1]?.split('\n')[0] ?? ''), 'movDate de Processes não é mais fixo em 2026-10-07');
    check(caseSrc.includes('max-h-[92vh] overflow-y-auto p-6 shadow-2xl space-y-4'), 'modal de andamento do CaseFolderView limita a altura e rola por dentro (cabe em notebooks)');
    check(procSrc.includes('max-w-lg w-full max-h-[92vh] overflow-y-auto'), 'modal de andamento do Processes limita a altura e rola por dentro (cabe em notebooks)');
    check((caseSrc.match(/if \(isSubmittingModal/g) || []).length >= 6, 'trava de duplo envio (isSubmittingModal) permanece nos 6 formulários rápidos');
  }

  console.log('\n===================================================================');
  console.log(`RESULTADO FINAL (UI ASSISTENTE DE ANDAMENTO): ${passed} aprovados | ${failed} falharam`);
  console.log('===================================================================');
  if (failed > 0) process.exit(1);
}

main().catch(err => {
  console.error('Erro inesperado na execução da suíte:', err);
  process.exit(1);
});
