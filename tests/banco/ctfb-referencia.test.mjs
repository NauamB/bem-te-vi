// Etapas 2.1 e 2.2 — referência da fauna pelo CTFB (recorte MT; migração 20261207120000), com um pacote DwC-A SINTÉTICO que cobre cada
// caso do planejamento: espécie nova, já na base (associação da migração 18), conflito por sinônimo (com e sem
// confirmação do COL XR), binômio ambíguo, espécie fora de MT, ponte do COL XR por nome exato e resposta aproximada
// (nunca usada). Confere ids imutáveis, ocorrências e mapa intocados, distribuição declarada à parte, nomes, sinônimos,
// autoria e lista nacional, e a reversão completa (retrato igual ao inicial).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { strToU8, zipSync } from "fflate";
import * as v1 from "../../lib/api/v1.ts";
import { contextoDoPerfil, montarFatos } from "../../lib/assistente/fatos.ts";
import { responderPorRegras } from "../../lib/assistente/regras.ts";
import { auditarBase } from "../../scripts/auditoria/base-taxonomica.mjs";
import { aplicarRegra, reverterRegra } from "../../scripts/banco/sensibilidade.mjs";
import { RAIZ } from "../../scripts/banco/local.mjs";
import { carregarCtfb, lerPacoteCtfb, MANIFESTO } from "../../scripts/ingestao/ctfb.mjs";
import { carregarReferencia, DESCRICAO_LOTE, lerPacoteReferencia, planejarReferencia, reverterReferencia } from "../../scripts/ingestao/ctfb-referencia.mjs";
import { lerManifesto } from "../../scripts/ingestao/manifesto.mjs";
import { PASTA_AMOSTRA_CTFB } from "../../scripts/testes/amostra-ctfb.mjs";
import { criarBanco } from "./apoio.mjs";

const REVERSAO = join(RAIZ, "supabase", "reversao", "20261207120000.reverter.sql");

