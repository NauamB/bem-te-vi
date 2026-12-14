// Situação de conservação de uma espécie em três níveis (global, nacional, Mato Grosso), montada só com os dados
// publicados (bloco `conservacao` do perfil na API) e com o registro das fontes carregadas (fontes-de-conservacao.ts).
// Usada pelo painel de conservação do perfil e pelo Assistente. Categoria, fonte e data só aparecem quando documentadas.
import { avisoSemConclusao, CONSERVACAO, nomeDaCategoria, SIGNIFICADO_CATEGORIA } from "./fontes-de-conservacao.ts";
import type { AvaliacaoConservacao, ConservacaoPublicada } from "./tipos.ts";

const numero = new Intl.NumberFormat("pt-BR");
const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
// Nome pela tabela do Bem-te-vi (NOME_CATEGORIA); o nome gravado no banco só vale para código desconhecido.
const nomeCategoria = (c: { categoria: string; categoria_nome: string | null }) => {
  const nome = nomeDaCategoria(c.categoria, c.categoria_nome);
  return `${c.categoria}${nome ? ` — ${nome}` : ""}`;
};
// Frase sobre ameaça depois do significado. NE e DD não permitem dizer que a espécie não está ameaçada.
const fraseAmeaca = (c: { categoria: string; ameacada: boolean }) =>
  c.ameacada ? " É uma categoria de ameaça (CR, EN ou VU)."
  : c.categoria === "DD" ? " DD não indica ausência de ameaça: faltam dados para dizer se a espécie está ou não ameaçada."
  : c.categoria === "NE" ? " Sem avaliação, não é possível dizer se a espécie está ou não ameaçada."
  : " Não é uma categoria de ameaça.";
const METODO: Record<string, string> = {
  nome_exato_aceito: "pelo nome aceito",
  nome_exato_sinonimo: "por um sinônimo registrado na referência",
  nome_exato_infraespecifico: "por um táxon infraespecífico (a avaliação é desse táxon, não da espécie inteira)",
};

// sensivel: a espécie é sensível POR CAUSA da avaliação global (registros com CR, EN ou VU). Desde a regra de
// divulgação v1 (Etapa 2.2), uma espécie também é sensível pela lista nacional; nesse caso o texto global não pode
// dizer que algum registro informa categoria de ameaça. Use sensivelPelaGlobal() para calcular.
export function situacaoConservacao(sensivel: boolean, c: ConservacaoPublicada): AvaliacaoConservacao[] {
  return [global(sensivel, c), nacional(c), estadual()];
}

// Sensibilidade atribuída à avaliação global: com o motivo da proteção (API com a migração 19), só quando há escopo
// global; sem ele (API anterior), a marca da espécie, como antes.
export const sensivelPelaGlobal = (sensivel: boolean, protecao?: { escopo: string }[] | null) => (protecao ? protecao.some((p) => p.escopo === "global") : sensivel);

function global(sensivel: boolean, c: ConservacaoPublicada): AvaliacaoConservacao {
  const base = { nivel: "Global" as const, fonte: CONSERVACAO.global.fonte, versao: CONSERVACAO.global.versao, data: null, ato: null };
  // Fonte não publicada (PUBLICAR_CATEGORIA_IUCN desligado): não é o mesmo que "nenhum registro traz categoria".
  if (!c.fontes_carregadas.global) {
    return { ...base, situacao: "fonte_nao_carregada", resumo: "Não publicada", categorias: [], fonte: null, versao: null, texto: CONSERVACAO.global.naoPublicada };
  }
  if (!c.global.length) {
    return {
      ...base,
      situacao: "sem_categoria_publicada",
      resumo: "Sem categoria nos registros publicados",
      categorias: [],
      fonte: null,
      versao: null,
      texto: `${CONSERVACAO.global.semCategoria}${sensivel ? ` ${CONSERVACAO.global.sensivelSemCategoriaPublica}` : ""}`,
    };
  }
  const categorias = c.global.map((g) => ({ codigo: g.categoria, nome: nomeDaCategoria(g.categoria, g.categoria_nome), detalhe: `${numero.format(g.registros)} ${g.registros === 1 ? "registro" : "registros"}` }));
  if (c.global.length > 1) {
    const aviso = avisoSemConclusao(c.global.map((g) => g.categoria));
    return {
      ...base,
      situacao: "divergente",
      resumo: `Divergente: ${c.global.map((g) => `${g.categoria} (${numero.format(g.registros)})`).join(", ")}`,
      categorias,
      texto: `${CONSERVACAO.global.divergente} ${c.global.map((g) => `${nomeCategoria(g)}: ${numero.format(g.registros)} ${g.registros === 1 ? "registro" : "registros"}`).join("; ")}.${aviso ? ` ${aviso}` : ""}`,
    };
  }
  const [g] = c.global;
  return {
    ...base,
    situacao: g.categoria === "NE" ? "nao_avaliada" : g.categoria === "DD" ? "dados_insuficientes" : "categoria_documentada",
    resumo: nomeCategoria(g),
    categorias,
    texto: `Na Lista Vermelha da IUCN (avaliação global), a categoria informada pelo GBIF ${g.registros === 1 ? "no único registro publicado" : `nos ${numero.format(g.registros)} registros publicados`} é ${nomeCategoria(g)}: ${SIGNIFICADO_CATEGORIA[g.categoria] ?? "significado não registrado"}.${fraseAmeaca(g)} O ano da avaliação não é informado pelo registro.${sensivel && !g.ameacada ? ` ${CONSERVACAO.global.sensivelSemCategoriaPublica}` : ""}`,
  };
}

