// O que o Bem-te-vi sabe, e não sabe, sobre conservação de espécies. Usado pela situação de conservação (conservacao.ts)
// e pelo provedor por regras do Assistente Bem-te-vi (regras.ts).
//
// Situação conferida em 01/12/2026 (Fase 16):
// - GLOBAL: categoria da Lista Vermelha da IUCN que o GBIF atribui a cada registro de ocorrência (checklist "The IUCN Red
//   List of Threatened Species" no GBIF, DOI 10.15468/0qnb58, CC BY 4.0, versão 2026-1 na consulta). Publicada por
//   espécie na view publico.avaliacao_iucn, só com registros de conjuntos aprovados. O registro não traz ano nem
//   identificador da avaliação.
// - NACIONAL: Listas Nacionais Oficiais de Espécies Ameaçadas de 2026 (MMA; Portarias 1.667, 1.704, 1.783 e 1.696 de
//   2026), view publico.avaliacao_nacional. As listas só incluem espécies ameaçadas (e EW): não constar não é avaliação.
// - ESTADUAL: nenhuma lista oficial de espécies ameaçadas de Mato Grosso foi localizada (SEMA-MT, IOMAT, ALMT,
//   CONSEMA, literatura; pesquisa de 01/12/2026). A Portaria SEMA nº 1.347/2025 é lista de exóticas invasoras.
// - AMEAÇAS: nenhuma fonte integrada. SALVE (ICMBio) e CNCFlora não têm API nem termos de reutilização publicados (os
//   sites gov.br estão sob CC BY-ND 3.0); os termos da IUCN vedam redistribuir dados de ameaças sem autorização escrita.
// Quando uma dessas situações mudar, estes textos precisam mudar junto.

export const CONSERVACAO = {
  verificadoEm: "01/12/2026",
  global: {
    fonte: "Lista Vermelha da IUCN (avaliação global), categoria atribuída pelo GBIF aos registros de ocorrência",
    versao: "checklist da IUCN no GBIF, versão 2026-1 na consulta de 01/12/2026 (o registro não informa a versão usada)",
    semCategoria: "Nenhum registro publicado do GBIF traz categoria da Lista Vermelha da IUCN para esta espécie.",
    naoPublicada:
      "A categoria global da Lista Vermelha da IUCN não é publicada pelo Bem-te-vi enquanto a autorização de redistribuição dos dados da IUCN não for confirmada. Isso não indica risco baixo nem ausência de avaliação.",
    sensivelSemCategoriaPublica:
      "Mesmo assim, ela é protegida como sensível: a proteção usa todos os registros carregados, inclusive de conjuntos de dados ainda não publicados, e ao menos um deles informa categoria CR, EN ou VU.",
    divergente:
      "Os registros publicados trazem categorias diferentes. Isso acontece quando o GBIF pareia registros da mesma espécie a nomes diferentes (por exemplo, um sinônimo ou uma subespécie sem avaliação própria). O Bem-te-vi mostra todas e não escolhe uma.",
  },
  nacional: {
    fonte: "Listas Nacionais Oficiais de Espécies Ameaçadas de Extinção (Ministério do Meio Ambiente e Mudança do Clima)",
    naoConsta:
      "A espécie não consta nas Listas Nacionais Oficiais de Espécies Ameaçadas vigentes (Portarias do MMA de 2026), procurada pelo nome aceito, pelos sinônimos e pelos táxons infraespecíficos da referência. As listas oficiais só incluem espécies ameaçadas: não constar não é uma avaliação de risco baixo.",
    naoCarregada:
      "As Listas Nacionais Oficiais de Espécies Ameaçadas (MMA, 2026) não estão carregadas nesta base, então não é possível dizer se a espécie consta nelas.",
    limiteAssociacao: "A correspondência com a lista é feita pelo nome científico exato; uma diferença de nomenclatura pode impedir a associação.",
  },
  estadual: "Nenhuma lista oficial de espécies ameaçadas de Mato Grosso foi localizada (SEMA-MT, Diário Oficial do Estado e Assembleia Legislativa).",
  ameacas:
    "Nenhuma fonte que descreva ameaças por espécie (como perda de hábitat, caça, comércio ou mudanças no uso do solo) está integrada ao Bem-te-vi. As fichas de avaliação nacionais (SALVE, do ICMBio, e CNCFlora, do JBRJ) e a API da IUCN não têm termos que permitam reutilizar esses dados aqui. Para não apresentar informação sem fonte, o Assistente não lista ameaças.",
} as const;

// Nome em português de cada categoria. É o nome mostrado pelo Bem-te-vi, no lugar do nome gravado no banco: a função
// função de nomes do banco (migração 20261201140000) ainda diz "Menos Preocupante" para LC, e corrigi-la
// exige uma migração nova (pendente; ver docs/operacao/ASSISTENTE.md).
export const NOME_CATEGORIA: Record<string, string> = {
  EX: "Extinta",
  EW: "Extinta na Natureza",
  RE: "Regionalmente Extinta",
  "CR (PE)": "Criticamente em Perigo (Possivelmente Extinta)",
  CR: "Criticamente em Perigo",
  EN: "Em Perigo",
  VU: "Vulnerável",
  NT: "Quase Ameaçada",
  LC: "Pouco Preocupante",
  DD: "Dados Insuficientes",
  NE: "Não Avaliada",
};
export const nomeDaCategoria = (codigo: string, nomeGravado: string | null = null) => NOME_CATEGORIA[codigo.trim().toUpperCase()] ?? nomeGravado;

// Significado de cada categoria (Categorias e Critérios da Lista Vermelha da IUCN; CR (PE) conforme o dicionário do MMA).
// NE e DD não são avaliações de risco baixo: NE não foi avaliada, e DD foi avaliada sem dados suficientes para classificar.
export const SIGNIFICADO_CATEGORIA: Record<string, string> = {
  EX: "não há dúvida razoável de que o último indivíduo morreu",
  EW: "só sobrevive em cultivo, em cativeiro ou em populações fora da distribuição original",
  RE: "extinta na região avaliada, embora exista em outros lugares",
  "CR (PE)": "criticamente em perigo e possivelmente já extinta, sem confirmação",
  CR: "risco extremamente alto de extinção na natureza",
  EN: "risco muito alto de extinção na natureza",
  VU: "risco alto de extinção na natureza",
  NT: "não se qualifica como ameaçada agora, mas está perto disso",
  LC: "avaliada e não se qualifica como ameaçada nem como quase ameaçada",
  DD: "foi avaliada, mas não há informação suficiente para classificar o risco; não significa ausência de ameaça nem risco baixo, e a espécie pode estar ameaçada",
  NE: "ainda não foi avaliada pelos critérios da IUCN; não significa risco baixo nem ausência de ameaça",
};
export const CATEGORIAS_AMEACADAS = new Set(["CR", "CR (PE)", "EN", "VU"]);
// Categorias que não dizem nada sobre o nível de risco: nunca tratadas como "não ameaçada".
export const CATEGORIAS_SEM_CONCLUSAO = new Set(["NE", "DD"]);
// Aviso para as categorias NE e DD presentes (só as presentes, para não citar categoria que a espécie não tem).
export function avisoSemConclusao(codigos: string[]): string | null {
  const presentes = [...new Set(codigos)].filter((c) => CATEGORIAS_SEM_CONCLUSAO.has(c)).sort().reverse();
  if (!presentes.length) return null;
  return `${presentes.map((c) => `${c} (${NOME_CATEGORIA[c]})`).join(" e ")} não ${presentes.length > 1 ? "indicam" : "indica"} risco baixo nem ausência de ameaça.`;
}