// Linha do taxon.txt na ordem do meta.xml do CTFB (31 colunas).
function taxon({ id, nome, autoria = "", genero, epiteto, infra = "", rank = "species", status = "accepted", aceito = "", pai = "", familia = "Sinteticidae" }) {
  const c = Array(31).fill("");
  Object.assign(c, { 0: id, 1: id, 2: aceito, 3: pai, 4: `${nome}${autoria ? ` ${autoria}` : ""}`, 9: "Animalia", 10: "Chordata", 11: "Mammalia", 12: "Carnivora", 14: familia, 18: genero, 20: epiteto, 21: infra, 22: rank, 23: autoria, 24: status });
  return c.join("\t");
}
const TAXA = [
  taxon({ id: "1", nome: "Felis sinteticus", autoria: "(Teste, 1900)", genero: "Felis", epiteto: "sinteticus" }),
  taxon({ id: "2", nome: "Felis veteris", autoria: "Velho, 1800", genero: "Felis", epiteto: "veteris", status: "synonym", aceito: "1" }),
  taxon({ id: "3", nome: "Felis sinteticus borealis", autoria: "Norte, 1950", genero: "Felis", epiteto: "sinteticus", infra: "borealis", rank: "subspecies", pai: "1" }),
  taxon({ id: "4", nome: "Piscis communis", autoria: "Rio, 1820", genero: "Piscis", epiteto: "communis", familia: "Piscidae" }),
  taxon({ id: "5", nome: "Novus nomen", autoria: "Novo, 2020", genero: "Novus", epiteto: "nomen" }),
  taxon({ id: "6", nome: "Velhus nomen", autoria: "Antigo, 1900", genero: "Velhus", epiteto: "nomen", status: "synonym", aceito: "5" }),
  taxon({ id: "7", nome: "Duplex nomen", autoria: "A, 1900", genero: "Duplex", epiteto: "nomen" }),
  taxon({ id: "8", nome: "Duplex nomen", autoria: "B, 1910", genero: "Duplex", epiteto: "nomen" }),
  taxon({ id: "9", nome: "Longe nomen", autoria: "Sul, 1930", genero: "Longe", epiteto: "nomen" }),
  taxon({ id: "10", nome: "Outrus nomen", autoria: "C, 1940", genero: "Outrus", epiteto: "nomen" }),
  taxon({ id: "11", nome: "Outrus antiquus", autoria: "D, 1850", genero: "Outrus", epiteto: "antiquus", status: "synonym", aceito: "10" }),
];
const DISTRIBUICAO = ["1\tBR-MT\tBR\tnative", "1\tBR-GO\tBR\tnative", "1\t\tAR\tnative", "4\tBR-MT\tBR\tnative", "5\tBR-MT\tBR\tnative", "7\tBR-MT\tBR\tnative", "8\tBR-MT\tBR\tnative", "9\tBR-SP\tBR\tnative", "10\tBR-MT\tBR\tnative"];
const VERNACULOS = ["1\t[SINTÉTICO] gato-de-teste\tPortuguese\tBrasil", "1\t[SINTÉTICO] onça-de-teste\tPortuguese\tBrasil","1\t[SINTÉTICO] test cat\tEnglish\t", "4\t[SINTÉTICO] peixe-comum\tPortuguese\tBrasil"];
// Fauna da base (classificação do GBIF, sem autoria): já associada, nome antigo, nome repetido e espécies órfãs.
const FAUNA = [
  ["101", "Piscis communis", "Characidae"],
  ["102", "Velhus nomen", "Felidae"],
  ["103", "Duplex nomen", "Felidae"],
  ["104", "Orfao nomen", "Felidae"],
  ["105", "Aproximado nomen", "Felidae"],
  ["106", "Outrus antiquus", "Felidae"],
];
// Respostas do COL XR como em dados/referencias/col-xr-ponte.json ([SINTÉTICO]).
const COL = new Map([
  ["Velhus nomen", { nome: "Velhus nomen", correspondencia: "exata", col_situacao: "SYNONYM", col_aceito: "Novus nomen" }],
  ["Orfao nomen", { nome: "Orfao nomen", correspondencia: "exata", col_situacao: "SYNONYM", col_aceito: "Longe nomen" }],
  ["Aproximado nomen", { nome: "Aproximado nomen", correspondencia: "aproximada", col_situacao: "SYNONYM", col_aceito: "Longe nomen" }],
]);

let db;
let zip;
let manifesto;
const consultar = async (sql, p = []) => (await db.query(sql, p)).rows;
const um = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const RETRATO = ["especie", "nome_cientifico", "nome_recebido", "nome_popular_recebido", "associacao_por_nome_cientifico", "lote", "avaliacao_nacional_recebida"];
async function retrato() {
  const r = {};
  for (const t of RETRATO) r[t] = (await um(`select md5(coalesce(string_agg(x::text, '|' order by id), '')) as h from protegido.${t} x`)).h;
  r.indice = (await um("select md5(coalesce(string_agg(especie_id || tipo || chave || posicao, '|' order by especie_id, tipo, chave, posicao), '')) as h from protegido.indice_busca")).h;
  r.nacional = (await um("select md5(coalesce(string_agg(especie_id || ':' || linha_original, '|' order by especie_id, linha_original), '')) as h from publico.avaliacao_nacional")).h;
  return r;
}

