import { 
  User, Client, Process, ProcessMovement, ClientPortalLink, 
  Task, CalendarEvent, FinancialTransaction, 
  Notification, AuditLog, OfficeSettings, CaseFolder, CaseNote 
} from '../types';

export const INITIAL_SETTINGS: OfficeSettings = {
  officeName: 'LexFlow Advocacia & Consultoria Jurídica',
  tradeName: 'LexFlow Associados',
  cnpj: '12.345.678/0001-90',
  oabRegistration: 'OAB/MG 1.450/2012',
  email: 'contato@lexflow.adv.br',
  phone: '(31) 3224-1020',
  whatsapp: '(31) 98888-7777',
  address: {
    cep: '30140-061',
    state: 'MG',
    city: 'Belo Horizonte',
    district: 'Lourdes',
    street: 'Rua da Bahia',
    number: '1200',
    complement: 'Conjunto 805'
  },
  portalLinkExpirationDays: 30,
  portalWelcomeMessage: 'Bem-vindo ao Portal de Acompanhamento Processual do seu advogado.',
  lgpdPrivacyPolicyUrl: 'https://lexflow.adv.br/privacidade'
};

export const INITIAL_USERS: User[] = [
  {
    id: 'usr-1',
    name: 'Dr. Roberto Silveira',
    email: 'roberto@lexflow.adv.br',
    passwordHash: 'admin123', // Senha para login
    role: 'Administrador',
    oabNumber: 'OAB/MG 88.450',
    phone: '(31) 99111-2222',
    status: 'Ativo',
    createdAt: '2026-01-10T08:00:00-03:00'
  },
  {
    id: 'usr-2',
    name: 'Dra. Amanda Costa',
    email: 'amanda@lexflow.adv.br',
    passwordHash: 'adv123',
    role: 'Advogado',
    oabNumber: 'OAB/MG 145.890',
    phone: '(31) 99222-3333',
    status: 'Ativo',
    createdAt: '2026-02-15T09:00:00-03:00'
  },
  {
    id: 'usr-3',
    name: 'Lucas Pinheiro',
    email: 'lucas@lexflow.adv.br',
    passwordHash: 'asst123',
    role: 'Assistente',
    phone: '(31) 99333-4444',
    status: 'Ativo',
    createdAt: '2026-03-01T10:00:00-03:00'
  },
  {
    id: 'usr-4',
    name: 'Beatriz Souza',
    email: 'beatriz@lexflow.adv.br',
    passwordHash: 'estag123',
    role: 'Estagiário',
    phone: '(31) 99444-5555',
    status: 'Ativo',
    createdAt: '2026-04-10T14:00:00-03:00'
  }
];

export const INITIAL_CLIENTS: Client[] = [
  {
    id: 'cli-1',
    type: 'PF',
    name: 'Maria de Souza',
    document: '000.000.000-00',
    rg: 'MG-12.345.678',
    dob: '1985-04-12',
    email: 'maria.souza@email.com',
    phone: '(31) 98888-7777',
    whatsapp: '(31) 98888-7777',
    address: {
      cep: '30130-010',
      state: 'MG',
      city: 'Belo Horizonte',
      district: 'Savassi',
      street: 'Avenida Cristóvão Colombo',
      number: '550',
      complement: 'Apto 1002'
    },
    observations: 'Cliente preferencial de homologação. Contato preferencial por WhatsApp.',
    createdAt: '2026-09-01T10:00:00-03:00'
  },
  {
    id: 'cli-2',
    type: 'PJ',
    name: 'TechSolutions Ltda',
    tradeName: 'TechSolutions Informática',
    document: '12.345.678/0001-90',
    email: 'financeiro@techsolutions.com',
    phone: '(11) 3344-5566',
    whatsapp: '(11) 99999-8888',
    address: {
      cep: '04571-010',
      state: 'SP',
      city: 'São Paulo',
      district: 'Brooklin',
      street: 'Avenida das Nações Unidas',
      number: '12901',
      complement: 'Torre Oeste - Sala 141'
    },
    representativeName: 'Guilherme Mendes',
    representativeCpf: '987.654.321-11',
    observations: 'Contrato de assessoria mensal (retentor). Faturamento todo dia 10.',
    createdAt: '2026-08-15T09:00:00-03:00'
  },
  {
    id: 'cli-3',
    type: 'PF',
    name: 'João da Silva',
    document: '456.789.123-44',
    rg: 'SP-98.765.432',
    dob: '1972-11-23',
    email: 'joao.silva@outlook.com',
    phone: '(11) 97777-6666',
    whatsapp: '(11) 97777-6666',
    address: {
      cep: '01310-100',
      state: 'SP',
      city: 'São Paulo',
      district: 'Bela Vista',
      street: 'Avenida Paulista',
      number: '1000',
      complement: 'Bloco B - Sala 4'
    },
    observations: 'Indicação do Dr. Roberto. Requer atenção especial com os prazos.',
    createdAt: '2026-09-10T14:30:00-03:00'
  }
];

