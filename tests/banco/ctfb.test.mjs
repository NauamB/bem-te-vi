// Nomes populares da fauna pelo Catálogo Taxonômico da Fauna do Brasil (CTFB), sobre a amostra REAL de
// tests/banco/fixtures/amostra-ctfb/ (recorte do DwC-A v1.59 e da classificação do GBIF; ver manifesto.json).
// A amostra é carregada pelo mesmo conector da produção (scripts/ingestao/ctfb.mjs) e consultada pelas mesmas funções
// das rotas /api/v1/especies e /api/v1/especies/{id}, como bemtevi_leitura, em transação READ ONLY. Sem rede, sem
// banco local, sem Supabase.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { strToU8, zipSync } from "fflate";
import * as v1 from "../../lib/api/v1.ts";
import { carregarCtfb, CRITERIO, lerPacoteCtfb, MANIFESTO } from "../../scripts/ingestao/ctfb.mjs";
import { lerManifesto } from "../../scripts/ingestao/manifesto.mjs";
import { sha256Lf } from "../../scripts/testes/amostra-busca.mjs";
import { PASTA_AMOSTRA_CTFB } from "../../scripts/testes/amostra-ctfb.mjs";
import { auditarBase } from "../../scripts/auditoria/base-taxonomica.mjs";
import { criarBanco, erroDe } from "./apoio.mjs";

let db;
let relatorio;
let manifestoAmostra;
const consultar = async (texto, parametros = []) => {
  await db.exec("begin read only; set local role bemtevi_leitura");
  try {
    return (await db.query(texto, parametros)).rows;
  } finally {
    await db.exec("rollback");
  }
};
async function buscar(q, grupo) {
  const resposta = await v1.rotaEspecies(new URLSearchParams({ q, ...(grupo ? { grupo } : {}), limite: "50" }), consultar);
  assert.equal(resposta.status, 200);
  return (await resposta.json()).dados;
}
const nomes = (dados) => dados.especies.map((e) => e.nome).sort();
const idDe = async (nome) => (await db.query("select id from protegido.especie where nome = $1", [nome])).rows[0].id;

// Classificação de fauna gravada como em scripts/ingestao/gbif.mjs (fonte, lote, nome recebido, espécie, nome tratado).
async function carregarFauna(texto) {
  const [cabecalho, ...linhas] = texto.trim().split(/\r?\n/).map((l) => l.split("\t"));
  const registros = linhas.map((l) => Object.fromEntries(cabecalho.map((c, i) => [c, l[i] || null])));
  await db.transaction(async (tx) => {
    await tx.query(
      `insert into protegido.fonte (codigo, nome, papel, url) values ('gbif-taxonomia', 'GBIF Backbone Taxonomy (classificação atribuída pelo GBIF)', 'taxonomia', 'https://doi.org/10.15468/39omei')`,
    );
    const lote = (
      await tx.query(
        `insert into protegido.lote (fonte_codigo, descricao, filtros, doi, versao_fonte, versao_conector, obtido_em)
         values ('gbif-taxonomia', 'Amostra de testes: classificação do GBIF para espécies do download de fauna', '{}', '10.15468/39omei', '2023-08-28', 'gbif@1', now()) returning id`,
      )
    ).rows[0].id;
    for (const r of registros) {
      await tx.query(
        `insert into protegido.nome_recebido (lote_id, taxon_id, nome, rank, status, reino, filo, classe, ordem, familia, genero)
         values ($1, $2, $3, 'SPECIES', 'ACCEPTED', $4, $5, $6, $7, $8, $9)`,
        [lote, r.speciesKey, r.species, r.kingdom, r.phylum, r.class, r.order, r.family, r.genus],
      );
    }
    await tx.query(
      `insert into protegido.especie (nome, familia, genero, lote_id, taxon_id, reino, filo, classe, ordem)
       select nome, familia, genero, lote_id, taxon_id, reino, filo, classe, ordem from protegido.nome_recebido where lote_id = $1`,
      [lote],
    );
    await tx.query(
      `insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, rank, status, nome_canonico, nome_busca, especie_id)
       select n.lote_id, n.id, n.taxon_id, n.nome, 'especie', 'aceito', n.nome, lower(n.nome), e.id
       from protegido.nome_recebido n join protegido.especie e on e.lote_id = n.lote_id and e.taxon_id = n.taxon_id
       where n.lote_id = $1`,
      [lote],
    );
    await tx.query("select protegido.reconstruir_indice_busca()");
  });
}

