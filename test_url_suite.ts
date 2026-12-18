import { 
  buildDefaultWhatsAppMessage, 
  generateWhatsAppWebLink, 
  generateWhatsAppApiLink,
  generateWhatsAppLink,
  normalizeAndValidatePhone,
  sanitizeUnicodeMessage,
  removeEmojisFromMessage
} from './src/services/whatsappService';

function assert(condition: boolean, description: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${description}`);
    process.exit(1);
  } else {
    console.log(`✅ PASSED: ${description}`);
  }
}

async function runTestSuite() {
  console.log("=================================================");
  console.log("LEXFLOW - SUÍTE DE TESTES AUTOMATIZADOS WHATSAPP");
  console.log("=================================================\n");

  // TESTE 1: Emojis comuns requeridos (😊, 📌, ⚖️ e ✅) e acentuação (á, ã, ç, ê)
  console.log("--- 1. Teste de Emojis Comuns e Acentuação ---");
  const commonMessage = "Olá, João!\n\n⚖️ *Processo*: 0000000-00.2026.8.00.0000\n📌 *Tipo*: Petição\n✅ Andamento concluído com sucesso.\ná ã ç ê ó ú 😊";
  const urlWeb1 = generateWhatsAppWebLink("5531988887777", commonMessage);

  assert(urlWeb1.startsWith("https://web.whatsapp.com/send?phone=5531988887777&text="), "URL aponta diretamente para web.whatsapp.com");
  assert(!urlWeb1.includes("wa.me"), "URL não utiliza o domínio wa.me");
  
  const parsed1 = new URL(urlWeb1);
  const textParam1 = parsed1.searchParams.get("text");
  assert(textParam1 === commonMessage, "decodeURIComponent(text) recupera exatamente a mensagem original com emojis comuns e acentos");
  assert(textParam1?.includes("⚖️") === true, "Emoji de balança ⚖️ (com seletor FE0F) intacto");
  assert(textParam1?.includes("📌") === true, "Emoji de alfinete 📌 intacto");
  assert(textParam1?.includes("✅") === true, "Emoji de check ✅ intacto");
  assert(textParam1?.includes("😊") === true, "Emoji de sorriso 😊 intacto");
  assert(textParam1?.includes("á ã ç ê ó ú") === true, "Caracteres acentuados e cedilha intactos");

  // TESTE 2: Emojis compostos (ZWJ, seletores de apresentação e sequências)
  console.log("\n--- 2. Teste de Emojis Compostos e Múltiplos Pontos de Código ---");
  const compositeMessage = "Advogados: 👨‍⚖️ Dr. Roberto & 👩‍⚖️ Dra. Camila | Jurisdição: 🇧🇷 Brasil | ⚖️ Balança da Justiça";
  const urlWeb2 = generateWhatsAppWebLink("5531988887777", compositeMessage);
  const parsed2 = new URL(urlWeb2);
  const textParam2 = parsed2.searchParams.get("text");

  assert(textParam2 === compositeMessage, "Emojis compostos com ZWJ (👨‍⚖️, 👩‍⚖️) e bandeira (🇧🇷) recuperados sem alteração");
  assert(textParam2?.includes("👨‍⚖️") === true, "Juiz homem 👨‍⚖️ (U+1F468 + U+200D + U+2696 + U+FE0F) preservado");
  assert(textParam2?.includes("👩‍⚖️") === true, "Juíza mulher 👩‍⚖️ (U+1F469 + U+200D + U+2696 + U+FE0F) preservada");
  assert(textParam2?.includes("🇧🇷") === true, "Bandeira do Brasil 🇧🇷 (U+1F1E7 + U+1F1F7) preservada");

  // TESTE 3: Verificação de codificação única (sem codificação dupla ou substituições incorretas)
  console.log("\n--- 3. Verificação de Codificação Única (Anti-Double Encoding) ---");
  const rawParam = urlWeb2.split("&text=")[1];
  assert(!rawParam.includes("%25"), "Não há dupla codificação de porcentagem (%25)");
  assert(!rawParam.includes("%EF%BF%BD"), "A URL não contém o caractere de substituição %EF%BF%BD");
  assert(!rawParam.includes("\uFFFD"), "A URL não contém o caractere literal U+FFFD");
  assert(!textParam2?.includes("\uFFFD"), "O texto decodificado não contém o caractere U+FFFD");

  // TESTE 4: Mensagem padrão gerada pelo LexFlow
  console.log("\n--- 4. Teste do Modelo Oficial de Andamento do LexFlow ---");
  const defaultMsg = buildDefaultWhatsAppMessage({
    clientName: "Maria de Souza",
    caseTitle: "Indenização por Danos Morais - Supermercado TodoDia",
    caseCode: "CAS-2026-001",
    processNumber: "0000000-00.2026.8.00.0000",
    movementType: "Petição",
    movementDate: "2026-10-07",
    movementDescription: "Petição de Réplica à Contestação protocolizada no sistema do tribunal.",
    complementaryNote: "Audiência de instrução designada para breve. Enviaremos as instruções.",
    lawyerName: "Dr. Roberto Silveira",
    officeName: "LexFlow Advocacia",
    includeEmojis: true
  });

  assert(defaultMsg.includes("📁 *Caso*:"), "Contém cabeçalho de caso com emoji");
  assert(defaultMsg.includes("⚖️ *Processo*:"), "Contém cabeçalho de processo com emoji");
  assert(defaultMsg.includes("📌 *Tipo de Andamento*:"), "Contém tipo de andamento com emoji");
  assert(defaultMsg.includes("📅 *Data*:"), "Contém data com emoji");
  assert(defaultMsg.includes("📋 *Resumo da Atualização*:"), "Contém resumo com emoji");
  assert(defaultMsg.includes("💬 *Informação Adicional*:"), "Contém informação adicional com emoji");

  const defaultUrl = generateWhatsAppLink("5531988887777", defaultMsg);
  const defaultParsed = new URL(defaultUrl);
  assert(defaultParsed.searchParams.get("text") === defaultMsg, "Mensagem do modelo LexFlow é 100% idêntica quando decodificada pelo WhatsApp");

  // TESTE 5: Opção explícita de mensagem sem emojis (Requisito 9)
  console.log("\n--- 5. Teste da Opção Explícita de Mensagem Sem Emojis ---");
  const noEmojiMsg = removeEmojisFromMessage(defaultMsg);
  assert(!noEmojiMsg.includes("📁") && !noEmojiMsg.includes("⚖️") && !noEmojiMsg.includes("📌") && !noEmojiMsg.includes("📅") && !noEmojiMsg.includes("📋") && !noEmojiMsg.includes("💬"), "Todos os emojis foram removidos na versão formal");
  assert(noEmojiMsg.includes("Maria de Souza"), "Nome do cliente preservado");
  assert(noEmojiMsg.includes("Petição de Réplica à Contestação"), "Texto com acentos (Réplica, Contestação) preservado");
  assert(noEmojiMsg.includes("Audiência de instrução designada"), "Observação complementar preservada");

  // TESTE 6: Link para App / API Universal (generateWhatsAppApiLink)
  console.log("\n--- 6. Teste do Link Universal para App WhatsApp (api.whatsapp.com) ---");
  const appUrl = generateWhatsAppApiLink("5531988887777", defaultMsg);
  assert(appUrl.startsWith("https://api.whatsapp.com/send/?phone=5531988887777&text="), "Link do app usa api.whatsapp.com");
  const appParsed = new URL(appUrl);
  assert(appParsed.searchParams.get("text") === defaultMsg, "Link do app preserva o texto Unicode integralmente");

  // TESTE 7: Comparação com a falha original do wa.me via requisição HTTP real
  console.log("\n--- 7. Comparativo com o Redirecionamento HTTP do wa.me ---");
  try {
    const waMeTestUrl = `https://wa.me/5531988887777?text=${encodeURIComponent("⚖️ Teste")}`;
    const waMeRes = await fetch(waMeTestUrl, { redirect: "manual" });
    const location = waMeRes.headers.get("location");
    console.log("   -> wa.me redirect location:", location);
    if (location && location.includes("%EF%BF%BD")) {
      console.log("   -> CONFIRMADO: o serviço wa.me substitui emojis por %EF%BF%BD () no cabeçalho Location HTTP 302.");
      console.log("   -> A solução de link direto para web.whatsapp.com e api.whatsapp.com elimina completamente esse intermediário defeituoso!");
    }
  } catch (err) {
    console.log("   (Aviso: chamada de rede externa ao wa.me ignorada se sem conexão)");
  }

  console.log("\n=================================================");
  console.log("TODOS OS TESTES AUTOMATIZADOS FORAM APROVADOS! ✨");
  console.log("=================================================");
}

runTestSuite();