export const INITIAL_CASES: CaseFolder[] = [
  {
    id: 'case-1',
    code: 'CAS-2026-001',
    title: 'Indenização por Danos Morais e Materiais - Supermercado TodoDia',
    clientId: 'cli-1',
    processIds: ['prc-1'],
    responsibleLawyerId: 'usr-2',
    responsibleLawyerName: 'Dra. Amanda Costa',
    area: 'Direito Cível',
    status: 'Em andamento',
    priority: 'Alta',
    description: 'Ação de reparação civil por danos materiais, estéticos e morais decorrentes de acidente nas dependências do Supermercado TodoDia S/A. Envolve pedido de ressarcimento de despesas hospitalares e indenização.',
    startDate: '2026-09-01',
    estimatedValue: 45000.00,
    tags: ['Consumidor', 'Responsabilidade Civil', 'Danos Morais'],
    nextAction: {
      description: 'Protocolar réplica à contestação rechaçando tese de culpa exclusiva da vítima',
      responsibleId: 'usr-2',
      responsibleName: 'Dra. Amanda Costa',
      status: 'Em andamento',
      targetDate: '2026-10-14',
      notes: 'Anexar cópias dos prontuários e laudo do médico assistente.',
      updatedAt: '2026-10-04T10:30:00-03:00'
    },
    notes: [
      {
        id: 'note-1',
        caseId: 'case-1',
        authorId: 'usr-2',
        authorName: 'Dra. Amanda Costa',
        title: 'Estratégia probatória da réplica',
        content: 'Na contestação o réu arguiu culpa exclusiva da vítima. Na réplica, focar no art. 14 do CDC (responsabilidade objetiva do fornecedor) e juntar as filmagens obtidas do circuito interno.',
        category: 'Estratégia',
        createdAt: '2026-10-02T14:00:00-03:00'
      },
      {
        id: 'note-2',
        caseId: 'case-1',
        authorId: 'usr-2',
        authorName: 'Dra. Amanda Costa',
        title: 'Contato com a cliente sobre laudo pericial',
        content: 'Cliente Maria informou que já fez o exame complementar com o médico assistente. Documento anexado aos autos.',
        category: 'Geral',
        createdAt: '2026-10-04T10:30:00-03:00'
      }
    ],
    createdAt: '2026-09-01T10:00:00-03:00'
  },
  {
    id: 'case-2',
    code: 'CAS-2026-002',
    title: 'Tese Tributária - Exclusão ICMS PIS/COFINS',
    clientId: 'cli-2',
    processIds: ['prc-2', 'prc-4'], // Caso com mais de 1 processo judicial vinculado (1:N)
    responsibleLawyerId: 'usr-1',
    responsibleLawyerName: 'Dr. Roberto Silveira',
    area: 'Direito Tributário',
    status: 'Aguardando decisão',
    priority: 'Urgente',
    description: 'Mandado de Segurança visando a inexigibilidade da inclusão do ICMS na base de cálculo da contribuição ao PIS e COFINS (Tema 69 STF), com pedido de compensação administrativa retroativa dos últimos 5 anos e ação anulatória conexa.',
    startDate: '2026-08-15',
    estimatedValue: 525000.00,
    tags: ['Tributário', 'Tema 69 STF', 'Mandado de Segurança', 'Anulatória Fiscal'],
    nextAction: {
      description: 'Apresentar memória consolidada de cálculo dos últimos 5 anos ao CFO',
      responsibleId: 'usr-1',
      responsibleName: 'Dr. Roberto Silveira',
      status: 'Pendente',
      targetDate: '2026-10-18',
      notes: 'Cruzamento com relatórios de EFD-Contribuições da empresa.',
      updatedAt: '2026-09-20T16:00:00-03:00'
    },
    notes: [
      {
        id: 'note-3',
        caseId: 'case-2',
        authorId: 'usr-1',
        authorName: 'Dr. Roberto Silveira',
        title: 'Alinhamento com a diretoria financeira da TechSolutions',
        content: 'Realizada reunião prévia com Guilherme Mendes (CFO). Definido que a compensação será solicitada via PER/DCOMP assim que obtida a sentença favorável.',
        category: 'Reunião',
        createdAt: '2026-08-25T16:00:00-03:00'
      }
    ],
    createdAt: '2026-08-15T09:00:00-03:00'
  },
  {
    id: 'case-3',
    code: 'CAS-2026-003',
    title: 'Reclamação Trabalhista - Horas Extras e Insalubridade',
    clientId: 'cli-3',
    processIds: ['prc-3'],
    responsibleLawyerId: 'usr-1',
    responsibleLawyerName: 'Dr. Roberto Silveira',
    area: 'Direito do Trabalho',
    status: 'Em andamento',
    priority: 'Média',
    description: 'Demanda trabalhista em face da Indústria Metalúrgica Força Forte pleiteando horas extras habituais e adicional de insalubridade decorrente de exposição a ruído contínuo.',
    startDate: '2026-09-10',
    estimatedValue: 75000.00,
    tags: ['Trabalhista', 'Insalubridade', 'Audiência Una'],
    nextAction: {
      description: 'Realizar entrevista prévia presencial com as testemunhas arroladas',
      responsibleId: 'usr-1',
      responsibleName: 'Dr. Roberto Silveira',
      status: 'Pendente',
      targetDate: '2026-10-19',
      notes: 'Alinhar depoimentos e verificar ausência de contraditas.',
      updatedAt: '2026-09-28T11:00:00-03:00'
    },
    notes: [
      {
        id: 'note-4',
        caseId: 'case-3',
        authorId: 'usr-1',
        authorName: 'Dr. Roberto Silveira',
        title: 'Alinhamento com testemunhas para a audiência',
        content: 'Testemunhas Carlos e Marcos confirmaram presença. Alinhados pontos sobre horários de trabalho e ausência de EPIs.',
        category: 'Tese Jurídica',
        createdAt: '2026-09-28T11:00:00-03:00'
      }
    ],
    createdAt: '2026-09-10T14:30:00-03:00'
  },
  {
    id: 'case-4',
    code: 'CAS-2026-004',
    title: 'Consultoria Contratual - Aquisição de Imóvel Residencial',
    clientId: 'cli-1', // Mesmo cliente de case-1 (Maria de Souza tem 2 casos distintos)
    processIds: [], // Caso em fase pré-processual / extrajudicial (sem processo judicial)
    responsibleLawyerId: 'usr-2',
    responsibleLawyerName: 'Dra. Amanda Costa',
    area: 'Direito Imobiliário',
    status: 'Ativo',
    priority: 'Média',
    description: 'Assessoria jurídica consultiva e due diligence imobiliária para compra de imóvel residencial em Belo Horizonte. Análise de matrícula, certidões fiscais e minuta do contrato de promessa de compra e venda.',
    startDate: '2026-10-01',
    estimatedValue: 320000.00,
    tags: ['Consultivo', 'Imobiliário', 'Due Diligence', 'Contratos'],
    nextAction: {
      description: 'Emitir parecer conclusivo sobre certidões forenses dos promitentes vendedores',
      responsibleId: 'usr-2',
      responsibleName: 'Dra. Amanda Costa',
      status: 'Pendente',
      targetDate: '2026-10-16',
      notes: 'Aguardando certidão negativa de débitos trabalhistas do vendedor.',
      updatedAt: '2026-10-01T09:00:00-03:00'
    },
    notes: [
      {
        id: 'note-5',
        caseId: 'case-4',
        authorId: 'usr-2',
        authorName: 'Dra. Amanda Costa',
        title: 'Análise preliminar da matrícula imobiliária',
        content: 'Matrícula nº 45.210 do 1º Ofício de BH. Não há gravames ou hipotecas averbadas nos últimos 10 anos.',
        category: 'Parecer',
        createdAt: '2026-10-02T15:00:00-03:00'
      }
    ],
    createdAt: '2026-10-01T09:00:00-03:00'
  }
];

