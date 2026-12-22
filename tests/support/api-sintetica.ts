import type { Page } from "@playwright/test";

// Respostas SINTÉTICAS da API pública, interceptadas no navegador, para testar a renderização das páginas de dados
// sem banco. Nomes marcados com [SINTÉTICO] e geometrias de teste; nada aqui é dado real.

const META = { natureza: ["derivado"], descricao: "[SINTÉTICO]", fontes: [{ tipo: "download-gbif", titulo: "[SINTÉTICO] Download", doi: "10.0000/sintetico" }], licencas: ["CC-BY-4.0"], aviso: "", gerado_em: "2026-01-01T00:00:00Z" };
const quadrado = (x: number, y: number, t = 1) => [[[x, y], [x + t, y], [x + t, y + t], [x, y + t], [x, y]]];
const MALHA = {
  type: "FeatureCollection",
  features: [
    { type: "Feature", id: "9900001", geometry: { type: "Polygon", coordinates: quadrado(-56, -15) }, properties: { codigo: "9900001", nome: "[SINTÉTICO] Município A", uf: "MT", edicao_malha: null } },
    { type: "Feature", id: "9900002", geometry: { type: "Polygon", coordinates: quadrado(-55, -15) }, properties: { codigo: "9900002", nome: "[SINTÉTICO] Município B", uf: "MT", edicao_malha: null } },
  ],
};
export const MUNICIPIOS = {
  municipios: [
    { codigo: "9900001", nome: "[SINTÉTICO] Município A", registros: 7, especies: 2, registros_so_por_municipio: 1 },
    { codigo: "9900002", nome: "[SINTÉTICO] Município B", registros: 2, especies: 1, registros_so_por_municipio: 0 },
  ],
  registros_sem_municipio: 0,
};
export const CELULAS = { type: "FeatureCollection", features: [{ type: "Feature", id: "-560_-150", geometry: { type: "Polygon", coordinates: quadrado(-56, -15, 0.1) }, properties: { registros: 6, especies: 2 } }], registros_so_por_municipio: 1 };
export const ESPECIE = { id: 1, nome: "Sinteticus communis", familia: "Sinteticaceae", grupo: "fauna", referencia: "gbif-taxonomia", sensivel: false, ocorrencias_publicas: 9, nome_encontrado: "Sinteticus communis", tipo_encontrado: "cientifico", autoria: "Teste, 2000", correspondencia: "inicio", nome_popular: null, origem_nome: { fonte: "gbif-taxonomia", versao: "1" } };
export const PERFIL = {
  especie: {
    id: 1, nome: "Sinteticus communis", taxon_id: "000", grupo: "fauna",
    classificacao: { reino: "Animalia", filo: null, classe: "[SINTÉTICO] Classe", ordem: null, familia: "Sinteticaceae", genero: "Sinteticus" },
    sensivel: false, ocorrencias_publicas: 9, municipios_com_registro: 2,
    nomes_cientificos: [{ nome: "Sinteticus communis", autoria: "Teste, 2000", rank: "species", status: "aceito" }, { nome: "Sinteticus vetus", autoria: null, rank: "species", status: "sinonimo" }],
    nomes_populares: [], distribuicao: [], perfil: null,
    conservacao: { fontes_carregadas: { global: true, nacional: true, estadual: false, ameacas: false }, global: [] as unknown[], nacional: [] as unknown[] },
  },
  referencia: { codigo: "gbif-taxonomia", nome: "[SINTÉTICO] Referência", versao: "1", nota: null, url: null, termos_de_uso: "CC-BY-4.0", doi: null, citacao: null },
};
// Linhas de conservação sintéticas (mesmo formato da API).
const GLOBAL = (categoria: string, nome: string, registros: number, concordancia = "unica") => ({
  categoria, categoria_nome: nome, avaliada: categoria !== "NE", ameacada: ["CR", "EN", "VU"].includes(categoria), registros, registros_com_categoria: registros, concordancia,
  fonte: "[SINTÉTICO] IUCN via GBIF", doi_fonte: "10.0000/sintetico", licenca: "CC-BY-4.0", downloads_gbif: ["10.0000/sintetico"], obtido_em: "2026-01-01",
  identificador_avaliacao: null, ano_avaliacao: null, versao_lista: null, metodo_associacao: "[SINTÉTICO]",
});
const NACIONAL = {
  categoria: "VU", categoria_nome: "Vulnerável", ameacada: true, taxon_avaliado: "Sinteticus protegidus", metodo_associacao: "nome_exato_aceito", nova_inclusao: true,
  ato_normativo: "[SINTÉTICO] Portaria nº 1/2026", ato_publicado_em: "2026-01-02", fonte: "[SINTÉTICO] Lista nacional", versao_fonte: "[SINTÉTICO]", licenca: "CC-BY-4.0",
  obtido_em: "2026-01-01", linha_original: 1, grupo_lista: "fauna",
};
// Etapa 3: campos da migração 20261207120000 (classificação vigente, distribuição declarada, proteção, substituição).
const VIGENTE = (sobre: Record<string, unknown> = {}) => ({
  nome: "Sinteticus communis", autoria: null, classificacao: PERFIL.especie.classificacao, referencia: "gbif-taxonomia",
  referencia_nome: "GBIF Backbone Taxonomy", referencia_versao: "1", taxon_id: "000", provisoria: true, familia_na_referencia_anterior: null, ...sobre,
});
const DECLARADA = { uf: "BR-MT", estabelecimento: "native", natureza: "declarada", fonte: "ctfb", fonte_nome: "Catálogo Taxonômico da Fauna do Brasil (JBRJ)", versao_fonte: "v1.59", licenca: "CC-BY-4.0" };
const PROTECAO_NACIONAL = { escopo: "nacional", categoria_nacional: "VU", fonte: "[SINTÉTICO] Lista nacional", versao_fonte: "[SINTÉTICO]", ato_normativo: "[SINTÉTICO] Portaria nº 1/2026", data_ato: "2026-01-02", regra_versao: 1, nivel_divulgacao: "municipio" };
const PROTECAO_GLOBAL = { escopo: "global", categoria_nacional: null, fonte: "Lista Vermelha da IUCN (categoria informada pelo GBIF; não publicada)", versao_fonte: null, ato_normativo: null, data_ato: null, regra_versao: 1, nivel_divulgacao: "municipio" };
export const VIGENTE_PADRAO = VIGENTE();
Object.assign(PERFIL.especie, { classificacao_vigente: VIGENTE_PADRAO, distribuicao_declarada: [], protecao: [], substituicao: null, nomes_anteriores: [] });
// Espécie nova do CTFB declarada em MT, sem nenhum registro, VU nacional e protegida.
export const PERFIL_CTFB_SEM_REGISTRO = {
  especie: {
    ...PERFIL.especie, id: 7, nome: "Sinteticus pardus", taxon_id: "7007", sensivel: true, ocorrencias_publicas: 0, municipios_com_registro: 0,
    classificacao: { reino: "Animalia", filo: "Chordata", classe: "Mammalia", ordem: "Carnivora", familia: "Felidae", genero: "Sinteticus" },
    nomes_cientificos: [{ nome: "Sinteticus pardus (Teste, 1758)", autoria: "(Teste, 1758)", rank: "especie", status: "aceito" }, { nome: "Felis sintetica Antigo, 1800", autoria: "Antigo, 1800", rank: "especie", status: "sinonimo" }],
    nomes_populares: [{ nome: "[SINTÉTICO] onça-de-teste", idioma: "Portuguese", regiao_do_nome: "Brasil", idioma_iso: "pt", nome_recebido: "[SINTÉTICO] onça-de-teste", natureza: "original", tratamento: null,
      proveniencia: { lote: 10, fonte: "ctfb", versao: "v1.59", licenca: "CC-BY-4.0", citacao: "[SINTÉTICO]", taxon_id_fonte: "7007", metodo_associacao: "taxon_id_aceito" } }],
    conservacao: { ...PERFIL.especie.conservacao, nacional: [{ ...NACIONAL, taxon_avaliado: "Sinteticus pardus" }] },
    classificacao_vigente: VIGENTE({ nome: "Sinteticus pardus", autoria: "(Teste, 1758)", referencia: "ctfb", referencia_nome: "Catálogo Taxonômico da Fauna do Brasil (JBRJ)", referencia_versao: "v1.59", taxon_id: "7007", provisoria: false,
      classificacao: { reino: "Animalia", filo: "Chordata", classe: "Mammalia", ordem: "Carnivora", familia: "Felidae", genero: "Sinteticus" } }),
    distribuicao_declarada: [DECLARADA],
    protecao: [PROTECAO_NACIONAL],
  },
  referencia: { codigo: "ctfb", nome: "Catálogo Taxonômico da Fauna do Brasil (JBRJ)", versao: "v1.59", nota: null, url: null, termos_de_uso: "CC-BY-4.0", doi: "10.15468/c4cauy", citacao: null },
};
// Espécie cujo nome aceito passou a sinônimo (id preservado) e a substituta, da Flora e Funga.
const REF_FLORA = { codigo: "flora-funga-brasil", nome: "[SINTÉTICO] Flora e Funga", versao: "v-sintetica-2", nota: null, url: null, termos_de_uso: "CC-BY-4.0", doi: null, citacao: null };
export const PERFIL_SUBSTITUIDA = {
  especie: { ...PERFIL.especie, id: 8, nome: "Sinteticus antiquatus", grupo: "flora", taxon_id: "8008", ocorrencias_publicas: 0, municipios_com_registro: 0, nomes_cientificos: [], nomes_populares: [],
    classificacao: { reino: "Plantae", filo: null, classe: null, ordem: null, familia: "Sinteticaceae", genero: "Sinteticus" },
    classificacao_vigente: VIGENTE({ nome: "Sinteticus antiquatus", referencia: "flora-funga-brasil", referencia_nome: "Flora e Funga do Brasil (JBRJ)", referencia_versao: "v-sintetica-1", provisoria: false, taxon_id: "8008" }),
    substituicao: { substituta_id: 9, substituta_nome: "Novogenus antiquatus", fonte: "flora-funga-brasil", fonte_nome: "Flora e Funga do Brasil (JBRJ)", versao_fonte: "v-sintetica-2" } },
  referencia: REF_FLORA,
};
export const PERFIL_SUBSTITUTA = {
  especie: { ...PERFIL.especie, id: 9, nome: "Novogenus antiquatus", grupo: "flora", taxon_id: "9009",
    classificacao: { reino: "Plantae", filo: null, classe: null, ordem: null, familia: "Sinteticaceae", genero: "Novogenus" },
    nomes_cientificos: [{ nome: "Novogenus antiquatus (Velho) Novo", autoria: "(Velho) Novo", rank: "especie", status: "aceito" }, { nome: "Sinteticus antiquatus Velho", autoria: "Velho", rank: "especie", status: "sinonimo" }],
    classificacao_vigente: VIGENTE({ nome: "Novogenus antiquatus", autoria: "(Velho) Novo", referencia: "flora-funga-brasil", referencia_nome: "Flora e Funga do Brasil (JBRJ)", referencia_versao: "v-sintetica-2", provisoria: false, taxon_id: "9009",
      classificacao: { reino: "Plantae", filo: null, classe: null, ordem: null, familia: "Sinteticaceae", genero: "Novogenus" } }),
    nomes_anteriores: [{ especie_id: 8, nome: "Sinteticus antiquatus", aceito_ate: "v-sintetica-1", fonte: "flora-funga-brasil", fonte_nome: "Flora e Funga do Brasil (JBRJ)", versao_fonte: "v-sintetica-2" }] },
  referencia: REF_FLORA,
};
// Espécie da fauna com correspondência exata no CTFB: a família muda (a anterior, do GBIF, fica visível).
export const PERFIL_FAMILIA_TROCADA = {
  especie: { ...PERFIL.especie, id: 10, nome: "Sinteticus piscis", classificacao: { ...PERFIL.especie.classificacao, familia: "Characidae" },
    classificacao_vigente: VIGENTE({ nome: "Sinteticus piscis", autoria: "(Rio, 1820)", referencia: "ctfb", referencia_nome: "Catálogo Taxonômico da Fauna do Brasil (JBRJ)", referencia_versao: "v1.59", provisoria: false, taxon_id: "1010",
      classificacao: { ...PERFIL.especie.classificacao, familia: "Acestrorhamphidae" }, familia_na_referencia_anterior: "Characidae" }),
    distribuicao_declarada: [DECLARADA] },
  referencia: PERFIL.referencia,
};
// Perfil com um nome popular original e um tratado (natureza "tratado", com o original e a fonte do tratamento).
const PROVENIENCIA = { lote: 1, fonte: "sintetica", versao: "1", licenca: "CC-BY-4.0", citacao: "[SINTÉTICO] Citação", taxon_id_fonte: "000", metodo_associacao: "taxon_id_aceito" };
const PERFIL_TRATADO = {
  ...PERFIL,
  especie: {
    ...PERFIL.especie, id: 2, nome: "Sinteticus rarus", grupo: "flora",
    nomes_populares: [
      { nome: "[SINTÉTICO] nome-original", idioma: "PORTUGUES", regiao_do_nome: null, idioma_iso: "pt", nome_recebido: "[SINTÉTICO] nome-original", natureza: "original", tratamento: null, proveniencia: PROVENIENCIA },
      {
        nome: "[SINTÉTICO] nome-tratado", idioma: "PORTUGUES", regiao_do_nome: null, idioma_iso: "pt", nome_recebido: "[SINTÉTICO] nome-tratado (Coletor 1)", natureza: "tratado",
        tratamento: {
          tipos: ["separacao_de_citacao"], especime_testemunho: "Coletor 1", anotacao_linguistica: null, idioma_recebido: "PORTUGUES", regiao_recebida: null,
          justificativa: "[SINTÉTICO] justificativa", fonte_documental: "[SINTÉTICO] Obra de descrição", referencia_url: "https://example.org/sintetico", decidido_em: "2026-01-01 00:00:00+00",
        },
        proveniencia: PROVENIENCIA,
      },
    ],
  },
};
// Espécie sensível com categoria global EN e nacional VU; a tratada (2) tem categorias globais divergentes.
const PERFIL_SENSIVEL = {
  ...PERFIL,
  especie: {
    ...PERFIL.especie, id: 3, nome: "Sinteticus protegidus", sensivel: true,
    conservacao: { ...PERFIL.especie.conservacao, global: [GLOBAL("EN", "Em Perigo", 3)], nacional: [NACIONAL] },
  },
};
Object.assign(PERFIL_SENSIVEL.especie, { protecao: [PROTECAO_GLOBAL, PROTECAO_NACIONAL], classificacao_vigente: VIGENTE({ nome: "Sinteticus protegidus" }) });
Object.assign(PERFIL_TRATADO.especie, { classificacao_vigente: VIGENTE({ nome: "Sinteticus rarus" }) });
PERFIL_TRATADO.especie.conservacao = { ...PERFIL.especie.conservacao, global: [GLOBAL("LC", "Pouco Preocupante", 95, "divergente"), GLOBAL("NE", "Não Avaliada", 9, "divergente")] };
// "Conhecendo a espécie" (conhecer): fotos SINTÉTICAS em data: URI (nenhuma requisição externa), perfil do CTFB e
// descrição sintéticos. Sem o campo (respostas anteriores) a ficha diz que não há fotografia.
export const FOTO = (cor: string, autor: string) => ({
  url: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720"><rect width="960" height="720" fill="${cor}"/></svg>`)}`,
  largura: 960, altura: 720, pagina: "https://example.org/sintetico/foto", titulo: `[SINTÉTICO] Foto de ${autor}`, autor: `[SINTÉTICO] ${autor}`,
  licenca: "CC BY 4.0", licenca_url: "https://creativecommons.org/licenses/by/4.0/deed.pt-br", fonte: "wikimedia-commons", tipo: "fotografia", vinculo: "[SINTÉTICO] vínculo pelo identificador",
});
const CONHECER = { disponivel: true, consultado_em: "2026-12-21", gbif: "000", wikidata: "Q0", imagens: [] as unknown[], descricao: null as unknown, fauna: null as unknown };
Object.assign(PERFIL, {
  conhecer: {
    ...CONHECER, imagens: [FOTO("#2e8350", "Autora A"), FOTO("#247c9b", "Autora A2")],
    descricao: { texto: "[SINTÉTICO] Descrição enciclopédica do peixe de teste, com mais de oitenta caracteres para a ficha.", titulo: "[SINTÉTICO] Artigo", url: "https://example.org/sintetico/artigo", revisao: "1", data: "2026-01-01", licenca: "CC BY-SA 4.0", licenca_url: "https://creativecommons.org/licenses/by-sa/4.0/deed.pt-br" },
    fauna: { habitats: ["AGUA_DOCE"], modos_de_vida: ["PREDADOR", "VIDA_LIVRE_INDIVIDUAL"], taxon_id: "000", fonte: "Catálogo Taxonômico da Fauna do Brasil (JBRJ)", versao: "v1.59", licenca: "CC BY 4.0", doi: "10.15468/c4cauy", citacao: "[SINTÉTICO] Citação do CTFB" },
  },
});
Object.assign(PERFIL_TRATADO, { conhecer: { ...CONHECER, imagens: [FOTO("#c2410c", "Autor B")] } });
Object.assign(PERFIL_TRATADO.especie, {
  perfil: { formas_de_vida: ["Árvore"], habitats: ["Terrícola"], vegetacao: ["Cerrado (lato sensu)"] },
  distribuicao: [{ local: "BR-MT", origem: "Nativa", endemismo: "Não endemica", dominios: ["Cerrado", "Pantanal"] }],
});
Object.assign(PERFIL_SENSIVEL, { conhecer: { ...CONHECER, imagens: [] } });
// Espécie sensível com foto aprovada pela curadoria (como a onça-pintada): animal em cativeiro, CC BY-SA.
Object.assign(PERFIL_CTFB_SEM_REGISTRO, { conhecer: { ...CONHECER, imagens: [{
  ...FOTO("#a16207", "Autoria C"), licenca: "CC BY-SA 4.0", licenca_url: "https://creativecommons.org/licenses/by-sa/4.0/deed.pt-br",
  vinculo: "aprovada individualmente por revisão humana em 22/12/2026 ([SINTÉTICO] identificação)",
  curadoria: { cativeiro: true, local: "[SINTÉTICO] Zoológico de teste", aprovada_em: "2026-12-22" },
}] } });

