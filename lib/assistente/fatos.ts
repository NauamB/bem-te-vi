// Fatos numerados sobre uma espécie, montados no SERVIDOR a partir dos dados publicados (perfil da API e contagens por
// município). São a única base que um provedor generativo pode usar: cada trecho de resposta cita os ids dos fatos, e as
// referências mostradas ao visitante vêm daqui (título, endereço e licença da fonte), nunca do texto do modelo.
import { sensivelPelaGlobal, situacaoConservacao } from "./conservacao.ts";
import { registroDoTaxon, taxonomiaDoPerfil } from "./taxonomia.ts";
import { CONSERVACAO, NOME_CATEGORIA, SIGNIFICADO_CATEGORIA } from "./fontes-de-conservacao.ts";
import type { ConservacaoPublicada, ContextoEspecie, NivelAvaliacao } from "./tipos.ts";

// natureza: "dado de terceiros" (vem de uma fonte externa, com licença) ou "texto do Bem-te-vi" (explicação, regra ou
// limite escrito pelo projeto). licenca: identificador SPDX da fonte, ou null quando não registrada.
export type FonteDoFato = { titulo: string; url: string | null; licenca: string | null; natureza: "dado de terceiros" | "texto do Bem-te-vi" };
export type Fato = { id: string; tema: string; nivel?: NivelAvaliacao; texto: string; fonte: FonteDoFato };

// Licenças cujos dados podem ser enviados a um provedor externo (modelo de linguagem). CC BY-NC fica de fora: no nível
// gratuito do Gemini o Google usa o conteúdo para melhorar produtos (uso comercial de terceiro). Só entra com
// autorização registrada (ASSISTENTE_CC_BY_NC_NO_MODELO=sim; ver docs/operacao/ASSISTENTE.md). Licença ausente ou
// não registrada nunca é enviada.
export const LICENCAS_PARA_O_MODELO = ["CC0-1.0", "CC-BY-4.0"] as const;
export const LICENCA_NC = "CC-BY-NC-4.0";
// Os termos de uso das fontes começam pelo identificador da licença (ex.: "CC-BY-4.0. eml.xml do pacote: …").
export const licencaDosTermos = (termos: string | null) => termos?.match(/^(CC0-1\.0|CC-BY-4\.0|CC-BY-NC-4\.0)\b/)?.[1] ?? null;

// Perfil como devolvido por perfilEspecie (lib/modulos/taxonomia/especie.ts), só com os campos usados aqui.
export type PerfilParaFatos = {
  especie: {
    id: number;
    nome: string;
    taxon_id?: string | null;
    grupo: string;
    classificacao: Record<string, string | null>;
    sensivel: boolean;
    ocorrencias_publicas: number;
    municipios_com_registro: number;
    nomes_cientificos: { nome: string; autoria?: string | null; status: string }[];
    nomes_populares: { nome: string; natureza: string; nome_recebido: string; idioma: string | null; regiao_do_nome: string | null; proveniencia: { licenca: string | null; fonte?: string; metodo_associacao?: string } }[];
    distribuicao: { dominios: string[] }[];
    perfil: { formas_de_vida: string[]; habitats: string[]; vegetacao: string[] } | null;
    conservacao?: ConservacaoPublicada;
    classificacao_vigente?: { nome: string; autoria: string | null; classificacao: Record<string, string | null>; referencia: string; referencia_nome: string; referencia_versao: string | null; provisoria: boolean; familia_na_referencia_anterior: string | null } | null;
    distribuicao_declarada?: { uf: string; fonte: string; fonte_nome: string; versao_fonte: string | null; licenca: string | null }[];
    protecao?: { escopo: "global" | "nacional"; categoria_nacional: string | null; ato_normativo: string | null; data_ato: string | null }[];
  };
  referencia: { codigo?: string; nome: string | null; versao: string | null; url: string | null; termos_de_uso: string | null; doi: string | null };
};
export type MunicipioParaFatos = { nome: string | null; registros: number; registros_so_por_municipio: number };
// Contagens por município já filtradas pelas licenças autorizadas (servico.ts), para o fato de registros.
export type RegistrosAutorizados = { municipios: MunicipioParaFatos[]; semMunicipio: number };
export type OpcoesFatos = { incluirIucn?: boolean; licencas?: readonly string[]; registros?: RegistrosAutorizados };