export const INITIAL_PROCESSES: Process[] = [
  {
    id: 'prc-1',
    caseId: 'case-1',
    number: '0000000-00.2026.8.00.0000',
    clientId: 'cli-1', // FK: Maria de Souza
    area: 'Direito Cível',
    court: 'Tribunal de Justiça de Minas Gerais (TJMG)',
    office: '2ª Vara Cível',
    comarca: 'Belo Horizonte',
    instance: '1ª Instância',
    class: 'Procedimento Comum Cível',
    subject: 'Indenização por Danos Morais e Materiais',
    clientPolo: 'Ativo',
    contraryParty: 'Supermercado TodoDia S/A',
    responsibleLawyerId: 'usr-2',
    responsibleLawyerName: 'Dra. Amanda Costa',
    distributionDate: '2026-09-15',
    value: 45000.00,
    status: 'Em andamento',
    priority: 'Alta',
    confidential: false,
    observations: 'Ação decorrente de acidente de consumo sofrido no estabelecimento da ré.',
    createdAt: '2026-09-15T11:00:00-03:00'
  },
  {
    id: 'prc-2',
    caseId: 'case-2',
    number: '5012345-88.2026.4.01.3400',
    clientId: 'cli-2', // FK: TechSolutions
    area: 'Direito Tributário',
    court: 'Tribunal Regional Federal da 1ª Região (TRF1)',
    office: '4ª Vara Federal Seccional DF',
    comarca: 'Brasília',
    instance: '1ª Instância',
    class: 'Mandado de Segurança',
    subject: 'Exclusão do ICMS da base de cálculo do PIS/COFINS',
    clientPolo: 'Ativo',
    contraryParty: 'União Federal - Fazenda Nacional',
    responsibleLawyerId: 'usr-1',
    responsibleLawyerName: 'Dr. Roberto Silveira',
    distributionDate: '2026-08-20',
    value: 380000.00,
    status: 'Aguardando decisão',
    priority: 'Urgente',
    confidential: false,
    observations: 'Discussão sobre tese jurídica sedimentada nos tribunais superiores. Aguardando liminar.',
    createdAt: '2026-08-20T15:00:00-03:00'
  },
  {
    id: 'prc-3',
    caseId: 'case-3',
    number: '1004567-12.2026.8.26.0100',
    clientId: 'cli-3', // FK: João da Silva
    area: 'Direito do Trabalho',
    court: 'Tribunal Regional do Trabalho da 2ª Região (TRT2)',
    office: '15ª Vara do Trabalho de São Paulo',
    comarca: 'São Paulo',
    instance: '1ª Instância',
    class: 'Reclamação Trabalhista',
    subject: 'Horas Extras e Adicional de Insalubridade',
    clientPolo: 'Ativo',
    contraryParty: 'Indústria Metalúrgica Força Forte',
    responsibleLawyerId: 'usr-1',
    responsibleLawyerName: 'Dr. Roberto Silveira',
    distributionDate: '2026-09-12',
    value: 75000.00,
    status: 'Aguardando providência',
    priority: 'Média',
    confidential: false,
    observations: 'Audiência una agendada. Testemunhas já arroladas e notificadas.',
    createdAt: '2026-09-12T10:00:00-03:00'
  },
  {
    id: 'prc-4',
    caseId: 'case-2', // Segundo processo vinculado ao mesmo case-2
    number: '5098765-43.2026.4.01.3400',
    clientId: 'cli-2', // TechSolutions
    area: 'Direito Tributário',
    court: 'Tribunal Regional Federal da 1ª Região (TRF1)',
    office: '7ª Vara Federal Seccional DF',
    comarca: 'Brasília',
    instance: '1ª Instância',
    class: 'Ação Anulatória de Débito Fiscal',
    subject: 'Anulação de Auto de Infração Fiscal - Retenções Previdenciárias',
    clientPolo: 'Ativo',
    contraryParty: 'União Federal - Fazenda Nacional',
    responsibleLawyerId: 'usr-1',
    responsibleLawyerName: 'Dr. Roberto Silveira',
    distributionDate: '2026-09-01',
    value: 145000.00,
    status: 'Em andamento',
    priority: 'Alta',
    confidential: false,
    observations: 'Ação anulatória conexa para suspensão da exigibilidade de certidão da dívida ativa.',
    createdAt: '2026-09-01T14:00:00-03:00'
  }
];

