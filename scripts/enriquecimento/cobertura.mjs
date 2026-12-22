// Diagnóstico de cobertura das fichas ("Conhecendo a espécie"): quantas espécies têm fotografia, características,
// hábitat, descrição e fontes, na base inteira, no recorte prioritário e por grupo. Lê a lista exportada
// (exportar-especies.mjs, com os indicadores do banco) e o arquivo gerado (enriquecer.mjs). Não consulta nada externo.
//
// Uso: node scripts/enriquecimento/cobertura.mjs <pasta-de-trabalho>   → docs/dados/cobertura-enriquecimento.json
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const RAIZ = join(import.meta.dirname, "..", "..");
const PASTA = process.argv[2];
if (!PASTA) throw new Error("uso: node scripts/enriquecimento/cobertura.mjs <pasta-de-trabalho>");
const lista = JSON.parse(await readFile(join(PASTA, "especies.json"), "utf8"));
const arquivo = JSON.parse(await readFile(join(RAIZ, "lib", "conteudo", "enriquecimento", "especies.json"), "utf8"));
const resumoExecucao = JSON.parse(await readFile(join(PASTA, "resumo.json"), "utf8"));

function indicadores(e) {
  const x = arquivo.especies[`${e.referencia}:${e.taxon_id}`];
  const entrada = x && x.nome === e.nome ? x : null;
  // Como a API: espécie sensível só com fotos do Commons conferidas.
  const fotos = (entrada?.imagens ?? []).filter((i) => !e.sensivel || i.fonte === "wikimedia-commons");
  const fauna = entrada?.fauna ?? null;
  return {
    foto: fotos.length > 0,
    foto_commons: fotos[0]?.fonte === "wikimedia-commons",
    caracteristicas: e.tem.forma_ou_substrato || e.tem.origem_ou_endemismo || Boolean(fauna?.modos_de_vida?.length),
    habitat: e.tem.vegetacao || e.tem.dominios || Boolean(fauna?.habitats?.length),
    distribuicao: e.tem.uf,
    descricao: Boolean(entrada?.descricao),
  };
}

function contar(especies) {
  const c = { especies: especies.length, com_foto: 0, foto_commons: 0, foto_inaturalist: 0, com_caracteristicas: 0, com_habitat: 0, com_distribuicao_por_uf: 0, com_descricao: 0,
    com_fonte_taxonomica: especies.length, completas: 0, precisam_enriquecimento: 0, sem_foto: 0, sem_caracteristicas: 0, sem_habitat: 0, sem_descricao: 0 };
  for (const e of especies) {
    const i = indicadores(e);
    if (i.foto) { c.com_foto++; c[i.foto_commons ? "foto_commons" : "foto_inaturalist"]++; } else c.sem_foto++;
    if (i.caracteristicas) c.com_caracteristicas++; else c.sem_caracteristicas++;
    if (i.habitat) c.com_habitat++; else c.sem_habitat++;
    if (i.distribuicao) c.com_distribuicao_por_uf++;
    if (i.descricao) c.com_descricao++; else c.sem_descricao++;
    if (i.foto && i.caracteristicas && i.habitat) c.completas++; else c.precisam_enriquecimento++;
  }
  return c;
}
const porGrupo = (especies) => Object.fromEntries(["flora", "fauna", "fungos", "outros"].map((g) => [g, contar(especies.filter((e) => (g === "outros" ? !["flora", "fauna", "fungos"].includes(e.grupo) : e.grupo === g)))]));

const todas = lista.especies;
const recorte = todas.filter((e) => e.recorte_prioritario);
const comRegistros = todas.filter((e) => e.registros > 0);
const sensiveis = recorte.filter((e) => e.sensivel);
const TESTE = ["Panthera onca", "Hymenaea courbaril", "Hymenaea stigonocarpa", "Caryocar brasiliense", "Handroanthus impetiginosus", "Tabebuia aurea", "Mauritia flexuosa", "Hoplias malabaricus", "Astyanax bimaculatus", "Chrysocyon brachyurus", "Myrmecophaga tridactyla"];
const saida = {
  gerado_em: new Date().toISOString().slice(0, 10),
  fontes_consultadas_em: arquivo.gerado_em,
  recorte_processado: arquivo.lista_de_especies?.recorte ?? null,
  definicoes: {
    com_foto: "pelo menos uma fotografia (ou ilustração em domínio público) com licença aberta aceita, ligada pela chave do GBIF (Wikidata P846 + P18, ou observação do iNaturalist com grau de pesquisa)",
    com_caracteristicas: "flora: forma de vida, substrato, origem ou endemismo (Flora e Funga do Brasil); fauna: modo de vida (CTFB)",
    com_habitat: "flora: tipos de vegetação ou domínios fitogeográficos (Flora e Funga do Brasil); fauna: ambiente (CTFB)",
    com_descricao: "primeiro parágrafo do artigo da Wikipédia em português do MESMO item do Wikidata",
    com_fonte_taxonomica: "toda espécie tem a referência taxonômica identificada (Flora e Funga do Brasil, CTFB ou taxonomia do GBIF)",
    precisam_enriquecimento: "sem foto, sem características ou sem hábitat",
  },
  base: { ...contar(todas), por_grupo: porGrupo(todas) },
  recorte_prioritario: { ...contar(recorte), por_grupo: porGrupo(recorte) },
  com_registros_publicos: contar(comRegistros),
  sensiveis_no_recorte: contar(sensiveis),
  especies_de_teste: TESTE.map((nome) => {
    const e = todas.find((x) => x.nome === nome);
    return e ? { nome, id: e.id, grupo: e.grupo, sensivel: e.sensivel, registros: e.registros, ...indicadores(e) } : { nome, ausente: true };
  }),
  execucao: resumoExecucao,
};
await writeFile(join(RAIZ, "docs", "dados", "cobertura-enriquecimento.json"), JSON.stringify(saida, null, 1) + "\n");
console.log(JSON.stringify({ base: saida.base, recorte: saida.recorte_prioritario, com_registros: saida.com_registros_publicos, sensiveis: saida.sensiveis_no_recorte, teste: saida.especies_de_teste }, null, 1));
