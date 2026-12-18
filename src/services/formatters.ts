/** Formatadores de moeda e data usados na Pasta do Caso (funções puras). */

export const formatCurrency = (val: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);

/** AAAA-MM-DD (ou ISO completo) -> DD/MM/AAAA, sem converter fuso. "-" quando vazio. */
export const formatDate = (isoString?: string): string => {
  if (!isoString) return '-';
  try {
    const parts = isoString.split('T')[0].split('-');
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return isoString;
  } catch {
    return isoString;
  }
};

/** Timestamp completo -> DD/MM/AAAA HH:MM. "-" quando vazio; devolve o texto original se inválido. */
export const formatDateTime = (isoString?: string): string => {
  if (!isoString) return '-';
  try {
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return isoString;
    return date.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return isoString;
  }
};