export const INITIAL_MOVEMENTS: ProcessMovement[] = [
  {
    id: 'mov-1',
    processId: 'prc-1', // FK: Processo Maria Oliveira
    date: '2026-09-15',
    title: 'Petição protocolada',
    description: 'Protocolizada a petição inicial de ingresso com pedido de indenização e anexadas as provas documentais.',
    type: 'Petição',
    registeredByUserId: 'usr-2',
    registeredByName: 'Dra. Amanda Costa',
    visibleToClient: true,
    source: 'manual',
    observations: 'Documentos periciais devidamente assinados pelo assistente técnico.',
    createdAt: '2026-09-15T11:30:00-03:00'
  },
  {
    id: 'mov-2',
    processId: 'prc-1',
    date: '2026-09-22',
    title: 'Intimação recebida',
    description: 'O réu Supermercado TodoDia S/A foi devidamente citado e intimado para apresentar contestação.',
    type: 'Intimação',
    registeredByUserId: 'usr-3',
    registeredByName: 'Lucas Pinheiro',
    visibleToClient: true,
    source: 'manual',
    observations: 'AR de citação juntado na folha 42.',
    createdAt: '2026-09-22T14:15:00-03:00'
  },
  {
    id: 'mov-3',
    processId: 'prc-1',
    date: '2026-10-02',
    title: 'Observação interna',
    description: 'Análise confidencial de estratégia probatória e prazo para réplica à contestação.',
    type: 'Prazo',
    registeredByUserId: 'usr-2',
    registeredByName: 'Dra. Amanda Costa',
    visibleToClient: false,
    source: 'manual',
    observations: 'Contestação alega ausência de nexo causal. Estratégia interna estrita da equipe.',
    createdAt: '2026-10-02T09:00:00-03:00'
  },
  {
    id: 'mov-4',
    processId: 'prc-2',
    date: '2026-08-22',
    title: 'Petição inicial e pedido de liminar',
    description: 'Ação distribuída e conclusa para o Juiz Federal para análise da tutela de urgência.',
    type: 'Petição',
    registeredByUserId: 'usr-1',
    registeredByName: 'Dr. Roberto Silveira',
    visibleToClient: true,
    source: 'manual',
    createdAt: '2026-08-22T15:30:00-03:00'
  },
  {
    id: 'mov-5',
    processId: 'prc-2',
    date: '2026-09-10',
    title: 'Despacho interno estratégico',
    description: 'Análise interna de estratégia jurídica quanto à liminar tributária.',
    type: 'Movimentação',
    registeredByUserId: 'usr-1',
    registeredByName: 'Dr. Roberto Silveira',
    visibleToClient: false, // NOTA PRIVADA
    source: 'manual',
    observations: 'Nota técnica para o cliente sobre possíveis recursos caso a liminar seja indeferida.',
    createdAt: '2026-09-10T16:00:00-03:00'
  },
  {
    id: 'mov-6',
    processId: 'prc-4',
    date: '2026-09-02',
    title: 'Distribuição e citação da Fazenda Nacional',
    description: 'Processo distribuído por dependência e expedido mandado de citação da ré.',
    type: 'Citação',
    registeredByUserId: 'usr-1',
    registeredByName: 'Dr. Roberto Silveira',
    visibleToClient: true,
    source: 'manual',
    createdAt: '2026-09-02T10:00:00-03:00'
  }
];