before(async () => {
  manifestoAmostra = JSON.parse(await readFile(join(PASTA_AMOSTRA_CTFB, "manifesto.json"), "utf8"));
  const arquivos = {};
  for (const nome of Object.keys(manifestoAmostra.arquivos).filter((f) => f.startsWith("ctfb/"))) {
    arquivos[nome.slice("ctfb/".length)] = strToU8(await readFile(join(PASTA_AMOSTRA_CTFB, nome), "utf8"));
  }
  const manifesto = await lerManifesto(MANIFESTO);
  db = await criarBanco();
  await carregarFauna(await readFile(join(PASTA_AMOSTRA_CTFB, "fauna-gbif-taxonomia.tsv"), "utf8"));
  relatorio = await carregarCtfb(db, { manifesto: { ...manifesto, descricao: `${manifesto.descricao} — amostra de testes` }, ...lerPacoteCtfb(zipSync(arquivos)) });
});
after(() => db?.close());

describe("amostra real do CTFB: integridade e proveniência", () => {
  test("cada arquivo confere com o SHA-256 do manifesto (fim de linha LF)", async () => {
    for (const [nome, hash] of Object.entries(manifestoAmostra.arquivos)) {
      assert.equal(sha256Lf(await readFile(join(PASTA_AMOSTRA_CTFB, nome), "utf8")), hash, nome);
    }
  });

  test("manifesto da fonte: versão, DOI, licença CC BY 4.0 com evidência, citação e SHA-256 do original", async () => {
    const m = await lerManifesto(MANIFESTO);
    assert.equal(m.versao, "v1.59");
    assert.equal(m.doi, "10.15468/c4cauy");
    assert.equal(m.licenca, "CC-BY-4.0");
    assert.match(m.licenca_evidencia, /eml\.xml/);
    assert.match(m.licenca_evidencia, /GBIF/);
    assert.match(m.citacao, /Version 1\.59/);
    assert.match(m.arquivos[0].sha256, /^[0-9a-f]{64}$/);
    assert.equal(manifestoAmostra.fontes[0].original.sha256, m.arquivos[0].sha256);
  });

  test("pacote sem a licença CC BY 4.0 no eml.xml é recusado antes de gravar", async () => {
    const arquivos = {};
    for (const nome of Object.keys(manifestoAmostra.arquivos).filter((f) => f.startsWith("ctfb/"))) {
      arquivos[nome.slice("ctfb/".length)] = strToU8(await readFile(join(PASTA_AMOSTRA_CTFB, nome), "utf8"));
    }
    arquivos["eml.xml"] = strToU8("<eml>sem licença</eml>");
    assert.throws(() => lerPacoteCtfb(zipSync(arquivos)), /não declara CC BY 4.0/);
  });
});

