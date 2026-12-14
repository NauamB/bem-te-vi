// Busca por nome popular da FAUNA (/api/v1/especies). Banco SINTÉTICO: uma espécie de fauna fictícia com nomes
// populares associados pela referência (mesmo caminho da Flora e Funga: nome popular recebido → nome científico do
// mesmo lote e taxonID → espécie) e outra de fauna SEM nome popular, com nome científico parecido, para provar que
// não há associação por semelhança de texto. Na base real, a fauna ainda não tem nomes populares
// (docs/dados/NOMES_POPULARES_FAUNA.md); estes testes garantem que, quando houver, a consulta os encontra.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import * as v1 from "../../lib/api/v1.ts";
import { criarBanco } from "./apoio.mjs";

let db;
const consultar = async (sql, p = []) => {
  await db.exec("begin read only; set local role bemtevi_leitura");
  try {
    return (await db.query(sql, p)).rows;
  } finally {
    await db.exec("rollback");
  }
};
const buscar = async (q, extra = {}) => {
  const r = await v1.rotaEspecies(new URLSearchParams({ q, ...extra }), consultar);
  assert.equal(r.status, 200);
  return (await r.json()).dados;
};
const nomes = (d) => d.especies.map((e) => e.nome);

before(async () => {
  db = await criarBanco({ sinteticos: true });
  await db.exec(`
    update protegido.especie set reino = 'Plantae' where nome = 'Sinteticus communis';
    insert into protegido.nome_recebido (lote_id, taxon_id, nome, autoria, rank, status, familia, genero)
    select l.id, v.taxon_id, v.nome, 'Teste', 'ESPECIE', 'NOME_ACEITO', 'Sintetidae', 'Sinteticus'
    from protegido.lote l, (values ('TF1', 'Sinteticus felinus'), ('TF2', 'Sinteticus oncae')) as v(taxon_id, nome)
    where l.descricao = 'sintetico-taxonomia';
    insert into protegido.especie (nome, familia, genero, lote_id, taxon_id, reino)
    select v.nome, 'Sintetidae', 'Sinteticus', l.id, v.taxon_id, 'Animalia'
    from protegido.lote l, (values ('TF1', 'Sinteticus felinus'), ('TF2', 'Sinteticus oncae')) as v(taxon_id, nome)
    where l.descricao = 'sintetico-taxonomia';
    insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, autoria, rank, status, especie_id, nome_canonico, nome_busca)
    select r.lote_id, r.id, r.taxon_id, r.nome, r.autoria, 'especie', 'aceito', e.id, r.nome, lower(r.nome)
    from protegido.nome_recebido r join protegido.especie e on e.lote_id = r.lote_id and e.taxon_id = r.taxon_id where r.taxon_id in ('TF1', 'TF2');
    -- Só Sinteticus felinus tem nomes populares na referência; Sinteticus oncae, nenhum.
    insert into protegido.nome_popular_recebido (lote_id, taxon_id, nome, idioma, nome_busca)
    select l.id, 'TF1', v.nome, v.idioma, lower(v.nome) from protegido.lote l,
      (values ('[SINTÉTICO] Onça-de-teste', 'PORTUGUES'), ('[SINTÉTICO] Jaguar de teste', 'INGLES')) as v(nome, idioma)
    where l.descricao = 'sintetico-taxonomia';
    select protegido.reconstruir_indice_busca();`);
});
after(async () => db?.close());

