// Fase 20.3: scripts de reversão das migrações 9 a 17 (supabase/reversao/, executados por scripts/banco/reverter.mjs).
// Para cada alvo, um banco com TODAS as migrações e dados sintéticos é revertido até o alvo e comparado com um banco
// novo que só tem as migrações até o alvo: a estrutura (colunas, restrições, índices, views, funções, gatilhos, RLS,
// privilégios) precisa ser idêntica, e os dados das tabelas que permanecem, inalterados (MD5).
// Bancos PGlite EM MEMÓRIA, descartados no fim. Nada aqui acessa o banco local persistente nem o Supabase.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import { estrutura, comparar } from "../../scripts/banco/estrutura.mjs";
import { listarMigracoes } from "../../scripts/banco/local.mjs";
import { planejarReversao, reverterAte } from "../../scripts/banco/reverter.mjs";
import { criarBanco } from "./apoio.mjs";

const todas = await listarMigracoes();

// Banco novo só com as migrações até o prefixo alvo (inclusive), registradas como o aplicador faz.
async function bancoAte(alvo) {
  const db = await PGlite.create({ extensions: { postgis } });
  await db.exec("create role anon nologin; create role authenticated nologin;");
  await db.exec("create schema bemtevi_local; create table bemtevi_local.migracao (nome text primary key, sha256 text not null, aplicada_em timestamptz not null default now());");
  for (const m of todas.slice(0, todas.findIndex((x) => x.nome.startsWith(alvo)) + 1)) {
    await db.transaction(async (tx) => {
      await tx.exec(m.sql);
      await tx.query("insert into bemtevi_local.migracao (nome, sha256) values ($1, $2)", [m.nome, m.sha256]);
    });
  }
  return db;
}

// Estrutura num banco à parte da sessão de trabalho (estrutura() fixa o search_path da sessão).
async function estruturaDe(db) {
  const e = await estrutura(async (q) => (await db.query(q)).rows);
  await db.exec("reset search_path");
  return e;
}

// MD5 de cada tabela de protegido (dados), em ordem estável.
async function dados(db) {
  const tabelas = (await db.query("select tablename from pg_tables where schemaname = 'protegido' order by 1")).rows.map((r) => r.tablename);
  const r = {};
  for (const t of tabelas) {
    const [x] = (await db.query(`select count(*)::int as n, md5(coalesce(string_agg(to_jsonb(t)::text, E'\\n' order by to_jsonb(t)::text), '')) as h from protegido.${t} t`)).rows;
    r[t] = `${x.n}:${x.h}`;
  }
  return r;
}

const ALVOS = [
  ["20261204120000", "18 (desfaz a 19)"],
  ["20261202120000", "17 (desfaz a 18)"],
  ["20261201130000", "14 (desfaz o grupo 17 + 16 + 15)"],
  ["20261201120000", "13"],
  ["20261130140000", "12"],
  ["20261130130000", "11"],
  ["20261130120000", "10"],
  ["20261118180000", "9"],
  ["20261118120000", "8 (estado atual do Supabase)"],
];

describe("reversão até cada estado anterior: estrutura idêntica, dados preservados", () => {
  for (const [alvo, rotulo] of ALVOS) {
    test(`reverter até a migração ${rotulo}`, async () => {
      const db = await criarBanco({ sinteticos: true });
      const antes = await dados(db);
      const revertidas = await reverterAte(db, alvo);
      assert.ok(revertidas.length > 0);
      const referencia = await bancoAte(alvo);
      const diferencas = comparar(await estruturaDe(referencia), await estruturaDe(db));
      assert.deepEqual(diferencas, {}, JSON.stringify(diferencas).slice(0, 1500));
      const depois = await dados(db);
      for (const [t, h] of Object.entries(depois)) assert.equal(h, antes[t], `dados de protegido.${t} alterados`);
      const registradas = (await db.query("select nome from bemtevi_local.migracao order by nome")).rows.map((r) => r.nome);
      assert.deepEqual(registradas, (await referencia.query("select nome from bemtevi_local.migracao order by nome")).rows.map((r) => r.nome));
      // A busca continua funcionando com o índice do estado restaurado.
      assert.ok((await db.query("select count(*)::int as n from publico.busca")).rows[0].n > 0);
      await referencia.close();
      await db.close();
    });
  }
});