before(async () => {
  db = await criarBanco();
  const fixture = (f) => readFile(join(PASTA_AMOSTRA_CTFB, "ctfb", f), "utf8");
  zip = zipSync({
    "meta.xml": strToU8(await fixture("meta.xml")),
    "eml.xml": strToU8(await fixture("eml.xml")),
    "taxon.txt": strToU8([(await fixture("taxon.txt")).split(/\r?\n/)[0], ...TAXA].join("\n") + "\n"),
    "distribution.txt": strToU8(["id\tlocationID\tcountryCode\testablishmentMeans", ...DISTRIBUICAO].join("\n") + "\n"),
    "vernacularname.txt": strToU8(["id\tvernacularName\tlanguage\tlocality", ...VERNACULOS].join("\n") + "\n"),
    "speciesprofile.txt": strToU8("id\tlifeForm\thabitat\n"),
    "resourcerelationship.txt": strToU8("id\tresourceID\trelatedResourceID\trelationshipOfResource\n"),
  });
  // Classificação da fauna como em scripts/ingestao/gbif.mjs (lote gbif-taxonomia).
  await db.transaction(async (tx) => {
    await tx.query("insert into protegido.fonte (codigo, nome, papel, url) values ('gbif-taxonomia', '[SINTÉTICO] GBIF', 'taxonomia', 'https://doi.org/10.15468/39omei')");
    const lote = (await tx.query("insert into protegido.lote (fonte_codigo, descricao, versao_fonte, versao_conector, obtido_em) values ('gbif-taxonomia', '[SINTÉTICO] fauna', '2023-08-28', 'gbif@1', now()) returning id")).rows[0].id;
    for (const [id, nome, familia] of FAUNA) {
      await tx.query("insert into protegido.nome_recebido (lote_id, taxon_id, nome, rank, status, reino, familia, genero) values ($1, $2, $3, 'SPECIES', 'ACCEPTED', 'Animalia', $4, $5)", [lote, id, nome, familia, nome.split(" ")[0]]);
    }
    await tx.query("insert into protegido.especie (nome, familia, genero, lote_id, taxon_id, reino) select nome, familia, genero, lote_id, taxon_id, reino from protegido.nome_recebido where lote_id = $1", [lote]);
    await tx.query(
      `insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, rank, status, nome_canonico, nome_busca, especie_id)
       select n.lote_id, n.id, n.taxon_id, n.nome, 'especie', 'aceito', n.nome, lower(n.nome), e.id
       from protegido.nome_recebido n join protegido.especie e on e.lote_id = n.lote_id and e.taxon_id = n.taxon_id where n.lote_id = $1`,
      [lote],
    );
    // Lista nacional sintética: a espécie nova e o nome antigo da base.
    await tx.query("insert into protegido.fonte (codigo, nome, papel, url) values ('mma-especies-ameacadas', '[SINTÉTICO] MMA', 'conservacao', 'https://teste.invalid')");
    const mma = (await tx.query("insert into protegido.lote (fonte_codigo, descricao, versao_fonte, versao_conector, obtido_em) values ('mma-especies-ameacadas', '[SINTÉTICO] lista', '2026', 'mma@1', now()) returning id")).rows[0].id;
    await tx.query("insert into protegido.licenca_do_lote (lote_id, licenca, evidencia) values ($1, 'CC-BY-4.0', '[SINTÉTICO] evidência')", [mma]);
    await tx.query(
      `insert into protegido.avaliacao_nacional_recebida (lote_id, linha, grupo_lista, nome_recebido, nome_normalizado, categoria, nova_inclusao, ato_normativo, ato_publicado_em)
       values ($1, 1, 'fauna', 'Felis sinteticus', 'Felis sinteticus', 'VU', false, '[SINTÉTICO] Portaria', '2026-01-01'),
              ($1, 2, 'fauna', 'Velhus nomen', 'Velhus nomen', 'EN', false, '[SINTÉTICO] Portaria', '2026-01-01')`,
      [mma],
    );
  });
  manifesto = await lerManifesto(MANIFESTO);
  await carregarCtfb(db, { manifesto: { ...manifesto, descricao: `${manifesto.descricao} — [SINTÉTICO]` }, ...lerPacoteCtfb(zip) });
});
after(() => db?.close());

const base = async () => ({
  fauna: await consultar("select e.id::int as id, e.nome, e.familia from protegido.especie e join protegido.lote l on l.id = e.lote_id where l.fonte_codigo = 'gbif-taxonomia'"),
  associacoes: new Map((await consultar("select taxon_id, especie_id::int as especie_id from protegido.associacao_por_nome_cientifico")).map((r) => [r.taxon_id, r.especie_id])),
});
const idDe = async (nome) => (await um("select id::int as id from protegido.especie where nome = $1 order by id limit 1", [nome]))?.id;

