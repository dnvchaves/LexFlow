/**
 * LEXFLOW — SUÍTE REAL DE RENDERIZAÇÃO REACT/DOM: WHATSAPPSHAREMODAL (ETAPA 4.1.48.6)
 *
 * Executa renderização real via `react-dom/client` (`createRoot`) + `act` em JSDOM
 * sobre os componentes reais `WhatsAppShareModal`, `Processes` e `CaseFolderView`.
 *
 * Cobre integralmente:
 *  - Cenários A–F das Regras de Hooks do React (transições fechado -> aberto -> fechado -> reaberto)
 *  - Fluxo real dos componentes pais (`Processes` e `CaseFolderView`)
 *  - Comportamentos 1–10 do fluxo WhatsApp confirmado via eventos reais de DOM
 */

import { JSDOM } from 'jsdom';
import type { Root } from 'react-dom/client';
import type { Client, Process, ProcessMovement, CaseFolder, User } from './src/types';

// Configura ambiente React 19 act + DOM global antes de carregar react-dom/client em ESM
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'https://lexfloteste.netlify.app/'
});

Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLAnchorElement: dom.window.HTMLAnchorElement,
  HTMLButtonElement: dom.window.HTMLButtonElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
  Node: dom.window.Node,
  Element: dom.window.Element,
  MouseEvent: dom.window.MouseEvent,
  Event: dom.window.Event,
  InputEvent: dom.window.InputEvent,
  CustomEvent: dom.window.CustomEvent,
  KeyboardEvent: dom.window.KeyboardEvent
});

Object.defineProperty(globalThis, 'navigator', {
  value: dom.window.navigator,
  configurable: true
});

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

// Intercepta console.error para falhar caso o React emita qualquer aviso de Hooks ou erro de renderização
const capturedConsoleErrors: string[] = [];
const originalConsoleError = console.error;
console.error = (...args: unknown[]) => {
  const formatted = args.map((a) => (a instanceof Error ? a.stack || a.message : String(a))).join(' ');
  // Mantém falhas explícitas dos asserts visíveis, mas captura erros do React
  if (!formatted.includes('✗ FAIL:')) {
    capturedConsoleErrors.push(formatted);
  }
  originalConsoleError(...args);
};

// Fixtures realistas de domínio
const sampleUser: User = {
  id: 'usr-1',
  name: 'Dra. Helena Vasconcelos',
  email: 'helena@lexflow.adv.br',
  role: 'Administrador',
  oabNumber: 'ES 12345',
  status: 'Ativo',
  createdAt: '2026-01-10T10:00:00.000Z'
};

const sampleClient: Client = {
  id: 'cli-1',
  type: 'PF',
  name: 'Carlos Eduardo Mendes',
  document: '123.456.789-00',
  email: 'carlos@exemplo.com',
  phone: '(27) 99988-7766',
  whatsapp: '(27) 99988-7766',
  address: {
    cep: '29050-000',
    state: 'ES',
    city: 'Vitória',
    district: 'Praia do Canto',
    street: 'Rua Aleixo Netto',
    number: '100'
  },
  createdAt: '2026-01-15T10:00:00.000Z'
};

const sampleProcess: Process = {
  id: 'proc-1',
  caseId: 'case-1',
  number: '0001234-56.2026.8.08.0001',
  clientId: 'cli-1',
  area: 'Direito Cível',
  court: 'TJES',
  office: '1ª Vara Cível de Vitória',
  comarca: 'Vitória',
  instance: '1ª Instância',
  class: 'Procedimento Comum Cível',
  subject: 'Cobrança Contratual',
  clientPolo: 'Ativo',
  contraryParty: 'Empresa Ré Ltda',
  responsibleLawyerId: 'usr-1',
  responsibleLawyerName: 'Dra. Helena Vasconcelos',
  distributionDate: '2026-02-01',
  value: 50000,
  status: 'Em andamento',
  priority: 'Alta',
  confidential: false,
  createdAt: '2026-02-01T10:00:00.000Z'
};

