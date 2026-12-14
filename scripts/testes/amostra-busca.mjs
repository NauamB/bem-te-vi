// Amostra REAL e versionada para os testes da consulta de espécies (Fase 12.1.1).
//
//   node scripts/testes/amostra-busca.mjs             gera tests/banco/fixtures/amostra-busca/ a partir dos originais
//   node scripts/testes/amostra-busca.mjs --verificar confere se a amostra versionada é exatamente a gerada hoje
//
// Origem: os arquivos originais já baixados em dados/originais/ (conferidos pelo SHA-256 dos manifestos de
// dados/referencias/). Nenhum acesso à rede, ao banco local ou ao Supabase.
//
// - Flora e Funga do Brasil (CC BY 4.0): recorte do DwC-A. Linhas copiadas sem alteração; só se escolhem quais
//   linhas entram, pelas regras de SELECAO_FLORA. meta.xml e eml.xml vão inteiros (o eml traz a licença).
// - Fauna: só os campos de classificação que o GBIF atribuiu (GBIF Backbone Taxonomy, CC BY 4.0) a uma ocorrência
//   de cada espécie do download de fauna. Nenhum dado da ocorrência (local, data, coletor) é copiado; o gbifID
//   fica só como proveniência.
//
// O SHA-256 de cada arquivo da amostra é calculado com fim de linha LF, para não depender do core.autocrlf do Git.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrirDwca } from "../ingestao/dwca.mjs";
import { caminhoLocal, lerManifesto, RAIZ, sha256 } from "../ingestao/manifesto.mjs";
import { normalizarBusca } from "../ingestao/texto.mjs";

export const PASTA_AMOSTRA = join(RAIZ, "tests", "banco", "fixtures", "amostra-busca");
const MANIFESTO_FLORA = join(RAIZ, "dados", "referencias", "flora-funga-brasil.json");
const MANIFESTO_GBIF = join(RAIZ, "dados", "referencias", "gbif-downloads.json");

// Regras de seleção (sobre o nome popular normalizado por normalizarBusca, a mesma função da carga).
export const SELECAO_FLORA = {
  todos_com_prefixo: ["ipe-roxo", "pequi", "tuiuiu", "lambari"],
  primeiros_com_nome_exato: { desconhecido: 3, eucalipto: 3 },
  primeiros_com_palavra_no_meio: { roxo: 3 },
  // Os quatro nomes populares auditados em 30/11/2026 (registros 4499, 10031, 17105 e 17893 do banco local), para os
  // testes da camada de nomes tratados.
  taxons_explicitos: ["21701", "86838", "624126", "623952"],
  regra: "táxons ordenados pelo taxonID numérico; entram também os nomes aceitos dos sinônimos escolhidos",
};
export const ESPECIES_FAUNA = ["Astyanax bimaculatus", "Hoplias malabaricus"];
const CAMPOS_FAUNA = ["gbifID", "species", "speciesKey", "kingdom", "phylum", "class", "order", "family", "genus"];

export const sha256Lf = (texto) => createHash("sha256").update(texto.replace(/\r\n/g, "\n")).digest("hex");
const porTaxonId = (a, b) => Number(a) - Number(b) || a.localeCompare(b);

async function lerOriginal(arquivo) {
  const dados = await readFile(caminhoLocal(arquivo)).catch(() => null);
  if (!dados) throw new Error(`${arquivo.caminho_local} ausente: baixe a fonte antes (npm run taxonomia:baixar / npm run gbif)`);
  if (sha256(dados) !== arquivo.sha256) throw new Error(`${arquivo.caminho_local}: SHA-256 difere do manifesto`);
  return dados;
}

function selecionarFlora(dwca) {
  const vern = dwca.extensao("VernacularName");
  const prefixos = new Set();
  const exatos = Object.fromEntries(Object.keys(SELECAO_FLORA.primeiros_com_nome_exato).map((t) => [t, new Set()]));
  const meio = Object.fromEntries(Object.keys(SELECAO_FLORA.primeiros_com_palavra_no_meio).map((t) => [t, new Set()]));
  for (const v of dwca.linhas(vern)) {
    const chave = normalizarBusca(v.vernacularName);
    if (SELECAO_FLORA.todos_com_prefixo.some((p) => chave.startsWith(p))) prefixos.add(v.id);
    if (chave in exatos) exatos[chave].add(v.id);
    for (const palavra of Object.keys(meio)) if (new RegExp(`[ -]${palavra}(\\b|$)`).test(chave) && !chave.startsWith(palavra)) meio[palavra].add(v.id);
  }
  const ids = new Set([...prefixos, ...SELECAO_FLORA.taxons_explicitos]);
  for (const [t, n] of Object.entries(SELECAO_FLORA.primeiros_com_nome_exato)) [...exatos[t]].sort(porTaxonId).slice(0, n).forEach((id) => ids.add(id));
  for (const [t, n] of Object.entries(SELECAO_FLORA.primeiros_com_palavra_no_meio)) [...meio[t]].sort(porTaxonId).slice(0, n).forEach((id) => ids.add(id));
  for (const t of dwca.linhas(dwca.nucleo)) if (ids.has(t.taxonID) && t.acceptedNameUsageID && t.acceptedNameUsageID !== t.taxonID) ids.add(t.acceptedNameUsageID);
  return ids;
}

