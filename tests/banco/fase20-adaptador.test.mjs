// Fase 20.4: adaptador de escrita (scripts/banco/adaptador-remoto.mjs) com um driver PGlite EM MEMÓRIA. O driver do
// Supabase só é exercitado nas recusas que acontecem antes de qualquer conexão. Nenhum teste acessa a rede.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import {
  aprovadosDoPlano, criarConexao, driverLocal, driverSupabase, EXECUCAO_REMOTA_LIBERADA, executarPlano, guardaDaFuncao, LIMITES, preambulo,
  semSegredos, simularMigracao, simularPublicacao, simularReversao, TIPO_JSON,
} from "../../scripts/banco/adaptador-remoto.mjs";
import { listarMigracoes } from "../../scripts/banco/local.mjs";
import { criarBanco } from "./apoio.mjs";

const todas = await listarMigracoes();

// Driver de teste com a mesma interface do driver postgres.js.
const driverPGlite = (db, { remoto = false } = {}) => ({
  remoto,
  begin: (modo, fn) =>
    db.transaction(async (tx) => {
      if (modo === "read only") await tx.exec("set transaction read only");
      return fn({ unsafe: async (sql, p) => (p?.length ? (await tx.query(sql, p)).rows : ((await tx.exec(sql)).at(-1)?.rows ?? [])) });
    }),
  encerrar: async () => {},
});

