// Fase 20.5: adaptador de escrita (scripts/banco/adaptador-remoto.mjs) com o DRIVER REAL (postgres.js, o mesmo núcleo
// do driver do Supabase) contra o PostgreSQL LOCAL e DESCARTÁVEL de TESTE_POSTGRES_URL. Nenhum acesso ao Supabase.
//
// Variáveis (arquivo local fora do repositório; ver docs/operacao/POSTGRES_DESCARTAVEL.md):
//   TESTE_POSTGRES_URL       superusuário do cluster descartável (127.0.0.1, localhost ou ::1)
//   TESTE_POSTGRES_CA        CA local que assinou o certificado do servidor (CN e SAN localhost)
//   TESTE_POSTGRES_OUTRA_CA  outra CA local, que NÃO assinou o certificado do servidor
// O servidor deve ter fuso diferente de UTC (o adaptador é que impõe UTC). Sem TESTE_POSTGRES_URL, tudo é PULADO.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { after, before, describe, test } from "node:test";
import {
  aprovadosDoPlano, criarConexao, driverLocal, driverSupabase, EXECUCAO_REMOTA_LIBERADA, executarPlano, simularMigracao,
  simularPublicacao, simularReversao,
} from "../../scripts/banco/adaptador-remoto.mjs";
import { abrirCluster, comoPGlite, conectar, prepararComoSupabase, pular, URL_TESTE } from "./apoio.mjs";

const RAIZ = join(import.meta.dirname, "..", "..");
const ATE_8 = "20261118180000"; // a 9ª, primeira migração ausente no Supabase de hoje
const senha = () => decodeURIComponent(new URL(URL_TESTE).password);

