import { CourtOption, CourtBranch, CourtCode } from '../types';

/**
 * CATÁLOGO NACIONAL DE TRIBUNAIS (LEXFLOW)
 *
 * Referência organizada por Ramo da Justiça, usada para sugerir o tribunal a partir
 * do número CNJ e oferecer o link do portal oficial. O acompanhamento dos andamentos
 * é 100% manual: não há consulta automática a nenhum tribunal.
 */
export const NATIONAL_COURTS: CourtOption[] = [
  // ==========================================
  // 1. JUSTIÇA ESTADUAL (27 TRIBUNAIS)
  // ==========================================
  {
    code: 'TJES',
    name: 'Tribunal de Justiça do Estado do Espírito Santo',
    branch: 'estadual',
    state: 'ES',
    system: 'PJe 2.x',
    instance: '1ª e 2ª Instâncias',
    publicSearchUrl: 'https://pje.tjes.jus.br/pje/ConsultaPublica/listView.seam',
    isPriority: true,
    notes: 'Código CNJ: .8.08. Abrange comarcas de Vitória, Vila Velha, Serra, Cariacica, Cachoeiro de Itapemirim, Linhares, Colatina, etc.'
  },
  {
    code: 'TJMG',
    name: 'Tribunal de Justiça de Minas Gerais',
    branch: 'estadual',
    state: 'MG',
    system: 'PJe 2.x',
    instance: '1ª Instância',
    publicSearchUrl: 'https://pje.tjmg.jus.br/pje/ConsultaPublica/listView.seam'
  },
  {
    code: 'TJRJ',
    name: 'Tribunal de Justiça do Rio de Janeiro',
    branch: 'estadual',
    state: 'RJ',
    system: 'PJe 2.x',
    instance: '1ª Instância',
    publicSearchUrl: 'https://tjrj.pje.jus.br/1g/ConsultaPublica/listView.seam'
  },
  {
    code: 'TJSP',
    name: 'Tribunal de Justiça de São Paulo',
    branch: 'estadual',
    state: 'SP',
    system: 'e-SAJ',
    instance: '1ª e 2ª Instâncias',
    publicSearchUrl: 'https://esaj.tjsp.jus.br/cpopg/open.do'
  },
  {
    code: 'TJDFT',
    name: 'Tribunal de Justiça do DF e Territórios',
    branch: 'estadual',
    state: 'DF',
    system: 'PJe 2.x',
    instance: '1ª Instância',
  },
  {
    code: 'TJBA',
    name: 'Tribunal de Justiça da Bahia',
    branch: 'estadual',
    state: 'BA',
    system: 'PJe 2.x',
    instance: '1ª Instância',
  },
  {
    code: 'TJPE',
    name: 'Tribunal de Justiça de Pernambuco',
    branch: 'estadual',
    state: 'PE',
    system: 'PJe 2.x',
    instance: '1ª Instância',
  },
  {
    code: 'TJRS',
    name: 'Tribunal de Justiça do Rio Grande do Sul',
    branch: 'estadual',
    state: 'RS',
    system: 'Eproc',
    instance: '1ª Instância',
  },
  {
    code: 'TJPR',
    name: 'Tribunal de Justiça do Paraná',
    branch: 'estadual',
    state: 'PR',
    system: 'Projudi',
    instance: '1ª Instância',
  },
  {
    code: 'TJSC',
    name: 'Tribunal de Justiça de Santa Catarina',
    branch: 'estadual',
    state: 'SC',
    system: 'Eproc',
    instance: '1ª Instância',
  },
  {
    code: 'TJGO',
    name: 'Tribunal de Justiça de Goiás',
    branch: 'estadual',
    state: 'GO',
    system: 'Projudi',
    instance: '1ª Instância',
  },
  {
    code: 'TJCE',
    name: 'Tribunal de Justiça do Ceará',
    branch: 'estadual',
    state: 'CE',
    system: 'PJe 2.x',
    instance: '1ª Instância',
  },
  {
    code: 'TJAC',
    name: 'Tribunal de Justiça do Acre',
    branch: 'estadual',
    state: 'AC',
    system: 'e-SAJ',
    instance: '1ª Instância',
  },
  {
    code: 'TJAL',
    name: 'Tribunal de Justiça de Alagoas',
    branch: 'estadual',
    state: 'AL',
    system: 'e-SAJ',
    instance: '1ª Instância',
  },
  {
    code: 'TJAM',
    name: 'Tribunal de Justiça do Amazonas',
    branch: 'estadual',
    state: 'AM',
    system: 'Projudi',
    instance: '1ª Instância',
  },
  {
    code: 'TJAP',
    name: 'Tribunal de Justiça do Amapá',
    branch: 'estadual',
    state: 'AP',
    system: 'Tucujuris',
    instance: '1ª Instância',
  },
  {
    code: 'TJMA',
    name: 'Tribunal de Justiça do Maranhão',
    branch: 'estadual',
    state: 'MA',
    system: 'PJe 2.x',
    instance: '1ª Instância',
  },
  {
    code: 'TJMS',
    name: 'Tribunal de Justiça de Mato Grosso do Sul',
    branch: 'estadual',
    state: 'MS',
    system: 'e-SAJ',
    instance: '1ª Instância',
  },
  {
    code: 'TJMT',
    name: 'Tribunal de Justiça de Mato Grosso',
    branch: 'estadual',
    state: 'MT',
    system: 'PJe 2.x',
    instance: '1ª Instância',
  },
  {
    code: 'TJPA',
    name: 'Tribunal de Justiça do Pará',
    branch: 'estadual',
    state: 'PA',
    system: 'PJe 2.x',
    instance: '1ª Instância',
  },
  {
    code: 'TJPB',
    name: 'Tribunal de Justiça da Paraíba',
    branch: 'estadual',
    state: 'PB',
    system: 'PJe 2.x',
    instance: '1ª Instância',
  },
  {
    code: 'TJPI',
    name: 'Tribunal de Justiça do Piauí',
    branch: 'estadual',
    state: 'PI',
    system: 'PJe 2.x',
    instance: '1ª Instância',
  },
  {
    code: 'TJRN',
    name: 'Tribunal de Justiça do Rio Grande do Norte',
    branch: 'estadual',
    state: 'RN',
    system: 'PJe 2.x',
    instance: '1ª Instância',
  },
  {
    code: 'TJRO',
    name: 'Tribunal de Justiça de Rondônia',
    branch: 'estadual',
    state: 'RO',
    system: 'PJe 2.x',
    instance: '1ª Instância',
  },
  {
    code: 'TJRR',
    name: 'Tribunal de Justiça de Roraima',
    branch: 'estadual',
    state: 'RR',
    system: 'Projudi',
    instance: '1ª Instância',
  },
  {
    code: 'TJSE',
    name: 'Tribunal de Justiça de Sergipe',
    branch: 'estadual',
    state: 'SE',
    system: 'Sistemas Próprios',
    instance: '1ª Instância',
  },
  {
    code: 'TJTO',
    name: 'Tribunal de Justiça do Tocantins',
    branch: 'estadual',
    state: 'TO',
    system: 'Eproc',
    instance: '1ª Instância',
  },

  // ==========================================
  // 2. JUSTIÇA FEDERAL (6 TRFs)
  // ==========================================
  {
    code: 'TRF2',
    name: 'TRF 2ª Região (Espírito Santo e Rio de Janeiro)',
    branch: 'federal',
    state: 'ES/RJ',
    system: 'Eproc',
    instance: '1ª e 2ª Instâncias',
    publicSearchUrl: 'https://eproc.trf2.jus.br',
    isPriority: true,
    notes: 'Justiça Federal competente para causas no Espírito Santo (.4.02.).'
  },
  {
    code: 'TRF6',
    name: 'TRF 6ª Região (Minas Gerais)',
    branch: 'federal',
    state: 'MG',
    system: 'PJe 2.x',
    instance: '1ª e 2ª Instâncias',
  },
  {
    code: 'TRF1',
    name: 'TRF 1ª Região (DF, GO, MT, BA, etc)',
    branch: 'federal',
    state: 'DF+',
    system: 'PJe 2.x',
    instance: '1ª e 2ª Instâncias',
  },
  {
    code: 'TRF3',
    name: 'TRF 3ª Região (SP, MS)',
    branch: 'federal',
    state: 'SP/MS',
    system: 'PJe 2.x',
    instance: '1ª e 2ª Instâncias',
  },
  {
    code: 'TRF4',
    name: 'TRF 4ª Região (RS, SC, PR)',
    branch: 'federal',
    state: 'Sul',
    system: 'Eproc',
    instance: '1ª e 2ª Instâncias',
  },
  {
    code: 'TRF5',
    name: 'TRF 5ª Região (PE, CE, PB, RN, AL, SE)',
    branch: 'federal',
    state: 'NE',
    system: 'PJe 2.x',
    instance: '1ª e 2ª Instâncias',
  },

  // ==========================================
  // 3. JUSTIÇA DO TRABALHO (TRTs e TST)
  // ==========================================
  {
    code: 'TRT17',
    name: 'TRT 17ª Região (Espírito Santo)',
    branch: 'trabalho',
    state: 'ES',
    system: 'PJe 2.x',
    instance: '1ª e 2ª Instâncias',
    publicSearchUrl: 'https://pje.trt17.jus.br/primeirograu/ConsultaPublica/listView.seam',
    isPriority: true,
    notes: 'Código CNJ: .5.17. Abrange Varas do Trabalho de Vitória, Vila Velha, Linhares, Colatina, etc.'
  },
  {
    code: 'TRT3',
    name: 'TRT 3ª Região (Minas Gerais)',
    branch: 'trabalho',
    state: 'MG',
    system: 'PJe 2.x',
    instance: '1ª e 2ª Instâncias',
  },
  {
    code: 'TRT2',
    name: 'TRT 2ª Região (São Paulo - Capital/Litoral)',
    branch: 'trabalho',
    state: 'SP',
    system: 'PJe 2.x',
    instance: '1ª e 2ª Instâncias',
  },
  {
    code: 'TRT1',
    name: 'TRT 1ª Região (Rio de Janeiro)',
    branch: 'trabalho',
    state: 'RJ',
    system: 'PJe 2.x',
    instance: '1ª e 2ª Instâncias',
  },
  {
    code: 'TRT4',
    name: 'TRT 4ª Região (Rio Grande do Sul)',
    branch: 'trabalho',
    state: 'RS',
    system: 'PJe 2.x',
    instance: '1ª Instância',
  },
  {
    code: 'TRT15',
    name: 'TRT 15ª Região (Campinas / SP Interior)',
    branch: 'trabalho',
    state: 'SP',
    system: 'PJe 2.x',
    instance: '1ª Instância',
  },
  {
    code: 'TST',
    name: 'Tribunal Superior do Trabalho',
    branch: 'trabalho',
    state: 'BR',
    system: 'PJe 2.x',
    instance: 'Tribunal Superior',
  },

  // ==========================================
  // 4. JUSTIÇA ELEITORAL (TSE e TREs)
  // ==========================================
  {
    code: 'TRE-ES',
    name: 'Tribunal Regional Eleitoral do Espírito Santo',
    branch: 'eleitoral',
    state: 'ES',
    system: 'PJe 2.x',
    instance: '1ª e 2ª Instâncias',
    notes: 'Código CNJ: .6.08.'
  },
  {
    code: 'TSE',
    name: 'Tribunal Superior Eleitoral',
    branch: 'eleitoral',
    state: 'BR',
    system: 'PJe 2.x',
    instance: 'Tribunal Superior',
  },
  {
    code: 'TRE-SP',
    name: 'Tribunal Regional Eleitoral de São Paulo',
    branch: 'eleitoral',
    state: 'SP',
    system: 'PJe 2.x',
    instance: '1ª Instância',
  },
  {
    code: 'TRE-MG',
    name: 'Tribunal Regional Eleitoral de Minas Gerais',
    branch: 'eleitoral',
    state: 'MG',
    system: 'PJe 2.x',
    instance: '1ª Instância',
  },
  {
    code: 'TRE-RJ',
    name: 'Tribunal Regional Eleitoral do Rio de Janeiro',
    branch: 'eleitoral',
    state: 'RJ',
    system: 'PJe 2.x',
    instance: '1ª Instância',
  },

  // ==========================================
  // 5. JUSTIÇA MILITAR
  // ==========================================
  {
    code: 'STM',
    name: 'Superior Tribunal Militar',
    branch: 'militar',
    state: 'BR',
    system: 'Eproc',
    instance: 'Tribunal Superior',
  },
  {
    code: 'TJME-SP',
    name: 'Tribunal de Justiça Militar do Estado de São Paulo',
    branch: 'militar',
    state: 'SP',
    system: 'e-SAJ',
    instance: '1ª e 2ª Instâncias',
  },
  {
    code: 'TJME-MG',
    name: 'Tribunal de Justiça Militar do Estado de Minas Gerais',
    branch: 'militar',
    state: 'MG',
    system: 'PJe 2.x',
    instance: '1ª e 2ª Instâncias',
  },
  {
    code: 'TJME-RS',
    name: 'Tribunal de Justiça Militar do Estado do Rio Grande do Sul',
    branch: 'militar',
    state: 'RS',
    system: 'Eproc',
    instance: '1ª e 2ª Instâncias',
  },

  // ==========================================
  // 6. TRIBUNAIS SUPERIORES E CONTROLE
  // ==========================================
  {
    code: 'STF',
    name: 'Supremo Tribunal Federal',
    branch: 'superior',
    state: 'BR',
    system: 'Sistemas Próprios',
    instance: 'Tribunal Superior',
    publicSearchUrl: 'https://portal.stf.jus.br/processos/'
  },
  {
    code: 'STJ',
    name: 'Superior Tribunal de Justiça',
    branch: 'superior',
    state: 'BR',
    system: 'PJe 2.x',
    instance: 'Tribunal Superior',
    publicSearchUrl: 'https://processo.stj.jus.br'
  },
  {
    code: 'CNJ',
    name: 'Conselho Nacional de Justiça (PDPJ-Br)',
    branch: 'superior',
    state: 'BR',
    system: 'PDPJ-Br',
    instance: 'Órgão de Controle',
    publicSearchUrl: 'https://pdpj.jus.br'
  }
];