export const INITIAL_PORTAL_LINKS: ClientPortalLink[] = [
  {
    id: 'lnk-1',
    processId: 'prc-1',
    clientId: 'cli-1',
    token: '',
    isActive: false,
    createdAt: '2026-09-15T11:35:00-03:00',
    expiresAt: '2026-12-31T23:59:59-03:00',
    accessCount: 0
  },
  {
    id: 'lnk-2',
    processId: 'prc-2',
    clientId: 'cli-2',
    token: '',
    isActive: false,
    createdAt: '2026-08-20T16:00:00-03:00',
    expiresAt: '2026-12-31T23:59:59-03:00',
    accessCount: 0
  }
];

export const INITIAL_TASKS: Task[] = [
  {
    id: 'tsk-1',
    caseId: 'case-1',
    title: 'Elaborar Réplica à Contestação',
    description: 'Analisar argumentos defensivos e peticionar réplica combatendo teses de ilegitimidade.',
    processId: 'prc-1', // FK: Maria de Souza
    clientId: 'cli-1',
    responsibleId: 'usr-2', // Dra. Amanda Costa
    responsibleName: 'Dra. Amanda Costa',
    priority: 'Alta',
    dueDate: '2026-10-15',
    dueTime: '18:00',
    status: 'Em andamento',
    category: 'Petição',
    createdAt: '2026-10-02T10:00:00-03:00'
  },
  {
    id: 'tsk-2',
    caseId: 'case-2',
    title: 'Separar guia de custas processuais',
    description: 'Emitir e repassar a guia de custas do TRF1 para o departamento financeiro.',
    processId: 'prc-2', // FK: TechSolutions
    clientId: 'cli-2',
    responsibleId: 'usr-3', // Lucas Pinheiro
    responsibleName: 'Lucas Pinheiro',
    priority: 'Média',
    dueDate: '2026-10-05', // Atrasada em relação a hoje (07/10/2026)
    dueTime: '12:00',
    status: 'A fazer',
    category: 'Custas',
    createdAt: '2026-10-01T09:30:00-03:00'
  },
  {
    id: 'tsk-3',
    caseId: 'case-3',
    title: 'Entrevista prévia com testemunhas',
    description: 'Reunir com as testemunhas arroladas para alinhar fatos antes da audiência.',
    processId: 'prc-3',
    clientId: 'cli-3',
    responsibleId: 'usr-1',
    responsibleName: 'Dr. Roberto Silveira',
    priority: 'Urgente',
    dueDate: '2026-10-19',
    dueTime: '14:00',
    status: 'A fazer',
    category: 'Reunião',
    createdAt: '2026-09-25T11:00:00-03:00'
  },
  {
    id: 'tsk-4',
    caseId: 'case-1',
    title: 'Digitalizar Documentos Iniciais',
    description: 'Digitalização completa do contrato e procuração assinado pela cliente Maria de Souza.',
    processId: 'prc-1',
    clientId: 'cli-1',
    responsibleId: 'usr-4', // Beatriz Souza (Estagiário)
    responsibleName: 'Beatriz Souza',
    priority: 'Baixa',
    dueDate: '2026-09-16',
    status: 'Concluída',
    category: 'Administrativo',
    createdAt: '2026-09-15T09:00:00-03:00',
    completedAt: '2026-09-16T17:00:00-03:00'
  },
  {
    id: 'tsk-5',
    caseId: 'case-4', // Tarefa vinculada estritamente ao case-4 (consultoria imobiliária)
    title: 'Solicitar Certidão de Ônus Reais no 1º Ofício de Imóveis',
    description: 'Protocolar pedido de certidão vintenária atualizada do imóvel objeto da negociação.',
    clientId: 'cli-1',
    responsibleId: 'usr-3', // Lucas Pinheiro
    responsibleName: 'Lucas Pinheiro',
    priority: 'Alta',
    dueDate: '2026-10-12',
    dueTime: '16:00',
    status: 'A fazer',
    category: 'Diligência',
    createdAt: '2026-10-02T10:00:00-03:00'
  }
];

