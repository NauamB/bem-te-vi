// Revisão final de prontidão: o roteiro scripts/banco/executar-etapa.mjs, pela LINHA DE COMANDO, de ponta a ponta no
// PostgreSQL local e descartável de TESTE_POSTGRES_URL (BEMTEVI_TESTE_POSTGRES_LOCAL → driverLocal). Banco "como o
// Supabase de hoje" (1 a 8) com dados SINTÉTICOS; origem da publicação = PGlite sintético em pasta temporária.
// Com o driver do Supabase, a execução é recusada pela trava antes de qualquer conexão. Nada acessa a rede.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { after, before, describe, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import { aplicarMigracoes } from "../../scripts/banco/local.mjs";
import { abrirCluster, conectar, prepararComoSupabase, pular } from "./apoio.mjs";

const RAIZ = join(import.meta.dirname, "..", "..");
const ROTEIRO = join(RAIZ, "scripts", "banco", "executar-etapa.mjs");

describe("roteiro de execução pela linha de comando (PostgreSQL local descartável)", { skip: pular }, () => {
  let cluster;
  let url;
  let s;
  let pasta;
  const rodar = (args, env) => promisify(execFile)(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", ROTEIRO, ...args], {
    cwd: RAIZ, env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, TEMP: process.env.TEMP, TMP: process.env.TMP, ...env }, maxBuffer: 1e7,
  }).then((r) => ({ code: 0, saida: r.stdout, erro: r.stderr }), (e) => ({ code: e.code, saida: e.stdout, erro: e.stderr }));
  const local = (args) => rodar(args, { BEMTEVI_TESTE_POSTGRES_LOCAL: url });
  const registradas = async () => (await s`select version from supabase_migrations.schema_migrations order by 1`).length;
  const shaDe = async (dir) => (await import("node:crypto")).createHash("sha256").update(await readFile(join(dir, "revisao.sql"), "utf8")).digest("hex");

  before(async () => {
    cluster = await abrirCluster();
    ({ url } = await cluster.criarBanco("bemtevi_roteiro"));
    s = conectar(url, { connection: { TimeZone: "UTC" } });
    await prepararComoSupabase(s, { ate: "20261118180000", sinteticos: true });
    pasta = await mkdtemp(join(tmpdir(), "bemtevi-roteiro-"));
  });
  after(async () => {
    await s?.end();
    await cluster?.encerrar();
    if (pasta) await rm(pasta, { recursive: true, force: true });
  });

  test("etapas 1 e 2: backup e conferência em banco isolado", async () => {
    const r = await local(["backup", join(pasta, "backup")]);
    assert.equal(r.code, 0, r.erro);
    const b = JSON.parse(r.saida);
    assert.equal(b.migracoes, 8);
    assert.match(b.sha256_manifesto, /^[0-9a-f]{64}$/);
    const c = await local(["conferir-backup", join(pasta, "backup")]);
    assert.equal(c.code, 0, c.erro);
    assert.deepEqual(JSON.parse(c.saida).problemas, []);
  });

  test("etapa 3 (9 a 14, --ate), validação intermediária, etapa 5 (grupo 15–17 numa transação); SHA-256 errado recusado", async () => {
    const dir = join(pasta, "migracao-9-14");
    const sim = await local(["simular", "migracao", dir, "--ate", "20261201140000"]);
    assert.equal(sim.code, 0, sim.erro);
    assert.equal(JSON.parse(sim.saida).transacoes, 6);
    assert.doesNotMatch(await readFile(join(dir, "revisao.sql"), "utf8"), /20261201140000_/, "o grupo não entra no plano da etapa 3");
    const sha = await shaDe(dir);
    assert.equal(JSON.parse(sim.saida).token, sha);
    assert.match((await local(["executar", "migracao", dir, "0".repeat(64)])).erro, /não corresponde ao SHA-256/);
    assert.equal(await registradas(), 8);
    const ok = await local(["executar", "migracao", dir, sha]);
    assert.equal(ok.code, 0, ok.erro);
    assert.equal(await registradas(), 14, "para depois da 14");
    assert.equal((await s`select to_regclass('publico.avaliacao_iucn') as v`)[0].v, null);
    assert.match((await local(["executar", "migracao", dir, sha])).erro, /estado do banco mudou/, "repetir o plano: recusado");
    // --ate no meio do grupo não o divide: o lote inteiro fica de fora.
    const meio = await local(["simular", "migracao", join(pasta, "meio"), "--ate", "20261201150000"]);
    assert.equal(JSON.parse(meio.saida).transacoes, 1);
    // Etapa 5: o grupo numa transação e, depois, a 18 e a 19, cada uma sozinha.
    const dir5 = join(pasta, "migracao-15-17");
    const sim5 = await local(["simular", "migracao", dir5]);
    assert.equal(JSON.parse(sim5.saida).transacoes, 3);
    assert.match(await readFile(join(dir5, "revisao.sql"), "utf8"), /TRANSAÇÃO 1 de 3: 20261201140000_.*\+ 20261201150000_.*\+ 20261202120000_/);
    const ok5 = await local(["executar", "migracao", dir5, await shaDe(dir5)]);
    assert.equal(ok5.code, 0, ok5.erro);
    assert.equal(await registradas(), 19);
    assert.equal((await s`select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as l`)[0].l, false);
  });

  test("etapa 7: publicação do bloco C a partir de uma origem PGlite em pasta", async () => {
    const origem = join(pasta, "origem");
    const db = await PGlite.create({ dataDir: origem, extensions: { postgis } });
    await aplicarMigracoes(db);
    await db.exec(await readFile(join(RAIZ, "tests", "banco", "fixtures", "sinteticos.sql"), "utf8"));
    await db.exec(`
      insert into protegido.licenca_do_lote (lote_id, licenca, evidencia) select id, 'CC-BY-4.0', '[SINTÉTICO]' from protegido.lote where descricao = 'sintetico-taxonomia';
      insert into protegido.regra_nome_popular (alvo, chave, motivo, evidencia, proposta_por) values ('chave', 'sintetico arvore de teste', 'outro', '[SINTÉTICO]', '[SINTÉTICO]');`);
    await db.close();
    const dir = join(pasta, "publicacao");
    const sim = await local(["simular", "publicacao", dir, "--origem", origem]);
    assert.equal(sim.code, 0, sim.erro);
    assert.match(await readFile(join(dir, "revisao.sql"), "utf8"), /regra_nome_popular: 1 de 1 linhas/);
    const ok = await local(["executar", "publicacao", dir, await shaDe(dir), "--origem", origem]);
    assert.equal(ok.code, 0, ok.erro);
    assert.equal(JSON.parse(ok.saida).find((r) => r.tabela === "regra_nome_popular").inseridas, 1);
    assert.equal((await s`select count(*)::int as n from protegido.licenca_do_lote`)[0].n, 1);
  });

  test("com o driver do Supabase: execução recusada pela trava, sem conectar; pasta dentro do repositório recusada", async () => {
    const dir = join(pasta, "migracao-15-17");
    const r = await rodar(["executar", "migracao", dir, await shaDe(dir)], {
      // Endereço que nunca é contatado: a trava recusa antes de qualquer consulta.
      SUPABASE_MIGRACAO_URL: "postgresql://postgres.teste:nao-e-senha@bemtevi-teste-inexistente.supabase.com:5432/postgres",
    });
    assert.equal(r.code, 1);
    assert.match(r.erro, /execução remota bloqueada/);
    assert.ok(!r.erro.includes("nao-e-senha"));
    const dentro = await local(["simular", "migracao", join(RAIZ, "tmp-etapa")]);
    assert.match(dentro.erro, /fora do repositório/);
    assert.equal((await rodar([])).code, 2);
  });
});
