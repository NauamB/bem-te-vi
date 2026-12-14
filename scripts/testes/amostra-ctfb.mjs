// Amostra REAL e versionada para os testes dos nomes populares da fauna (CTFB).
//
//   node scripts/testes/amostra-ctfb.mjs             gera tests/banco/fixtures/amostra-ctfb/ a partir dos originais
//   node scripts/testes/amostra-ctfb.mjs --verificar confere se a amostra versionada é exatamente a gerada hoje
//
// Origem: os arquivos originais já baixados em dados/originais/ (conferidos pelo SHA-256 dos manifestos de
// dados/referencias/). Nenhum acesso à rede, ao banco local ou ao Supabase.
//
// - CTFB (CC BY 4.0): recorte do DwC-A. Linhas copiadas sem alteração; entram os táxons de rank espécie de Animalia
//   com o binômio de uma espécie de ESPECIES_FAUNA (aceitos e sinônimos), os nomes aceitos desses sinônimos, os
//   TAXONS_EXPLICITOS e os nomes populares de todos eles, mais os de NOMES_SEM_TAXON (citam táxons ausentes do
//   núcleo do próprio CTFB). meta.xml e eml.xml vão inteiros; as extensões não usadas ficam só com o cabeçalho.
// - Fauna: só os campos de classificação que o GBIF atribuiu (GBIF Backbone Taxonomy, CC BY 4.0) a uma ocorrência
//   de cada espécie do download de fauna, como em scripts/testes/amostra-busca.mjs.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrirDwca } from "../ingestao/dwca.mjs";
import { caminhoLocal, lerManifesto, RAIZ, sha256 } from "../ingestao/manifesto.mjs";
import { sha256Lf } from "./amostra-busca.mjs";

export const PASTA_AMOSTRA_CTFB = join(RAIZ, "tests", "banco", "fixtures", "amostra-ctfb");
const MANIFESTO_CTFB = join(RAIZ, "dados", "referencias", "ctfb.json");
const MANIFESTO_GBIF = join(RAIZ, "dados", "referencias", "gbif-downloads.json");

// Um caso de cada situação da associação por nome científico.
export const ESPECIES_FAUNA = {
  "Hoplias malabaricus": "associada; nome popular em lista num só campo (\"Dorme-dorme, Lobó, Traíra, Trairitinga\")",
  "Prochilodus lineatus": "associada; nome popular em lista (\"Corimbatá, Curimba, Grumatã\")",
  "Astyanax bimaculatus": "associada com família divergente (GBIF Characidae, CTFB Acestrorhamphidae)",
  "Phanaeus palaeno": "associada: o sinônimo com subgênero leva ao mesmo táxon aceito",
  "Pimelodus maculatus": "não associada: o binômio é aceito (Lacépède, 1803) e também sinônimo de outro táxon (Schomburgk, 1841)",
  "Astyanax xavante": "não associada: só existe como sinônimo no CTFB",
  "Astyanax maximus": "não associada: ausente do CTFB",
};
// Panthera onca (Onça-pintada): o CTFB tem o nome, mas a espécie não está na base de fauna (recorte do download).
export const TAXONS_EXPLICITOS = ["60794"];
export const NOMES_SEM_TAXON = ["18627"];
const CAMPOS_FAUNA = ["gbifID", "species", "speciesKey", "kingdom", "phylum", "class", "order", "family", "genus"];

async function lerOriginal(arquivo) {
  const dados = await readFile(caminhoLocal(arquivo)).catch(() => null);
  if (!dados) throw new Error(`${arquivo.caminho_local} ausente: baixe a fonte antes (node scripts/ingestao/ctfb.mjs baixar / npm run gbif)`);
  if (sha256(dados) !== arquivo.sha256) throw new Error(`${arquivo.caminho_local}: SHA-256 difere do manifesto`);
  return dados;
}

// Recorte de um arquivo do pacote: cabeçalho e linhas cujo identificador está em `ids`, byte a byte como no original.
function recortar(dwca, parte, ids) {
  const texto = new TextDecoder("utf-8", { fatal: true }).decode(dwca.arquivo(parte.arquivo));
  const linhas = texto.split("\n");
  const ficam = linhas.filter((l, i) => i < parte.cabecalho || (l !== "" && ids.has(l.replace(/\r$/, "").split(parte.separador)[parte.indiceId])));
  return `${ficam.join("\n")}\n`;
}