export const INITIAL_EVENTS: CalendarEvent[] = [
  {
    id: 'evt-1',
    caseId: 'case-3',
    title: 'Audiência Una - Reclamação Trabalhista',
    type: 'audiência',
    date: '2026-10-20',
    time: '13:30',
    duration: 120,
    location: '15ª Vara do Trabalho - Av. Rio Branco, 285',
    description: 'Audiência de instrução e julgamento do cliente João da Silva.',
    processId: 'prc-3',
    clientId: 'cli-3',
    responsibleId: 'usr-1',
    responsibleName: 'Dr. Roberto Silveira',
    createdAt: '2026-09-20T10:00:00-03:00'
  },
  {
    id: 'evt-2',
    caseId: 'case-2',
    title: 'Reunião de Alinhamento de Honorários',
    type: 'reunião',
    date: '2026-10-07', // Hoje
    time: '15:00',
    duration: 60,
    location: 'Sala de Reuniões LexFlow (Presencial)',
    description: 'Apresentação de proposta comercial para novos processos tributários.',
    clientId: 'cli-2',
    responsibleId: 'usr-1',
    responsibleName: 'Dr. Roberto Silveira',
    createdAt: '2026-10-01T15:00:00-03:00'
  },
  {
    id: 'evt-3',
    caseId: 'case-1',
    title: 'Prazo Limite: Réplica na Ação de Maria',
    type: 'prazo',
    date: '2026-10-17',
    time: '23:59',
    duration: 0,
    description: 'Último dia para protocolo da impugnação à contestação.',
    processId: 'prc-1',
    clientId: 'cli-1',
    responsibleId: 'usr-2',
    responsibleName: 'Dra. Amanda Costa',
    createdAt: '2026-10-02T10:15:00-03:00'
  },
  {
    id: 'evt-4',
    caseId: 'case-4', // Evento exclusivo do case-4
    title: 'Reunião de Devolutiva de Due Diligence Imobiliária',
    type: 'reunião',
    date: '2026-10-16',
    time: '10:00',
    duration: 60,
    location: 'Sala de Reuniões LexFlow (Presencial)',
    description: 'Apresentação do parecer técnico dos riscos da compra do imóvel à cliente Maria de Souza.',
    clientId: 'cli-1',
    responsibleId: 'usr-2',
    responsibleName: 'Dra. Amanda Costa',
    createdAt: '2026-10-02T11:00:00-03:00'
  }
];

