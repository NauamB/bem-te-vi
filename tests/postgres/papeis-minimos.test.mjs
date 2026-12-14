// Fase 20.6: viabilidade da PROPOSTA de papéis mínimos (supabase/propostas/papeis-minimos.sql) no PostgreSQL 17 local e
// descartável de TESTE_POSTGRES_URL. Nada aqui toca o Supabase.
//
// Simulação do Supabase: o dono dos objetos é `postgres_simulado`, NÃO superusuário, com CREATEROLE e BYPASSRLS (os
// atributos esperados do `postgres` do Supabase, PENDENTES de conferência remota só leitura). PostGIS no schema
// `extensions`, criado pelo superusuário, com USAGE concedido ao dono com GRANT OPTION. anon e authenticated existem.
// Cada operação roda pelo adaptador com o LOGIN do seu papel (senha aleatória, só neste teste). Só dados SINTÉTICOS.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import {
  aprovadosDoPlano, criarConexao, driverLocal, executarPlano, simularMigracao, simularPublicacao, simularReversao,
} from "../../scripts/banco/adaptador-remoto.mjs";
import { exportarBackup, restaurarBackup } from "../../scripts/banco/backup.mjs";
import { comparar, estrutura } from "../../scripts/banco/estrutura.mjs";
import { listarMigracoes } from "../../scripts/banco/local.mjs";
import { abrirCluster, comoPGlite, conectar, prepararComoSupabase, pular, URL_TESTE } from "./apoio.mjs";

const RAIZ = join(import.meta.dirname, "..", "..");
const PROPOSTA = join(RAIZ, "supabase", "propostas", "papeis-minimos.sql");
const REVERTER = join(RAIZ, "supabase", "propostas", "papeis-minimos.reverter.sql");
const LOGINS = ["bemtevi_migracao", "bemtevi_reversao", "bemtevi_publicacao", "bemtevi_backup", "bemtevi_validacao"];
const DONO = "postgres_simulado";