function nacional(c: ConservacaoPublicada): AvaliacaoConservacao {
  if (!c.nacional.length) {
    return {
      nivel: "Nacional",
      situacao: c.fontes_carregadas.nacional ? "nao_consta" : "fonte_nao_carregada",
      resumo: c.fontes_carregadas.nacional ? "Não consta nas listas nacionais de 2026" : "Lista nacional não carregada",
      categorias: [],
      fonte: c.fontes_carregadas.nacional ? CONSERVACAO.nacional.fonte : null,
      versao: null,
      data: null,
      ato: null,
      texto: c.fontes_carregadas.nacional ? CONSERVACAO.nacional.naoConsta : CONSERVACAO.nacional.naoCarregada,
    };
  }
  const n = c.nacional[0];
  // Avaliação só de subespécie ou variedade (decisão de 07/12/2026): a categoria é do táxon infraespecífico; a espécie
  // inteira não é apresentada como ameaçada, e a restrição da localização dela é preventiva (regra de divulgação v1).
  const soInfra = c.nacional.every((x) => x.metodo_associacao === "nome_exato_infraespecifico");
  return {
    nivel: "Nacional",
    situacao: "categoria_documentada",
    resumo: soInfra
      ? `A espécie não é avaliada; ${c.nacional.map((x) => `${x.taxon_avaliado}: ${nomeCategoria(x)}`).join("; ")} (táxon infraespecífico)`
      : [...new Set(c.nacional.filter((x) => x.metodo_associacao !== "nome_exato_infraespecifico").map(nomeCategoria))].join("; "),
    categorias: c.nacional.map((x) => ({ codigo: x.categoria, nome: nomeDaCategoria(x.categoria, x.categoria_nome), detalhe: x.taxon_avaliado })),
    fonte: CONSERVACAO.nacional.fonte,
    versao: n.versao_fonte,
    data: n.ato_publicado_em,
    ato: n.ato_normativo,
    texto: c.nacional
      .map(
        (x) =>
          `Na lista nacional oficial, ${x.taxon_avaliado} está na categoria ${nomeCategoria(x)}: ${SIGNIFICADO_CATEGORIA[x.categoria] ?? "significado não registrado"}. Fonte: ${x.ato_normativo}, publicada no Diário Oficial da União em ${dataBr(x.ato_publicado_em)}. Associação ${METODO[x.metodo_associacao] ?? x.metodo_associacao}.${x.nova_inclusao ? ` ${x.metodo_associacao === "nome_exato_infraespecifico" ? "O táxon" : "A espécie"} não constava na lista anterior (Portaria MMA nº 148/2022).` : ""}`,
      )
      .join(" ") +
      (soInfra
        ? " A espécie inteira não é avaliada na lista nacional e não é apresentada como ameaçada. Por precaução, a localização dos registros dela é mostrada só por município (regra de divulgação v1)."
        : ""),
  };
}

function estadual(): AvaliacaoConservacao {
  return { nivel: "Mato Grosso", situacao: "fonte_nao_carregada", resumo: "Sem lista estadual oficial localizada", categorias: [], fonte: null, versao: null, data: null, ato: null, texto: CONSERVACAO.estadual };
}