export const INITIAL_TRANSACTIONS: FinancialTransaction[] = [
  {
    id: 'trn-1',
    caseId: 'case-1',
    type: 'receita',
    description: 'Honorários Iniciais - Ação Maria Oliveira',
    clientId: 'cli-1',
    processId: 'prc-1',
    category: 'Honorários Sucumbenciais/Contratuais',
    value: 3500.00,
    dueDate: '2026-09-20',
    paymentDate: '2026-09-18',
    status: 'Pago',
    paymentMethod: 'PIX',
    registeredByUserId: 'usr-2',
    createdAt: '2026-09-15T11:00:00-03:00'
  },
  {
    id: 'trn-2',
    caseId: 'case-2',
    type: 'receita',
    description: 'Mensalidade Assessoria Jurídica',
    clientId: 'cli-2',
    category: 'Retentor Mensal (Assessoria)',
    value: 8500.00,
    dueDate: '2026-10-10',
    status: 'Pendente',
    registeredByUserId: 'usr-1',
    createdAt: '2026-10-01T08:00:00-03:00'
  },
  {
    id: 'trn-3',
    caseId: 'case-2',
    type: 'receita',
    description: 'Honorários de Êxito - Processo Tributário',
    clientId: 'cli-2',
    processId: 'prc-2',
    category: 'Honorários de Êxito',
    value: 12500.00,
    dueDate: '2026-10-05',
    status: 'Vencido',
    registeredByUserId: 'usr-1',
    createdAt: '2026-09-05T10:00:00-03:00'
  },
  {
    id: 'trn-6',
    caseId: 'case-4', // Lançamento exclusivo do case-4
    type: 'receita',
    description: 'Honorários de Consultoria Extrajudicial - Due Diligence Imobiliária',
    clientId: 'cli-1',
    category: 'Honorários de Consultoria',
    value: 4200.00,
    dueDate: '2026-10-15',
    status: 'Pendente',
    registeredByUserId: 'usr-2',
    createdAt: '2026-10-02T11:30:00-03:00'
  },
  {
    id: 'trn-4',
    type: 'despesa',
    description: 'Licença de Software de Assinaturas Digitais',
    category: 'Software / Tecnologia',
    value: 290.00,
    dueDate: '2026-10-05',
    paymentDate: '2026-10-05',
    status: 'Pago',
    registeredByUserId: 'usr-1',
    createdAt: '2026-10-05T09:00:00-03:00'
  },
  {
    id: 'trn-5',
    type: 'despesa',
    description: 'Aluguel do Escritório e Condomínio',
    category: 'Aluguel / Infraestrutura',
    value: 2500.00,
    dueDate: '2026-10-10',
    status: 'Pendente',
    supplier: 'Administradora Predial BH',
    registeredByUserId: 'usr-1',
    createdAt: '2026-10-01T09:00:00-03:00'
  }
];