// Lote 2 (22/12/2026): espécie do CTFB com nomes populares numa lista só ("Caxinguelê, serelepe, esquilo") e termos de
// uso longos como os reais (licença + registro da conferência, com endereço sem espaços), que alargavam o perfil no celular.
export const TERMOS_LONGOS =
  'CC-BY-4.0. eml.xml do pacote v1.59: "licensed under a Creative Commons Attribution (CC-BY) 4.0 License" (http://creativecommons.org/licenses/by/4.0/legalcode; licenseName "Creative Commons Attribution 4.0 International"); registro do GBIF do mesmo conjunto (chave 811d48a6-fd04-4a34-81f2-7605492e54b8, DOI 10.15468/c4cauy, versão 1.59) com licença http://creativecommons.org/licenses/by/4.0/legalcode, conferido em 04/12/2026.';
const NOME_EM_LISTA = "[SINTÉTICO] Caxinguelê, serelepe, esquilo-de-teste";
export const PERFIL_LISTA_CTFB = {
  ...PERFIL_CTFB_SEM_REGISTRO,
  especie: {
    ...PERFIL_CTFB_SEM_REGISTRO.especie, id: 21, nome: "Sinteticus sciurus", taxon_id: "2121", sensivel: false,
    nomes_populares: [{ ...PERFIL_CTFB_SEM_REGISTRO.especie.nomes_populares[0], nome: NOME_EM_LISTA, nome_recebido: NOME_EM_LISTA }],
    classificacao_vigente: VIGENTE({ nome: "Sinteticus sciurus", referencia: "ctfb", referencia_nome: "Catálogo Taxonômico da Fauna do Brasil (JBRJ)", referencia_versao: "v1.59", taxon_id: "2121", provisoria: false }),
    protecao: [],
  },
  referencia: { ...PERFIL_CTFB_SEM_REGISTRO.referencia, termos_de_uso: TERMOS_LONGOS },
  conhecer: {
    ...CONHECER, imagens: [FOTO("#7c3aed", "Autoria D")],
    // A abertura do artigo cita "esquilo-de-teste": é o nome principal, embora "Caxinguelê" venha antes na lista.
    descricao: { texto: "[SINTÉTICO] O esquilo-de-teste é um roedor sintético usado só nos testes, com mais de oitenta caracteres no texto.", titulo: "[SINTÉTICO] Artigo", url: "https://example.org/sintetico/artigo", revisao: "1", data: "2026-01-01", licenca: "CC BY-SA 4.0", licenca_url: "https://creativecommons.org/licenses/by-sa/4.0/deed.pt-br" },
    fauna: { habitats: ["ARBOREO"], modos_de_vida: ["HERBIVORO"], taxon_id: "2121", fonte: "Catálogo Taxonômico da Fauna do Brasil (JBRJ)", versao: "v1.59", licenca: "CC BY 4.0", doi: "10.15468/c4cauy", citacao: "[SINTÉTICO] Citação do CTFB" },
  },
};

