// Etapa 2.2 — regra formal de divulgação geográfica (scripts/banco/sensibilidade.mjs) e atualização incremental da Flora
// e Funga (scripts/ingestao/flora-funga-atualizacao.mjs). Bancos PGlite em memória com dados SINTÉTICOS.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { strToU8, zipSync } from "fflate";
import * as v1 from "../../lib/api/v1.ts";
import { auditarBase } from "../../scripts/auditoria/base-taxonomica.mjs";
import { aplicarRegra, reverterRegra } from "../../scripts/banco/sensibilidade.mjs";
import { carregarFloraFunga, lerPacoteFloraFunga, MANIFESTO } from "../../scripts/ingestao/flora-funga.mjs";
import { aplicarAtualizacao, lerVigente, planejarAtualizacao, reverterAtualizacao } from "../../scripts/ingestao/flora-funga-atualizacao.mjs";
import { lerManifesto } from "../../scripts/ingestao/manifesto.mjs";
import { PASTA_AMOSTRA } from "../../scripts/testes/amostra-busca.mjs";
import { criarBanco } from "./apoio.mjs";

const md5 = async (db, sql) => (await db.query(`select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from (${sql}) x`)).rows[0].h;

describe("regra de divulgação geográfica (lista nacional + IUCN, só município)", () => {
  let db;
  let ocorrenciasAntes;
  before(async () => {
    db = await criarBanco({ sinteticos: true });
    ocorrenciasAntes = await md5(db, "select id, protecao, celula_x10, celula_y10, ano from publico.ocorrencia_celula");
    // Lista nacional SINTÉTICA: a espécie comum (com registros em célula) passa a VU.
    await db.exec(`
      update protegido.especie set reino = 'Animalia' where nome = 'Sinteticus communis';
      insert into protegido.fonte (codigo, nome, papel, url) values ('mma-especies-ameacadas', '[SINTÉTICO] MMA', 'conservacao', 'https://teste.invalid');
      insert into protegido.lote (fonte_codigo, descricao, versao_fonte, versao_conector, obtido_em) values ('mma-especies-ameacadas', '[SINTÉTICO] lista', '[SINTÉTICO] Portaria 1/2026', 'mma@1', now());
      insert into protegido.licenca_do_lote (lote_id, licenca, evidencia) select id, 'CC-BY-4.0', '[SINTÉTICO]' from protegido.lote where fonte_codigo = 'mma-especies-ameacadas';
      insert into protegido.avaliacao_nacional_recebida (lote_id, linha, grupo_lista, nome_recebido, nome_normalizado, categoria, nova_inclusao, ato_normativo, ato_publicado_em)
        select id, 1, 'fauna', 'Sinteticus communis', 'Sinteticus communis', 'VU', false, '[SINTÉTICO] Portaria 1/2026', '2026-01-02' from protegido.lote where fonte_codigo = 'mma-especies-ameacadas';`);
  });
  after(() => db?.close());

  const comum = async () => Number((await db.query("select id from protegido.especie where nome = 'Sinteticus communis'")).rows[0].id);

  test("antes da regra, a espécie ameaçada só na lista nacional aparece em célula de 0,1°", async () => {
    const r = await db.query("select count(*) filter (where protecao = 'celula_0_1_grau')::int as celula from publico.ocorrencia where especie_id = $1", [await comum()]);
    assert.ok(r.rows[0].celula > 0);
  });

  test("aplicar: regra v1 registrada (global e nacional); a espécie VU nacional passa a só município, sem célula", async () => {
    const r = await aplicarRegra(db, { decididoEm: "2026-12-07T12:00:00Z" });
    assert.deepEqual(r, { listas: 1, inseridas: 1, retiradas: 0 });
    const regras = (await db.query("select versao, escopo, categorias, nivel from protegido.regra_divulgacao order by escopo")).rows;
    assert.deepEqual(regras, [
      { versao: 1, escopo: "global", categorias: ["CR", "CR (PE)", "EN", "VU"], nivel: "municipio" },
      { versao: 1, escopo: "nacional", categorias: ["CR", "CR (PE)", "EN", "VU"], nivel: "municipio" },
    ]);
    const o = (await db.query("select protecao, count(*)::int as n from publico.ocorrencia where especie_id = $1 group by 1", [await comum()])).rows;
    assert.deepEqual(o.map((x) => x.protecao), ["municipio"]);
    assert.equal((await db.query("select count(*)::int as n from publico.ocorrencia_celula where especie_id = $1 and celula_x10 is not null", [await comum()])).rows[0].n, 0);
  });

  test("proteção separa escopo, categoria, fonte, versão, ato, data e regra; a categoria global não é exposta", async () => {
    const p = (await db.query("select escopo, categoria_nacional, versao_fonte, ato_normativo, data_ato::text, regra_versao, nivel_divulgacao from publico.protecao_especie where especie_id = $1", [await comum()])).rows;
    assert.deepEqual(p, [{ escopo: "nacional", categoria_nacional: "VU", versao_fonte: "[SINTÉTICO] Portaria 1/2026", ato_normativo: "[SINTÉTICO] Portaria 1/2026", data_ato: "2026-01-02", regra_versao: 1, nivel_divulgacao: "municipio" }]);
    const globais = (await db.query("select distinct categoria_nacional from publico.protecao_especie where escopo = 'global'")).rows;
    for (const g of globais) assert.equal(g.categoria_nacional, null);
    assert.deepEqual((await db.query("select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as legivel")).rows, [{ legivel: false }]);
    assert.deepEqual((await db.query("select has_table_privilege('bemtevi_leitura', 'publico.protecao_especie', 'SELECT') as legivel")).rows, [{ legivel: true }]);
  });

  test("idempotente; a regra é somente inserção; reverter devolve as ocorrências ao estado anterior", async () => {
    assert.deepEqual(await aplicarRegra(db), { listas: 0, inseridas: 0, retiradas: 0 });
    await assert.rejects(db.query("update protegido.regra_divulgacao set nivel = 'municipio'"), /somente inserção/);
    const r = await reverterRegra(db);
    assert.deepEqual(r, { sensiveis: 1, listas: 1, regras: 2 });
    assert.equal(await md5(db, "select id, protecao, celula_x10, celula_y10, ano from publico.ocorrencia_celula"), ocorrenciasAntes);
  });
});