export const INITIAL_NOTIFICATIONS: Notification[] = [
  {
    id: 'not-1',
    title: 'Tarefa atrasada: Separar guia',
    description: 'A tarefa do cliente TechSolutions Ltda venceu em 06/10/2026.',
    type: 'tarefa',
    date: '2026-10-06T12:00:00-03:00',
    read: false
  },
  {
    id: 'not-2',
    title: 'Reunião marcada para hoje',
    description: 'Reunião de Alinhamento de Honorários com TechSolutions hoje às 15:00.',
    type: 'audiência',
    date: '2026-10-07T08:00:00-03:00',
    read: false
  }
];

export const INITIAL_AUDIT_LOGS: AuditLog[] = [
  {
    id: 'log-1',
    userId: 'usr-1',
    userName: 'Dr. Roberto Silveira',
    userRole: 'Administrador',
    action: 'Criação de Cliente',
    entity: 'Cliente',
    entityId: 'cli-1',
    details: 'Cadastrou a cliente Pessoa Física Maria Oliveira.',
    timestamp: '2026-09-01T10:00:00-03:00'
  },
  {
    id: 'log-2',
    userId: 'usr-2',
    userName: 'Dra. Amanda Costa',
    userRole: 'Advogado',
    action: 'Criação de Processo',
    entity: 'Processo',
    entityId: 'prc-1',
    details: 'Vinculou o processo nº 0001234-56.2026.8.08.0001 à cliente Maria Oliveira.',
    timestamp: '2026-09-15T11:00:00-03:00'
  },
  {
    id: 'log-3',
    userId: 'usr-2',
    userName: 'Dra. Amanda Costa',
    userRole: 'Advogado',
    action: 'Geração de Link do Cliente',
    entity: 'PortalToken',
    entityId: 'lnk-1',
    details: 'Gerou o link exclusivo do portal para Maria Oliveira acompanhar seu processo.',
    timestamp: '2026-09-15T11:35:00-03:00'
  },
  {
    id: 'log-4',
    userId: 'usr-3',
    userName: 'Lucas Pinheiro',
    userRole: 'Assistente',
    action: 'Inclusão de Andamento',
    entity: 'Andamento',
    entityId: 'mov-2',
    details: 'Registrou o andamento "Intimação recebida" para o processo 0001234-56.2026.8.08.0001.',
    timestamp: '2026-09-22T14:15:00-03:00'
  }
];

import { persistenceManager, IPersistenceAdapter, LocalStorageAdapter } from './persistence';
import { isDemoEnvironment } from './appEnv';

export { persistenceManager };
export type { IPersistenceAdapter };

// Instância dedicada exclusivamente ao armazenamento local (browser localStorage),
// utilizada para caches/configurações estritamente locais (ex: credenciais locais mascaradas,
// preferências de interface) sem acionar o FirestoreAdapter.
const localOnlyAdapter = new LocalStorageAdapter();

export function getLocalOnlyEntity<T>(key: string, defaultValue: T): T {
  return localOnlyAdapter.get<T>(key, defaultValue);
}

export function setLocalOnlyEntity<T>(key: string, value: T): void {
  localOnlyAdapter.set<T>(key, value);
}

// Helper functions de persistência delegadas à camada de abstração (PersistenceManager)
// Preserva 100% da compatibilidade de assinaturas com App.tsx e demais serviços.
export function getStoredEntity<T>(key: string, defaultValue: T): T {
  return persistenceManager.getEntity<T>(key, defaultValue);
}

export function setStoredEntity<T>(key: string, value: T): void {
  persistenceManager.setEntity<T>(key, value);
}

/**
 * Dados fictícios de demonstração só valem em ambiente demo (VITE_APP_ENV="demo").
 * Em produção (ou ambiente desconhecido) o estado inicial é vazio, para que nenhum
 * registro simulado seja confundido com dado real do escritório.
 */
export function demoOnly<T>(demoValue: T[]): T[] {
  return isDemoEnvironment() ? demoValue : [];
}
