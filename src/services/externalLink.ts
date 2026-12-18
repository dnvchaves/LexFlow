/**
 * Link externo de consulta processual (informado manualmente pelo advogado).
 *
 * O LexFlow NÃO consulta tribunais nem busca andamentos automaticamente: o campo só guarda o endereço
 * da página de consulta para abrir com um clique. Aceita apenas http(s) para impedir esquemas perigosos.
 */
const MAX_LENGTH = 500;

export type ExternalLinkResult =
  | { ok: true; value: string | undefined }
  | { ok: false; error: string };

export function normalizeExternalUrl(input: string | undefined | null): ExternalLinkResult {
  const raw = (input ?? '').trim();
  if (!raw) return { ok: true, value: undefined };
  if (raw.length > MAX_LENGTH) {
    return { ok: false, error: 'O link de consulta processual é muito longo (máximo de 500 caracteres).' };
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: 'Link de consulta processual inválido. Cole o endereço completo, começando com https://.' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, error: 'O link de consulta processual deve começar com http:// ou https://.' };
  }
  return { ok: true, value: url.toString() };
}