describe("proposta de papéis mínimos (PostgreSQL 17 real, dono não superusuário)", { skip: pular }, () => {
  let cluster;
  let banco;
  let admin; // superusuário, só para preparar e conferir
  let dono; // sessão do dono simulado
  const senhas = {};
  const abertos = [];
  const urlDe = (usuario, nomeBanco = banco) => {
    const u = new URL(URL_TESTE);
    u.username = usuario;
    u.password = senhas[usuario];
    u.pathname = `/${nomeBanco}`;
    return u.toString();
  };
  const sessao = (usuario, opcoes) => {
    const s = conectar(urlDe(usuario), opcoes);
    abertos.push(s);
    return s;
  };
  const driver = (funcao, usuario) => {
    const d = driverLocal(funcao, urlDe(usuario));
    abertos.push({ end: () => d.encerrar() });
    return d;
  };
  const estruturaDe = async (s) => {
    const e = await estrutura((q) => s.unsafe(q));
    await s.unsafe("reset search_path");
    return e;
  };
  const registradas = async () => (await admin`select version from supabase_migrations.schema_migrations order by 1`).map((r) => r.version);
  const comoSite = (sql) => sessao("bemtevi_site").begin(async (tx) => {
    await tx.unsafe("set local statement_timeout = '8s'");
    return tx.unsafe(sql);
  });
  // Comando direto no banco (fora do adaptador) com o login do papel: deve ser recusado pelo PostgreSQL.
  const recusado = async (usuario, sql, erro = /permission denied|row-level security|must be owner|somente inserção/) =>
    assert.rejects(sessao(usuario).unsafe(sql), erro, `${usuario}: ${sql}`);
  let antes;

  before(async () => {
    cluster = await abrirCluster();
    senhas[DONO] = randomBytes(18).toString("hex");
    await cluster.admin.unsafe(`create role ${DONO} login nosuperuser createrole createdb bypassrls password '${senhas[DONO]}'`);
    await cluster.admin.unsafe("create role anon nologin; create role authenticated nologin;");
    banco = `bemtevi_papeis_${Date.now()}`;
    await cluster.admin.unsafe(`create database ${banco} owner ${DONO}`);
    cluster.registrarBanco(banco);
    const u = new URL(URL_TESTE);
    u.pathname = `/${banco}`;
    admin = conectar(u.toString(), { connection: { TimeZone: "UTC" } });
    abertos.push(admin);
    await admin.unsafe(`create schema extensions; create extension postgis with schema extensions;
      grant usage on schema extensions to ${DONO} with grant option;`);
    dono = sessao(DONO, { connection: { TimeZone: "UTC" } });
    await prepararComoSupabase(dono, { sinteticos: true }); // 1 a 18, pelo dono não superusuário
    senhas.bemtevi_site = randomBytes(18).toString("hex");
    await dono.unsafe(`create role bemtevi_site login password '${senhas.bemtevi_site}' in role bemtevi_leitura`);
    antes = await estruturaDe(admin);
  });
  after(async () => {
    for (const s of abertos) await s.end().catch(() => {});
    await cluster?.encerrar();
  });

  test("a proposta roda como o dono não superusuário: tudo passa a bemtevi_dono, privilégios públicos idênticos, IUCN fechada", async () => {
    await dono.unsafe(await readFile(PROPOSTA, "utf8"));
    const fora = await admin`select c.oid::regclass::text as o from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('protegido', 'publico') and c.relowner <> 'bemtevi_dono'::regrole
      union all select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('protegido', 'publico') and p.proowner <> 'bemtevi_dono'::regrole`;
    assert.deepEqual(fora.map((r) => r.o), []);
    assert.deepEqual(comparar(antes, await estruturaDe(admin)), {}, "privilégios de anon, authenticated e bemtevi_leitura inalterados");
    assert.equal((await admin`select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as l`)[0].l, false);
    // Logins: criados sem login; a senha só existe na janela (aqui, a do teste).
    assert.deepEqual((await admin`select rolname, rolcanlogin from pg_roles where rolname = any(${LOGINS}) order by 1`).map((r) => r.rolcanlogin), [false, false, false, false, false]);
    for (const p of LOGINS) {
      senhas[p] = randomBytes(18).toString("hex");
      await dono.unsafe(`alter role ${p} login password '${senhas[p]}'`);
    }
    // O site continua funcionando (views agora do bemtevi_dono).
    await comoSite("select count(*) from publico.busca_palavra");
    await comoSite("select count(*) from publico.especie");
    await comoSite("select count(*) from publico.avaliacao_nacional");
    await assert.rejects(comoSite("select 1 from publico.avaliacao_iucn"), /permission denied/);
    // Segunda execução: recusada pela pré-condição.
    await assert.rejects(dono.unsafe(await readFile(PROPOSTA, "utf8")), /execute como o dono atual|já existem/);
    await dono.unsafe("rollback").catch(() => {});
  });

  test("publicação do bloco C pelo adaptador com bemtevi_publicacao (sem ser dono): insere, refaz o índice (MAINTAIN) e confere", async () => {
    const o = await cluster.criarBanco("bemtevi_papeis_origem");
    const so = conectar(o.url, { connection: { TimeZone: "UTC" } });
    abertos.push(so);
    await prepararComoSupabase(so, { sinteticos: true });
    await so.unsafe(`
      insert into protegido.licenca_do_lote (lote_id, licenca, evidencia) select id, 'CC-BY-4.0', '[SINTÉTICO]' from protegido.lote where descricao = 'sintetico-taxonomia';
      insert into protegido.regra_nome_popular (alvo, chave, motivo, evidencia, proposta_por) values ('chave', 'sintetico arvore de teste', 'outro', '[SINTÉTICO]', '[SINTÉTICO]');
      insert into protegido.decisao_regra_nome_popular (regra_id, situacao, decidido_por, justificativa) select id, 'aprovada', 'x', 'x' from protegido.regra_nome_popular;
      insert into protegido.tratamento_nome_popular (nome_popular_id, tipos, justificativa, fonte_documental, proposta_por)
        select id, array['correcao_ortografica'], 'x', 'x', 'x' from protegido.nome_popular_recebido order by id limit 1;
      insert into protegido.nome_popular_tratado (tratamento_id, ordem, nome) select id, 1, '[SINTÉTICO] tratada' from protegido.tratamento_nome_popular;
      insert into protegido.decisao_tratamento_nome_popular (tratamento_id, situacao, decidido_por, justificativa) select id, 'aprovada', 'x', 'x' from protegido.tratamento_nome_popular;`);
    const origem = comoPGlite(so);
    const conexao = criarConexao("publicacao", driver("publicacao", "bemtevi_publicacao"));
    const plano = await simularPublicacao(origem, conexao);
    const relatorio = await executarPlano(plano, plano.token, conexao, { origem });
    assert.deepEqual(relatorio.filter((r) => r.inseridas).map((r) => [r.tabela, r.inseridas]), [
      ["licenca_do_lote", 1], ["regra_nome_popular", 1], ["decisao_regra_nome_popular", 1], ["tratamento_nome_popular", 1], ["nome_popular_tratado", 1], ["decisao_tratamento_nome_popular", 1],
    ]);
    // O índice refeito pela publicação já traz o nome tratado.
    assert.ok((await comoSite("select count(*)::int as n from publico.busca where texto = '[SINTÉTICO] tratada'"))[0].n > 0);
  });

  test("publicação: o PostgreSQL recusa tudo fora do previsto (alterar, apagar, DDL, GRANT, outras tabelas, fonte que não é de conservação, IUCN)", async () => {
    const p = "bemtevi_publicacao";
    for (const sql of [
      "update protegido.regra_nome_popular set motivo = 'outro'",
      "delete from protegido.decisao_regra_nome_popular",
      "truncate protegido.licenca_do_lote",
      "insert into protegido.especie (nome, familia, genero, lote_id) values ('x', 'x', 'x', 1)",
      "select count(*) from protegido.ocorrencia",
      "select count(*) from protegido.ocorrencia_recebida",
      "select 1 from publico.avaliacao_iucn",
      "create table protegido.intrusa (x int)",
      "grant select on publico.avaliacao_iucn to bemtevi_leitura",
      "alter table protegido.fonte drop constraint fonte_papel_check",
      "insert into protegido.fonte (codigo, nome, papel, url) values ('teste-sintetico-x', '[SINTÉTICO]', 'territorio', 'https://teste.invalid/x')",
      "drop materialized view protegido.indice_busca",
      // UPDATE em id existe só para o gatilho travar a linha: toda alteração real é recusada.
      "update protegido.nome_popular_recebido set id = default where id = (select min(id) from protegido.nome_popular_recebido)",
      "update protegido.nome_popular_recebido set nome = 'x'",
      "delete from protegido.nome_popular_recebido",
    ]) {
      await recusado(p, sql);
    }
    // Fonte de conservação: permitida (é o que a publicação das listas oficiais insere). Desfeita em seguida: a reversão
    // da 15, testada adiante, recusa-se a apagar dados de conservação.
    await assert.rejects(sessao(p).begin(async (tx) => {
      await tx.unsafe("insert into protegido.fonte (codigo, nome, papel, url) values ('teste-sintetico-conservacao', '[SINTÉTICO]', 'conservacao', 'https://teste.invalid/c')");
      throw new Error("desfazer");
    }), /desfazer/);
  });

  test("backup pelo adaptador com bemtevi_backup: exporta tudo (BYPASSRLS), restaura idêntico; nada escreve; papel sem BYPASSRLS falha em vez de exportar vazio", async () => {
    const pasta = await mkdtemp(join(tmpdir(), "bemtevi-papeis-"));
    // Índice de busca atualizado na origem (como no Supabase depois das migrações): a restauração o refaz e compara.
    await dono.begin(async (tx) => {
      await tx.unsafe("set local role bemtevi_dono");
      await tx.unsafe("select protegido.reconstruir_indice_busca()");
    });
    try {
      const c = criarConexao("backup", driver("backup", "bemtevi_backup"));
      const m = await exportarBackup((fn) => c.leitura((tx) => fn(async (s, p = []) => (await tx.query(s, p)).rows)), pasta, { registro: "supabase_migrations.schema_migrations" });
      for (const t of m.tabelas) assert.equal(t.linhas, (await admin.unsafe(`select count(*)::int as n from protegido.${t.tabela}`))[0].n, t.tabela);
      assert.ok(m.tabelas.find((t) => t.tabela === "ocorrencia").linhas > 0, "RLS ignorado: ocorrências exportadas");
      assert.equal(m.migracoes.length, 19);
      const destino = await cluster.criarBanco("bemtevi_papeis_restaurado");
      const novo = comoPGlite(conectar(destino.url, { connection: { TimeZone: "UTC" } }));
      const r = await restaurarBackup(pasta, novo);
      await novo.close();
      assert.deepEqual(r.problemas, []);
      for (const sql of ["insert into protegido.regra_nome_popular (alvo, chave, motivo, evidencia, proposta_por) values ('chave', 'x', 'outro', 'x', 'x')",
        "delete from protegido.lote", "create table protegido.intrusa (x int)",
        "begin read write; insert into protegido.licenca_do_lote (lote_id, licenca, evidencia) values (1, 'CC0-1.0', 'x'); commit"]) {
        await recusado("bemtevi_backup", sql, /permission denied|read-only transaction/);
      }
      // Sem BYPASSRLS (só SELECT), a mesma exportação FALHA por RLS em vez de sair vazia.
      senhas.teste_sem_bypassrls = randomBytes(18).toString("hex");
      await dono.unsafe(`create role teste_sem_bypassrls login password '${senhas.teste_sem_bypassrls}';
        grant usage on schema supabase_migrations, extensions to teste_sem_bypassrls;
        grant select on supabase_migrations.schema_migrations to teste_sem_bypassrls;
        grant bemtevi_leitura to teste_sem_bypassrls;`);
      // Depois da proposta, só o dono concede em protegido e publico.
      await dono.begin(async (tx) => {
        await tx.unsafe("set local role bemtevi_dono");
        await tx.unsafe("grant usage on schema protegido, publico to teste_sem_bypassrls; grant select on all tables in schema protegido, publico to teste_sem_bypassrls;");
      });
      const sem = criarConexao("backup", driver("backup", "teste_sem_bypassrls"));
      await assert.rejects(exportarBackup((fn) => sem.leitura((tx) => fn(async (s, p = []) => (await tx.query(s, p)).rows)), join(pasta, "sem"), { registro: "supabase_migrations.schema_migrations" }), /row-level security/);
    } finally {
      await rm(pasta, { recursive: true, force: true });
    }
  });

  test("validação (bemtevi_validacao) só lê o registro e o catálogo; migração e reversão sem set role não leem dados", async () => {
    const v = criarConexao("validacao", driver("validacao", "bemtevi_validacao"));
    assert.equal((await v.query("select count(*)::int as n from supabase_migrations.schema_migrations")).rows[0].n, 19);
    assert.equal((await v.query("select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as l")).rows[0].l, false);
    for (const sql of ["select count(*) from protegido.especie", "select count(*) from publico.especie", "delete from supabase_migrations.schema_migrations"]) {
      await recusado("bemtevi_validacao", sql, /permission denied|read-only transaction/);
    }
    for (const p of ["bemtevi_migracao", "bemtevi_reversao"]) await recusado(p, "select count(*) from protegido.especie");
  });

  test("reversão (bemtevi_reversao) e migração (bemtevi_migracao) pelo adaptador, com set role bemtevi_dono; sem o papel, nada", async () => {
    // Sem assumir o dono, o login não herda nada: nem lê o registro.
    await assert.rejects(simularMigracao(criarConexao("migracao", driver("migracao", "bemtevi_migracao"))), /permission denied/);
    const opcoes = { papel: "bemtevi_dono" };
    const rev = await simularReversao(criarConexao("reversao", driver("reversao", "bemtevi_reversao"), undefined, opcoes), "20261201130000");
    assert.deepEqual(rev.passos.map((l) => l.length), [1, 1, 3]);
    await executarPlano(rev, rev.token, criarConexao("reversao", driver("reversao", "bemtevi_reversao"), aprovadosDoPlano(rev), opcoes));
    assert.equal((await registradas()).length, 14);
    const plano = await simularMigracao(criarConexao("migracao", driver("migracao", "bemtevi_migracao"), undefined, opcoes));
    await executarPlano(plano, plano.token, criarConexao("migracao", driver("migracao", "bemtevi_migracao"), aprovadosDoPlano(plano), opcoes));
    assert.equal((await registradas()).length, 19);
    const donos = await admin`select distinct relowner::regrole::text as d from pg_class where oid in (to_regclass('publico.avaliacao_iucn'), to_regclass('publico.avaliacao_nacional'), to_regclass('protegido.avaliacao_nacional_recebida'))`;
    assert.deepEqual(donos.map((r) => r.d), ["bemtevi_dono"], "objetos recriados ficam com o dono certo");
    // Nenhum papel público nem de operação lê a IUCN; só o backup (interno, só leitura, que já lê os dados brutos).
    for (const papel of ["bemtevi_leitura", "bemtevi_site", "anon", "authenticated", ...LOGINS.filter((p) => p !== "bemtevi_backup")]) {
      assert.equal((await admin`select has_table_privilege(${papel}, 'publico.avaliacao_iucn', 'SELECT') as l`)[0].l, false, papel);
    }
    await comoSite("select count(*) from publico.avaliacao_nacional");
    // Limitação registrada: a tabela recriada pela 16 perde as concessões da publicação; o backup as mantém (privilégio padrão).
    const [g] = await admin`select has_table_privilege('bemtevi_publicacao', 'protegido.avaliacao_nacional_recebida', 'INSERT') as pub,
      has_table_privilege('bemtevi_backup', 'protegido.avaliacao_nacional_recebida', 'SELECT') as bkp`;
    assert.deepEqual({ ...g }, { pub: false, bkp: true });
    // papel de execução só para migração e reversão.
    assert.throws(() => criarConexao("publicacao", driver("publicacao", "bemtevi_publicacao"), undefined, opcoes), /só para migração e reversão/);
  });

  test("reversão da proposta: papéis removidos, propriedade devolvida, sem políticas, estrutura idêntica à de antes", async () => {
    await dono.unsafe(await readFile(REVERTER, "utf8"));
    assert.deepEqual((await admin`select rolname from pg_roles where rolname like 'bemtevi\\_%' order by 1`).map((r) => r.rolname), ["bemtevi_leitura", "bemtevi_site"]);
    assert.deepEqual((await admin`select distinct nspowner::regrole::text as d from pg_namespace where nspname in ('protegido', 'publico')`).map((r) => r.d), [DONO]);
    assert.equal((await admin`select count(*)::int as n from pg_policies where schemaname = 'protegido'`)[0].n, 0);
    assert.deepEqual(comparar(antes, await estruturaDe(admin)), {});
    await comoSite("select count(*) from publico.busca_palavra");
  });

  test("por que a proposta exige a 9 aplicada antes: executada por outro papel, a revogação em extensions não acontece", async () => {
    const d = await cluster.criarBanco("bemtevi_papeis_ordem");
    const s = conectar(d.url.replace(/\/\/[^@]+@/, `//${DONO}:${senhas[DONO]}@`), { onnotice: () => {} });
    abertos.push(s);
    const sa = conectar(d.url);
    abertos.push(sa);
    await sa.unsafe(`create schema extensions; create extension postgis with schema extensions; grant usage on schema extensions to ${DONO} with grant option;
      grant create on database ${d.nome} to ${DONO};`);
    const todas = await listarMigracoes();
    await prepararComoSupabase(s, { ate: "20261118180000" });
    assert.equal((await sa`select has_schema_privilege('bemtevi_leitura', 'extensions', 'USAGE') as u`)[0].u, true, "1 a 8 concedem USAGE");
    // Outro dono (como bemtevi_dono) aplica a 9.
    await s.unsafe(`create role teste_dono_demo nologin; grant teste_dono_demo to current_user with inherit false, set true;
      grant usage on schema extensions to teste_dono_demo; alter schema protegido owner to teste_dono_demo; alter schema publico owner to teste_dono_demo;`);
    const avisos = [];
    const sd = conectar(d.url.replace(/\/\/[^@]+@/, `//${DONO}:${senhas[DONO]}@`), { onnotice: (n) => avisos.push(n.message) });
    abertos.push(sd);
    await sd.begin(async (tx) => {
      await tx.unsafe("set local role teste_dono_demo");
      await tx.unsafe(todas.find((m) => m.nome.startsWith("20261118180000")).sql);
    });
    assert.ok(avisos.some((a) => /no privileges could be revoked/.test(a)), "o PostgreSQL só avisa");
    assert.equal((await sa`select has_schema_privilege('bemtevi_leitura', 'extensions', 'USAGE') as u`)[0].u, true, "o privilégio CONTINUA: por isso a 9 vem antes da proposta");
    await s.unsafe("drop owned by teste_dono_demo; drop role teste_dono_demo;").catch(() => {});
  });
});