const sampleCase: CaseFolder = {
  id: 'case-1',
  code: 'CAS-2026-001',
  title: 'Ação de Cobrança - Mendes',
  clientId: 'cli-1',
  processIds: ['proc-1'],
  responsibleLawyerId: 'usr-1',
  responsibleLawyerName: 'Dra. Helena Vasconcelos',
  area: 'Direito Cível',
  status: 'Em andamento',
  priority: 'Alta',
  description: 'Cobrança de valores contratuais em atraso.',
  startDate: '2026-02-01',
  createdAt: '2026-02-01T10:00:00.000Z'
};

const sampleMovement1: ProcessMovement = {
  id: 'mov-1',
  processId: 'proc-1',
  date: '2026-04-10',
  title: 'Despacho Inicial Proferido',
  description: 'Juízo determinou a citação da parte contrária para contestação no prazo legal.',
  type: 'Despacho',
  registeredByUserId: 'usr-1',
  registeredByName: 'Dra. Helena Vasconcelos',
  visibleToClient: true,
  createdAt: '2026-04-10T14:00:00.000Z'
};

const sampleMovement2: ProcessMovement = {
  id: 'mov-2',
  processId: 'proc-1',
  date: '2026-04-15',
  title: 'Audiência Designada',
  description: 'Designada audiência de conciliação para o próximo mês.',
  type: 'Audiência',
  registeredByUserId: 'usr-1',
  registeredByName: 'Dra. Helena Vasconcelos',
  visibleToClient: true,
  createdAt: '2026-04-15T09:30:00.000Z'
};

function findButtonByText(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll('button')).find((b) =>
    (b.textContent || '').includes(text)
  ) as HTMLButtonElement | undefined;
}

function findAnchorByText(container: HTMLElement, text: string): HTMLAnchorElement | undefined {
  return Array.from(container.querySelectorAll('a')).find((a) =>
    (a.textContent || '').includes(text)
  ) as HTMLAnchorElement | undefined;
}

function setReactInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prev = input.value;
  const proto =
    input instanceof dom.window.HTMLTextAreaElement
      ? dom.window.HTMLTextAreaElement.prototype
      : dom.window.HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (nativeSetter) {
    nativeSetter.call(input, value);
  } else {
    input.value = value;
  }
  const tracker = (input as unknown as { _valueTracker?: { setValue: (v: string) => void } })._valueTracker;
  if (tracker) {
    tracker.setValue(prev);
  }
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}