describe("planejamento (função pura)", () => {
  test("classifica cada espécie aceita declarada em MT; fora de MT fica de fora", async () => {
    const plano = planejarReferencia(lerPacoteReferencia(zip), await base(), COL);
    assert.deepEqual(plano.novas.map((t) => t.taxonID), ["1"]);
    assert.deepEqual(plano.jaNaBase.map((j) => j.nome), ["Piscis communis"]);
    assert.deepEqual(plano.conflitos.map((c) => `${c.nome}:${c.motivo}`).sort(), [
      "Duplex nomen:binomio_ambiguo_no_ctfb", "Duplex nomen:binomio_ambiguo_no_ctfb",
      "Novus nomen:sinonimo_no_ctfb_e_nome_de_especie_da_base", "Outrus nomen:sinonimo_no_ctfb_e_nome_de_especie_da_base",
    ]);
    // Longe nomen (BR-SP) não é espécie nova; Felis sinteticus leva o sinônimo e a subespécie.
    assert.deepEqual(plano.taxonsDoLote.map((t) => t.taxonID).sort(), ["1", "2", "3"]);
    // Só a declaração de MT é guardada (decisão da Etapa 2.2).
    assert.deepEqual(plano.distribuicao.map((d) => `${d.taxonID}:${d.uf}`).sort(), ["1:BR-MT", "4:BR-MT"]);
  });

  test("candidatas: sinônimo no CTFB (com e sem o COL), COL por nome exato; resposta aproximada nunca é usada", async () => {
    const plano = planejarReferencia(lerPacoteReferencia(zip), await base(), COL);
    const c = Object.fromEntries(plano.candidatas.map((x) => [x.nome_base, `${x.nome_ctfb}:${x.criterio}`]));
    assert.deepEqual(c, {
      "Velhus nomen": "Novus nomen:sinonimo_no_ctfb_confirmado_col_xr",
      "Outrus antiquus": "Outrus nomen:sinonimo_no_ctfb",
      "Orfao nomen": "Longe nomen:col_xr_aceito_unico_no_ctfb",
    });
    assert.equal(plano.provisorias, 5);
  });
});