export const OCORRENCIA = (id: number) => ({
  id, especie: { id: 1, nome: "Sinteticus communis" }, nome_recebido: "Sinteticus communis", ano: 2020, data_evento: "2020-01-01",
  municipio: { codigo: "9900001", nome: "[SINTÉTICO] Município A" }, protecao: "celula_0_1_grau", base_do_registro: "HUMAN_OBSERVATION",
  licenca: "CC-BY-4.0", conjunto: { id: 1, titulo: "[SINTÉTICO] Conjunto", publicador: null }, url_origem: null,
});
const INDICADORES = {
  registros: 9, especies: 2, municipios: 2, conjuntos: 1, registros_so_por_municipio: 1, registros_sem_especie: 3, registros_sem_ano: 0,
  anos: { minimo: 2019, maximo: 2021 },
  por_grupo: [{ grupo: "flora", registros: 4, especies: 1 }, { grupo: "fauna", registros: 5, especies: 1 }],
  por_ano: [{ ano: 2019, grupo: "flora", registros: 4 }, { ano: 2021, grupo: "fauna", registros: 5 }],
  por_licenca: [{ licenca: "CC-BY-4.0", registros: 9 }],
};

// Assistente: por padrão, o servidor sem banco (503), e o navegador responde por regras. Os testes que simulam o
// modelo de linguagem registram depois a sua própria rota para /api/assistente (a mais recente vale).
export const RESPOSTA_ASSISTENTE_SEM_BANCO = { erro: { codigo: "banco_indisponivel", mensagem: "Os dados estão temporariamente indisponíveis." } };

