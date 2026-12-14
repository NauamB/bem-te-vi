// Permissões: o papel do site só lê `publico`; os papéis da API do Supabase não leem nada;
// e o RLS segura mesmo um GRANT concedido por engano.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { comoPapel, criarBanco, erroDe } from "./apoio.mjs";

let db;
let tabelasProtegidas;
let viewsPublicas;
before(async () => {
  db = await criarBanco({ sinteticos: true });
  const t = await db.query("select table_name from information_schema.tables where table_schema = 'protegido' order by 1");
  tabelasProtegidas = t.rows.map((r) => r.table_name);
  const v = await db.query("select table_name from information_schema.views where table_schema = 'publico' order by 1");
  viewsPublicas = v.rows.map((r) => r.table_name);
});
after(() => db?.close());

describe("papel bemtevi_leitura (site)", () => {
  test("lê todas as views públicas, menos avaliacao_iucn (migração 17: licença da IUCN pendente)", async () => {
    const erroIucn = await erroDe(() => comoPapel(db, "bemtevi_leitura", "select 1 from publico.avaliacao_iucn limit 1"));
    assert.match(erroIucn ?? "", /permission denied/);
    assert.deepEqual(viewsPublicas, [
      "avaliacao_iucn", "avaliacao_nacional", "busca", "busca_palavra", "classificacao_vigente", "conjunto_dados", "distribuicao", "distribuicao_declarada",
      "especie", "especie_substituida", "fonte", "lote", "municipio", "municipio_mapa", "nome_cientifico", "nome_popular", "ocorrencia", "ocorrencia_celula",
      "perfil", "protecao_especie",
    ]);
    // As views de conservação têm dados sintéticos próprios em tests/banco/conservacao.test.mjs; aqui só a leitura.
    // Distribuição declarada e espécies substituídas também (tests/banco/ctfb-referencia.test.mjs e etapa22.test.mjs).
    const semLinhasNaBaseSintetica = new Set(["avaliacao_iucn", "avaliacao_nacional", "distribuicao_declarada", "especie_substituida"]);
    for (const view of viewsPublicas) {
      if (view === "avaliacao_iucn") continue; // sem leitura pública: conferido acima
      const { rows } = await comoPapel(db, "bemtevi_leitura", `select count(*)::int as n from publico.${view}`);
      if (!semLinhasNaBaseSintetica.has(view)) assert.ok(rows[0].n > 0, `publico.${view} deveria ter linhas sintéticas`);
    }
  });

  test("não lê nenhuma tabela nem view do schema protegido", async () => {
    assert.ok(tabelasProtegidas.includes("ocorrencia"));
    for (const tabela of tabelasProtegidas) {
      const erro = await erroDe(() => comoPapel(db, "bemtevi_leitura", `select * from protegido.${tabela} limit 1`));
      assert.match(erro ?? "", /permission denied/, `protegido.${tabela} deveria ser negada`);
    }
  });

  test("não escreve nas views públicas", async () => {
    const erro = await erroDe(() => comoPapel(db, "bemtevi_leitura", "delete from publico.fonte"));
    assert.match(erro ?? "", /permission denied/);
  });

  test("não executa funções internas nem cria objetos em publico", async () => {
    assert.match(await erroDe(() => comoPapel(db, "bemtevi_leitura", "select protegido.impedir_alteracao()")) ?? "", /permission denied/);
    assert.match(await erroDe(() => comoPapel(db, "bemtevi_leitura", "create view publico.x as select 1")) ?? "", /permission denied/);
  });

  // Migração 9: no Supabase, `extensions` tem pg_stat_statements (estatísticas de consultas de todos os papéis).
  test("não tem USAGE no schema extensions nem lê objetos dele", async () => {
    const { rows } = await db.query("select has_schema_privilege('bemtevi_leitura', 'extensions', 'USAGE') as uso");
    assert.equal(rows[0].uso, false);
    const erro = await erroDe(() => comoPapel(db, "bemtevi_leitura", "select * from extensions.spatial_ref_sys limit 1"));
    assert.match(erro ?? "", /permission denied for schema extensions/);
  });

  test("as views geográficas continuam legíveis sem USAGE em extensions", async () => {
    const celulas = await comoPapel(db, "bemtevi_leitura", "select count(celula_x10)::int as n from publico.ocorrencia_celula");
    assert.ok(celulas.rows[0].n > 0);
    const malha = await comoPapel(db, "bemtevi_leitura", "select geometria->>'type' as tipo from publico.municipio_mapa limit 1");
    assert.match(malha.rows[0].tipo, /Polygon/);
  });

  // SET ROLE é conferido contra o usuário da sessão (superusuário no PGlite), então a regra é verificada pelo catálogo.
  test("não cria schemas nem assume papéis privilegiados", async () => {
    assert.match(await erroDe(() => comoPapel(db, "bemtevi_leitura", "create schema x")) ?? "", /permission denied/);
    const { rows } = await db.query(`select rolsuper, rolcreaterole, rolcreatedb, rolbypassrls, rolcanlogin from pg_roles where rolname = 'bemtevi_leitura'`);
    assert.deepEqual(rows[0], { rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolbypassrls: false, rolcanlogin: false });
    for (const papel of ["postgres", "anon", "authenticated"]) {
      const m = await db.query("select pg_has_role('bemtevi_leitura', $1, 'MEMBER') as membro", [papel]);
      assert.equal(m.rows[0].membro, false, `bemtevi_leitura não pode ser membro de ${papel}`);
    }
  });
});

describe("papéis da API do Supabase (anon, authenticated)", () => {
  for (const papel of ["anon", "authenticated"]) {
    test(`${papel} não lê publico nem protegido`, async () => {
      for (const alvo of ["publico.ocorrencia", "publico.especie", "protegido.ocorrencia", "protegido.ocorrencia_recebida"]) {
        const erro = await erroDe(() => comoPapel(db, papel, `select * from ${alvo} limit 1`));
        assert.match(erro ?? "", /permission denied/, `${papel} em ${alvo}`);
      }
    });
  }
});

describe("defesa em profundidade", () => {
  test("GRANT indevido numa tabela protegida não expõe linhas, porque o RLS não tem políticas", async () => {
    await db.exec("grant usage on schema protegido to bemtevi_leitura; grant select on protegido.ocorrencia to bemtevi_leitura;");
    try {
      const { rows } = await comoPapel(db, "bemtevi_leitura", "select count(*)::int as n from protegido.ocorrencia");
      assert.equal(rows[0].n, 0);
    } finally {
      await db.exec("revoke select on protegido.ocorrencia from bemtevi_leitura; revoke usage on schema protegido from bemtevi_leitura;");
    }
  });
});
