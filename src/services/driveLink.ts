/**
 * Link simples do Google Drive (pasta do cliente ou do processo).
 *
 * O LexFlow NÃO armazena nem gerencia documentos: os arquivos ficam no Google Drive.
 * Este campo apenas guarda o endereço da pasta para abrir com um clique.
 */

const ALLOWED_HOSTS = new Set(['drive.google.com', 'docs.google.com']);
const MAX_LENGTH = 500;

export type DriveLinkResult =
  | { ok: true; value: string | undefined }
  | { ok: false; error: string };

/** Valida e normaliza o link informado. Campo vazio é válido (resulta em undefined). */
export function normalizeDriveUrl(input: string | undefined | null): DriveLinkResult {
  const raw = (input ?? '').trim();
  if (!raw) return { ok: true, value: undefined };

  if (raw.length > MAX_LENGTH) {
    return { ok: false, error: 'O link do Google Drive é muito longo (máximo de 500 caracteres).' };
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: 'Link do Google Drive inválido. Cole o endereço completo, começando com https://.' };
  }

  if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.hostname.toLowerCase())) {
    return { ok: false, error: 'Informe um link do Google Drive (drive.google.com ou docs.google.com) começando com https://.' };
  }

  return { ok: true, value: url.toString() };
}