describe("adaptador com driver real (PostgreSQL local descartável)", { skip: pular }, () => {
  let cluster;
  let admin;
  const abertos = [];
  const local = (funcao, url, opcoes) => {
    const d = driverLocal(funcao, url, opcoes);
    abertos.push(d);
    return d;
  };
  const registradas = async (url) => {
    const s = conectar(url);
    try {
      return (await s`select version from supabase_migrations.schema_migrations order by 1`).map((r) => r.version);
    } finally {
      await s.end();
    }
  };

  before(async () => {
    cluster = await abrirCluster();
    admin = cluster.admin;
    if (!process.env.TESTE_POSTGRES_CA || !process.env.TESTE_POSTGRES_OUTRA_CA) throw new Error("defina TESTE_POSTGRES_CA e TESTE_POSTGRES_OUTRA_CA (TLS faz parte da validação)");
  });
  after(async () => {
    for (const d of abertos) await d.encerrar().catch(() => {});
    await cluster?.encerrar();
  });

  describe("conexão, TLS, fuso, tempo máximo e erros", () => {
    let url;
    before(async () => {
      ({ url } = await cluster.criarBanco("bemtevi_adaptador_conexao"));
    });

    test("conecta, lê pela guarda e encerra: a sessão some do servidor e o driver não reabre", async () => {
      const d = local("validacao", url);
      const c = criarConexao("validacao", d);
      const [s] = (await c.query("select current_database() as banco, current_setting('application_name') as app, pg_backend_pid() as pid")).rows;
      assert.equal(s.app, "bem-te-vi-validacao");
      assert.equal(s.banco, new URL(url).pathname.slice(1));
      await c.encerrar();
      assert.equal((await admin`select count(*)::int as n from pg_stat_activity where pid = ${s.pid}`)[0].n, 0, "conexão encerrada no servidor");
      await assert.rejects(c.query("select 1"));
    });

    test("TLS: com a CA que assinou o servidor, conexão cifrada; outra CA ou outro nome de servidor: recusa", async () => {
      const ca = await readFile(process.env.TESTE_POSTGRES_CA, "utf8");
      const outra = await readFile(process.env.TESTE_POSTGRES_OUTRA_CA, "utf8");
      const urlLocalhost = Object.assign(new URL(url), { hostname: "localhost" }).toString();
      const ok = criarConexao("validacao", local("validacao", urlLocalhost, { ssl: { ca, rejectUnauthorized: true, servername: "localhost" } }));
      const [t] = (await ok.query("select ssl, version from pg_stat_ssl where pid = pg_backend_pid()")).rows;
      assert.equal(t.ssl, true);
      assert.match(t.version, /^TLSv1\.[23]$/);
      for (const [ssl, erro] of [
        [{ ca: outra, rejectUnauthorized: true, servername: "localhost" }, /self[- ]signed|unable to (get|verify)|certificate/i],
        [{ ca, rejectUnauthorized: true, servername: "outro.invalid" }, /altnames|does not match|hostname/i],
      ]) {
        const c = criarConexao("validacao", local("validacao", urlLocalhost, { ssl }));
        const e = await c.query("select 1").then(() => null, (x) => x);
        assert.ok(e, "conexão deveria ser recusada");
        assert.match(e.message, erro);
        assert.ok(!e.message.includes(senha()) && !/postgres(ql)?:\/\//.test(e.message), "erro sem credenciais");
      }
    });

    test("UTC em toda transação (o servidor está em outro fuso) e tempo máximo de 5 min", async () => {
      const direto = conectar(url);
      const [servidor] = await direto`select current_setting('TimeZone') as tz`;
      await direto.end();
      assert.notEqual(servidor.tz, "UTC", "o servidor de teste deve ter fuso diferente de UTC");
      const c = criarConexao("validacao", local("validacao", url));
      const [s] = (await c.query("select current_setting('TimeZone') as tz, now()::text as agora, current_setting('statement_timeout') as st, current_setting('lock_timeout') as lk")).rows;
      assert.deepEqual([s.tz, s.st, s.lk], ["UTC", "5min", "3s"]);
      assert.match(s.agora, /\+00$/);
      // Também no snapshot de leitura (backup) e na escrita (migração).
      const [b] = await criarConexao("backup", local("backup", url)).leitura(async (tx) => (await tx.query("select current_setting('TimeZone') as tz, current_setting('transaction_isolation') as iso, current_setting('transaction_read_only') as ro")).rows);
      assert.deepEqual({ ...b }, { tz: "UTC", iso: "repeatable read", ro: "on" });
    });

    test("limites: a guarda só aceita os valores de LIMITES (nada de desligar com '0'); o servidor cancela de verdade", async () => {
      const c = criarConexao("validacao", local("validacao", url));
      for (const s of ["set local statement_timeout = '0'", "set local lock_timeout = '0'", "set local statement_timeout = '200ms'", "set local transaction_timeout = '0'"]) {
        await assert.rejects(c.leitura((tx) => tx.query(s)), /não previsto para validacao/, s);
      }
      // Imposição pelo servidor, no mesmo driver real (fora da guarda): instrução mais longa que o limite é cancelada.
      const d = local("validacao", url);
      await assert.rejects(d.begin("read only", async (tx) => {
        await tx.unsafe("set local statement_timeout = '200ms'");
        await tx.unsafe("select pg_sleep(2)");
      }), /statement timeout/);
    });

    test("transação só leitura é imposta pelo servidor, além da guarda (select que escreve é recusado)", async () => {
      const direto = conectar(url);
      await direto`create sequence if not exists seq_teste`;
      await direto.end();
      const c = criarConexao("validacao", local("validacao", url));
      await assert.rejects(c.query("select nextval('seq_teste')"), /read-only transaction/);
    });

    test("erro de autenticação sem senha nem URL na mensagem", async () => {
      const errada = Object.assign(new URL(url), { password: "senha-errada-de-teste" }).toString();
      const e = await criarConexao("validacao", local("validacao", errada)).query("select 1").then(() => null, (x) => x);
      assert.match(e.message, /password authentication failed/);
      assert.ok(!e.message.includes("senha-errada-de-teste") && !e.message.includes(senha()) && !/postgres(ql)?:\/\//.test(e.message));
    });

    test("recusas antes de conectar: servidor fora de loopback, ?host= que trocaria o servidor, lista de servidores", () => {
      const u = new URL(url);
      const com = (host, extra = "") => `postgresql://${u.username}:x@${host}${u.pathname}${extra}`;
      assert.throws(() => driverLocal("validacao", com("db.exemplo.invalid:5432")), /só aceita servidor em 127\.0\.0\.1/);
      assert.throws(() => driverLocal("validacao", com(`127.0.0.1:${u.port}`, "?host=db.exemplo.invalid")), /não pode ter parâmetros/);
      assert.throws(() => driverLocal("funcao_inexistente", url), /função desconhecida/);
      // O mesmo vale para o driver do Supabase: `?host=` faria o postgres.js conectar fora de *.supabase.com.
      assert.throws(() => driverSupabase("migracao", { SUPABASE_MIGRACAO_URL: "postgresql://postgres.ref:x@aws-1.pooler.supabase.com:5432/postgres?host=127.0.0.1" }), /não pode ter parâmetros/);
    });

    test("conferência depois de conectar: servidor com papéis do Supabase é recusado pelo driver local", async () => {
      await admin.unsafe("create role supabase_admin nologin");
      try {
        await assert.rejects(criarConexao("validacao", local("validacao", url)).query("select 1"), /papéis do Supabase/);
      } finally {
        await admin.unsafe("drop role supabase_admin");
      }
    });
  });

  describe("migração e reversão pelo adaptador (banco como o Supabase de hoje: 1 a 8)", () => {
    test("simular → revisar → executar: 9 transações, grupo 15–17 numa só, depois a 18 e a 19; IUCN sem leitura; reexecução não tem o que fazer", async () => {
      const { url } = await cluster.criarBanco("bemtevi_adaptador_migracao");
      const s = conectar(url);
      await prepararComoSupabase(s, { ate: ATE_8, sinteticos: true });
      await s.end();
      const plano = await simularMigracao(criarConexao("migracao", local("migracao", url)));
      assert.deepEqual(plano.passos.map((l) => l.length), [1, 1, 1, 1, 1, 1, 3, 1, 1]);
      const escrita = criarConexao("migracao", local("migracao", url), aprovadosDoPlano(plano));
      // SHA-256 errado, texto do plano alterado depois da revisão, plano de outra função: recusas sem tocar no banco.
      await assert.rejects(executarPlano(plano, "0".repeat(64), escrita), /não corresponde ao plano revisado/);
      await assert.rejects(executarPlano({ ...plano, texto: `${plano.texto}\n-- alterado` }, plano.token, escrita), /não corresponde ao plano revisado/);
      await assert.rejects(executarPlano(plano, plano.token, criarConexao("reversao", local("reversao", url), aprovadosDoPlano(plano))), /a conexão é da função reversao/);
      assert.equal((await registradas(url)).length, 8);
      assert.equal((await executarPlano(plano, plano.token, escrita)).length, 9);
      const reg = await registradas(url);
      assert.equal(reg.length, 19);
      const d = conectar(url);
      assert.equal((await d`select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as l`)[0].l, false);
      await d.end();
      assert.equal((await simularMigracao(criarConexao("migracao", local("migracao", url)))).passos.length, 0);

      // Reversão até a 8 pelo mesmo caminho: a 19 e a 18 sozinhas, o grupo 17–15 numa transação, registro limpo.
      const rev = await simularReversao(criarConexao("reversao", local("reversao", url)), "20261118120000");
      assert.deepEqual(rev.passos.map((l) => l.length), [1, 1, 3, 1, 1, 1, 1, 1, 1]);
      await assert.rejects(executarPlano(rev, rev.token, criarConexao("migracao", local("migracao", url), aprovadosDoPlano(rev))), /a conexão é da função migracao/);
      await executarPlano(rev, rev.token, criarConexao("reversao", local("reversao", url), aprovadosDoPlano(rev)));
      assert.equal((await registradas(url)).length, 8);
      const v = conectar(url);
      assert.deepEqual({ ...(await v`select to_regclass('publico.avaliacao_iucn') as iucn, to_regclass('publico.busca_palavra') as bp`)[0] }, { iucn: null, bp: null });
      await v.end();
    });

    test("falha do banco dentro do grupo 15–17: ROLLBACK real do grupo inteiro; as transações anteriores ficam", async () => {
      const { url } = await cluster.criarBanco("bemtevi_adaptador_falha");
      const s = conectar(url);
      await prepararComoSupabase(s, { ate: ATE_8 });
      const plano = await simularMigracao(criarConexao("migracao", local("migracao", url)));
      // Sabotagem fora do adaptador: um objeto que a 16 cria já existe (a 16 vai falhar no meio do grupo).
      await s.unsafe("create table protegido.avaliacao_nacional_recebida (id int)");
      await assert.rejects(executarPlano(plano, plano.token, criarConexao("migracao", local("migracao", url), aprovadosDoPlano(plano))), /already exists/);
      const reg = await registradas(url);
      assert.equal(reg.length, 14, "9 a 14 aplicadas; nada do grupo");
      assert.ok(!reg.some((v) => v >= "20261201140000"));
      const [o] = await s`select to_regclass('publico.avaliacao_iucn') as iucn, to_regprocedure('protegido.nome_categoria_conservacao(text)') as f,
        (select pg_get_constraintdef(oid) like '%conservacao%' from pg_constraint where conname = 'fonte_papel_check') as papel`;
      assert.deepEqual({ ...o }, { iucn: null, f: null, papel: false });
      await s.end();
    });

    test("trava de código: driver real marcado como remoto não abre transação; a trava continua false", async () => {
      assert.equal(EXECUCAO_REMOTA_LIBERADA, false);
      const { url } = await cluster.criarBanco("bemtevi_adaptador_trava");
      const s = conectar(url);
      await prepararComoSupabase(s, { ate: ATE_8 });
      await s.end();
      const plano = await simularMigracao(criarConexao("migracao", local("migracao", url)));
      const real = local("migracao", url);
      let aberturas = 0;
      const remoto = { ...real, remoto: true, begin: (...x) => (aberturas++, real.begin(...x)) };
      await assert.rejects(executarPlano(plano, plano.token, criarConexao("migracao", remoto, aprovadosDoPlano(plano))), /execução remota bloqueada/);
      assert.equal(aberturas, 0);
      assert.equal((await registradas(url)).length, 8);
    });
  });

  describe("publicação do bloco C pelo adaptador", () => {
    test("simular → revisar → executar; origem mudou depois da revisão: recusa sem gravar; validação e backup não escrevem", async () => {
      const o = await cluster.criarBanco("bemtevi_adaptador_origem");
      const d = await cluster.criarBanco("bemtevi_adaptador_destino");
      const so = conectar(o.url);
      const sd = conectar(d.url);
      await prepararComoSupabase(so, { sinteticos: true });
      await prepararComoSupabase(sd, { sinteticos: true });
      await so.unsafe(`
        insert into protegido.licenca_do_lote (lote_id, licenca, evidencia) select id, 'CC-BY-4.0', '[SINTÉTICO]' from protegido.lote where descricao = 'sintetico-taxonomia';
        insert into protegido.regra_nome_popular (alvo, chave, motivo, evidencia, proposta_por) values ('chave', 'sintetico arvore de teste', 'outro', '[SINTÉTICO]', '[SINTÉTICO]');`);
      const origem = comoPGlite(so);
      const conexao = criarConexao("publicacao", local("publicacao", d.url));
      // Origem no fuso do servidor (não UTC): to_jsonb escreveria os instantes com outro deslocamento; recusa.
      await assert.rejects(simularPublicacao(origem, conexao), /sessão de origem está no fuso America\/Cuiaba/);
      await so.unsafe("set time zone 'UTC'");
      const plano = await simularPublicacao(origem, conexao);
      assert.match(plano.texto, /regra_nome_popular: 1 de 1 linhas/);
      await so.unsafe("insert into protegido.regra_nome_popular (alvo, chave, motivo, evidencia, proposta_por) values ('chave', 'outra', 'outro', 'x', 'x')");
      await assert.rejects(executarPlano(plano, plano.token, conexao, { origem }), /plano de publicação mudou/);
      assert.equal((await sd`select count(*)::int as n from protegido.regra_nome_popular`)[0].n, 0);
      const novo = await simularPublicacao(origem, conexao);
      const relatorio = await executarPlano(novo, novo.token, conexao, { origem });
      assert.equal(relatorio.find((r) => r.tabela === "regra_nome_popular").inseridas, 2);
      assert.ok((await simularPublicacao(origem, conexao)).resumo.every((r) => r.inserir === 0));
      // Operações não autorizadas: validação não abre escrita; backup e publicação recusam comandos fora do previsto.
      assert.throws(() => criarConexao("validacao", local("validacao", d.url)).transaction(async () => {}), /não abre transação de escrita/);
      await assert.rejects(criarConexao("backup", local("backup", d.url)).leitura((tx) => tx.query("delete from protegido.regra_nome_popular")), /não previsto para backup/);
      await assert.rejects(conexao.transaction((tx) => tx.query("delete from protegido.regra_nome_popular")), /não previsto para publicação/);
      await assert.rejects(conexao.transaction((tx) => tx.query("grant select on publico.avaliacao_iucn to bemtevi_leitura")), /não previsto para publicação/);
      assert.equal((await sd`select count(*)::int as n from protegido.regra_nome_popular`)[0].n, 2);
      assert.equal((await sd`select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as l`)[0].l, false);
      await so.end();
      await sd.end();
    });
  });

  describe("linha de comando", () => {
    const executar = (args, env = {}) => promisify(execFile)(process.execPath, [join(RAIZ, "scripts", "banco", "adaptador-remoto.mjs"), ...args], {
      cwd: RAIZ, env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, ...env },
    }).then(() => ({ code: 0 }), (e) => ({ code: e.code, saida: `${e.stdout}${e.stderr}` }));

    test("não há comando de execução; simular só aceita *.supabase.com (nem o servidor local de teste)", async () => {
      for (const args of [["executar", "migracao", "x.sql"], ["simular", "publicacao", "x.sql"], ["executarPlano"], []]) {
        const r = await executar(args);
        assert.equal(r.code, 2, args.join(" "));
        assert.match(r.saida, /a execução remota não tem comando/);
      }
      // Com a variável apontando para o PostgreSQL local, a CLI recusa antes de conectar (e não lê o .env.local).
      const r = await executar(["simular", "migracao", "nao-gravar.sql"], { SUPABASE_MIGRACAO_URL: URL_TESTE });
      assert.equal(r.code, 1);
      assert.match(r.saida, /fora de \*\.supabase\.com/);
      assert.ok(!r.saida.includes(senha()));
    });
  });
});