describe("reversão: ordem, grupo atômico e proteção dos dados", () => {
  test("ordem inversa; o grupo 17 + 16 + 15 é revertido num lote só", async () => {
    const aplicadas = new Set(todas.map((m) => m.nome));
    const lotes = await planejarReversao(aplicadas, "20261118120000");
    assert.deepEqual(lotes.map((l) => l.map((m) => m.nome.slice(0, 14))), [
      ["20261207120000"],
      ["20261204120000"],
      ["20261202120000", "20261201150000", "20261201140000"],
      ["20261201130000"], ["20261201120000"], ["20261130140000"], ["20261130130000"], ["20261130120000"], ["20261118180000"],
    ]);
  });

  test("não é possível reverter só a 17 (isso devolveria a leitura pública da IUCN) nem parar dentro do grupo", async () => {
    const aplicadas = new Set(todas.map((m) => m.nome));
    await assert.rejects(planejarReversao(aplicadas, "20261201150000"), /só pode ser revertido inteiro/);
    await assert.rejects(planejarReversao(aplicadas, "20261201140000"), /só pode ser revertido inteiro/);
  });

  test("a reversão isolada da 17 não devolve a leitura da IUCN", async () => {
    const db = await criarBanco();
    const { scriptDeReversao } = await import("../../scripts/banco/reverter.mjs");
    await db.exec(await scriptDeReversao("20261202120000"));
    const { rows } = await db.query("select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as legivel");
    await db.close();
    assert.deepEqual(rows, [{ legivel: false }]);
  });

  test("tabela com dados não é removida: a reversão para e os dados ficam (licenca_do_lote)", async () => {
    const db = await criarBanco({ sinteticos: true });
    await db.exec("insert into protegido.licenca_do_lote (lote_id, licenca, evidencia) select id, 'CC-BY-4.0', '[SINTÉTICO] evidência' from protegido.lote order by id limit 1");
    const antes = await dados(db);
    await assert.rejects(reverterAte(db, "20261130130000"), /reversão recusada: protegido.licenca_do_lote tem dados/);
    // Os lotes anteriores (17 a 13) foram revertidos; a 12 não: o banco fica no estado da 12, com os dados intactos.
    const registradas = (await db.query("select max(nome) as ultima from bemtevi_local.migracao")).rows[0].ultima;
    assert.match(registradas, /^20261130140000/);
    const depois = await dados(db);
    assert.equal(depois.licenca_do_lote, antes.licenca_do_lote);
    await db.close();
  });

  for (const [tabela, insercao, alvo] of [
    [
      "avaliacao_nacional_recebida",
      `insert into protegido.avaliacao_nacional_recebida (lote_id, linha, grupo_lista, nome_recebido, nome_normalizado, categoria, nova_inclusao, ato_normativo, ato_publicado_em)
       select id, 1, 'flora', 'Sinteticus rarus', 'Sinteticus rarus', 'VU', false, '[SINTÉTICO] Portaria', '2026-01-02' from protegido.lote order by id limit 1`,
      "20261201130000",
    ],
    [
      "regra_nome_popular",
      "insert into protegido.regra_nome_popular (alvo, chave, motivo, evidencia, proposta_por) values ('chave', 'teste', 'outro', '[SINTÉTICO]', '[SINTÉTICO]')",
      "20261130120000",
    ],
  ]) {
    test(`guarda de ${tabela}: com dados, a reversão para e nada é apagado`, async () => {
      const db = await criarBanco({ sinteticos: true });
      await db.exec(insercao);
      const antes = await dados(db);
      await assert.rejects(reverterAte(db, alvo), new RegExp(`reversão recusada: protegido.${tabela} tem dados`));
      assert.equal((await dados(db))[tabela], antes[tabela]);
      await db.close();
    });
  }

  test("a comparação de estrutura detecta diferença (controle: estados 13 e 14 não são iguais)", async () => {
    const a = await bancoAte("20261201120000");
    const b = await bancoAte("20261201130000");
    const d = comparar(await estruturaDe(a), await estruturaDe(b));
    await a.close();
    await b.close();
    assert.ok(Object.keys(d).length > 0);
    assert.ok(d.views?.so_b.includes("protegido.nome_popular_efetivo") || JSON.stringify(d).includes("nome_popular_efetivo"));
  });

  test("fonte com papel 'conservacao' impede reverter a 15 (a restrição anterior não a aceitaria)", async () => {
    const db = await criarBanco({ sinteticos: true });
    await db.exec("insert into protegido.fonte (codigo, nome, papel, url) values ('teste-mma', '[SINTÉTICO]', 'conservacao', 'https://teste.invalid')");
    await assert.rejects(reverterAte(db, "20261201130000"), /fonte com papel conservacao/);
    // O grupo inteiro foi desfeito pela falha: 15, 16 e 17 continuam aplicadas e a IUCN continua sem leitura.
    const { rows } = await db.query(`select count(*)::int as n, bool_and(true) from bemtevi_local.migracao where nome >= '20261201140000'`);
    assert.equal(rows[0].n, 3);
    assert.equal((await db.query("select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as l")).rows[0].l, false);
    await db.close();
  });
});