const numero = new Intl.NumberFormat("pt-BR");
const URL_MMA = "https://dados.mma.gov.br/pt_BR/dataset/especies-ameacadas";
const URL_IUCN_GBIF = "https://doi.org/10.15468/0qnb58";
const URL_CATEGORIAS = "https://www.iucnredlist.org/resources/categories-and-criteria";
const URL_FONTES = "/api/v1/fontes";
const CONSERVACAO_VAZIA: ConservacaoPublicada = { fontes_carregadas: { global: false, nacional: false, estadual: false, ameacas: false }, global: [], nacional: [] };

export const TEXTO_IUCN_RESERVADO =
  "A categoria global da Lista Vermelha da IUCN aparece na tabela de conservação do perfil, mas não é enviada a este modelo de linguagem enquanto a licença de redistribuição dos dados da IUCN obtidos via GBIF não for resolvida. Para a avaliação global, consulte a tabela do perfil.";
export const TEXTO_REGISTROS_RETIDOS =
  "As contagens de registros de ocorrência estão no perfil da espécie, mas não são enviadas a este modelo de linguagem porque a licença de cada registro não foi conferida para este envio.";

export function contextoDoPerfil(p: PerfilParaFatos, municipios: MunicipioParaFatos[] | null): ContextoEspecie {
  return {
    nome: p.especie.nome,
    grupo: p.especie.grupo,
    sensivel: p.especie.sensivel,
    ocorrencias: p.especie.ocorrencias_publicas,
    municipios: p.especie.municipios_com_registro,
    porMunicipio: municipios,
    dominios: [...new Set(p.especie.distribuicao.flatMap((d) => d.dominios))],
    referencia: { nome: p.referencia.nome, versao: p.referencia.versao, termos: p.referencia.termos_de_uso, registro: registroDoTaxon(p.referencia.codigo, p.especie.taxon_id) },
    conservacao: p.especie.conservacao ?? CONSERVACAO_VAZIA,
    taxonomia: taxonomiaDoPerfil(p.especie),
    ...(p.especie.classificacao_vigente !== undefined
      ? {
          vigente: p.especie.classificacao_vigente && {
            referencia: p.especie.classificacao_vigente.referencia, referenciaNome: p.especie.classificacao_vigente.referencia_nome,
            versao: p.especie.classificacao_vigente.referencia_versao, provisoria: p.especie.classificacao_vigente.provisoria,
            familiaAnterior: p.especie.classificacao_vigente.familia_na_referencia_anterior,
          },
        }
      : {}),
    ...(p.especie.distribuicao_declarada ? { declarada: agruparDeclarada(p.especie.distribuicao_declarada) } : {}),
    ...(p.especie.protecao ? { protecao: p.especie.protecao.map((x) => ({ escopo: x.escopo, categoria: x.escopo === "nacional" ? x.categoria_nacional : null, ato: x.ato_normativo, data: x.data_ato })) } : {}),
  };
}

// Distribuição declarada agrupada por fonte e versão (UFs da mesma declaração juntas).
function agruparDeclarada(lista: NonNullable<PerfilParaFatos["especie"]["distribuicao_declarada"]>) {
  const grupos = new Map<string, { ufs: string[]; fonte: string; versao: string | null; licenca: string | null }>();
  for (const d of lista) {
    const k = `${d.fonte_nome}|${d.versao_fonte ?? ""}`;
    if (!grupos.has(k)) grupos.set(k, { ufs: [], fonte: d.fonte_nome, versao: d.versao_fonte, licenca: d.licenca });
    grupos.get(k)!.ufs.push(d.uf);
  }
  return [...grupos.values()];
}

const bemtevi = (titulo: string, url: string | null = null): FonteDoFato => ({ titulo, url, licenca: null, natureza: "texto do Bem-te-vi" });
// Dado que existe no perfil mas não vai ao modelo. A fonte e a licença continuam no fato (atribuição preservada).
const retido = (fonte: FonteDoFato, oQue: string) =>
  `${oQue} está no perfil da espécie, mas não é enviado a este modelo de linguagem: ${
    fonte.licenca
      ? `a licença ${fonte.licenca} da fonte (${fonte.titulo}) não está autorizada para envio a um provedor externo`
      : `os termos de uso da fonte (${fonte.titulo}) não estão registrados no Bem-te-vi`
  }.`;