// Funções de Acesso ao Cadastro Nacional
export function getAllCourts(): CourtOption[] {
  return NATIONAL_COURTS;
}

export function getCourtsByBranch(branch: CourtBranch): CourtOption[] {
  return NATIONAL_COURTS.filter(c => c.branch === branch);
}

export function getCourtByCode(code: string): CourtOption | undefined {
  return NATIONAL_COURTS.find(c => c.code === code);
}

export function getBranchLabel(branch: CourtBranch): string {
  switch (branch) {
    case 'estadual': return 'Justiça Estadual';
    case 'federal': return 'Justiça Federal (TRFs)';
    case 'trabalho': return 'Justiça do Trabalho (TRTs/TST)';
    case 'eleitoral': return 'Justiça Eleitoral (TREs/TSE)';
    case 'militar': return 'Justiça Militar (TJMs/STM)';
    case 'superior': return 'Tribunais Superiores e CNJ';
  }
}

/**
 * Validador e Identificador Automático de Tribunal por Número de Processo CNJ
 * Formato padrão: NNNNNNN-DD.AAAA.J.TR.OOOO
 * J = Ramo da Justiça
 * TR = Tribunal ou Região
 */
export function validateAndDetectCourtFromCnj(cnj: string): {
  valid: boolean;
  courtSuggested?: CourtCode;
  courtOption?: CourtOption;
  branch?: CourtBranch;
  formattedNumber?: string;
  error?: string;
} {
  const cleaned = cnj.trim();
  const cnjRegex = /^(\d{7})-(\d{2})\.(\d{4})\.(\d{1})\.(\d{2})\.(\d{4})$/;
  let match = cleaned.match(cnjRegex);

  let formattedNumber = cleaned;

  if (!match) {
    const onlyDigits = cleaned.replace(/\D/g, '');
    if (onlyDigits.length !== 20) {
      return {
        valid: false,
        error: 'O número do processo deve conter 20 dígitos no formato CNJ: 0000000-00.0000.0.00.0000'
      };
    }
    formattedNumber = `${onlyDigits.slice(0, 7)}-${onlyDigits.slice(7, 9)}.${onlyDigits.slice(9, 13)}.${onlyDigits.slice(13, 14)}.${onlyDigits.slice(14, 16)}.${onlyDigits.slice(16, 20)}`;
    match = formattedNumber.match(cnjRegex);
  }

  if (!match) {
    return { valid: false, error: 'Formato CNJ inválido.' };
  }

  const [, , , , ramo, tribunal] = match;
  let courtCode: CourtCode | undefined = undefined;
  let branch: CourtBranch | undefined = undefined;

  // 1. Justiça Estadual (Ramo 8)
  if (ramo === '8') {
    branch = 'estadual';
    if (tribunal === '08') courtCode = 'TJES'; // ESPÍRITO SANTO - PRIORITÁRIO!
    else if (tribunal === '13') courtCode = 'TJMG';
    else if (tribunal === '26') courtCode = 'TJSP';
    else if (tribunal === '19') courtCode = 'TJRJ';
    else if (tribunal === '21') courtCode = 'TJRS';
    else if (tribunal === '16') courtCode = 'TJPR';
    else if (tribunal === '05') courtCode = 'TJBA';
    else if (tribunal === '17') courtCode = 'TJPE';
    else if (tribunal === '07') courtCode = 'TJDFT';
    else if (tribunal === '09') courtCode = 'TJGO';
    else if (tribunal === '24') courtCode = 'TJSC';
    else if (tribunal === '06') courtCode = 'TJCE';
    else if (tribunal === '01') courtCode = 'TJAC';
    else if (tribunal === '02') courtCode = 'TJAL';
    else if (tribunal === '03') courtCode = 'TJAM';
    else if (tribunal === '04') courtCode = 'TJAP';
    else if (tribunal === '10') courtCode = 'TJMA';
    else if (tribunal === '12') courtCode = 'TJMS';
    else if (tribunal === '11') courtCode = 'TJMT';
    else if (tribunal === '14') courtCode = 'TJPA';
    else if (tribunal === '15') courtCode = 'TJPB';
    else if (tribunal === '18') courtCode = 'TJPI';
    else if (tribunal === '20') courtCode = 'TJRN';
    else if (tribunal === '22') courtCode = 'TJRO';
    else if (tribunal === '23') courtCode = 'TJRR';
    else if (tribunal === '25') courtCode = 'TJSE';
    else if (tribunal === '27') courtCode = 'TJTO';
  } 
  // 2. Justiça Federal (Ramo 4)
  else if (ramo === '4') {
    branch = 'federal';
    if (tribunal === '02') courtCode = 'TRF2'; // ATENDE O ESPÍRITO SANTO E RIO DE JANEIRO!
    else if (tribunal === '06') courtCode = 'TRF6';
    else if (tribunal === '01') courtCode = 'TRF1';
    else if (tribunal === '03') courtCode = 'TRF3';
    else if (tribunal === '04') courtCode = 'TRF4';
    else if (tribunal === '05') courtCode = 'TRF5';
  } 
  // 3. Justiça do Trabalho (Ramo 5)
  else if (ramo === '5') {
    branch = 'trabalho';
    if (tribunal === '17') courtCode = 'TRT17'; // TRABALHO DO ESPÍRITO SANTO!
    else if (tribunal === '03') courtCode = 'TRT3';
    else if (tribunal === '02') courtCode = 'TRT2';
    else if (tribunal === '01') courtCode = 'TRT1';
    else if (tribunal === '04') courtCode = 'TRT4';
    else if (tribunal === '15') courtCode = 'TRT15';
    else if (tribunal === '00') courtCode = 'TST';
  }
  // 4. Justiça Eleitoral (Ramo 6)
  else if (ramo === '6') {
    branch = 'eleitoral';
    if (tribunal === '08') courtCode = 'TRE-ES';
    else if (tribunal === '00') courtCode = 'TSE';
  }
  // 5. Justiça Militar (Ramo 7)
  else if (ramo === '7') {
    branch = 'militar';
    if (tribunal === '00') courtCode = 'STM';
    else if (tribunal === '26') courtCode = 'TJME-SP';
    else if (tribunal === '13') courtCode = 'TJME-MG';
  }
  // 6. Tribunais Superiores (Ramo 1 a 3)
  else if (ramo === '1') {
    branch = 'superior';
    courtCode = 'STF';
  } else if (ramo === '2') {
    branch = 'superior';
    courtCode = 'CNJ';
  } else if (ramo === '3') {
    branch = 'superior';
    courtCode = 'STJ';
  }

  const courtOption = courtCode ? getCourtByCode(courtCode) : undefined;

  return {
    valid: true,
    courtSuggested: courtCode,
    courtOption,
    branch,
    formattedNumber
  };
}