describe("nome popular da fauna", () => {
  test("encontra a espécie de fauna pelo nome popular, com acento, hífen, espaço e caixa equivalentes", async () => {
    for (const termo of ["onça-de-teste", "onca de teste", "ONÇA DE TESTE", "Onça_de/teste"]) {
      const d = await buscar(termo);
      assert.deepEqual(nomes(d), ["Sinteticus felinus"], termo);
      assert.equal(d.especies[0].tipo_encontrado, "popular");
      assert.equal(d.especies[0].grupo, "fauna");
      // O nome é mostrado como a referência o registrou (acento e hífen preservados).
      assert.equal(d.especies[0].nome_encontrado, "[SINTÉTICO] Onça-de-teste");
    }
  });

  test("pelo início de qualquer palavra do nome popular", async () => {
    assert.deepEqual(nomes(await buscar("jaguar")), ["Sinteticus felinus"]);
    assert.ok(nomes(await buscar("teste")).includes("Sinteticus felinus"));
  });

  test("filtro de grupo: fauna encontra; flora não", async () => {
    assert.deepEqual(nomes(await buscar("onça-de-teste", { grupo: "fauna" })), ["Sinteticus felinus"]);
    assert.deepEqual(nomes(await buscar("onça-de-teste", { grupo: "flora" })), []);
    // "onça" também é início da palavra "oncae" do NOME CIENTÍFICO de Sinteticus oncae (regra de prefixo de qualquer
    // palavra): ela aparece como correspondência de nome científico, nunca com nome popular atribuído.
    const d = await buscar("onça", { grupo: "fauna" });
    assert.deepEqual(d.especies.map((e) => [e.nome, e.tipo_encontrado]).sort(), [["Sinteticus felinus", "popular"], ["Sinteticus oncae", "cientifico"]]);
    assert.equal(d.especies.find((e) => e.nome === "Sinteticus oncae").nome_popular, null);
  });

  test("sem associação por semelhança: 'Sinteticus oncae' não ganha nome popular e não aparece por 'onça-de-teste'", async () => {
    assert.ok(!nomes(await buscar("onça-de-teste")).includes("Sinteticus oncae"));
    const d = await buscar("Sinteticus oncae");
    assert.equal(d.especies[0].nome, "Sinteticus oncae");
    assert.equal(d.especies[0].nome_popular, null);
  });

  test("resultado pelo nome científico traz o nome popular documentado (português primeiro), com fonte e licença", async () => {
    const d = await buscar("Sinteticus felinus");
    assert.equal(d.especies[0].tipo_encontrado, "cientifico");
    assert.equal(d.especies[0].nome_popular.nome, "[SINTÉTICO] Onça-de-teste");
    assert.equal(d.especies[0].nome_popular.idioma, "pt");
    assert.equal(d.especies[0].nome_popular.fonte, "teste-sintetico-taxonomia");
  });

  test("flora continua encontrável pelo nome popular", async () => {
    const d = await buscar("árvore de teste");
    assert.deepEqual(nomes(d), ["Sinteticus communis"]);
    assert.equal(d.especies[0].grupo, "flora");
  });

  test("cobertura por grupo vem dos dados: só com busca vazia ou filtro de grupo", async () => {
    assert.equal((await buscar("Sinteticus felinus")).nomes_populares_por_grupo, undefined);
    const vazia = await buscar("zzzinexistente");
    assert.equal(vazia.total, 0);
    assert.deepEqual(vazia.nomes_populares_por_grupo, { flora: 1, fauna: 1, fungos: 0 });
    assert.deepEqual((await buscar("onça", { grupo: "fauna" })).nomes_populares_por_grupo, { flora: 1, fauna: 1, fungos: 0 });
  });

  // Regressão (14/12/2026): "onça-pintada" trazia "Canguçu" como nome_popular de Panthera onca, porque o primeiro
  // nome em português em ordem alfabética vinha antes do nome encontrado. Último teste: acrescenta um segundo nome.
  test("achada por um nome popular, a espécie traz esse nome como nome_popular, não o primeiro do alfabeto", async () => {
    await db.exec(`
      insert into protegido.nome_popular_recebido (lote_id, taxon_id, nome, idioma, nome_busca)
      select l.id, 'TF1', '[SINTÉTICO] Canguçu-de-teste', 'PORTUGUES', lower('[SINTÉTICO] Canguçu-de-teste')
      from protegido.lote l where l.descricao = 'sintetico-taxonomia';
      select protegido.reconstruir_indice_busca();`);
    const porPopular = (await buscar("onça-de-teste")).especies[0];
    assert.equal(porPopular.nome, "Sinteticus felinus");
    assert.equal(porPopular.nome_encontrado, "[SINTÉTICO] Onça-de-teste");
    assert.equal(porPopular.nome_popular.nome, "[SINTÉTICO] Onça-de-teste");
    assert.equal(porPopular.nome_popular.fonte, "teste-sintetico-taxonomia");
    // O outro nome continua associado e encontrável; por ele, é ele o mostrado.
    assert.equal((await buscar("canguçu-de-teste")).especies[0].nome_popular.nome, "[SINTÉTICO] Canguçu-de-teste");
    // Pelo nome científico, segue a regra geral: português primeiro, em ordem alfabética.
    assert.equal((await buscar("Sinteticus felinus")).especies[0].nome_popular.nome, "[SINTÉTICO] Canguçu-de-teste");
  });
});
