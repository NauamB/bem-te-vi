// "Conhecendo a espécie" (lib/modulos/taxonomia/conhecer.ts): a entrada do arquivo de enriquecimento só vale para a
// MESMA espécie (referência + identificador do táxon + nome científico idêntico); espécie sensível nunca recebe foto.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { ARQUIVO_CURADORIA, ARQUIVO_ENRIQUECIMENTO, conhecerEspecie } from "../../lib/modulos/taxonomia/conhecer.ts";

const FOTO = { url: "https://upload.wikimedia.org/x/960px-a.jpg", largura: 960, altura: 720, pagina: "https://commons.wikimedia.org/wiki/File:a.jpg", titulo: "a", autor: "Autora", licenca: "CC BY 4.0", licenca_url: "https://creativecommons.org/licenses/by/4.0/deed.pt-br", fonte: "wikimedia-commons", tipo: "fotografia", vinculo: "v" };
const ARQUIVO = Promise.resolve({
  gerado_em: "2026-12-21",
  especies: { "flora-funga-brasil:123": { nome: "Hymenaea courbaril", gbif: "2950750", wikidata: "Q1", imagens: [FOTO], descricao: null, fauna: null } },
});

test("mesma referência, identificador e nome: devolve fotos, item e data da consulta", async () => {
  const c = await conhecerEspecie({ referencia: "flora-funga-brasil", taxon_id: "123", nome: "Hymenaea courbaril", sensivel: false }, ARQUIVO);
  assert.equal(c.disponivel, true);
  assert.equal(c.consultado_em, "2026-12-21");
  assert.equal(c.imagens.length, 1);
  assert.equal(c.wikidata, "Q1");
});

test("nome diferente com o mesmo identificador: nada é mostrado", async () => {
  const c = await conhecerEspecie({ referencia: "flora-funga-brasil", taxon_id: "123", nome: "Hymenaea stigonocarpa", sensivel: false }, ARQUIVO);
  assert.deepEqual([c.imagens, c.descricao, c.fauna, c.gbif], [[], null, null, null]);
});

test("outra referência com o mesmo identificador: nada é mostrado", async () => {
  const c = await conhecerEspecie({ referencia: "gbif-taxonomia", taxon_id: "123", nome: "Hymenaea courbaril", sensivel: false }, ARQUIVO);
  assert.equal(c.imagens.length, 0);
});

test("espécie sensível: nunca foto de observação (iNaturalist); arquivo do Commons conferido continua", async () => {
  const arquivo = Promise.resolve({ gerado_em: "2026-12-21", especies: { "ctfb:1": { nome: "Panthera onca", gbif: "5219426", wikidata: "Q35694", imagens: [FOTO, { ...FOTO, url: "https://inaturalist-open-data.s3.amazonaws.com/photos/1/large.jpg", fonte: "inaturalist" }], descricao: null, fauna: null } } });
  const c = await conhecerEspecie({ referencia: "ctfb", taxon_id: "1", nome: "Panthera onca", sensivel: true }, arquivo);
  assert.deepEqual(c.imagens.map((i) => i.fonte), ["wikimedia-commons"]);
  const naoSensivel = await conhecerEspecie({ referencia: "ctfb", taxon_id: "1", nome: "Panthera onca", sensivel: false }, arquivo);
  assert.equal(naoSensivel.imagens.length, 2);
});

test("arquivo ausente: disponivel = false (a interface diz que as fontes não foram consultadas)", async () => {
  const c = await conhecerEspecie({ referencia: "flora-funga-brasil", taxon_id: "123", nome: "Hymenaea courbaril", sensivel: false }, Promise.resolve(null));
  assert.equal(c.disponivel, false);
});