// Etapa 4/P3: a proposta ampliada cobre a publicação dos lotes 10 a 12, das tabelas da migração 19 e da regra v1 com
// bemtevi_publicacao (sem ser dono): o PostgreSQL só deixa alterar as linhas registradas na atualização da referência.
describe("proposta de papéis mínimos: publicação dos lotes 10 a 12 com bemtevi_publicacao (Etapa 4)", { skip: pular }, () => {
  let cluster;
  let banco;
  let admin;
  let dono;
  let origem;
  let pasta;
  const senhas = {};
  const abertos = [];
  const urlDe = (usuario) => {
    const u = new URL(URL_TESTE);
    u.username = usuario;
    u.password = senhas[usuario];
    u.pathname = `/${banco}`;
    return u.toString();
  };
  const sessao = (usuario) => {
    const s = conectar(urlDe(usuario), { connection: { TimeZone: "UTC" } });
    abertos.push(s);
    return s;
  };
  const driver = (funcao, usuario) => {
    const d = driverLocal(funcao, urlDe(usuario));
    abertos.push({ end: () => d.encerrar() });
    return d;
  };

  before(async () => {
    const { baseComum, gravarManifesto, lotesNovos } = await import("../banco/fixtures/etapa4-lotes.mjs");
    cluster = await abrirCluster();
    senhas[DONO] = randomBytes(18).toString("hex");
    await cluster.admin.unsafe(`create role ${DONO} login nosuperuser createrole createdb bypassrls password '${senhas[DONO]}'`);
    await cluster.admin.unsafe("create role anon nologin; create role authenticated nologin;");
    banco = `bemtevi_papeis_e4_${Date.now()}`;
    await cluster.admin.unsafe(`create database ${banco} owner ${DONO}`);
    cluster.registrarBanco(banco);
    const u = new URL(URL_TESTE);
    u.pathname = `/${banco}`;
    admin = conectar(u.toString(), { connection: { TimeZone: "UTC" } });
    abertos.push(admin);
    await admin.unsafe(`create schema extensions; create extension postgis with schema extensions; grant usage on schema extensions to ${DONO} with grant option;`);
    dono = sessao(DONO);
    await prepararComoSupabase(dono, { sinteticos: true });
    await baseComum(comoPGlite(dono));
    senhas.bemtevi_site = randomBytes(18).toString("hex");
    await dono.unsafe(`create role bemtevi_site login password '${senhas.bemtevi_site}' in role bemtevi_leitura`);
    await dono.unsafe(await readFile(PROPOSTA, "utf8"));
    senhas.bemtevi_publicacao = randomBytes(18).toString("hex");
    await dono.unsafe(`alter role bemtevi_publicacao login password '${senhas.bemtevi_publicacao}'`);
    // Origem: outro banco com a mesma base (mesmos identificadores) e os lotes novos sintéticos.
    const o = await cluster.criarBanco("bemtevi_papeis_e4_origem");
    const so = conectar(o.url, { connection: { TimeZone: "UTC" } });
    abertos.push(so);
    await prepararComoSupabase(so, { sinteticos: true });
    origem = comoPGlite(so);
    await baseComum(origem);
    await lotesNovos(origem);
    pasta = await mkdtemp(join(tmpdir(), "bemtevi-papeis-e4-"));
    origem.manifestoMma = await gravarManifesto(pasta);
  });
  after(async () => {
    for (const s of abertos) await s.end().catch(() => {});
    await cluster?.encerrar();
    if (pasta) await rm(pasta, { recursive: true, force: true });
  });

  test("publica lotes, migração 19, alterações do lote 12 e regra v1 sem ser dono; o site lê o resultado; IUCN fechada", async () => {
    const opcoes = { manifestoMma: origem.manifestoMma, recorteLote10: "ligados" };
    const conexao = criarConexao("publicacao", driver("publicacao", "bemtevi_publicacao"));
    const plano = await simularPublicacao(origem, conexao, opcoes);
    const relatorio = await executarPlano(plano, plano.token, conexao, { origem, opcoes });
    const por = Object.fromEntries(relatorio.filter((r) => !r.operacao).map((r) => [r.tabela, r.inseridas]));
    assert.equal(por.especie, 2);
    assert.equal(por.correspondencia_taxonomica, 2);
    assert.equal(por.taxon_sensivel, 1);
    assert.deepEqual(relatorio.filter((r) => r.operacao === "alteracao").map((r) => r.atualizadas), [1, 1]);
    const [t2o] = await origem.query("select to_jsonb(c) as j from protegido.nome_cientifico c where taxon_id = 'T2'").then((r) => r.rows);
    const [t2d] = await admin`select to_jsonb(c) as j from protegido.nome_cientifico c where taxon_id = 'T2'`;
    assert.deepEqual(t2d.j, t2o.j);
    const site = sessao("bemtevi_site");
    const [n] = await site.begin(async (tx) => tx.unsafe("select count(*)::int as n from publico.distribuicao_declarada"));
    assert.equal(n.n, 1);
    assert.equal((await admin`select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as l`)[0].l, false);
  });

  test("o PostgreSQL recusa alterar linha não registrada, apagar, publicar candidata, fonte de ocorrências e marca fora das listas de conservação", async () => {
    const p = sessao("bemtevi_publicacao");
    const recusar = (sql) => assert.rejects(p.begin((tx) => tx.unsafe(sql)).then((r) => { if (r.count === 0) throw new Error("row-level security: nenhuma linha"); }),
      /permission denied|row-level security|violates|nenhuma linha|can only be updated to DEFAULT/, sql);
    await recusar("update protegido.nome_cientifico set nome = 'x' where taxon_id = 'T1'");
    await recusar("update protegido.especie set nome = 'x' where nome = 'Sinteticus communis'");
    await recusar("update protegido.nome_cientifico set id = id + 1000 where taxon_id = 'T2'");
    await recusar("delete from protegido.especie_substituida");
    await recusar("delete from protegido.taxon_sensivel");
    await recusar(`insert into protegido.correspondencia_taxonomica (especie_id, fonte_codigo, versao_fonte, taxon_id_fonte, nome_fonte, situacao, criterio, evidencia)
      select id, 'ctfb', 'v-teste', 'C9', 'x', 'candidata', 'sinonimo_no_ctfb', '{}' from protegido.especie limit 1`);
    await recusar("insert into protegido.fonte (codigo, nome, papel, url) values ('teste-sintetico-x', '[SINTÉTICO]', 'ocorrencias', 'https://teste.invalid/x')");
    await recusar(`insert into protegido.taxon_sensivel (especie_id, lista_id, categoria)
      select e.id, r.id, 'VU' from protegido.especie e, protegido.lista_referencia r join protegido.lote l on l.id = r.lote_id where l.fonte_codigo = 'teste-sintetico-protecao' and e.nome = 'Sinteticus communis'`);
    await recusar("select count(*) from protegido.ocorrencia");
  });
});
