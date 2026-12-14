// Normalização de texto para busca: minúsculas, sem acentos, espaços simples. A mesma função é usada na
// carga (chaves gravadas no banco) e na consulta do site, para que "Jatobá", "JATOBA" e "jatoba" coincidam.
export function normalizarBusca(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// Chave do índice de busca (Fase 12.1.2): normalizarBusca e, além disso, hífens de qualquer tipo, sublinhado,
// barra e ponto viram espaço, para que "ipê-roxo", "ipe roxo" e "Ipê_Roxo" coincidam. Equivale à função SQL
// protegido.chave_busca (migração 20261130120000), aplicada sobre o nome_busca gravado na carga.
export function chaveBusca(texto) {
  return normalizarBusca(texto)
    .replace(/[\s‐-―−_/.-]+/g, " ")
    .trim();
}