describe("carga do ensaio e reversão", () => {
  let antes;
  let carga;
  let ids;
  before(async () => {
    ids = await consultar("select id::int as id, nome from protegido.especie order by id");
    antes = await retrato();
    const plano = planejarReferencia(lerPacoteReferencia(zip), await base(), COL);
    carga = await carregarReferencia(db, plano, manifesto);
  });

  test("ids internos existentes não mudam; só entra a espécie nova, num lote próprio do CTFB", async () => {
    const depois = await consultar("select id::int as id, nome from protegido.especie order by id");
    assert.deepEqual(depois.slice(0, ids.length), ids);
    assert.deepEqual(depois.slice(ids.length).map((e) => e.nome), ["Felis sinteticus"]);
    const l = await um("select fonte_codigo, descricao, versao_fonte from protegido.lote where id = $1", [carga.lote]);
    assert.deepEqual(l, { fonte_codigo: "ctfb", descricao: DESCRICAO_LOTE, versao_fonte: manifesto.versao });
  });

  test("autoria, sinônimo e subespécie preservados e ligados à espécie certa", async () => {
    const id = await idDe("Felis sinteticus");
    const nomes = await consultar("select nome_canonico, autoria, rank, status from protegido.nome_cientifico where especie_id = $1 order by nome_canonico", [id]);
    assert.deepEqual(nomes, [
      { nome_canonico: "Felis sinteticus", autoria: "(Teste, 1900)", rank: "especie", status: "aceito" },
      { nome_canonico: "Felis sinteticus borealis", autoria: "Norte, 1950", rank: "sub_especie", status: "aceito" },
      { nome_canonico: "Felis veteris", autoria: "Velho, 1800", rank: "especie", status: "sinonimo" },
    ]);
  });

  test("nomes populares chegam pelo taxonID da mesma fonte (sem associação extra); busca por nome popular encontra a espécie nova", async () => {
    const id = await idDe("Felis sinteticus");
    const nomes = await consultar("select nome, metodo_associacao, fonte_codigo, licenca from publico.nome_popular where especie_id = $1 order by nome", [id]);
    assert.deepEqual(nomes.map((n) => `${n.nome}|${n.metodo_associacao}|${n.fonte_codigo}|${n.licenca}`), [
      "[SINTÉTICO] gato-de-teste|taxon_id_aceito|ctfb|CC-BY-4.0", "[SINTÉTICO] onça-de-teste|taxon_id_aceito|ctfb|CC-BY-4.0", "[SINTÉTICO] test cat|taxon_id_aceito|ctfb|CC-BY-4.0",
    ]);
    const r = await (await v1.rotaEspecies(new URLSearchParams({ q: "gato de teste" }), consultar)).json();
    assert.deepEqual(r.dados.especies.map((e) => e.nome), ["Felis sinteticus"]);
  });

  test("distribuição declarada à parte: nunca vira ocorrência nem célula", async () => {
    const id = await idDe("Felis sinteticus");
    assert.deepEqual((await consultar("select uf, natureza, fonte from publico.distribuicao_declarada where especie_id = $1 order by uf", [id])).map((d) => `${d.uf}|${d.natureza}|${d.fonte}`), ["BR-MT|declarada|ctfb"]);
    assert.equal((await um("select count(*)::int as n from publico.ocorrencia where especie_id = $1", [id])).n, 0);
    assert.equal((await um("select count(*)::int as n from publico.ocorrencia_celula where especie_id = $1", [id])).n, 0);
    // A espécie já na base também recebe a declaração, pela correspondência efetiva.
    assert.deepEqual((await consultar("select uf from publico.distribuicao_declarada where especie_id = $1", [await idDe("Piscis communis")])).map((d) => d.uf), ["BR-MT"]);
  });

  test("classificação vigente: CTFB para a correspondência exata e a nova; GBIF provisório para as demais", async () => {
    const c = Object.fromEntries((await consultar("select nome, referencia, provisoria, familia, familia_na_referencia_anterior as anterior from publico.classificacao_vigente")).map((x) => [x.nome, x]));
    assert.deepEqual(c["Piscis communis"], { nome: "Piscis communis", referencia: "ctfb", provisoria: false, familia: "Piscidae", anterior: "Characidae" });
    assert.equal(c["Felis sinteticus"].referencia, "ctfb");
    for (const n of ["Velhus nomen", "Duplex nomen", "Orfao nomen", "Aproximado nomen", "Outrus antiquus"]) assert.equal(c[n].provisoria, true, n);
  });

  test("lista de resultados mostra a família da classificação vigente (a mesma da ficha), não a da referência anterior", async () => {
    const r = await (await v1.rotaEspecies(new URLSearchParams({ q: "Piscis communis" }), consultar)).json();
    assert.deepEqual(r.dados.especies.map((e) => [e.nome, e.familia]), [["Piscis communis", "Piscidae"]]);
  });

  test("correspondências: efetivas só por critério exato; candidatas registradas com evidência e sem efeito", async () => {
    const r = await consultar("select e.nome, c.situacao, c.criterio from protegido.correspondencia_taxonomica c join protegido.especie e on e.id = c.especie_id order by e.nome, c.criterio");
    assert.deepEqual(r.map((x) => `${x.nome}|${x.situacao}|${x.criterio}`), [
      "Felis sinteticus|efetiva|taxon_id_da_referencia",
      "Orfao nomen|candidata|col_xr_aceito_unico_no_ctfb",
      "Outrus antiquus|candidata|sinonimo_no_ctfb",
      "Piscis communis|efetiva|binomio_identico_aceito_unico",
      "Velhus nomen|candidata|sinonimo_no_ctfb_confirmado_col_xr",
    ]);
    await assert.rejects(db.query("update protegido.correspondencia_taxonomica set situacao = 'efetiva' where situacao = 'candidata'"), /somente inserção/);
  });

  test("lista nacional: a espécie nova ganha a categoria; a da espécie da base com nome antigo não se perde", async () => {
    assert.deepEqual((await consultar("select categoria from publico.avaliacao_nacional where especie_id = $1", [await idDe("Felis sinteticus")])).map((x) => x.categoria), ["VU"]);
    assert.deepEqual((await consultar("select categoria from publico.avaliacao_nacional where especie_id = $1", [await idDe("Velhus nomen")])).map((x) => x.categoria), ["EN"]);
  });

  test("auditoria da base sem falhas depois da carga", async () => {
    const r = await auditarBase(consultar);
    assert.deepEqual(r.verificacoes.filter((x) => x.situacao === "falha").map((x) => `${x.id}: ${JSON.stringify(x.amostra)}`), []);
  });

  // ── Etapa 3: o que a ficha, a busca e o Assistente recebem da API ──────────────────────────────────────────────
  test("Etapa 3 — perfil da espécie nova: classificação do CTFB, distribuição declarada (sem ocorrência), lista nacional e proteção", async () => {
    await aplicarRegra(db, { decididoEm: "2026-12-07T12:00:00Z" });
    const id = await idDe("Felis sinteticus");
    const r = await (await v1.rotaEspecie(String(id), new URLSearchParams(), consultar)).json();
    const e = r.dados.especie;
    assert.deepEqual(
      { ref: e.classificacao_vigente.referencia, provisoria: e.classificacao_vigente.provisoria, autoria: e.classificacao_vigente.autoria, familia: e.classificacao_vigente.classificacao.familia },
      { ref: "ctfb", provisoria: false, autoria: "(Teste, 1900)", familia: "Sinteticidae" },
    );
    assert.deepEqual(e.distribuicao_declarada.map((d) => `${d.uf}|${d.natureza}|${d.fonte}`), ["BR-MT|declarada|ctfb"]);
    assert.equal(e.ocorrencias_publicas, 0);
    assert.deepEqual(e.conservacao.nacional.map((n) => n.categoria), ["VU"]);
    assert.equal(e.sensivel, true);
    assert.deepEqual(e.protecao.map((p) => `${p.escopo}|${p.categoria_nacional}|${p.nivel_divulgacao}|v${p.regra_versao}`), ["nacional|VU|municipio|v1"]);
    assert.equal(e.substituicao, null);
    assert.deepEqual(e.nomes_anteriores, []);
    assert.equal((await um("select count(*)::int as n from publico.ocorrencia_celula where especie_id = $1", [id])).n, 0);
  });

  test("Etapa 3 — classificação provisória (GBIF sem correspondência) e família trocada pela correspondência exata", async () => {
    const provisoria = (await (await v1.rotaEspecie(String(await idDe("Velhus nomen")), new URLSearchParams(), consultar)).json()).dados.especie;
    assert.deepEqual([provisoria.classificacao_vigente.referencia, provisoria.classificacao_vigente.provisoria], ["gbif-taxonomia", true]);
    assert.deepEqual(provisoria.distribuicao_declarada, []);
    const piscis = (await (await v1.rotaEspecie(String(await idDe("Piscis communis")), new URLSearchParams(), consultar)).json()).dados.especie;
    assert.deepEqual(
      [piscis.classificacao_vigente.referencia, piscis.classificacao_vigente.classificacao.familia, piscis.classificacao_vigente.familia_na_referencia_anterior, piscis.classificacao_vigente.autoria],
      ["ctfb", "Piscidae", "Characidae", "Rio, 1820"],
    );
    // A candidata (Velhus nomen → Novus nomen) não tem efeito: classificação, nome e busca seguem os do GBIF.
    const busca = (await (await v1.rotaEspecies(new URLSearchParams({ q: "Novus nomen" }), consultar)).json()).dados.especies;
    assert.deepEqual(busca, []);
    // Candidata não aprovada nunca vira "nome anteriormente aceito".
    assert.deepEqual(provisoria.nomes_anteriores, []);
  });

  test("Etapa 3 — busca: nome popular com e sem acento, caixa e hífen; origem do nome encontrado", async () => {
    for (const q of ["onça-de-teste", "onca de teste", "ONÇA DE TESTE", "[SINTÉTICO] onca-de"]) {
      const r = (await (await v1.rotaEspecies(new URLSearchParams({ q }), consultar)).json()).dados.especies;
      assert.deepEqual(r.map((x) => `${x.nome}|${x.tipo_encontrado}|${x.origem_nome.fonte}|${x.origem_nome.versao}`), [`Felis sinteticus|popular|ctfb|${manifesto.versao}`], q);
    }
  });

  test("Etapa 3 — busca por nome científico alternativo documentado (sinônimo do CTFB) leva à espécie, com a origem", async () => {
    const r = (await (await v1.rotaEspecies(new URLSearchParams({ q: "Felis veteris" }), consultar)).json()).dados.especies;
    assert.deepEqual(r.map((x) => `${x.nome}|${x.tipo_encontrado}|${x.nome_encontrado}|${x.origem_nome.fonte}`), ["Felis sinteticus|sinonimo|Felis veteris|ctfb"]);
  });

  test("Etapa 3 — Assistente (regras): registros separados da distribuição declarada; provisória reconhecida; proteção sem categoria global", async () => {
    const perfilDe = async (nome) => (await (await v1.rotaEspecie(String(await idDe(nome)), new URLSearchParams(), consultar)).json()).dados;
    const felis = contextoDoPerfil(await perfilDe("Felis sinteticus"), []);
    const onde = responderPorRegras("mato-grosso", felis).trechos.map((t) => t.texto).join(" ");
    assert.match(onde, /Registros de ocorrência: Não há registro público/);
    assert.match(onde, /Distribuição declarada: o Catálogo Taxonômico da Fauna do Brasil \(JBRJ\) \(v1\.59\) declara a espécie em Mato Grosso\. É declaração do catálogo, não registro de ocorrência/);
    const prot = responderPorRegras("protecao", felis).trechos.map((t) => t.texto).join(" ");
    assert.match(prot, /Motivo: VU na lista nacional oficial/);
    const velhus = contextoDoPerfil(await perfilDe("Velhus nomen"), []);
    assert.ok(responderPorRegras("identificacao", velhus).limites.some((l) => /Classificação provisória/.test(l)));
    const piscis = contextoDoPerfil(await perfilDe("Piscis communis"), []);
    const id = responderPorRegras("identificacao", piscis);
    assert.match(id.trechos.map((t) => t.texto).join(" "), /Classificação segundo o Catálogo Taxonômico da Fauna do Brasil/);
    assert.ok(id.limites.some((l) => /família Characidae/.test(l)));
    // Fatos para o modelo (sem chamar provedor nenhum): F13 distribuição declarada, F14 situação da classificação.
    const fatos = montarFatos(await perfilDe("Felis sinteticus"), []);
    assert.match(fatos.find((f) => f.id === "F13").texto, /declara a espécie em BR-MT\. É declaração do catálogo, não registro/);
    assert.match(fatos.find((f) => f.id === "F14").texto, /classificação mostrada é a do Catálogo Taxonômico/);
    assert.doesNotMatch(JSON.stringify(fatos), /IUCN[^.]*\b(CR|EN|VU)\b/);
    await reverterRegra(db);
  });

  test("reversão: dados do lote e estrutura saem; o retrato volta ao inicial", async () => {
    await assert.rejects(db.exec(await readFile(REVERSAO, "utf8")), /reversão recusada/);
    const apagados = await reverterReferencia(db, carga.lote);
    assert.equal(apagados.especies, 1);
    await db.exec(await readFile(REVERSAO, "utf8"));
    assert.deepEqual(await retrato(), antes);
    assert.equal((await um("select to_regclass('protegido.correspondencia_taxonomica') is null as fora")).fora, true);
    await assert.rejects(reverterReferencia(db, 1), /não é o lote do recorte/);
  });
});