describe("carga: originais preservados e associação registrada", () => {
  test("relatório confere: cada espécie de fauna é associada, ambígua, só sinônimo ou ausente", () => {
    assert.deepEqual(
      {
        taxa: relatorio.taxa_recebidos, nomes: relatorio.nomes_populares_recebidos, sem_taxon: relatorio.nomes_sem_taxon_no_nucleo,
        fauna: relatorio.especies_fauna, associadas: relatorio.especies_associadas, ambiguas: relatorio.nao_associadas_ambiguas,
        so_sinonimo: relatorio.nao_associadas_so_sinonimo, ausentes: relatorio.nao_associadas_ausentes_do_ctfb,
        familia_divergente: relatorio.associadas_com_familia_divergente, com_nome: relatorio.especies_com_nome_popular,
        associados: relatorio.nomes_populares_associados, em_lista: relatorio.nomes_associados_em_lista,
      },
      { taxa: 11, nomes: 14, sem_taxon: 1, fauna: 7, associadas: 4, ambiguas: 1, so_sinonimo: 1, ausentes: 1, familia_divergente: 1, com_nome: 3, associados: 3, em_lista: 2 },
    );
    assert.equal(relatorio.criterio, CRITERIO);
  });

  test("os nomes populares ficam como recebidos, sem divisão de listas, com idioma e localidade da fonte", async () => {
    const { rows } = await db.query(
      `select p.taxon_id, p.nome, p.idioma, p.localidade from protegido.nome_popular_recebido p
       join protegido.lote l on l.id = p.lote_id where l.fonte_codigo = 'ctfb' and p.taxon_id in ('58504', '60794') order by p.id`,
    );
    assert.deepEqual(rows[0], { taxon_id: "60794", nome: "Onça-pintada", idioma: "Portuguese", localidade: null });
    assert.equal(rows.filter((r) => r.taxon_id === "60794").length, 8);
    assert.deepEqual(rows.find((r) => r.taxon_id === "58504"), { taxon_id: "58504", nome: "Dorme-dorme, Lobó, Traíra, Trairitinga", idioma: "Portuguese", localidade: "Brazil" });
  });

  test("lote com fonte, versão, DOI, citação, licença e arquivo original", async () => {
    const { rows } = await db.query(
      `select l.versao_fonte, l.doi, l.citacao, ll.licenca, a.sha256, f.papel from protegido.lote l
       join protegido.fonte f on f.codigo = l.fonte_codigo
       join protegido.licenca_do_lote ll on ll.lote_id = l.id join protegido.arquivo_original a on a.lote_id = l.id
       where l.fonte_codigo = 'ctfb'`,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].versao_fonte, "v1.59");
    assert.equal(rows[0].doi, "10.15468/c4cauy");
    assert.equal(rows[0].licenca, "CC-BY-4.0");
    assert.equal(rows[0].papel, "taxonomia");
    assert.match(rows[0].citacao, /Catálogo Taxonômico da Fauna do Brasil/);
  });

  test("associação com critério e evidência dos dois lados, inclusive família divergente", async () => {
    const { rows } = await db.query(
      `select nome_especie, taxon_id, criterio, nome_fonte, familia_fonte, familia_especie
       from protegido.associacao_por_nome_cientifico order by nome_especie`,
    );
    assert.deepEqual(rows.map((r) => [r.nome_especie, r.taxon_id, r.nome_fonte]), [
      ["Astyanax bimaculatus", "158250", "Astyanax bimaculatus (Linnaeus, 1758)"],
      ["Hoplias malabaricus", "58504", "Hoplias malabaricus (Bloch, 1794)"],
      ["Phanaeus palaeno", "128340", "Phanaeus palaeno Blanchard, 1845"],
      ["Prochilodus lineatus", "60575", "Prochilodus lineatus (Valenciennes, 1836)"],
    ]);
    assert.ok(rows.every((r) => r.criterio === "binomio_identico_aceito_unico"));
    assert.deepEqual(rows.filter((r) => r.familia_fonte !== r.familia_especie).map((r) => [r.nome_especie, r.familia_especie, r.familia_fonte]), [["Astyanax bimaculatus", "Characidae", "Acestrorhamphidae"]]);
  });

  test("associação é somente inserção", async () => {
    const erro = await erroDe(() => db.query("update protegido.associacao_por_nome_cientifico set familia_fonte = 'x'"));
    assert.ok(erro, "a alteração deveria ser recusada");
  });
});

describe("busca por nome popular da fauna (dados reais do CTFB)", () => {
  test("'traíra' encontra Hoplias malabaricus pelo nome recebido em lista, com fonte e licença do CTFB", async () => {
    for (const q of ["traíra", "traira", "TRAIRA"]) {
      const d = await buscar(q, "fauna");
      const e = d.especies.find((x) => x.nome === "Hoplias malabaricus");
      assert.ok(e, `${q}: Hoplias malabaricus deveria aparecer`);
      assert.equal(e.tipo_encontrado, "popular");
      assert.equal(e.nome_encontrado, "Dorme-dorme, Lobó, Traíra, Trairitinga");
      assert.equal(e.correspondencia, "palavra");
    }
  });

  test("'curimba' encontra Prochilodus lineatus; 'dorme-dorme' e 'dorme dorme' coincidem", async () => {
    assert.deepEqual(nomes(await buscar("curimba")), ["Prochilodus lineatus"]);
    assert.deepEqual(nomes(await buscar("dorme-dorme")), ["Hoplias malabaricus"]);
    assert.deepEqual(nomes(await buscar("dorme dorme")), ["Hoplias malabaricus"]);
  });

  test("'lambari' encontra só Astyanax bimaculatus: o 'Lambari' de Psalidodon xavante não vai para Astyanax xavante (sinônimo)", async () => {
    const d = await buscar("lambari", "fauna");
    assert.deepEqual(nomes(d), ["Astyanax bimaculatus"]);
    assert.equal(d.especies[0].correspondencia, "exata");
  });

  test("'jundiá' não encontra Pimelodus maculatus: o binômio é ambíguo no CTFB e fica sem associação", async () => {
    assert.equal((await buscar("jundiá")).total, 0);
  });

  test("'onça-pintada': o CTFB confirma o nome para Panthera onca, mas a espécie não está na base; nenhum resultado", async () => {
    const recebido = await db.query("select nome from protegido.nome_recebido where taxon_id = '60794' and lote_id = (select id from protegido.lote where fonte_codigo = 'ctfb')");
    assert.deepEqual(recebido.rows, [{ nome: "Panthera onca (Linnaeus, 1758)" }]);
    for (const q of ["onça-pintada", "onca pintada", "Panthera onca"]) {
      const d = await buscar(q);
      assert.equal(d.total, 0, q);
    }
    assert.equal((await buscar("onça-pintada")).nomes_populares_por_grupo.fauna, 3);
  });

  test("busca pelo nome científico traz o nome popular documentado em português, do CTFB", async () => {
    const d = await buscar("Prochilodus lineatus");
    assert.deepEqual(d.especies[0].nome_popular, { nome: "Corimbatá, Curimba, Grumatã", idioma: "pt", fonte: "ctfb", licenca: "CC-BY-4.0" });
  });
});

