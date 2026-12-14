// Bloco de identificação do contexto do Assistente (TaxonomiaContexto), montado do perfil publicado pela API
// (/api/v1/especies/{id}). O mesmo código serve ao navegador (página única e perfil) e ao servidor (fatos.ts).
// Nada é completado: "NA" da referência e campos vazios viram null ("não informado").
import type { RankClassificacao, TaxonomiaContexto } from "./tipos.ts";

export const RANKS: [RankClassificacao, string][] = [
  ["reino", "Reino"],
  ["filo", "Filo"],
  ["classe", "Classe"],
  ["ordem", "Ordem"],
  ["familia", "Família"],
  ["genero", "Gênero"],
];

// Valor taxonômico informado pela referência; "NA" (como a referência marca o campo sem valor) e vazio viram null.
export const valorTaxonomico = (v: string | null | undefined) => (v && v.trim() && v.trim().toUpperCase() !== "NA" ? v.trim() : null);

type PerfilMinimo = {
  classificacao: Partial<Record<string, string | null>>;
  // Classificação vigente (migração 20261207120000): quando existe, vale ela (CTFB por correspondência exata).
  classificacao_vigente?: { classificacao: Partial<Record<string, string | null>>; autoria: string | null } | null;
  nomes_cientificos: { nome: string; autoria?: string | null; status: string }[];
  nomes_populares: { nome: string; idioma: string | null; regiao_do_nome: string | null; natureza: string; proveniencia?: { fonte?: string; metodo_associacao?: string } }[];
  perfil: { formas_de_vida: string[]; habitats: string[]; vegetacao: string[] } | null;
};

export function taxonomiaDoPerfil(e: PerfilMinimo): TaxonomiaContexto {
  const aceito = e.nomes_cientificos.find((n) => n.status === "aceito");
  const vigente = e.classificacao_vigente ?? null;
  return {
    classificacao: Object.fromEntries(RANKS.map(([r]) => [r, valorTaxonomico((vigente?.classificacao ?? e.classificacao)[r])])) as Record<RankClassificacao, string | null>,
    autoria: aceito?.autoria ?? vigente?.autoria ?? null,
    sinonimos: e.nomes_cientificos.filter((n) => n.status === "sinonimo").map((n) => n.nome),
    nomesPopulares: e.nomes_populares.map((n) => ({
      nome: n.nome,
      idioma: n.idioma,
      regiao: n.regiao_do_nome,
      fonte: n.proveniencia?.fonte ?? "fonte não informada",
      associacao: n.proveniencia?.metodo_associacao ?? "não informada",
      natureza: n.natureza,
    })),
    perfil: e.perfil && e.perfil.formas_de_vida.length + e.perfil.habitats.length + e.perfil.vegetacao.length > 0 ? e.perfil : null,
  };
}

// Nome legível das fontes de nomes populares (código da fonte na API); fonte não listada aparece pelo código.
export const NOME_FONTE: Record<string, string> = {
  "flora-funga-brasil": "Flora e Funga do Brasil",
  ctfb: "Catálogo Taxonômico da Fauna do Brasil (JBRJ)",
  "gbif-taxonomia": "classificação do GBIF (provisória)",
};
export const nomeDaFonte = (codigo: string) => NOME_FONTE[codigo] ?? codigo;
// Registro do táxon na própria referência, só quando o endereço sai do identificador de forma documentada:
// - Flora e Funga do Brasil: a coluna `references` do taxon.txt traz exatamente este endereço (com "FB" + taxonID) para
//   todos os 166.251 táxons do arquivo v393.433 (conferido em 07/12/2026);
// - GBIF (referência provisória da fauna): o identificador é o speciesKey do GBIF Backbone, cuja página é /species/{key}.
// Outras referências (o CTFB não traz coluna de endereço): nenhum. É uma fonte externa para o visitante consultar; o
// Bem-te-vi não lê nem reproduz o conteúdo dessas páginas.
export type RegistroDoTaxon = { titulo: string; url: string };
export function registroDoTaxon(codigoReferencia: string | null | undefined, taxonId: string | null | undefined): RegistroDoTaxon | null {
  if (!taxonId || !/^\d{1,12}$/.test(taxonId)) return null;
  if (codigoReferencia === "flora-funga-brasil") {
    return { titulo: `Ficha do táxon na Flora e Funga do Brasil (FB${taxonId})`, url: `http://reflora.jbrj.gov.br/reflora/listaBrasil/FichaPublicaTaxonUC/FichaPublicaTaxonUC.do?id=FB${taxonId}` };
  }
  if (codigoReferencia === "gbif-taxonomia") return { titulo: `Página da espécie no GBIF (${taxonId})`, url: `https://www.gbif.org/species/${taxonId}` };
  return null;
}

// Associação por nome científico (migração 18): dado derivado, dito ao visitante.
export const ASSOCIACAO_POR_NOME = "binomio_identico_aceito_unico";
export const TEXTO_ASSOCIACAO_POR_NOME =
  "Associação derivada: o nome científico desta espécie é idêntico ao de um único táxon aceito do catálogo (gênero e epíteto; a autoria não é comparada porque a classificação usada para a fauna não a traz). Os nomes aparecem como recebidos da fonte.";