// Recorte de um arquivo do pacote: cabeçalho e linhas cujo identificador está em `ids`, byte a byte como no original.
function recortar(dwca, parte, ids) {
  const texto = new TextDecoder("utf-8", { fatal: true }).decode(dwca.arquivo(parte.arquivo));
  const linhas = texto.split("\n");
  const ficam = linhas.filter((l, i) => i < parte.cabecalho || (l !== "" && ids.has(l.replace(/\r$/, "").split(parte.separador)[parte.indiceId])));
  return `${ficam.join("\n")}\n`;
}

export async function gerarAmostra() {
  const mFlora = await lerManifesto(MANIFESTO_FLORA);
  const mGbif = await lerManifesto(MANIFESTO_GBIF);
  const downloadFauna = mGbif.downloads.find((d) => d.lote === "fauna");
  const arquivos = {};

  const dwca = abrirDwca(await lerOriginal(mFlora.arquivos[0]));
  const ids = selecionarFlora(dwca);
  arquivos["flora-funga/meta.xml"] = new TextDecoder().decode(dwca.arquivo("meta.xml"));
  arquivos["flora-funga/eml.xml"] = new TextDecoder().decode(dwca.arquivo("eml.xml"));
  for (const parte of [dwca.nucleo, ...dwca.extensoes]) arquivos[`flora-funga/${parte.arquivo}`] = recortar(dwca, parte, ids);

  const ocorrencias = abrirDwca(await lerOriginal(downloadFauna));
  const escolhidas = new Map();
  for (const r of ocorrencias.linhas(ocorrencias.nucleo)) {
    if (!ESPECIES_FAUNA.includes(r.species)) continue;
    const atual = escolhidas.get(r.species);
    if (!atual || r.gbifID.localeCompare(atual.gbifID) < 0) escolhidas.set(r.species, r);
  }
  if (escolhidas.size !== ESPECIES_FAUNA.length) throw new Error("espécie de fauna da amostra ausente do download");
  arquivos["fauna-gbif-taxonomia.tsv"] = `${[CAMPOS_FAUNA, ...ESPECIES_FAUNA.map((s) => CAMPOS_FAUNA.map((c) => escolhidas.get(s)[c] ?? ""))].map((l) => l.join("\t")).join("\n")}\n`;

  const manifesto = {
    descricao: "Amostra real e versionada da consulta de espécies (Fase 12.1.1). Recorte dos originais, sem alteração de conteúdo.",
    gerada_por: "scripts/testes/amostra-busca.mjs",
    sha256_com_fim_de_linha: "LF",
    fontes: [
      {
        papel: "flora e fungos: nomes científicos, sinônimos e nomes populares",
        nome: mFlora.fonte.nome,
        versao: mFlora.versao,
        doi: mFlora.doi,
        licenca: mFlora.licenca,
        citacao: mFlora.citacao,
        obtido_em: mFlora.obtido_em,
        original: { url: mFlora.arquivos[0].url, sha256: mFlora.arquivos[0].sha256 },
        alteracao: "apenas seleção de linhas; meta.xml e eml.xml inteiros",
        selecao: SELECAO_FLORA,
        taxons_selecionados: [...ids].sort(porTaxonId),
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
        especies: ESPECIES_FAUNA,
      },
    ],
    arquivos: Object.fromEntries(Object.entries(arquivos).sort().map(([nome, texto]) => [nome, sha256Lf(texto)])),
  };
  return { arquivos, manifesto };
}

if (import.meta.main) {
  const { arquivos, manifesto } = await gerarAmostra();
  if (process.argv.includes("--verificar")) {
    const versionado = JSON.parse(await readFile(join(PASTA_AMOSTRA, "manifesto.json"), "utf8"));
    const diferentes = Object.keys({ ...versionado.arquivos, ...manifesto.arquivos }).filter((f) => versionado.arquivos[f] !== manifesto.arquivos[f]);
    for (const f of Object.keys(arquivos)) {
      if (sha256Lf(await readFile(join(PASTA_AMOSTRA, f), "utf8")) !== manifesto.arquivos[f] && !diferentes.includes(f)) diferentes.push(f);
    }
    if (diferentes.length) throw new Error(`amostra versionada difere da gerada: ${diferentes.join(", ")}`);
    console.log(`amostra conferida: ${Object.keys(arquivos).length} arquivos idênticos aos gerados dos originais`);
  } else {
    for (const [nome, texto] of Object.entries(arquivos)) {
      await mkdir(join(PASTA_AMOSTRA, nome, ".."), { recursive: true });
      await writeFile(join(PASTA_AMOSTRA, nome), texto);
    }
    await writeFile(join(PASTA_AMOSTRA, "manifesto.json"), `${JSON.stringify(manifesto, null, 2)}\n`);
    console.log(`amostra gerada em ${PASTA_AMOSTRA}: ${manifesto.fontes[0].taxons_selecionados.length} táxons de flora, ${ESPECIES_FAUNA.length} espécies de fauna`);
    for (const [nome, h] of Object.entries(manifesto.arquivos)) console.log(`  ${h.slice(0, 12)}  ${nome}  ${arquivos[nome].length} B`);
  }
}