describe("camada pública: proveniência do nome popular associado por nome", () => {
  test("publico.nome_popular informa fonte, versão, licença, taxonID do CTFB e o método binomio_identico_aceito_unico", async () => {
    const rows = await consultar("select * from publico.nome_popular where especie_id = $1", [await idDe("Hoplias malabaricus")]);
    assert.equal(rows.length, 1);
    const n = rows[0];
    assert.equal(n.nome, "Dorme-dorme, Lobó, Traíra, Trairitinga");
    assert.equal(n.nome_recebido, n.nome);
    assert.equal(n.natureza, "original");
    assert.equal(n.idioma, "Portuguese");
    assert.equal(n.idioma_iso, "pt");
    assert.equal(n.regiao_do_nome, "Brazil");
    assert.equal(n.fonte_codigo, "ctfb");
    assert.equal(n.versao_fonte, "v1.59");
    assert.equal(n.licenca, "CC-BY-4.0");
    assert.equal(n.taxon_id_fonte, "58504");
    assert.equal(n.metodo_associacao, "binomio_identico_aceito_unico");
  });

  test("perfil da espécie (API) traz o nome popular com a proveniência", async () => {
    const resposta = await v1.rotaEspecie(String(await idDe("Astyanax bimaculatus")), new URLSearchParams(), consultar);
    assert.equal(resposta.status, 200);
    const { especie } = (await resposta.json()).dados;
    assert.equal(especie.nomes_populares.length, 1);
    assert.equal(especie.nomes_populares[0].nome, "Lambari");
    assert.equal(especie.nomes_populares[0].proveniencia.metodo_associacao, "binomio_identico_aceito_unico");
    assert.equal(especie.nomes_populares[0].proveniencia.fonte, "ctfb");
    assert.equal(especie.nomes_populares[0].proveniencia.versao, "v1.59");
  });

  test("espécies sem associação continuam sem nome popular (nunca por semelhança)", async () => {
    for (const nome of ["Pimelodus maculatus", "Astyanax xavante", "Astyanax maximus"]) {
      const rows = await consultar("select nome from publico.nome_popular where especie_id = $1", [await idDe(nome)]);
      assert.deepEqual(rows, [], nome);
    }
  });
});

// Etapa 2: a auditoria da base (scripts/auditoria/base-taxonomica.mjs) sobre a amostra real confirma a carga.
describe("auditoria da base sobre a amostra real do CTFB", () => {
  test("nomes e associações sem falha; listas, famílias divergentes e cobertura iguais ao relatório da carga", async () => {
    const r = await auditarBase(async (sql, p = []) => (await db.query(sql, p)).rows);
    const v = Object.fromEntries(r.verificacoes.map((x) => [x.id, x]));
    for (const id of ["N01", "N02", "N03", "N04", "N05", "N06"]) assert.equal(v[id].situacao, "ok", `${id}: ${JSON.stringify(v[id].amostra)}`);
    assert.equal(v.N07.total, relatorio.nomes_associados_em_lista);
    assert.equal(v.T10.total, relatorio.associadas_com_familia_divergente);
    const fauna = r.cobertura.find((c) => c.grupo === "fauna");
    assert.equal(fauna.especies, relatorio.especies_fauna);
    assert.equal(fauna.com_nome_popular, relatorio.especies_com_nome_popular);
  });
});