// Linha do taxon.txt da Flora e Funga (26 colunas do meta.xml).
function taxon({ id, nome, autor = "Teste", genero, epiteto, rank = "ESPECIE", status = "NOME_ACEITO", aceito = "" }) {
  const c = Array(26).fill("");
  Object.assign(c, { 0: id, 1: id, 2: aceito, 5: `${nome} ${autor}`, 11: "Plantae", 12: "Tracheophyta", 13: "Magnoliopsida", 14: "Sinteticales", 15: "Sinteticaceae", 16: genero, 17: epiteto, 19: rank, 20: autor, 21: status });
  return c.join("\t");
}
const V1 = [
  taxon({ id: "901", nome: "Sinteticus florens", genero: "Sinteticus", epiteto: "florens" }),
  taxon({ id: "902", nome: "Sinteticus velhus", genero: "Sinteticus", epiteto: "velhus" }),
  taxon({ id: "903", nome: "Sinteticus antiquus", genero: "Sinteticus", epiteto: "antiquus", status: "SINONIMO", aceito: "902" }),
  taxon({ id: "904", nome: "Sinteticus erratus", genero: "Sinteticus", epiteto: "erratus" }),
  taxon({ id: "905", nome: "Sinteticus removendus", genero: "Sinteticus", epiteto: "removendus" }),
];
const V2 = [
  V1[0],
  taxon({ id: "902", nome: "Sinteticus velhus", genero: "Sinteticus", epiteto: "velhus", status: "SINONIMO", aceito: "906" }),
  V1[2],
  taxon({ id: "904", nome: "Sinteticus erratum", genero: "Sinteticus", epiteto: "erratum" }),
  taxon({ id: "906", nome: "Novogenus velhus", genero: "Novogenus", epiteto: "velhus" }),
  taxon({ id: "907", nome: "Sinteticus novus", genero: "Sinteticus", epiteto: "novus", status: "SINONIMO", aceito: "901" }),
];
const VERN1 = ["901\t[SINTÉTICO] flor-um\tPORTUGUES\t", "902\t[SINTÉTICO] velha\tPORTUGUES\t"];
const VERN2 = [...VERN1, "901\t[SINTÉTICO] flor-nova\tPORTUGUES\t"];