async function runSuite() {
  const ReactModule = await import('react');
  const React = ReactModule.default;
  const { act } = ReactModule;
  const { createRoot } = await import('react-dom/client');
  const { WhatsAppShareModal } = await import('./src/components/WhatsAppShareModal');
  const Processes = (await import('./src/components/Processes')).default;
  const CaseFolderView = (await import('./src/components/CaseFolderView')).default;

  function createContainer(): { el: HTMLDivElement; root: Root; cleanup: () => void } {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    return {
      el,
      root,
      cleanup: () => {
        act(() => {
          root.unmount();
        });
        el.remove();
      }
    };
  }

  console.log('===================================================================');
  console.log('LEXFLOW — TESTE REAL REACT/DOM: WHATSAPPSHAREMODAL (ETAPA 4.1.48.6)');
  console.log('===================================================================\n');

  // -------------------------------------------------------------------
  // CENÁRIOS A–E: Ciclo de vida real de Hooks no mesmo Root React
  // -------------------------------------------------------------------
  console.log('1. Cenários A–E — Regras de Hooks do React e Transições de Estado');
  {
    const { el, root, cleanup } = createContainer();
    try {
      // Cenário A: Renderização inicial com modal fechado (isOpen=false, movement=null)
      await act(async () => {
        root.render(
          React.createElement(WhatsAppShareModal, {
            isOpen: false,
            onClose: () => {},
            movement: null,
            client: sampleClient,
            process: sampleProcess,
            caseFolder: sampleCase
          })
        );
      });
      assert(el.innerHTML === '', 'Cenário A: Render inicial fechado (isOpen=false, movement=null) retorna DOM vazio sem erros');

      // Cenário B: Transição no MESMO root para modal aberto (isOpen=true, movement=válido)
      await act(async () => {
        root.render(
          React.createElement(WhatsAppShareModal, {
            isOpen: true,
            onClose: () => {},
            movement: sampleMovement1,
            client: sampleClient,
            process: sampleProcess,
            caseFolder: sampleCase
          })
        );
      });
      assert(
        el.textContent?.includes('Enviar Atualização ao Cliente via WhatsApp') === true &&
          el.textContent?.includes(sampleMovement1.title) === true,
        'Cenário B: Transição false -> true abre modal corretamente sem violação de Hooks (#310)'
      );
      const initialTextarea = el.querySelector('textarea');
      assert(
        Boolean(initialTextarea && initialTextarea.value.includes('Despacho')),
        'Cenário B: Mensagem Unicode inicializada via useEffect ao abrir'
      );

      // Cenário C: Fechamento do modal (true -> false)
      await act(async () => {
        root.render(
          React.createElement(WhatsAppShareModal, {
            isOpen: false,
            onClose: () => {},
            movement: null,
            client: sampleClient,
            process: sampleProcess,
            caseFolder: sampleCase
          })
        );
      });
      assert(el.innerHTML === '', 'Cenário C: Transição true -> false fecha modal normalmente sem erro');

      // Cenário D: Abertura com movement === null (isOpen=true, movement=null)
      await act(async () => {
        root.render(
          React.createElement(WhatsAppShareModal, {
            isOpen: true,
            onClose: () => {},
            movement: null,
            client: sampleClient,
            process: sampleProcess,
            caseFolder: sampleCase
          })
        );
      });
      assert(el.innerHTML === '', 'Cenário D: isOpen=true com movement=null mantém hooks estáveis e retorna null com segurança');

      // Cenário E: Alternância repetida entre fechado e aberto (com andamentos diferentes e mesmo andamento)
      const sequence: Array<{ open: boolean; mov: ProcessMovement | null }> = [
        { open: true, mov: sampleMovement1 },
        { open: false, mov: null },
        { open: true, mov: sampleMovement2 },
        { open: false, mov: sampleMovement2 },
        { open: true, mov: sampleMovement2 }
      ];
      let toggleOk = true;
      for (const step of sequence) {
        await act(async () => {
          root.render(
            React.createElement(WhatsAppShareModal, {
              isOpen: step.open,
              onClose: () => {},
              movement: step.mov,
              client: sampleClient,
              process: sampleProcess,
              caseFolder: sampleCase
            })
          );
        });
        const expectedVisible = step.open && Boolean(step.mov);
        const isVisible = (el.textContent || '').includes('Enviar Atualização ao Cliente via WhatsApp');
        if (isVisible !== expectedVisible || (expectedVisible && step.mov && !(el.textContent || '').includes(step.mov.title))) {
          toggleOk = false;
        }
      }
      assert(toggleOk, 'Cenário E: Múltiplas alternâncias abrir/fechar preservam integridade e conteúdo atualizado');
    } finally {
      cleanup();
    }
  }

  // -------------------------------------------------------------------
  // CENÁRIO F: Integração Real com Componentes Pais (Processes e CaseFolderView)
  // -------------------------------------------------------------------
  console.log('\n2. Cenário F — Integração Real em React/DOM com Processes.tsx e CaseFolderView.tsx');
  {
    // F1. Processes.tsx
    const { el, root, cleanup } = createContainer();
    try {
      await act(async () => {
        root.render(
          React.createElement(Processes, {
            processes: [sampleProcess],
            cases: [sampleCase],
            clients: [sampleClient],
            movements: [sampleMovement1],
            transactions: [],
            portalLinks: [],
            currentUser: sampleUser,
            onAddProcess: async () => true,
            onUpdateProcess: async () => true,
            onDeleteProcess: async () => true,
            onAddMovement: async () => sampleMovement1,
            onUpdateMovement: async () => true,
            onDeleteMovement: async () => true,
            onGeneratePortalLink: async () => true,
            onRevokePortalLink: async () => true,
            onNavigateToPortal: () => {},
            onUpdateClient: async () => true,
            onRecordWhatsAppSent: async () => true
          })
        );
      });

      assert(
        !(el.textContent || '').includes('Enviar Atualização ao Cliente via WhatsApp'),
        'Cenário F1 (Processes): Modal inicia fechado com WhatsAppShareModal montado incondicionalmente'
      );

      // Seleciona o processo na lista
      const procCard = Array.from(el.querySelectorAll('div')).find((d) =>
        (d.textContent || '').includes(sampleProcess.number) && (d.className || '').includes('cursor-pointer')
      );
      assert(Boolean(procCard), 'Cenário F1 (Processes): Card do processo encontrado no DOM');
      await act(async () => {
        procCard?.click();
      });

      // Abre aba Andamentos
      const andamentosTab = findButtonByText(el, 'Andamentos');
      assert(Boolean(andamentosTab), 'Cenário F1 (Processes): Aba Andamentos encontrada');
      await act(async () => {
        andamentosTab?.click();
      });

      // Clica no botão WhatsApp do andamento
      const waTrigger = el.querySelector('button[title="Enviar atualização ao cliente via WhatsApp"]') as HTMLButtonElement | null;
      assert(Boolean(waTrigger), 'Cenário F1 (Processes): Botão WhatsApp do andamento visível no DOM');
      await act(async () => {
        waTrigger?.click();
      });

      assert(
        (el.textContent || '').includes('Enviar Atualização ao Cliente via WhatsApp') &&
          (el.textContent || '').includes(sampleMovement1.title),
        'Cenário F1 (Processes): Clicar no botão WhatsApp abre WhatsAppShareModal sem erro de hooks'
      );

      // Fecha o modal pelo botão Fechar
      const closeBtn = findButtonByText(el, 'Fechar');
      await act(async () => {
        closeBtn?.click();
      });
      assert(
        !(el.textContent || '').includes('Enviar Atualização ao Cliente via WhatsApp'),
        'Cenário F1 (Processes): Botão Fechar fecha o modal corretamente'
      );
    } finally {
      cleanup();
    }

    // F2. CaseFolderView.tsx
    const { el: cfEl, root: cfRoot, cleanup: cfCleanup } = createContainer();
    try {
      await act(async () => {
        cfRoot.render(
          React.createElement(CaseFolderView, {
            cases: [sampleCase],
            clients: [sampleClient],
            processes: [sampleProcess],
            movements: [sampleMovement1],
            tasks: [],
            events: [],
            transactions: [],
            currentUser: sampleUser,
            selectedCaseId: sampleCase.id,
            onSelectCase: () => {},
            onAddCase: async () => true,
            onUpdateCase: async () => true,
            onDeleteCase: async () => true,
            onAddMovement: async () => sampleMovement1,
            onAddTask: async () => true,
            onUpdateTask: async () => true,
            onAddEvent: async () => true,
            onAddTransaction: async () => true,
            onNavigate: () => {},
            onUpdateClient: async () => true,
            onRecordWhatsAppSent: async () => true
          })
        );
      });

      assert(
        !(cfEl.textContent || '').includes('Enviar Atualização ao Cliente via WhatsApp'),
        'Cenário F2 (CaseFolderView): Modal inicia fechado com WhatsAppShareModal montado incondicionalmente'
      );

      const waTriggerCf = cfEl.querySelector('button[title="Enviar atualização ao cliente via WhatsApp"]') as HTMLButtonElement | null;
      assert(Boolean(waTriggerCf), 'Cenário F2 (CaseFolderView): Botão WhatsApp na linha do tempo encontrado');
      await act(async () => {
        waTriggerCf?.click();
      });

      assert(
        (cfEl.textContent || '').includes('Enviar Atualização ao Cliente via WhatsApp') &&
          (cfEl.textContent || '').includes(sampleMovement1.title),
        'Cenário F2 (CaseFolderView): Clicar no botão WhatsApp abre WhatsAppShareModal sem erro de hooks'
      );

      const closeBtnCf = findButtonByText(cfEl, 'Fechar');
      await act(async () => {
        closeBtnCf?.click();
      });
      assert(
        !(cfEl.textContent || '').includes('Enviar Atualização ao Cliente via WhatsApp'),
        'Cenário F2 (CaseFolderView): Botão Fechar fecha o modal corretamente'
      );
    } finally {
      cfCleanup();
    }
  }

  // -------------------------------------------------------------------
  // SEÇÃO 5 (ITENS 1–10): Fluxo WhatsApp via Eventos Reais de DOM
  // -------------------------------------------------------------------
  console.log('\n3. Seção 5 (1–10) — Comportamentos do WhatsApp via Cliques e Eventos no DOM');
  {
    const { el, root, cleanup } = createContainer();
    const originalWindowOpen = dom.window.open;

    try {
      // 3a. Sucesso com preventDefault + ordem onUpdateClient -> onRecordSent -> window.open
      const callOrder: string[] = [];
      let openedUrl: string | null = null;
      dom.window.open = ((url?: string | URL) => {
        callOrder.push('window.open');
        openedUrl = String(url || '');
        return { closed: false } as unknown as Window;
      }) as typeof dom.window.open;

      await act(async () => {
        root.render(
          React.createElement(WhatsAppShareModal, {
            isOpen: true,
            onClose: () => {},
            movement: sampleMovement1,
            client: sampleClient,
            process: sampleProcess,
            caseFolder: sampleCase,
            onUpdateClient: async () => {
              callOrder.push('onUpdateClient');
              return true;
            },
            onRecordSent: async () => {
              callOrder.push('onRecordSent');
              return true;
            }
          })
        );
      });

      // Edita telefone para acionar savePhoneToClient=true automaticamente e testar Unicode + URL
      const phoneField = el.querySelector('input[type="text"]') as HTMLInputElement;
      await act(async () => {
        setReactInputValue(phoneField, '(27) 99911-2233');
      });

      const webAnchor = findAnchorByText(el, 'Abrir no WhatsApp Web');
      const appAnchor = findAnchorByText(el, 'App WhatsApp');
      assert(Boolean(webAnchor && appAnchor), 'Links "Abrir no WhatsApp Web" e "App WhatsApp" renderizados');
      assert(
        Boolean(
          webAnchor?.href.includes('web.whatsapp.com/send?phone=5527999112233') &&
            appAnchor?.href.includes('api.whatsapp.com/send/?phone=5527999112233')
        ),
        'URLs WhatsApp Web e App atualizadas com novo número validado'
      );
      assert(
        Boolean(
          webAnchor &&
            !webAnchor.href.includes('%EF%BF%BD') &&
            decodeURIComponent(webAnchor.href).includes('⚖️') &&
            decodeURIComponent(webAnchor.href).includes('📌')
        ),
        'Preservação integral de emojis Unicode UTF-8 na URL gerada no DOM (sem U+FFFD)'
      );

      let defaultWasPrevented = false;
      await act(async () => {
        const evt = new dom.window.MouseEvent('click', { bubbles: true, cancelable: true });
        webAnchor?.dispatchEvent(evt);
        defaultWasPrevented = evt.defaultPrevented;
      });
      // Aguarda microtasks/promises da persistência
      await act(async () => {
        await new Promise((r) => setTimeout(r, 10));
      });

      assert(defaultWasPrevented, 'Navegação imediata do <a> interceptada via e.preventDefault()');
      assert(
        callOrder.join(' -> ') === 'onUpdateClient -> onRecordSent -> window.open',
        `Ordem garantida antes de window.open (${callOrder.join(' -> ')})`
      );
      assert(
        String(openedUrl || '').includes('web.whatsapp.com/send'),
        'window.open acionado apenas após confirmação de persistência'
      );
      assert(
        (el.textContent || '').includes('Conversa preparada no WhatsApp!'),
        'Feedback de sucesso exibido somente após abertura confirmada'
      );

      // 3b. Falha em onUpdateClient bloqueia onRecordSent e window.open e exibe erro no DOM
      let openCount = 0;
      let sentCount = 0;
      dom.window.open = (() => {
        openCount++;
        return { closed: false } as unknown as Window;
      }) as typeof dom.window.open;

      await act(async () => {
        root.render(
          React.createElement(WhatsAppShareModal, {
            isOpen: false,
            onClose: () => {},
            movement: null,
            client: sampleClient
          })
        );
      });
      await act(async () => {
        root.render(
          React.createElement(WhatsAppShareModal, {
            isOpen: true,
            onClose: () => {},
            movement: sampleMovement1,
            client: sampleClient,
            process: sampleProcess,
            onUpdateClient: async () => false,
            onRecordSent: async () => {
              sentCount++;
              return true;
            }
          })
        );
      });

      const checkbox = el.querySelector('input[type="checkbox"]') as HTMLInputElement;
      await act(async () => {
        checkbox.click();
      });
      const webAnchorFailClient = findAnchorByText(el, 'Abrir no WhatsApp Web');
      await act(async () => {
        webAnchorFailClient?.click();
        await new Promise((r) => setTimeout(r, 10));
      });
      assert(
        openCount === 0 && sentCount === 0 && (el.textContent || '').includes('Não foi possível salvar o telefone'),
        'Falha em onUpdateClient bloqueia onRecordSent/window.open e exibe persistError no DOM'
      );

      // 3c. Falha em onRecordSent bloqueia window.open e exibe persistError no DOM
      openCount = 0;
      await act(async () => {
        root.render(
          React.createElement(WhatsAppShareModal, {
            isOpen: false,
            onClose: () => {},
            movement: null,
            client: sampleClient
          })
        );
      });
      await act(async () => {
        root.render(
          React.createElement(WhatsAppShareModal, {
            isOpen: true,
            onClose: () => {},
            movement: sampleMovement1,
            client: sampleClient,
            process: sampleProcess,
            onRecordSent: async () => false
          })
        );
      });
      const appAnchorFailSent = findAnchorByText(el, 'App WhatsApp');
      await act(async () => {
        appAnchorFailSent?.click();
        await new Promise((r) => setTimeout(r, 10));
      });
      assert(
        openCount === 0 && (el.textContent || '').includes('Não foi possível confirmar o registro de envio'),
        'Falha em onRecordSent bloqueia window.open e exibe persistError no DOM'
      );

      // 3d. Reabertura com mesmo andamento reseta persistError anterior
      await act(async () => {
        root.render(
          React.createElement(WhatsAppShareModal, {
            isOpen: false,
            onClose: () => {},
            movement: sampleMovement1,
            client: sampleClient
          })
        );
      });
      await act(async () => {
        root.render(
          React.createElement(WhatsAppShareModal, {
            isOpen: true,
            onClose: () => {},
            movement: sampleMovement1,
            client: sampleClient,
            onRecordSent: async () => true
          })
        );
      });
      assert(
        !(el.textContent || '').includes('Não foi possível confirmar o registro de envio'),
        'Reabertura com o mesmo andamento reinicia estado de erro transitório via useEffect'
      );

      // 3e. Trava contra clique duplo + bloqueio de fechamento durante persistência em andamento
      let resolvePending!: (v: boolean) => void;
      let recordInvocations = 0;
      let onCloseCalledDuringPersist = false;
      dom.window.open = (() => ({ closed: false } as unknown as Window)) as typeof dom.window.open;

      await act(async () => {
        root.render(
          React.createElement(WhatsAppShareModal, {
            isOpen: true,
            onClose: () => {
              onCloseCalledDuringPersist = true;
            },
            movement: sampleMovement2,
            client: sampleClient,
            process: sampleProcess,
            onRecordSent: () =>
              new Promise<boolean>((resolve) => {
                recordInvocations++;
                resolvePending = resolve;
              })
          })
        );
      });

      const webBtnPending = findAnchorByText(el, 'Abrir no WhatsApp Web');
      await act(async () => {
        webBtnPending?.click();
      });
      // Tenta clique duplo e fechamento enquanto promise não resolveu
      const closeTextBtn = findButtonByText(el, 'Fechar');
      const closeXBtn = el.querySelector('button[title="Fechar"]') as HTMLButtonElement | null;
      const isDisabledWhilePersisting = Boolean(closeTextBtn?.disabled && closeXBtn?.disabled);

      await act(async () => {
        findAnchorByText(el, 'Confirmando registro...')?.click();
        findAnchorByText(el, 'Confirmando...')?.click();
        closeTextBtn?.click();
        closeXBtn?.click();
      });

      assert(isDisabledWhilePersisting, 'Botões Fechar e X ficam desabilitados enquanto isPersistingOpen=true');
      assert(!onCloseCalledDuringPersist, 'Fechamento é bloqueado durante persistência em andamento');
      assert(recordInvocations === 1, `Trava contra clique duplo impediu reenvio (${recordInvocations} chamada)`);

      await act(async () => {
        resolvePending(true);
        await new Promise((r) => setTimeout(r, 10));
      });
      assert(
        findButtonByText(el, 'Fechar')?.disabled === false,
        'Botão Fechar reabilitado após conclusão da persistência'
      );

      // 3f. Bloqueio de pop-up (window.open retorna null) -> fallback manual
      dom.window.open = (() => null) as typeof dom.window.open;
      await act(async () => {
        root.render(
          React.createElement(WhatsAppShareModal, {
            isOpen: false,
            onClose: () => {},
            movement: null,
            client: sampleClient
          })
        );
      });
      await act(async () => {
        root.render(
          React.createElement(WhatsAppShareModal, {
            isOpen: true,
            onClose: () => {},
            movement: sampleMovement1,
            client: sampleClient,
            process: sampleProcess,
            onRecordSent: async () => true
          })
        );
      });

      await act(async () => {
        findAnchorByText(el, 'Abrir no WhatsApp Web')?.click();
        await new Promise((r) => setTimeout(r, 10));
      });
      const fallbackLink = findAnchorByText(el, 'Continuar Manualmente no WhatsApp Web');
      assert(
        Boolean(fallbackLink) && !(el.textContent || '').includes('Conversa preparada no WhatsApp!'),
        'Quando pop-up é bloqueado, exibe fallback manual sem falsificar abertura concluída'
      );

      await act(async () => {
        fallbackLink?.click();
      });
      assert(
        !findAnchorByText(el, 'Continuar Manualmente') &&
          (el.textContent || '').includes('Conversa preparada no WhatsApp!'),
        'Clique no link manual de fallback conclui feedback visual adequadamente'
      );

      // 3g. Alternar emojis & erro na área de transferência sem falsificar cópia
      const toggleEmojiBtn = findButtonByText(el, 'Remover Emojis');
      await act(async () => {
        toggleEmojiBtn?.click();
      });
      assert(Boolean(findButtonByText(el, 'Com Emojis')), 'Alternância Remover Emojis -> Com Emojis funciona no DOM');

      Object.defineProperty(dom.window.navigator, 'clipboard', {
        value: {
          writeText: async () => {
            throw new Error('Permissão negada');
          }
        },
        configurable: true
      });
      const copyBtn = findButtonByText(el, 'Copiar Mensagem');
      await act(async () => {
        copyBtn?.click();
        await new Promise((r) => setTimeout(r, 10));
      });
      assert(
        !(el.textContent || '').includes('Mensagem Copiada!') &&
          (el.textContent || '').includes('Não foi possível acessar a área de transferência'),
        'Falha na cópia não falsifica sucesso e exibe persistError'
      );
    } finally {
      dom.window.open = originalWindowOpen;
      cleanup();
    }
  }

  assert(
    capturedConsoleErrors.length === 0,
    `Nenhum erro ou aviso de React Hooks emitido durante toda a renderização (${capturedConsoleErrors.length} ocorrências)`,
    capturedConsoleErrors.join(' | ')
  );

  console.log('\n===================================================================');
  console.log(`RESULTADO FINAL (REACT/DOM WHATSAPPSHAREMODAL): ${passed} aprovados | ${failed} falharam`);
  console.log('===================================================================');
  if (failed > 0) process.exit(1);
}

runSuite().catch((err) => {
  console.error('Erro inesperado na suíte React/DOM:', err);
  process.exit(1);
});