// Banco como o Supabase de hoje: migrações 1 a 8 registradas em supabase_migrations.schema_migrations.
async function bancoComoSupabase(ate = 8, { sinteticos = false } = {}) {
  const db = await PGlite.create({ extensions: { postgis } });
  await db.exec("create role anon nologin; create role authenticated nologin;");
  await db.exec("create schema supabase_migrations; create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text);");
  for (const m of todas.slice(0, ate)) {
    await db.transaction(async (tx) => {
      await tx.exec(m.sql);
      await tx.query("insert into supabase_migrations.schema_migrations (version, name, statements) values ($1, $2, $3)", [m.nome.slice(0, 14), m.nome.slice(15, -4), [m.sql]]);
    });
  }
  if (sinteticos) {
    const { readFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    await db.exec(await readFile(join(import.meta.dirname, "fixtures", "sinteticos.sql"), "utf8"));
  }
  return db;
}
const registradas = async (db) => (await db.query("select version from supabase_migrations.schema_migrations order by 1")).rows.map((r) => r.version);

describe("credenciais, TLS e segredos (sem rede)", () => {
  test("mensagens de erro sem string de conexão nem senha", () => {
    assert.equal(semSegredos("falhou postgresql://postgres.ref:s3nh4@host:5432/postgres agora"), "falhou [conexão omitida] agora");
    assert.equal(semSegredos("password=abc fim"), "password=[omitida] fim");
  });

  test("uma variável por função; função de escrita recusa o papel do site; validação recusa administrador; servidor fora do Supabase recusado", () => {
    assert.throws(() => driverSupabase("migracao", {}), /defina SUPABASE_MIGRACAO_URL/);
    assert.throws(() => driverSupabase("publicacao", { SUPABASE_PUBLICACAO_URL: "postgresql://bemtevi_site.ref:x@aws-1.pooler.supabase.com:5432/postgres" }), /não pode usar o papel do site/);
    assert.throws(() => driverSupabase("validacao", { BANCO_LEITURA_URL: "postgresql://postgres.ref:x@aws-1.pooler.supabase.com:6543/postgres" }), /nunca um administrador/);
    assert.throws(() => driverSupabase("reversao", { SUPABASE_REVERSAO_URL: "postgresql://postgres.ref:x@exemplo.invalid:5432/postgres" }), /fora de \*\.supabase\.com/);
    // A credencial de uma função não serve para outra: a migração não lê SUPABASE_PUBLICACAO_URL.
    assert.throws(() => driverSupabase("migracao", { SUPABASE_PUBLICACAO_URL: "postgresql://postgres.ref:x@aws-1.pooler.supabase.com:5432/postgres" }), /defina SUPABASE_MIGRACAO_URL/);
  });

  test("URL com ?host= (o postgres.js trocaria o servidor) ou com vários servidores: recusada antes de conectar", () => {
    const base = "postgresql://postgres.ref:x@aws-1.pooler.supabase.com:5432/postgres";
    for (const url of [`${base}?host=db.exemplo.invalid`, `${base}?port=1&sslmode=disable`]) {
      assert.throws(() => driverSupabase("migracao", { SUPABASE_MIGRACAO_URL: url }), /não pode ter parâmetros/, url);
    }
    assert.throws(() => driverSupabase("migracao", { SUPABASE_MIGRACAO_URL: "postgresql://postgres.ref:x@db.exemplo.invalid,aws-1.pooler.supabase.com/postgres" }), /único servidor/);
  });

  test("driver local: só loopback e sem parâmetros (Fase 20.5)", () => {
    for (const url of ["postgresql://u:x@aws-1.pooler.supabase.com:5432/postgres", "postgresql://u:x@10.0.0.5:5432/postgres", "postgresql://u:x@127.0.0.1:5432/postgres?host=db.exemplo.invalid"]) {
      assert.throws(() => driverLocal("migracao", url), /só aceita servidor em|não pode ter parâmetros/, url);
    }
  });

  test("json/jsonb: texto já serializado vai como está (semântica do PGlite); objetos são serializados", () => {
    assert.equal(TIPO_JSON.serialize('[{"a":1}]'), '[{"a":1}]');
    assert.equal(TIPO_JSON.serialize([{ a: 1 }]), '[{"a":1}]');
    assert.deepEqual(TIPO_JSON.from, [114, 3802]);
  });

  test("trava de código: execução remota bloqueada", () => {
    assert.equal(EXECUCAO_REMOTA_LIBERADA, false);
  });
});

describe("guardas por função", () => {
  test("comentários SQL não enganam a guarda: palavra em comentário passa, comando depois de comentário é analisado", () => {
    const g = guardaDaFuncao("backup");
    g("select 1 -- a partir do PostgreSQL 18\n from pg_class");
    assert.throws(() => g("-- select inofensivo\ndelete from protegido.lote"), /não previsto para backup/);
  });

  test("validação: só leitura", () => {
    const g = guardaDaFuncao("validacao");
    g("select count(*) from publico.especie");
    for (const s of ["insert into publico.fonte values (1)", "drop view publico.busca", "set role postgres", "select 1; delete from protegido.lote"]) assert.throws(() => g(s), /não previsto/, s);
  });

  test("publicação: só inserções do bloco C no formato da ferramenta e leituras", () => {
    const g = guardaDaFuncao("publicacao");
    g("insert into protegido.licenca_do_lote overriding system value\n select * from jsonb_populate_recordset(null::protegido.licenca_do_lote, $1::jsonb)");
    g("select protegido.reconstruir_indice_busca()");
    for (const s of [
      "insert into protegido.ocorrencia overriding system value select * from jsonb_populate_recordset(null::protegido.ocorrencia, $1::jsonb)",
      "grant select on publico.avaliacao_iucn to bemtevi_leitura",
      "delete from protegido.lote", "update protegido.fonte set nome = 'x'", "alter table protegido.fonte drop constraint fonte_papel_check",
      "insert into protegido.licenca_do_lote values (1, 'CC-BY-NC-4.0', 'x', now())",
    ]) assert.throws(() => g(s), /não previsto/, s);
  });

  // Etapa 4, decisão D2 (docs/infra/ETAPA4_MEDICAO_PUBLICACAO.md): só a publicação tem transaction_timeout de 240s.
  test("limites: 240s de transação só na publicação; instrução, lock e ociosidade iguais; migração e reversão em 90s", () => {
    const escrita = { lock_timeout: "3s", statement_timeout: "60s", idle_in_transaction_session_timeout: "5s" };
    assert.deepEqual(LIMITES.publicacao, { ...escrita, transaction_timeout: "240s" });
    for (const f of ["migracao", "reversao"]) assert.deepEqual(LIMITES[f], { ...escrita, transaction_timeout: "90s" }, f);
    assert.deepEqual(LIMITES.backup, { lock_timeout: "3s", statement_timeout: "5min", transaction_timeout: "30min", idle_in_transaction_session_timeout: "60s" });
    assert.deepEqual(LIMITES.validacao, { lock_timeout: "3s", statement_timeout: "5min", transaction_timeout: "10min", idle_in_transaction_session_timeout: "60s" });
    // O preâmbulo de cada transação leva exatamente esses valores.
    assert.ok(preambulo("publicacao").includes("set local transaction_timeout = '240s'"));
    assert.ok(!preambulo("publicacao").includes("set local transaction_timeout = '90s'"));
    for (const f of ["migracao", "reversao"]) {
      assert.ok(preambulo(f).includes("set local transaction_timeout = '90s'"), f);
      assert.ok(!preambulo(f).some((s) => s.includes("240s")), f);
    }
    for (const f of ["publicacao", "migracao", "reversao"]) {
      for (const s of ["set local statement_timeout = '60s'", "set local lock_timeout = '3s'", "set local idle_in_transaction_session_timeout = '5s'"]) assert.ok(preambulo(f).includes(s), `${f}: ${s}`);
    }
  });

  test("limites: a guarda de cada função só aceita o seu próprio transaction_timeout (nem o da outra, nem desligado)", () => {
    const pub = guardaDaFuncao("publicacao");
    pub("set local transaction_timeout = '240s'");
    for (const s of ["set local transaction_timeout = '90s'", "set local transaction_timeout = '0'", "set local transaction_timeout = '300s'", "set local statement_timeout = '240s'"]) {
      assert.throws(() => pub(s), /não previsto para publicação/, s);
    }
    for (const f of ["migracao", "reversao"]) {
      const g = guardaDaFuncao(f);
      g("set local transaction_timeout = '90s'");
      for (const s of ["set local transaction_timeout = '240s'", "set local transaction_timeout = '0'"]) assert.throws(() => g(s), /não previsto/, `${f}: ${s}`);
    }
  });

  test("migração: só arquivos revisados (pelo SHA-256) e o registro", () => {
    const m = todas[8];
    const g = guardaDaFuncao("migracao", new Set([m.sha256]));
    g(m.sql);
    g("insert into supabase_migrations.schema_migrations (version, name, statements) values ($1, $2, $3)");
    assert.throws(() => g(`${m.sql}\ngrant all on schema protegido to anon;`), /não previsto/);
    assert.throws(() => g("delete from supabase_migrations.schema_migrations where version = $1"), /não previsto/);
  });
});

describe("migração pelo adaptador (driver PGlite, banco como o Supabase de hoje)", () => {
  test("simular → revisar → executar: 9 a 14 uma a uma, grupo 15–17 numa transação, depois a 18 e a 19; IUCN sem leitura; sessões em UTC", async () => {
    const db = await bancoComoSupabase(8, { sinteticos: true });
    const leitura = criarConexao("migracao", driverPGlite(db));
    // A conexão de migração não aceita nem uma consulta qualquer; o fuso é conferido pela de validação.
    await assert.rejects(leitura.query("select current_setting('TimeZone') as tz"), /não previsto para migracao/);
    assert.equal((await criarConexao("validacao", driverPGlite(db)).query("select current_setting('TimeZone') as tz")).rows[0].tz, "UTC");
    const plano = await simularMigracao(leitura);
    assert.deepEqual(plano.passos.map((l) => l.length), [1, 1, 1, 1, 1, 1, 3, 1, 1]);
    assert.match(plano.texto, /TRANSAÇÃO 7 de 9: 20261201140000_categoria_iucn_publica\.sql \+ 20261201150000_listas_nacionais_de_ameacadas\.sql \+ 20261202120000/);
    for (const m of plano.passos.flat()) assert.ok(plano.texto.includes(m.sql), m.nome);
    const escrita = criarConexao("migracao", driverPGlite(db), aprovadosDoPlano(plano));
    await assert.rejects(executarPlano(plano, "0".repeat(64), escrita), /não corresponde ao plano revisado/);
    const feitos = await executarPlano(plano, plano.token, escrita);
    assert.equal(feitos.length, 9);
    assert.equal((await registradas(db)).length, 19);
    assert.equal((await db.query("select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as l")).rows[0].l, false);
    assert.equal((await simularMigracao(leitura)).passos.length, 0, "nada pendente");
    await db.close();
  });

  test("plano adulterado (SQL diferente do revisado) é recusado pela guarda antes de ir ao banco", async () => {
    const db = await bancoComoSupabase(8);
    const plano = await simularMigracao(criarConexao("migracao", driverPGlite(db)));
    const escrita = criarConexao("migracao", driverPGlite(db), aprovadosDoPlano(plano));
    plano.passos[0][0] = { ...plano.passos[0][0], sql: `${plano.passos[0][0].sql}\ngrant usage on schema protegido to anon;` };
    await assert.rejects(executarPlano(plano, plano.token, escrita), /comando não previsto para migracao/);
    assert.equal((await registradas(db)).length, 8);
    assert.equal((await db.query("select has_schema_privilege('anon', 'protegido', 'USAGE') as u")).rows[0].u, false);
    await db.close();
  });

  test("banco mudou depois da revisão: recusa", async () => {
    const db = await bancoComoSupabase(8);
    const plano = await simularMigracao(criarConexao("migracao", driverPGlite(db)));
    const m = todas[8];
    await db.transaction(async (tx) => {
      await tx.exec(m.sql);
      await tx.query("insert into supabase_migrations.schema_migrations (version, name, statements) values ($1, $2, $3)", [m.nome.slice(0, 14), "x", [m.sql]]);
    });
    await assert.rejects(executarPlano(plano, plano.token, criarConexao("migracao", driverPGlite(db), aprovadosDoPlano(plano))), /estado do banco mudou/);
    await db.close();
  });

  test("driver remoto com a trava desligada: nada é executado (nenhuma transação aberta)", async () => {
    const db = await bancoComoSupabase(8);
    const plano = await simularMigracao(criarConexao("migracao", driverPGlite(db)));
    let aberturas = 0;
    const remoto = { remoto: true, begin: async () => { aberturas++; throw new Error("não deveria abrir"); }, encerrar: async () => {} };
    await assert.rejects(executarPlano(plano, plano.token, criarConexao("migracao", remoto, aprovadosDoPlano(plano))), /execução remota bloqueada/);
    assert.equal(aberturas, 0);
    await db.close();
  });

  test("a validação não abre transação de escrita", () => {
    const c = criarConexao("validacao", driverPGlite(null));
    assert.throws(() => c.transaction(async () => {}), /não abre transação de escrita/);
  });
});

describe("reversão pelo adaptador (driver PGlite)", () => {
  test("simular e executar a reversão até a 8: grupo 17–15 numa transação, registro limpo, IUCN nunca legível", async () => {
    const db = await bancoComoSupabase(17, { sinteticos: true });
    const plano = await simularReversao(criarConexao("reversao", driverPGlite(db)), "20261118120000");
    assert.deepEqual(plano.passos.map((l) => l.length), [3, 1, 1, 1, 1, 1, 1]);
    await executarPlano(plano, plano.token, criarConexao("reversao", driverPGlite(db), aprovadosDoPlano(plano)));
    assert.equal((await registradas(db)).length, 8);
    const { rows } = await db.query("select to_regclass('publico.avaliacao_iucn') as iucn, to_regclass('publico.busca_palavra') as bp, to_regclass('publico.busca') as b");
    assert.deepEqual([rows[0].iucn, rows[0].bp, rows[0].b !== null], [null, null, true]);
    await db.close();
  });
});

describe("publicação do bloco C pelo adaptador (driver PGlite)", () => {
  test("simular → revisar → executar; plano alterado depois da revisão é recusado; segunda simulação vazia", async () => {
    const origem = await criarBanco({ sinteticos: true });
    const destino = await criarBanco({ sinteticos: true });
    await origem.exec(`
      insert into protegido.licenca_do_lote (lote_id, licenca, evidencia) select id, 'CC-BY-4.0', '[SINTÉTICO]' from protegido.lote where descricao = 'sintetico-taxonomia';
      insert into protegido.regra_nome_popular (alvo, chave, motivo, evidencia, proposta_por) values ('chave', 'sintetico arvore de teste', 'outro', '[SINTÉTICO]', '[SINTÉTICO]');`);
    const conexao = criarConexao("publicacao", driverPGlite(destino));
    const plano = await simularPublicacao(origem, conexao);
    assert.match(plano.texto, /licenca_do_lote: 1 de 1 linhas/);
    assert.match(plano.texto, /regra_nome_popular: 1 de 1 linhas/);
    // A origem muda depois da revisão: a execução recusa.
    await origem.exec("insert into protegido.regra_nome_popular (alvo, chave, motivo, evidencia, proposta_por) values ('chave', 'outra', 'outro', 'x', 'x')");
    await assert.rejects(executarPlano(plano, plano.token, conexao, { origem }), /plano de publicação mudou/);
    assert.equal((await destino.query("select count(*)::int as n from protegido.regra_nome_popular")).rows[0].n, 0);
    // Novo ciclo: simular, revisar, executar.
    const novo = await simularPublicacao(origem, conexao);
    const relatorio = await executarPlano(novo, novo.token, conexao, { origem });
    assert.equal(relatorio.find((r) => r.tabela === "regra_nome_popular").inseridas, 2);
    assert.ok((await simularPublicacao(origem, conexao)).resumo.every((r) => r.inserir === 0));
    await origem.close();
    await destino.close();
  });
});