describe("atualização incremental da Flora e Funga (versão sintética 1 → 2)", () => {
  let db;
  let fixture;
  let manifesto;
  let ids;
  let antes;
  let resultado;
  const pacote = (taxa, vern) =>
    lerPacoteFloraFunga(zipSync({
      "meta.xml": strToU8(fixture["meta.xml"]), "eml.xml": strToU8(fixture["eml.xml"]),
      "taxon.txt": strToU8([fixture["taxon.txt"].split(/\r?\n/)[0], ...taxa].join("\n") + "\n"),
      "vernacularname.txt": strToU8(["id\tvernacularName\tlanguage\tlocality", ...vern].join("\n") + "\n"),
      "distribution.txt": strToU8("id\tlocationID\tcountryCode\testablishmentMeans\toccurrenceRemarks\n"),
      "speciesprofile.txt": strToU8("id\tlifeForm\thabitat\n"),
      "reference.txt": strToU8(fixture["reference.txt"].split(/\r?\n/)[0] + "\n"),
      "resourcerelationship.txt": strToU8(fixture["resourcerelationship.txt"].split(/\r?\n/)[0] + "\n"),
      "typesandspecimen.txt": strToU8(fixture["typesandspecimen.txt"].split(/\r?\n/)[0] + "\n"),
    }));
  const especie = async (nome) => (await db.query("select id::int as id from protegido.especie where nome = $1", [nome])).rows[0]?.id;
  const tabelas = ["especie", "nome_cientifico", "nome_recebido", "nome_popular_recebido", "lote"];
  const retrato = async () => {
    const r = {};
    for (const t of tabelas) r[t] = await md5(db, `select * from protegido.${t}`);
    r.indice = await md5(db, "select especie_id, tipo, chave, posicao from protegido.indice_busca");
    r.populares = await md5(db, "select especie_id, nome, metodo_associacao from publico.nome_popular");
    return r;
  };

  before(async () => {
    fixture = {};
    for (const f of ["meta.xml", "eml.xml", "taxon.txt", "reference.txt", "resourcerelationship.txt", "typesandspecimen.txt"]) fixture[f] = await readFile(join(PASTA_AMOSTRA, "flora-funga", f), "utf8");
    manifesto = await lerManifesto(MANIFESTO);
    db = await criarBanco();
    await carregarFloraFunga(db, { manifesto: { ...manifesto, descricao: "[SINTÉTICO] versão 1" }, ...pacote(V1, VERN1) });
    ids = (await db.query("select id::int as id, nome from protegido.especie order by id")).rows;
    antes = await retrato();
  });
  after(() => db?.close());

  test("planejamento: novos, alterados (com os campos), removidos e nomes populares novos, por taxonID", async () => {
    const { vigente, populares } = await lerVigente(db);
    const p = planejarAtualizacao(vigente, populares, pacote(V2, VERN2));
    assert.deepEqual(p.adicionados.map((t) => t.taxonID), ["906", "907"]);
    assert.deepEqual(p.alterados.map((x) => `${x.taxon.taxonID}:${x.campos.join(",")}`), ["902:status,accepted_name_usage_id", "904:nome,especifico"]);
    assert.deepEqual(p.removidos, ["905"]);
    assert.deepEqual(p.popularesNovos.map((x) => x.nome), ["[SINTÉTICO] flor-nova"]);
  });

  test("aplicar: só a espécie nova entra; ids existentes preservados; sem duplicar", async () => {
    resultado = await aplicarAtualizacao(db, pacote(V2, VERN2), { ...manifesto, versao: "v-sintetica-2" });
    assert.equal(resultado.situacao, "aplicada");
    assert.equal(resultado.especies_novas, 1);
    const depois = (await db.query("select id::int as id, nome from protegido.especie order by id")).rows;
    assert.deepEqual(depois.slice(0, ids.length).map((e) => e.id), ids.map((e) => e.id));
    assert.equal(depois.length, ids.length + 1);
  });

  test("aceito que passou a sinônimo: espécie substituída (id preservado) aponta para a nova; nomes e nome popular seguem", async () => {
    const velha = ids.find((e) => e.nome === "Sinteticus velhus").id;
    const nova = await especie("Novogenus velhus");
    assert.deepEqual((await db.query("select especie_id::int as e, substituta_id::int as s from publico.especie_substituida")).rows, [{ e: velha, s: nova }]);
    const nomes = (await db.query("select nome_canonico, status from protegido.nome_cientifico where especie_id = $1 order by nome_canonico", [nova])).rows;
    assert.deepEqual(nomes, [
      { nome_canonico: "Novogenus velhus", status: "aceito" },
      { nome_canonico: "Sinteticus antiquus", status: "sinonimo" },
      { nome_canonico: "Sinteticus velhus", status: "sinonimo" },
    ]);
    assert.deepEqual((await db.query("select nome, metodo_associacao from publico.nome_popular where especie_id = $1", [nova])).rows, [{ nome: "[SINTÉTICO] velha", metodo_associacao: "taxon_id_sinonimo" }]);
    assert.equal((await db.query("select count(*)::int as n from protegido.nome_cientifico where especie_id = $1", [velha])).rows[0].n, 0);
  });

  test("nome corrigido: a mesma espécie (mesmo id) passa a ter o nome novo, e a busca o encontra", async () => {
    const id = ids.find((e) => e.nome === "Sinteticus erratus").id;
    assert.equal(await especie("Sinteticus erratum"), id);
    assert.deepEqual((await db.query("select especie_id::int as e from publico.busca where chave = 'sinteticus erratum'")).rows, [{ e: id }]);
  });

  test("removido na fonte: registrado, nunca apagado; nome popular novo com a procedência do lote novo", async () => {
    assert.equal(await especie("Sinteticus removendus"), ids.find((e) => e.nome === "Sinteticus removendus").id);
    assert.deepEqual((await db.query("select tipo from protegido.atualizacao_referencia where taxon_id = '905'")).rows, [{ tipo: "removido_na_fonte" }]);
    const n = (await db.query("select versao_fonte, metodo_associacao from publico.nome_popular where nome = '[SINTÉTICO] flor-nova'")).rows;
    assert.deepEqual(n, [{ versao_fonte: "v-sintetica-2", metodo_associacao: "taxon_id_aceito" }]);
  });

  test("auditoria sem falhas depois da atualização", async () => {
    const r = await auditarBase(async (sql, p = []) => (await db.query(sql, p)).rows);
    assert.deepEqual(r.verificacoes.filter((x) => x.situacao === "falha").map((x) => `${x.id}: ${JSON.stringify(x.amostra)}`), []);
  });

  test("idempotente: a mesma versão de novo não faz nada, e não resta diferença entre o banco e o arquivo novo", async () => {
    assert.equal((await aplicarAtualizacao(db, pacote(V2, VERN2), { ...manifesto, versao: "v-sintetica-2" })).situacao, "ja_aplicada");
    const { vigente, populares } = await lerVigente(db);
    const p = planejarAtualizacao(vigente, populares, pacote(V2, VERN2));
    assert.deepEqual([p.adicionados.length, p.alterados.length, p.popularesNovos.length], [0, 0, 0]);
  });

  test("Etapa 3 — API: o perfil da espécie substituída aponta a substituta; a busca pelo nome antigo leva a ela, como sinônimo", async () => {
    const consultar = async (sql, p = []) => (await db.query(sql, p)).rows;
    const velha = ids.find((e) => e.nome === "Sinteticus velhus").id;
    const nova = await especie("Novogenus velhus");
    const perfil = (await (await v1.rotaEspecie(String(velha), new URLSearchParams(), consultar)).json()).dados.especie;
    assert.deepEqual(
      { id: perfil.substituicao.substituta_id, nome: perfil.substituicao.substituta_nome, fonte: perfil.substituicao.fonte, versao: perfil.substituicao.versao_fonte },
      { id: nova, nome: "Novogenus velhus", fonte: "flora-funga-brasil", versao: "v-sintetica-2" },
    );
    assert.equal(perfil.ocorrencias_publicas, 0);
    const busca = (await (await v1.rotaEspecies(new URLSearchParams({ q: "Sinteticus velhus" }), consultar)).json()).dados.especies;
    assert.deepEqual(busca.map((x) => `${x.id}|${x.tipo_encontrado}|${x.origem_nome.fonte}`), [`${nova}|sinonimo|flora-funga-brasil`]);
    const perfilNova = (await (await v1.rotaEspecie(String(nova), new URLSearchParams(), consultar)).json()).dados.especie;
    assert.equal(perfilNova.substituicao, null);
    // Decisão 3: a espécie atual informa o nome anteriormente aceito, a versão em que era aceito e a fonte.
    assert.deepEqual(perfilNova.nomes_anteriores.map((a) => `${a.especie_id}|${a.nome}|${a.aceito_ate}|${a.fonte}|${a.versao_fonte}`), [`${velha}|Sinteticus velhus|${manifesto.versao}|flora-funga-brasil|v-sintetica-2`]);
    assert.deepEqual(perfil.nomes_anteriores, []);
    assert.ok(perfilNova.nomes_cientificos.some((n) => n.nome.startsWith("Sinteticus velhus") && n.status === "sinonimo"));
    assert.deepEqual([perfilNova.classificacao_vigente.referencia, perfilNova.classificacao_vigente.provisoria], ["flora-funga-brasil", false]);
  });

  test("reverter: o banco volta ao retrato de antes (nomes, espécies, originais, índice e nomes populares)", async () => {
    await assert.rejects(reverterAtualizacao(db, 1), /não é uma atualização/);
    const r = await reverterAtualizacao(db, resultado.lote);
    assert.equal(r.especies, 1);
    assert.deepEqual(await retrato(), antes);
  });
});