// O arquivo versionado: toda imagem com licença aberta aceita (nunca NC/ND), autor, página de origem e miniatura em
// tamanho padrão da fonte; toda descrição com licença e endereço; nenhuma foto repetida entre espécies.
test("arquivo de enriquecimento versionado: licenças, créditos e unicidade das fotos", async () => {
  const a = JSON.parse(await readFile(ARQUIVO_ENRIQUECIMENTO, "utf8"));
  const vistas = new Map();
  for (const [chave, e] of Object.entries(a.especies)) {
    assert.match(chave, /^(flora-funga-brasil|ctfb|gbif-taxonomia):.+$/);
    for (const i of e.imagens) {
      assert.match(i.licenca, /^(CC0 1\.0|Domínio público|CC BY \d\.\d|CC BY-SA \d\.\d)$/, `${chave}: ${i.licenca}`);
      assert.ok(i.autor && i.pagina && i.licenca_url, chave);
      assert.match(i.url, /^https:\/\/(upload\.wikimedia\.org\/wikipedia\/commons\/thumb\/.+\/(960|500)px-|inaturalist-open-data\.s3\.amazonaws\.com\/photos\/\d+\/large\.)/, chave);
      assert.ok(!vistas.has(i.url), `${chave}: foto repetida (${vistas.get(i.url)})`);
      vistas.set(i.url, chave);
    }
    if (e.descricao) {
      assert.equal(e.descricao.licenca, "CC BY-SA 4.0");
      assert.match(e.descricao.url, /^https:\/\/pt\.wikipedia\.org\/wiki\//);
    }
    if (e.fauna) assert.equal(e.fauna.licenca, "CC BY 4.0");
  }
});

// Curadoria (lib/conteudo/enriquecimento/curadoria.json): imagem aprovada uma a uma vale só para a MESMA espécie, vem
// antes das automáticas, sem repetir, e leva o local e a condição de cativeiro; nunca é de observação do iNaturalist.
const CURADA = {
  ...FOTO, url: "https://upload.wikimedia.org/wikipedia/commons/thumb/c/ca/x.jpg/960px-x.jpg", especie: { referencia: "ctfb", taxon_id: "1", nome: "Panthera onca" },
  cativeiro: true, local: "Zoológico X", identificacao: "P180 = Q35694", aprovacao: { em: "2026-12-22", por: "responsável" },
};
test("curadoria: só a mesma espécie, antes das automáticas, com cativeiro e data da aprovação", async () => {
  const arquivo = Promise.resolve({ gerado_em: "2026-12-22", especies: { "ctfb:1": { nome: "Panthera onca", gbif: "5219426", wikidata: "Q35694", imagens: [FOTO], descricao: null, fauna: null } } });
  const curadas = Promise.resolve({ imagens: [CURADA] });
  const c = await conhecerEspecie({ referencia: "ctfb", taxon_id: "1", nome: "Panthera onca", sensivel: true }, arquivo, curadas);
  assert.deepEqual(c.imagens.map((i) => i.url), [CURADA.url, FOTO.url]);
  assert.deepEqual(c.imagens[0].curadoria, { cativeiro: true, local: "Zoológico X", aprovada_em: "2026-12-22" });
  assert.match(c.imagens[0].vinculo, /revisão humana em 22\/12\/2026/);
  assert.equal("especie" in c.imagens[0] || "aprovacao" in c.imagens[0], false);
  const outra = await conhecerEspecie({ referencia: "ctfb", taxon_id: "1", nome: "Panthera leo", sensivel: false }, arquivo, curadas);
  assert.equal(outra.imagens.length, 0);
  // Sem entrada no enriquecimento automático, a curada aparece sozinha.
  const so = await conhecerEspecie({ referencia: "ctfb", taxon_id: "1", nome: "Panthera onca", sensivel: true }, Promise.resolve({ gerado_em: "x", especies: {} }), curadas);
  assert.deepEqual(so.imagens.map((i) => i.url), [CURADA.url]);
  const inat = await conhecerEspecie({ referencia: "ctfb", taxon_id: "1", nome: "Panthera onca", sensivel: true }, arquivo, Promise.resolve({ imagens: [{ ...CURADA, fonte: "inaturalist" }] }));
  assert.deepEqual(inat.imagens.map((i) => i.url), [FOTO.url]);
});

test("arquivo de curadoria versionado: aprovação, conferência, licença aberta e sem repetir foto automática", async () => {
  const c = JSON.parse(await readFile(ARQUIVO_CURADORIA, "utf8"));
  const a = JSON.parse(await readFile(ARQUIVO_ENRIQUECIMENTO, "utf8"));
  const automaticas = new Set(Object.values(a.especies).flatMap((e) => e.imagens.map((i) => i.url)));
  for (const i of c.imagens) {
    assert.ok(i.especie.referencia && i.especie.taxon_id && i.especie.nome);
    assert.match(i.licenca, /^(CC0 1\.0|Domínio público|CC BY \d\.\d|CC BY-SA \d\.\d)$/);
    assert.ok(i.autor && i.pagina && i.licenca_url && i.identificacao && i.aprovacao?.em && i.aprovacao?.por);
    assert.equal(i.fonte, "wikimedia-commons");
    assert.match(i.url, /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/thumb\/.+\/(960|500)px-/);
    assert.equal(i.conferencia.coordenadas_na_pagina || i.conferencia.gps_no_exif || i.conferencia.coordenadas_nos_dados_estruturados, false);
    assert.ok(!automaticas.has(i.url), `${i.especie.nome}: já está entre as automáticas`);
  }
});