export async function apiSintetica(page: Page) {
  await page.route(/\/api\/assistente$/, (rota) => rota.fulfill({ status: 503, json: RESPOSTA_ASSISTENTE_SEM_BANCO }));
  await page.route(/\/api\/v1\//, async (rota) => {
    const url = new URL(rota.request().url());
    const p = url.pathname;
    const json = (dados: unknown, paginacao?: unknown) => rota.fulfill({ json: { dados, metadados: META, ...(paginacao ? { paginacao } : {}) } });
    if (p === "/api/v1/especies") {
      // Fase 18: termo que só aparece dentro de outros nomes, com dois homônimos (mesmo nome, autorias diferentes).
      // Etapa 3: nome popular com e sem acento (a normalização real é testada no banco), sinônimo de espécie substituída.
      if (["onça-de-teste", "onca de teste", "onça de teste"].includes(url.searchParams.get("q") ?? "")) {
        return json({ termo: url.searchParams.get("q"), total: 1, especies: [{ ...ESPECIE, id: 7, nome: "Sinteticus pardus", autoria: "(Teste, 1758)", sensivel: true, ocorrencias_publicas: 0, tipo_encontrado: "popular", nome_encontrado: "[SINTÉTICO] onça-de-teste", correspondencia: "inicio", origem_nome: { fonte: "ctfb", versao: "v1.59" } }] }, { limite: 12, proximo: null });
      }
      if (url.searchParams.get("q") === "esquilo de teste") {
        return json({ termo: "esquilo de teste", total: 1, especies: [{ ...ESPECIE, id: 21, nome: "Sinteticus sciurus", referencia: "ctfb", ocorrencias_publicas: 0, tipo_encontrado: "popular", nome_encontrado: NOME_EM_LISTA, correspondencia: "palavra", origem_nome: { fonte: "ctfb", versao: "v1.59" } }] }, { limite: 12, proximo: null });
      }
      if (url.searchParams.get("q") === "Sinteticus sciurus") {
        return json({ termo: "sinteticus sciurus", total: 1, especies: [{ ...ESPECIE, id: 21, nome: "Sinteticus sciurus", referencia: "ctfb", ocorrencias_publicas: 0, tipo_encontrado: "cientifico", nome_encontrado: "Sinteticus sciurus", correspondencia: "exata", origem_nome: { fonte: "ctfb", versao: "v1.59" }, nome_popular: { nome: NOME_EM_LISTA, idioma: "pt", fonte: "ctfb", licenca: "CC-BY-4.0" } }] }, { limite: 12, proximo: null });
      }
      if (url.searchParams.get("q") === "Sinteticus antiquatus") {
        return json({ termo: "sinteticus antiquatus", total: 1, especies: [{ ...ESPECIE, id: 9, nome: "Novogenus antiquatus", autoria: "(Velho) Novo", grupo: "flora", tipo_encontrado: "sinonimo", nome_encontrado: "Sinteticus antiquatus", correspondencia: "exata", origem_nome: { fonte: "flora-funga-brasil", versao: "v-sintetica-2" } }] }, { limite: 12, proximo: null });
      }
      if (url.searchParams.get("q") === "homonimo") {
        const homonimo = { ...ESPECIE, nome: "Sinteticus duplex", tipo_encontrado: "popular", nome_encontrado: "[SINTÉTICO] flor-de-homonimo", correspondencia: "palavra" };
        return json({ termo: "homonimo", total: 2, especies: [{ ...homonimo, id: 5, autoria: "Autor A" }, { ...homonimo, id: 6, autoria: null, ocorrencias_publicas: 1 }] }, { limite: 20, proximo: null });
      }
      // Nome popular de FAUNA associado pela referência (sintético), como a API devolve quando a busca casa com ele.
      if (url.searchParams.get("q") === "bicho de teste") {
        return json({ termo: "bicho de teste", total: 1, especies: [{ ...ESPECIE, tipo_encontrado: "popular", nome_encontrado: "[SINTÉTICO] Bicho-de-teste", correspondencia: "palavra" }] }, { limite: 12, proximo: null });
      }
      // Nada encontrado: a API informa quantas espécies de cada grupo têm nome popular na base (fauna: nenhuma).
      if (url.searchParams.get("q") === "semnome" || url.searchParams.get("grupo") === "fauna") {
        return json({ termo: url.searchParams.get("q"), total: 0, especies: [], nomes_populares_por_grupo: { flora: 7, fauna: 0, fungos: 1 } }, { limite: 12, proximo: null });
      }
      // A flora (rarus) foi encontrada pelo nome científico, mas tem nome popular documentado (mostrado no resultado).
      const rarus = { ...ESPECIE, id: 2, nome: "Sinteticus rarus", grupo: "flora", nome_popular: { nome: "[SINTÉTICO] nome-original", idioma: "pt", fonte: "sintetica", licenca: "CC-BY-4.0" } };
      return url.searchParams.get("apos")
        ? json({ termo: "sint", total: null, especies: [rarus] }, { limite: 1, proximo: null })
        : json({ termo: "sint", total: 2, especies: [ESPECIE] }, { limite: 1, proximo: "cursor" });
    }
    if (p === "/api/v1/especies/1") return json(PERFIL);
    if (p === "/api/v1/especies/2") return json(PERFIL_TRATADO);
    if (p === "/api/v1/especies/3") return json(PERFIL_SENSIVEL);
    if (p === "/api/v1/especies/7") return json(PERFIL_CTFB_SEM_REGISTRO);
    if (p === "/api/v1/especies/21") return json(PERFIL_LISTA_CTFB);
    if (p === "/api/v1/especies/8") return json(PERFIL_SUBSTITUIDA);
    if (p === "/api/v1/especies/9") return json(PERFIL_SUBSTITUTA);
    if (p === "/api/v1/especies/10") return json(PERFIL_FAMILIA_TROCADA);
    if (p === "/api/v1/territorio/municipios") return json(MALHA);
    // Fase 18: período sem registros (ano_ate=1990) devolve listas vazias.
    // Espécies sem registro (7 e 8) também: o mapa fica vazio, nunca com a distribuição declarada.
    const vazio = url.searchParams.get("ano_ate") === "1990" || ["7", "8"].includes(url.searchParams.get("especie") ?? "");
    // Como a API real: as licenças dos registros vêm em metadados.licencas, não em dados.
    if (p === "/api/v1/distribuicao/municipios") {
      return rota.fulfill({ json: { dados: vazio ? { municipios: [], registros_sem_municipio: 0 } : MUNICIPIOS, metadados: { ...META, licencas: vazio ? [] : ["CC-BY-4.0", "CC0-1.0"] } } });
    }
    if (p === "/api/v1/distribuicao/celulas") return json(vazio ? { ...CELULAS, features: [], registros_so_por_municipio: 0 } : CELULAS);
    if (p === "/api/v1/ocorrencias") return json({ ocorrencias: vazio ? [] : [OCORRENCIA(1), OCORRENCIA(2)] }, { limite: 10, proximo: null });
    if (p === "/api/v1/indicadores") return json(INDICADORES);
    return rota.fulfill({ status: 404, json: { erro: { codigo: "nao_encontrado", mensagem: "x" } } });
  });
}

