// Fase 20.6: bloqueios e limites de tempo das migrações 9–17, com sessões PostgreSQL CONCORRENTES, no PostgreSQL local
// e descartável de TESTE_POSTGRES_URL. Usa os limites reais do adaptador (LIMITES em scripts/banco/adaptador-remoto.mjs).
// Medições e justificativa: docs/operacao/BLOQUEIOS_E_TEMPOS.md. Sem TESTE_POSTGRES_URL, tudo é PULADO.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { aprovadosDoPlano, criarConexao, driverLocal, executarPlano, LIMITES, preambulo, simularMigracao } from "../../scripts/banco/adaptador-remoto.mjs";
import { comparar, estrutura } from "../../scripts/banco/estrutura.mjs";
import { listarMigracoes, planejarLotes } from "../../scripts/banco/local.mjs";
import { abrirCluster, conectar, gerarVolume, prepararComoSupabase, pular } from "./apoio.mjs";

const GRUPO = ["20261201140000", "20261201150000", "20261202120000"];
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const ms = (texto) => Number(texto.replace("s", "")) * 1000; // "3s" → 3000
const LOCK = ms(LIMITES.migracao.lock_timeout);

describe("bloqueios e limites de tempo (PostgreSQL real, sessões concorrentes)", { skip: pular }, () => {
  let cluster;
  const abertos = [];
  const sessao = (url, opcoes) => {
    const s = conectar(url, opcoes);
    abertos.push(s);
    return s;
  };
  const driver = (funcao, url) => {
    const d = driverLocal(funcao, url);
    abertos.push({ end: () => d.encerrar() });
    return d;
  };
  // Sessão do site: como lib/banco/leitura.ts (statement_timeout 8s), com o papel de login do site.
  const lerComoSite = (s, sql) => s.begin(async (tx) => {
    await tx.unsafe("set local statement_timeout = '8s'");
    await tx.unsafe("set local role bemtevi_site");
    return tx.unsafe(sql);
  });
  // Banco com as migrações até `ate` (exclusive), dados sintéticos e o papel de login do site.
  const banco = async (ate, { volume = false } = {}) => {
    const { url } = await cluster.criarBanco("bemtevi_bloqueios");
    const s = sessao(url, { connection: { TimeZone: "UTC" } });
    await prepararComoSupabase(s, { ate, sinteticos: true });
    await s.unsafe("do $$ begin create role bemtevi_site nologin in role bemtevi_leitura; exception when duplicate_object then null; end $$");
    if (volume) await gerarVolume(s);
    return { url, s };
  };
  const registradas = async (s) => (await s`select version from supabase_migrations.schema_migrations order by 1`).map((r) => r.version);
  const estruturaDe = async (s) => {
    const e = await estrutura((q) => s.unsafe(q));
    await s.unsafe("reset search_path");
    return e;
  };
  // Mantém uma transação do site aberta, segurando AccessShare em protegido.fonte (via publico.especie).
  const segurarFonte = async (url) => {
    const s = sessao(url);
    let liberar;
    const fim = new Promise((r) => (liberar = r));
    let pronto;
    const lido = new Promise((r) => (pronto = r));
    const tx = s.begin(async (q) => {
      await q.unsafe("set local role bemtevi_site");
      await q.unsafe("select count(*) from publico.especie");
      pronto();
      await fim;
    });
    await lido;
    return { liberar: async () => { liberar(); await tx; } };
  };
  const esperandoLock = async (s, rel) => {
    for (let i = 0; i < 100; i++) {
      if ((await s`select count(*)::int as n from pg_locks where not granted and relation = to_regclass(${rel})`)[0].n) return;
      await espera(20);
    }
    throw new Error(`ninguém esperou lock em ${rel}`);
  };

  before(async () => {
    cluster = await abrirCluster();
  });
  after(async () => {
    for (const s of abertos) await s.end().catch(() => {});
    await cluster?.encerrar();
  });

  test("os limites do adaptador chegam ao servidor (lidos pela validação; os de escrita são provados pelos testes abaixo)", async () => {
    const { url } = await banco(GRUPO[0]);
    // A guarda da migração não aceita consulta solta; os valores efetivos são lidos pela função de validação.
    const v = criarConexao("validacao", driver("validacao", url));
    const [s] = (await v.query("select current_setting('lock_timeout') as lk, current_setting('statement_timeout') as st, current_setting('transaction_timeout') as tt, current_setting('idle_in_transaction_session_timeout') as it")).rows;
    assert.deepEqual({ ...s }, { lk: LIMITES.validacao.lock_timeout, st: LIMITES.validacao.statement_timeout, tt: LIMITES.validacao.transaction_timeout, it: "1min" });
  });

  // Etapa 4, decisão D2: o servidor recebe 240s de transação só na publicação; o resto igual (PostgreSQL normaliza a
  // unidade: 240s → 4min, 60s → 1min).
  test("[D2] transaction_timeout de 240s só na transação de publicação; migração e reversão em 90s; demais limites iguais", async () => {
    const { url } = await cluster.criarBanco("bemtevi_limites");
    const ler = "select current_setting('transaction_timeout') as tt, current_setting('statement_timeout') as st, current_setting('lock_timeout') as lk, current_setting('idle_in_transaction_session_timeout') as it";
    const efetivos = {};
    for (const f of ["publicacao", "migracao", "reversao"]) {
      // Mesmo driver real e o mesmo preâmbulo que o adaptador envia em toda transação da função.
      efetivos[f] = await driver(f, url).begin("read write", async (tx) => {
        for (const s of preambulo(f)) await tx.unsafe(s);
        return { ...(await tx.unsafe(ler))[0] };
      });
    }
    assert.deepEqual(efetivos.publicacao, { tt: "4min", st: "1min", lk: "3s", it: "5s" });
    assert.deepEqual(efetivos.migracao, { tt: "90s", st: "1min", lk: "3s", it: "5s" });
    assert.deepEqual(efetivos.reversao, efetivos.migracao);
    // Pela conexão da publicação (guarda incluída), numa transação de escrita de verdade.
    const pub = criarConexao("publicacao", driver("publicacao", url));
    const [p] = await pub.transaction(async (tx) => (await tx.query(ler)).rows);
    assert.deepEqual({ ...p }, efetivos.publicacao);
    // Fora da transação, a sessão volta ao padrão do servidor (SET LOCAL não vaza).
    const [fora] = await sessao(url)`select current_setting('transaction_timeout') as tt`;
    assert.equal(fora.tt, "0");
  });

  test("[lock_timeout] sessão do site segurando protegido.fonte: o grupo 15–17 desiste em ~3s, desfaz tudo; repetido depois, conclui", async () => {
    const { url, s } = await banco(GRUPO[0]);
    const antes = await estruturaDe(s);
    const plano = await simularMigracao(criarConexao("migracao", driver("migracao", url)));
    assert.deepEqual(plano.passos.map((l) => l.map((m) => m.nome.slice(0, 14))), [GRUPO, ["20261204120000"], ["20261207120000"]]);
    const escrita = criarConexao("migracao", driver("migracao", url), aprovadosDoPlano(plano));
    const site = await segurarFonte(url);
    const t0 = performance.now();
    await assert.rejects(executarPlano(plano, plano.token, escrita), /lock timeout/);
    const decorrido = performance.now() - t0;
    assert.ok(decorrido >= LOCK - 50 && decorrido < LOCK + 1500, `desistiu em ${Math.round(decorrido)} ms`);
    assert.equal((await registradas(s)).length, 14, "nada do grupo registrado");
    assert.deepEqual(comparar(antes, await estruturaDe(s)), {}, "estrutura idêntica: ROLLBACK integral");
    await site.liberar();
    // Mesmo plano, mesmo SHA-256 revisado: o banco não mudou, então a execução é aceita e conclui.
    await executarPlano(plano, plano.token, escrita);
    assert.deepEqual((await registradas(s)).slice(-5), [...GRUPO, "20261204120000", "20261207120000"]);
    for (const papel of ["bemtevi_leitura", "bemtevi_site", "anon", "authenticated"]) {
      assert.equal((await s`select has_table_privilege(${papel}, 'publico.avaliacao_iucn', 'SELECT') as l`)[0].l, false, papel);
    }
    assert.equal((await lerComoSite(s, "select count(*)::int as n from publico.avaliacao_nacional"))[0].n, 0);
  });

  test("[fila] consulta do site que chega enquanto o grupo espera o lock fica na fila no máximo ~lock_timeout e responde (não estoura os 8s do site)", async () => {
    const { url, s } = await banco(GRUPO[0]);
    const plano = await simularMigracao(criarConexao("migracao", driver("migracao", url)));
    const site = await segurarFonte(url);
    const migrar = executarPlano(plano, plano.token, criarConexao("migracao", driver("migracao", url), aprovadosDoPlano(plano))).then(() => null, (e) => e);
    await esperandoLock(s, "protegido.fonte");
    const outro = sessao(url);
    const t0 = performance.now();
    const linhas = await lerComoSite(outro, "select count(*)::int as n from publico.especie");
    const fila = performance.now() - t0;
    assert.match((await migrar)?.message ?? "", /lock timeout/);
    assert.ok(linhas[0].n > 0);
    assert.ok(fila > 500 && fila < LOCK + 1500, `o site esperou ${Math.round(fila)} ms na fila`);
    await site.liberar();
    assert.equal((await registradas(s)).length, 14);
  });

  test("[ociosidade] cliente parado no meio do grupo (lock forte em fonte): o servidor encerra a sessão em ~5s, desfaz e libera o site", async () => {
    const { url, s } = await banco(GRUPO[0]);
    const [m15] = (await listarMigracoes()).filter((m) => m.nome.startsWith(GRUPO[0]));
    const conexao = criarConexao("migracao", driver("migracao", url), new Set([m15.sha256]));
    const t0 = performance.now();
    const falha = conexao.transaction(async (tx) => {
      await tx.exec(m15.sql); // ALTER TABLE protegido.fonte: AccessExclusive até o fim
      await espera(ms(LIMITES.migracao.idle_in_transaction_session_timeout) + 1500);
      await tx.query("select version from supabase_migrations.schema_migrations order by version");
    }).then(() => null, (e) => e);
    // Enquanto isso, o site espera (lock), e volta a responder quando o servidor encerra a sessão parada.
    await espera(300);
    const t1 = performance.now();
    await lerComoSite(sessao(url), "select count(*) from publico.especie");
    const esperaSite = performance.now() - t1;
    assert.match((await falha)?.message ?? "", /idle-in-transaction timeout|terminat|connection/i);
    assert.ok(esperaSite < 8000 && performance.now() - t0 < 9000, `site esperou ${Math.round(esperaSite)} ms`);
    assert.equal((await s`select to_regprocedure('protegido.nome_categoria_conservacao(text)') as f`)[0].f, null, "15 desfeita");
    assert.equal((await registradas(s)).length, 14);
  });

  test("[transaction_timeout] transação de migração mais longa que o limite é encerrada e desfeita (PostgreSQL 17)", async () => {
    const { url, s } = await banco(GRUPO[0]);
    const grupo = (await listarMigracoes()).filter((m) => GRUPO.some((p) => m.nome.startsWith(p)));
    const d = driver("migracao", url);
    // Mesmo driver real, limite reduzido só neste teste (fora da guarda) para não esperar 90s.
    const e = await d.begin("read write", async (tx) => {
      await tx.unsafe("set local transaction_timeout = '1s'");
      for (const m of grupo) await tx.unsafe(m.sql);
      await tx.unsafe("select pg_sleep(3)");
    }).then(() => null, (x) => x);
    assert.match(e?.message ?? "", /transaction timeout/);
    assert.equal((await s`select to_regclass('publico.avaliacao_iucn') as v`)[0].v, null);
    assert.equal((await registradas(s)).length, 14);
  });

  describe("mapa de bloqueios com volume do tamanho do Supabase (60 mil espécies, 200 mil nomes, 18 mil populares)", () => {
    let url;
    let s;
    let site;
    const mapa = [];
    const viewsBloqueadas = async (views) => {
      const r = [];
      for (const v of views) {
        const e = await site.begin(async (q) => {
          await q.unsafe("set local lock_timeout = '100ms'");
          await q.unsafe("set local role bemtevi_site");
          await q.unsafe(`select 1 from ${v} limit 1`);
        }).then(() => null, (x) => x.code);
        if (e === "55P03") r.push(v);
      }
      return r.sort();
    };
    const aplicarMedindo = async (lote) => s.begin(async (tx) => {
      const [{ pid }] = await tx`select pg_backend_pid() as pid`;
      const t0 = performance.now();
      for (const m of lote) {
        await tx.unsafe(m.sql);
        await tx`insert into supabase_migrations.schema_migrations (version, name, statements) values (${m.nome.slice(0, 14)}, ${m.nome.slice(15, -4)}, ${[m.sql]})`;
      }
      const duracao = Math.round(performance.now() - t0);
      const fortes = (await site`select distinct n.nspname || '.' || c.relname as rel from pg_locks l join pg_class c on c.oid = l.relation
        join pg_namespace n on n.oid = c.relnamespace where l.pid = ${pid} and l.granted and l.mode = 'AccessExclusiveLock'
        and n.nspname in ('protegido', 'publico') and c.relkind in ('r', 'v', 'm') order by 1`).map((r) => r.rel);
      const views = (await site`select 'publico.' || viewname as v from pg_views where schemaname = 'publico' order by 1`).map((r) => r.v);
      return { lote: lote.map((m) => m.nome.slice(0, 14)).join("+"), duracao, fortes, bloqueadas: await viewsBloqueadas(views) };
    });

    before(async () => {
      ({ url, s } = await banco("20261118180000", { volume: true }));
      site = sessao(url);
    });

    test("[statement_timeout] migração 12 cortada no meio da construção do índice: ROLLBACK, busca anterior intacta", async () => {
      const lotes = planejarLotes(await listarMigracoes(), (m) => m.nome < "20261118180000");
      for (const lote of lotes.slice(0, 3)) mapa.push(await aplicarMedindo(lote)); // 9, 10, 11
      const [m12] = lotes[3];
      const e = await s.begin(async (tx) => {
        await tx.unsafe("set local statement_timeout = '2s'"); // abaixo da duração medida, para forçar o corte
        await tx.unsafe(m12.sql);
      }).then(() => null, (x) => x);
      assert.match(e?.message ?? "", /statement timeout/);
      assert.equal((await registradas(s)).at(-1), "20261130130000", "12 não registrada");
      assert.equal((await s`select to_regclass('protegido.licenca_do_lote') as t`)[0].t, null, "nada da 12 ficou");
      const [b] = await lerComoSite(site, "select count(*)::int as n from publico.busca_palavra where sufixo like 'sinteticus volumen 1%'");
      assert.ok(b.n > 0, "busca anterior (da 10) continua respondendo");
    });

    test("bloqueios de 12 a 17 e da reconstrução do índice; o site só espera nas views previstas", async (t) => {
      const lotes = planejarLotes(await listarMigracoes(), (m) => m.nome < "20261130140000");
      for (const lote of lotes) mapa.push(await aplicarMedindo(lote));
      const indice = await s.begin(async (tx) => {
        const [{ pid }] = await tx`select pg_backend_pid() as pid`;
        const t0 = performance.now();
        await tx.unsafe("select protegido.reconstruir_indice_busca()");
        const duracao = Math.round(performance.now() - t0);
        const fortes = (await site`select distinct c.relname from pg_locks l join pg_class c on c.oid = l.relation where l.pid = ${pid} and l.granted and l.mode = 'AccessExclusiveLock' and c.relkind = 'm'`).map((r) => `protegido.${r.relname}`);
        return { lote: "reconstruir_indice_busca", duracao, fortes, bloqueadas: await viewsBloqueadas(["publico.busca", "publico.busca_palavra", "publico.especie", "publico.nome_popular", "publico.avaliacao_nacional"]) };
      });
      mapa.push(indice);
      t.diagnostic(JSON.stringify(mapa));
      const por = Object.fromEntries(mapa.map((x) => [x.lote, x]));
      const busca = ["publico.busca", "publico.busca_palavra"];
      assert.deepEqual(por["20261118180000"].bloqueadas, []);
      assert.deepEqual(por["20261130120000"].bloqueadas, ["publico.busca"]);
      assert.deepEqual(por["20261130130000"].bloqueadas, []);
      assert.deepEqual(por["20261130140000"].bloqueadas, [...busca, "publico.nome_popular"]);
      assert.deepEqual(por["20261201120000"].bloqueadas, []);
      assert.deepEqual(por["20261201130000"].bloqueadas, [...busca, "publico.nome_popular"]);
      assert.deepEqual(por[GRUPO.join("+")].bloqueadas, ["publico.especie", "publico.fonte"]);
      assert.deepEqual(por[GRUPO.join("+")].fortes, ["protegido.fonte"]);
      assert.deepEqual(indice.bloqueadas, busca);
      // O grupo segura fonte por pouco tempo (sem varredura grande); 12, 14 e a reconstrução são as janelas longas.
      assert.ok(por[GRUPO.join("+")].duracao < 1000, `grupo em ${por[GRUPO.join("+")].duracao} ms`);
      // Nenhuma das janelas medidas chega ao statement_timeout de escrita do adaptador.
      for (const x of mapa) assert.ok(x.duracao < ms(LIMITES.migracao.statement_timeout), `${x.lote}: ${x.duracao} ms`);
      // IUCN sem leitura pública ao fim; nacional legível pelo site.
      assert.equal((await s`select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as l`)[0].l, false);
      await lerComoSite(site, "select count(*) from publico.avaliacao_nacional");
    });
  });
});