export async function gerarAmostraCtfb() {
  const mCtfb = await lerManifesto(MANIFESTO_CTFB);
  const mGbif = await lerManifesto(MANIFESTO_GBIF);
  const downloadFauna = mGbif.downloads.find((d) => d.lote === "fauna");
  const arquivos = {};

  const dwca = abrirDwca(await lerOriginal(mCtfb.arquivos[0]));
  const binomios = new Set(Object.keys(ESPECIES_FAUNA));
  const taxons = new Set(TAXONS_EXPLICITOS);
  for (const t of dwca.linhas(dwca.nucleo)) {
    if (t.kingdom === "Animalia" && t.taxonRank === "species" && !t.infraspecificEpithet && binomios.has(`${t.genus} ${t.specificEpithet}`)) {
      taxons.add(t.taxonID);
      if (t.acceptedNameUsageID) taxons.add(t.acceptedNameUsageID);
    }
  }
  const vern = dwca.extensao("VernacularName");
  arquivos["ctfb/meta.xml"] = new TextDecoder().decode(dwca.arquivo("meta.xml"));
  arquivos["ctfb/eml.xml"] = new TextDecoder().decode(dwca.arquivo("eml.xml"));
  arquivos[`ctfb/${dwca.nucleo.arquivo}`] = recortar(dwca, dwca.nucleo, taxons);
  for (const parte of dwca.extensoes) arquivos[`ctfb/${parte.arquivo}`] = recortar(dwca, parte, parte === vern ? new Set([...taxons, ...NOMES_SEM_TAXON]) : new Set());

  const ocorrencias = abrirDwca(await lerOriginal(downloadFauna));
  const escolhidas = new Map();
  for (const r of ocorrencias.linhas(ocorrencias.nucleo)) {
    if (!binomios.has(r.species)) continue;
    const atual = escolhidas.get(r.species);
    if (!atual || r.gbifID.localeCompare(atual.gbifID) < 0) escolhidas.set(r.species, r);
  }
  const ausentes = [...binomios].filter((s) => !escolhidas.has(s));
  if (ausentes.length) throw new Error(`espécie de fauna da amostra ausente do download: ${ausentes.join(", ")}`);
  arquivos["fauna-gbif-taxonomia.tsv"] = `${[CAMPOS_FAUNA, ...[...binomios].map((s) => CAMPOS_FAUNA.map((c) => escolhidas.get(s)[c] ?? ""))].map((l) => l.join("\t")).join("\n")}\n`;

  const manifesto = {
    descricao: "Amostra real e versionada dos nomes populares da fauna (CTFB). Recorte dos originais, sem alteração de conteúdo.",
    gerada_por: "scripts/testes/amostra-ctfb.mjs",
    sha256_com_fim_de_linha: "LF",
    fontes: [
      {
        papel: "fauna: nomes populares (CTFB)",
        nome: mCtfb.fonte.nome,
        versao: mCtfb.versao,
        doi: mCtfb.doi,
        licenca: mCtfb.licenca,
        citacao: mCtfb.citacao,
        obtido_em: mCtfb.obtido_em,
        original: { url: mCtfb.arquivos[0].url, sha256: mCtfb.arquivos[0].sha256 },
        alteracao: "apenas seleção de linhas; meta.xml e eml.xml inteiros; distribution, speciesprofile e resourcerelationship só com o cabeçalho",
        especies: ESPECIES_FAUNA,
        taxons_explicitos: { "60794": "Panthera onca (Onça-pintada), fora da base de fauna" },
        nomes_sem_taxon: { "18627": "nome popular cujo táxon não está no núcleo do CTFB v1.59" },
        taxons_selecionados: [...taxons].sort((a, b) => Number(a) - Number(b)),
      },
      {
        papel: "fauna: classificação atribuída pelo GBIF (referência provisória, sem nomes populares)",
        nome: "GBIF Backbone Taxonomy",
        versao: "2023-08-28",
        doi: "10.15468/39omei",
        licenca: "CC-BY-4.0",
        citacao: "GBIF Secretariat (2023). GBIF Backbone Taxonomy. Checklist dataset https://doi.org/10.15468/39omei",
        obtido_em: downloadFauna.baixado_em,
        original: { url: downloadFauna.link, doi: downloadFauna.doi, sha256: downloadFauna.sha256 },
        alteracao: `só os campos ${CAMPOS_FAUNA.slice(1).join(", ")} da ocorrência de menor gbifID de cada espécie; nenhum dado da ocorrência`,
      },
    ],
    arquivos: Object.fromEntries(Object.entries(arquivos).sort().map(([nome, texto]) => [nome, sha256Lf(texto)])),
  };
  return { arquivos, manifesto };
}

if (import.meta.main) {
  const { arquivos, manifesto } = await gerarAmostraCtfb();
  if (process.argv.includes("--verificar")) {
    const versionado = JSON.parse(await readFile(join(PASTA_AMOSTRA_CTFB, "manifesto.json"), "utf8"));
    const diferentes = Object.keys({ ...versionado.arquivos, ...manifesto.arquivos }).filter((f) => versionado.arquivos[f] !== manifesto.arquivos[f]);
    for (const f of Object.keys(arquivos)) {
      if (sha256Lf(await readFile(join(PASTA_AMOSTRA_CTFB, f), "utf8")) !== manifesto.arquivos[f] && !diferentes.includes(f)) diferentes.push(f);
    }
    if (diferentes.length) throw new Error(`amostra versionada difere da gerada: ${diferentes.join(", ")}`);
    console.log(`amostra conferida: ${Object.keys(arquivos).length} arquivos idênticos aos gerados dos originais`);
  } else {
    for (const [nome, texto] of Object.entries(arquivos)) {
      await mkdir(join(PASTA_AMOSTRA_CTFB, nome, ".."), { recursive: true });
      await writeFile(join(PASTA_AMOSTRA_CTFB, nome), texto);
    }
    await writeFile(join(PASTA_AMOSTRA_CTFB, "manifesto.json"), `${JSON.stringify(manifesto, null, 2)}\n`);
    console.log(`amostra gerada em ${PASTA_AMOSTRA_CTFB}: ${manifesto.fontes[0].taxons_selecionados.length} táxons do CTFB, ${Object.keys(ESPECIES_FAUNA).length} espécies de fauna`);
    for (const [nome, h] of Object.entries(manifesto.arquivos)) console.log(`  ${h.slice(0, 12)}  ${nome}  ${arquivos[nome].length} B`);
  }
}