// Barreira de licença (falha fechada):
// - dados de terceiros só entram quando a licença da fonte está em `licencas` (padrão: CC0 e CC BY); senão o fato diz
//   que o dado existe no perfil mas não vai ao modelo;
// - registros de ocorrência só entram pelas contagens de `registros`, já filtradas por licença no banco (servico.ts);
//   sem elas, nenhuma contagem é enviada;
// - incluirIucn: a categoria global só entra quando autorizado (ASSISTENTE_IUCN_NO_MODELO).
export function montarFatos(p: PerfilParaFatos, municipios: MunicipioParaFatos[] | null, { incluirIucn = false, licencas = LICENCAS_PARA_O_MODELO, registros }: OpcoesFatos = {}): Fato[] {
  const e = p.especie;
  const ctx = contextoDoPerfil(p, municipios);
  const autorizada = (licenca: string | null) => licenca !== null && licencas.includes(licenca);
  const licencaRef = licencaDosTermos(p.referencia.termos_de_uso);
  const refAutorizada = autorizada(licencaRef);
  const ref: FonteDoFato = {
    titulo: `${p.referencia.nome ?? "Referência taxonômica"}${p.referencia.versao ? `, versão ${p.referencia.versao}` : ""}`,
    url: p.referencia.url ?? (p.referencia.doi ? `https://doi.org/${p.referencia.doi}` : null),
    licenca: licencaRef,
    natureza: "dado de terceiros",
  };
  const licencasRegistros = licencas.filter((l) => l === "CC0-1.0" || l === "CC-BY-4.0" || l === LICENCA_NC);
  const fonteRegistros: FonteDoFato = {
    titulo: "Registros de ocorrência do GBIF publicados no Bem-te-vi (conjuntos aprovados)",
    url: URL_FONTES,
    licenca: registros ? licencasRegistros.join(", ") || null : null,
    natureza: "dado de terceiros",
  };
  const [global, nacional, estadual] = situacaoConservacao(sensivelPelaGlobal(e.sensivel, e.protecao), ctx.conservacao);
  // "NA" é como a referência marca o campo sem valor: vira "não informado", sem inventar um táxon.
  const classificacao = Object.entries(e.classificacao).map(([k, v]) => `${k}: ${!v ? "não informado" : v.trim().toUpperCase() === "NA" ? "não informado (NA na referência)" : v}`).join("; ");
  const sinonimos = e.nomes_cientificos.filter((n) => n.status === "sinonimo").map((n) => n.nome);
  const nomesAutorizados = e.nomes_populares.filter((n) => autorizada(n.proveniencia?.licenca ?? null));
  const nomesRetidos = e.nomes_populares.length - nomesAutorizados.length;
  const populares = nomesAutorizados.slice(0, 30).map((n) => `${n.nome}${n.natureza === "tratado" ? ` (nome tratado; recebido da fonte como "${n.nome_recebido}")` : ""}${n.regiao_do_nome ? ` [${n.regiao_do_nome}]` : ""}`);

  const textoRegistros = (): string => {
    if (!registros) return TEXTO_REGISTROS_RETIDOS;
    const total = registros.municipios.reduce((s, m) => s + m.registros, 0) + registros.semMunicipio;
    const n = registros.municipios.length;
    const lista = [...registros.municipios].sort((a, b) => b.registros - a.registros).slice(0, 25).map((m) => `${m.nome ?? "município sem nome"}: ${numero.format(m.registros)}`).join("; ");
    const soMunicipio = registros.municipios.reduce((s, m) => s + m.registros_so_por_municipio, 0);
    const escopo = `Contagem só com registros de conjuntos de dados sob ${licencasRegistros.join(" ou ")}; registros sob outras licenças (como CC BY-NC) não são enviados a este modelo e podem aparecer no perfil.`;
    return total
      ? `Há ${numero.format(total)} ${total === 1 ? "registro público" : "registros públicos"} de ocorrência desta espécie${n ? ` em ${numero.format(n)} ${n === 1 ? "município" : "municípios"}` : ""} de Mato Grosso.${lista ? ` Registros por município: ${lista}.` : ""}${soMunicipio ? ` ${numero.format(soMunicipio)} registros aparecem só pelo município.` : ""} Número de registros reflete coleta e observação publicadas, não o tamanho da população. ${escopo}`
      : `Não há registro público desta espécie que possa ser enviado a este modelo. Ausência de registro não significa ausência da espécie no estado. ${escopo}`;
  };

  const fatos: Omit<Fato, "id">[] = [
    {
      tema: "identificação",
      texto: refAutorizada
        ? `Nome científico aceito: ${e.nome}. Grupo: ${e.grupo}. Classificação: ${classificacao}.${sinonimos.length ? ` Sinônimos na referência: ${sinonimos.slice(0, 15).join(", ")}${sinonimos.length > 15 ? ` e mais ${sinonimos.length - 15}` : ""}.` : " Nenhum sinônimo na referência."}`
        : `Nome científico aceito: ${e.nome}. Grupo: ${e.grupo}. ${retido(ref, "A classificação, com os sinônimos da referência taxonômica,")}`,
      fonte: ref,
    },
    {
      tema: "nomes populares",
      texto: populares.length
        ? `Nomes populares na referência: ${populares.join("; ")}${nomesAutorizados.length > 30 ? `; e mais ${nomesAutorizados.length - 30}` : ""}.${nomesRetidos ? ` Outros ${nomesRetidos} nomes, de fontes sem licença autorizada para envio, estão só no perfil.` : ""}`
        : nomesRetidos
          ? "Os nomes populares estão no perfil da espécie, mas não são enviados a este modelo de linguagem: a licença das suas fontes não está autorizada para envio a um provedor externo."
          : "A referência taxonômica não traz nomes populares para esta espécie.",
      fonte: { ...ref, licenca: [...new Set(e.nomes_populares.map((n) => n.proveniencia?.licenca).filter(Boolean))].join(", ") || ref.licenca },
    },
    {
      tema: "características e hábitat",
      texto: !refAutorizada
        ? retido(ref, "O que a referência taxonômica informa sobre formas de vida, hábitats e vegetação")
        : e.perfil
          ? `Formas de vida: ${e.perfil.formas_de_vida.join(", ") || "não informadas"}. Hábitats: ${e.perfil.habitats.join(", ") || "não informados"}. Vegetação: ${e.perfil.vegetacao.join(", ") || "não informada"}.`
          : "A referência taxonômica não traz formas de vida, hábitats nem vegetação para esta espécie.",
      fonte: ref,
    },
    {
      tema: "domínios fitogeográficos declarados",
      texto: !refAutorizada
        ? retido(ref, "O que a referência taxonômica declara sobre domínios fitogeográficos")
        : ctx.dominios.length
          ? `A referência declara a espécie nos domínios fitogeográficos: ${ctx.dominios.join(", ")}. É a distribuição declarada para o Brasil, não uma contagem de registros em Mato Grosso.`
          : "A referência não declara domínios fitogeográficos para esta espécie.",
      fonte: ref,
    },
    { tema: "registros em Mato Grosso", nivel: "Mato Grosso", texto: textoRegistros(), fonte: fonteRegistros },
    {
      tema: "proteção da localização",
      texto: e.sensivel
        ? "A espécie está marcada como sensível no Bem-te-vi: todos os registros aparecem só pelo município, sem célula, sem data exata e sem link para o registro de origem."
        : "A espécie não está marcada como sensível: os registros aparecem em células de 0,1° (cerca de 11 km) e no município; coordenadas exatas nunca são publicadas.",
      fonte: bemtevi("Bem-te-vi — regra de proteção da localização"),
    },
    incluirIucn
      ? { tema: "avaliação global (IUCN)", nivel: "Global", texto: global.texto, fonte: { titulo: CONSERVACAO.global.fonte, url: URL_IUCN_GBIF, licenca: "CC-BY-4.0", natureza: "dado de terceiros" } }
      : { tema: "avaliação global (IUCN)", nivel: "Global", texto: TEXTO_IUCN_RESERVADO, fonte: bemtevi("Bem-te-vi — situação das fontes de conservação") },
    { tema: "avaliação nacional", nivel: "Nacional", texto: nacional.texto, fonte: { titulo: CONSERVACAO.nacional.fonte, url: URL_MMA, licenca: "CC-BY-4.0", natureza: "dado de terceiros" } },
    { tema: "avaliação estadual", nivel: "Mato Grosso", texto: estadual.texto, fonte: bemtevi("Bem-te-vi — situação das fontes de conservação") },
    { tema: "ameaças", texto: CONSERVACAO.ameacas, fonte: bemtevi("Bem-te-vi — situação das fontes de conservação") },
    {
      tema: "significado das categorias",
      texto: `Categorias de risco de extinção: ${Object.entries(SIGNIFICADO_CATEGORIA).map(([c, s]) => `${c} (${NOME_CATEGORIA[c]}) = ${s}`).join("; ")}. Só CR, EN e VU (e CR (PE) nas listas brasileiras) são categorias de ameaça; ter uma categoria não significa estar ameaçada. NE e DD nunca indicam risco baixo nem ausência de ameaça.`,
      fonte: bemtevi("Categorias e Critérios da Lista Vermelha da IUCN (resumo do Bem-te-vi)", URL_CATEGORIAS),
    },
    {
      tema: "limites",
      texto: "Avaliações global, nacional e estadual são independentes e podem discordar; nenhuma indica, sozinha, o risco em Mato Grosso. Ausência de informação não significa risco baixo. Registros de ocorrência não medem abundância.",
      fonte: bemtevi("Bem-te-vi — limitações dos dados"),
    },
    // F13 e F14 (Etapa 3): no fim, para não renumerar os anteriores.
    ...(ctx.declarada
      ? [
          ctx.declarada.length
            ? ctx.declarada.every((d) => autorizada(d.licenca))
              ? {
                  tema: "distribuição declarada pelo catálogo",
                  texto: `${ctx.declarada.map((d) => `O ${d.fonte}${d.versao ? ` (${d.versao})` : ""} declara a espécie em ${d.ufs.join(", ")}`).join(". ")}. É declaração do catálogo, não registro de ocorrência: não entra nas contagens nem no mapa.`,
                  fonte: { titulo: `${ctx.declarada[0].fonte}${ctx.declarada[0].versao ? `, ${ctx.declarada[0].versao}` : ""}`, url: null, licenca: ctx.declarada[0].licenca, natureza: "dado de terceiros" as const },
                }
              : { tema: "distribuição declarada pelo catálogo", texto: retido({ titulo: ctx.declarada[0].fonte, url: null, licenca: ctx.declarada[0].licenca, natureza: "dado de terceiros" as const }, "A distribuição declarada pelo catálogo"), fonte: bemtevi("Bem-te-vi — barreira de licença") }
            : { tema: "distribuição declarada pelo catálogo", texto: "Nenhuma distribuição em Mato Grosso declarada pelo catálogo carregado para esta espécie. Isso não indica ausência.", fonte: bemtevi("Bem-te-vi — situação das fontes") },
        ]
      : []),
    ...(ctx.vigente
      ? [
          {
            tema: "situação da classificação",
            texto: ctx.vigente.provisoria
              ? "A classificação é PROVISÓRIA: a atribuída pelo GBIF às ocorrências (GBIF Backbone Taxonomy), sem autoria, porque a espécie não tem correspondência exata no Catálogo Taxonômico da Fauna do Brasil."
              : `A classificação mostrada é a do ${ctx.vigente.referenciaNome}${ctx.vigente.versao ? ` (${ctx.vigente.versao})` : ""}.${ctx.vigente.familiaAnterior ? ` A classificação anterior (GBIF) indicava a família ${ctx.vigente.familiaAnterior}.` : ""}`,
            fonte: bemtevi("Bem-te-vi — classificação vigente"),
          },
        ]
      : []),
  ];
  return fatos.map((f, i) => ({ id: `F${i + 1}`, ...f }));
}
