// Etapa 4 (D3 e D5): ensaio de backup, conferência cruzada, restauração e RETORNO ao estado anterior (B1–B7), no
// PostgreSQL REAL, LOCAL e DESCARTÁVEL de TESTE_POSTGRES_URL, só com dados SINTÉTICOS (tests/banco/fixtures/
// sinteticos.sql e etapa4-lotes.mjs: nomes "Sinteticus *", UF "99", geometrias perto de 0°, 0°, no oceano).
// Nada acessa o Supabase. Ferramentas reais: executar-etapa.mjs (backup, conferir-backup, migração), o adaptador
// (publicação) e pg_dump, pg_dumpall, pg_restore e psql 17.11 do cluster descartável (TLS verify-full pela CA local).
// Procedimento e resultados: docs/infra/ETAPA4_ENSAIO_RESTAURACAO.md. Evidências (só contagens, hashes e tempos)
// gravadas em $BEMTEVI_EVIDENCIA_RESTAURACAO, se definida (arquivo FORA do repositório). Sem TESTE_POSTGRES_URL ou sem
// as ferramentas do PostgreSQL, tudo é PULADO.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { after, before, describe, test } from "node:test";
import { criarConexao, driverLocal, executarPlano, simularPublicacao } from "../../scripts/banco/adaptador-remoto.mjs";
import { exportarBackup } from "../../scripts/banco/backup.mjs";
import { comparar, estrutura } from "../../scripts/banco/estrutura.mjs";
import { backup, conferirBackup, executar, simular } from "../../scripts/banco/executar-etapa.mjs";
import { listarMigracoes, RAIZ } from "../../scripts/banco/local.mjs";
import * as v1 from "../../lib/api/v1.ts";
import { baseComum, gravarManifesto, lotesNovos } from "../banco/fixtures/etapa4-lotes.mjs";
import { abrirCluster, comoPGlite, conectar, prepararComoSupabase, pular, URL_TESTE } from "./apoio.mjs";

const execucao = promisify(execFile);
const REGISTRO = "supabase_migrations.schema_migrations";
const EXE = process.platform === "win32" ? ".exe" : "";
const BIN = process.env.TESTE_POSTGRES_BIN ?? join(process.env.LOCALAPPDATA ?? "", "bemtevi-pg-teste", "pgsql", "bin");
const semFerramentas = !existsSync(join(BIN, `pg_dump${EXE}`)) && `sem pg_dump em ${BIN}: ensaio NÃO executado`;
const GPG = ["C:/Program Files/Git/usr/bin/gpg.exe", "/usr/bin/gpg"].find((p) => existsSync(p));
const REVERSAO_9 = join(RAIZ, "supabase", "reversao", "20261118180000.reverter.sql");
const sha256 = (b) => createHash("sha256").update(b).digest("hex");
const shaArquivo = async (p) => sha256(await readFile(p));
const agora = () => performance.now();

// Variáveis do libpq para as ferramentas: senha só no ambiente do processo filho, nunca na linha de comando nem impressa.
function ambientePg(banco) {
  const u = new URL(URL_TESTE);
  const ca = process.env.TESTE_POSTGRES_CA;
  return {
    ...process.env, PGHOST: u.hostname, PGPORT: u.port || "5432", PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: banco, PGTZ: "UTC", PGCONNECT_TIMEOUT: "20",
    ...(ca ? { PGSSLMODE: "verify-full", PGSSLROOTCERT: ca } : { PGSSLMODE: "disable" }),
  };
}
const ferramenta = (nome, args, banco) => execucao(join(BIN, `${nome}${EXE}`), args, { env: ambientePg(banco), maxBuffer: 1 << 28 });
const falhaDe = async (p) => p.then(() => null, (e) => String(e.stderr || e.message).replace(/password=\S+/gi, "password=[omitida]").slice(0, 600));

// Sessão "do site": papel de login do site, só leitura, 8 s (como lib/banco/leitura.ts).
const consultarComoSite = (s) => (texto, p = []) => s.begin("read only", async (tx) => {
  await tx.unsafe("set local role bemtevi_site");
  await tx.unsafe("set local statement_timeout = '8s'");
  return p.length ? tx.unsafe(texto, p) : tx.unsafe(texto);
});
async function rotas(s, especie) {
  const c = consultarComoSite(s);
  const u = (q) => new URLSearchParams(q);
  const chamadas = {
    busca: () => v1.rotaEspecies(u("q=sinteticus"), c), perfil: () => v1.rotaEspecie(String(especie), u(""), c),
    municipios: () => v1.rotaMunicipios(u(""), c), celulas: () => v1.rotaCelulas(u(""), c),
    ocorrencias: () => v1.rotaOcorrencias(u(`especie=${especie}`), c), malha: () => v1.rotaMalha(u(""), c), fontes: () => v1.rotaFontes(u(""), c),
  };
  const r = {};
  for (const [k, f] of Object.entries(chamadas)) r[k] = (await f()).status;
  return r;
}
// Contagem de cada view de publico, lida pelo papel do site.
async function contagensPublicas(s) {
  const views = (await s`select viewname from pg_views where schemaname = 'publico' order by 1`).map((r) => r.viewname);
  const ler = consultarComoSite(s);
  const r = {};
  for (const v of views) {
    try {
      r[v] = (await ler(`select count(*)::int as n from publico.${v}`))[0].n;
    } catch (e) {
      r[v] = `erro ${e.code}`;
    }
  }
  return r;
}
const porTabela = (m) => Object.fromEntries(m.tabelas.map((t) => [t.tabela, `${t.linhas}:${t.md5}`]));
async function estadoDe(s) {
  const [x] = await s`select
    (select count(*)::int from supabase_migrations.schema_migrations) as migracoes,
    (select count(*)::int from pg_class where relnamespace in ('protegido'::regnamespace, 'publico'::regnamespace)) as objetos,
    to_regclass('publico.busca_palavra') is not null as tem_busca_palavra,
    to_regclass('protegido.indice_busca') is not null as tem_indice_busca,
    has_schema_privilege('bemtevi_leitura', 'extensions', 'USAGE') as leitura_usa_extensions,
    coalesce(has_table_privilege('bemtevi_leitura', to_regclass('publico.avaliacao_iucn'), 'SELECT'), false) as iucn_legivel`;
  return { ...x };
}
const sequencias = async (s) => Object.fromEntries((await s`select sequencename, last_value::text as v from pg_sequences where schemaname = 'protegido' order by 1`).map((r) => [r.sequencename, r.v]));
const estruturaDe = async (s) => {
  const e = await estrutura(async (q) => s.unsafe(q));
  await s.unsafe("reset search_path");
  return e;
};
// Sem a reconstrução do índice: no estado 1–8 (o do Supabase hoje) a função ainda não existe.
const semReconstrucao = (db) => ({ ...db, exec: (sql) => db.exec(sql.replace("select protegido.reconstruir_indice_busca();", "")) });

describe("Etapa 4: backup, conferência cruzada, restauração e retorno (dados sintéticos)", { skip: pular || semFerramentas }, () => {
  let cluster;
  let pasta;
  let origemSupabase; // S: banco "como o Supabase" (migrações 1–8 + dados sintéticos)
  let nomeS;
  let urlS;
  let copia; // C: restaurada do pg_dump; depois migrada, publicada e devolvida ao estado de S
  let nomeC;
  let urlC;
  let especie;
  let manifestoB1;
  let estruturaB1;
  const abertos = [];
  const R = { iniciado_em: new Date().toISOString(), natureza: "ensaio local com dados SINTÉTICOS; só contagens, hashes e tempos", etapas: {} };
  const sessao = (url) => {
    const s = conectar(url, { connection: { TimeZone: "UTC" } });
    abertos.push(s);
    return s;
  };
  const manifestoDe = async (url, destino) => {
    const d = driverLocal("backup", url);
    abertos.push({ end: () => d.encerrar() });
    const c = criarConexao("backup", d);
    return exportarBackup((fn) => c.leitura((tx) => fn(async (s, p = []) => (await tx.query(s, p)).rows)), destino, { registro: REGISTRO });
  };
  const dumpB2 = () => join(pasta, "b2", "bemtevi.dump");

  before(async () => {
    cluster = await abrirCluster();
    pasta = await mkdtemp(join(tmpdir(), "bemtevi-restauracao-e4-"));
    assert.ok(!resolve(pasta).toLowerCase().startsWith(resolve(RAIZ).toLowerCase()), "a pasta do ensaio fica fora do repositório");
    ({ nome: nomeS, url: urlS } = await cluster.criarBanco("bemtevi_e4_supabase"));
    origemSupabase = sessao(urlS);
    await prepararComoSupabase(origemSupabase, { ate: "20261118180000", sinteticos: true });
    await baseComum(semReconstrucao(comoPGlite(origemSupabase)));
    await origemSupabase.unsafe("do $$ begin create role bemtevi_site nologin in role bemtevi_leitura; exception when duplicate_object then null; end $$");
    await origemSupabase.unsafe("analyze");
    especie = (await origemSupabase`select id::int8 as id from protegido.especie where nome = 'Sinteticus florens'`)[0].id;
    R.origem = { ...(await estadoDe(origemSupabase)), rotas: await rotas(origemSupabase, especie), contagens_publicas: await contagensPublicas(origemSupabase) };
  });

  after(async () => {
    R.terminado_em = new Date().toISOString();
    const saida = process.env.BEMTEVI_EVIDENCIA_RESTAURACAO?.trim();
    if (saida && !resolve(saida).toLowerCase().startsWith(resolve(RAIZ).toLowerCase())) await writeFile(saida, JSON.stringify(R, null, 2));
    for (const s of abertos) await s.end().catch(() => {});
    delete process.env.BEMTEVI_TESTE_POSTGRES_LOCAL;
    await cluster?.encerrar();
    if (pasta) await rm(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  test("B1: backup próprio pelo roteiro (snapshot só leitura, UTC, RLS ignorado); SHA-256 de cada arquivo confere", async () => {
    process.env.BEMTEVI_TESTE_POSTGRES_LOCAL = urlS;
    const t0 = agora();
    const r = await backup(join(pasta, "b1"));
    manifestoB1 = JSON.parse(await readFile(join(pasta, "b1", "manifesto.json"), "utf8"));
    estruturaB1 = JSON.parse(await readFile(join(pasta, "b1", "estrutura.json"), "utf8"));
    assert.equal(r.migracoes, 8);
    assert.equal(r.sha256_manifesto, await shaArquivo(join(pasta, "b1", "manifesto.json")));
    // V1: cada arquivo de dados íntegro (SHA-256 do arquivo = o do manifesto).
    for (const t of manifestoB1.tabelas) assert.equal(await shaArquivo(join(pasta, "b1", t.arquivo)), t.sha256_arquivo, t.tabela);
    R.etapas.B1 = { ms: Math.round(agora() - t0), tabelas: r.tabelas, linhas: r.linhas, migracoes: r.migracoes, sha256_manifesto: r.sha256_manifesto, V1_arquivos_integros: manifestoB1.tabelas.length };
  });

  test("B2: pg_dump 17.11 (custom; protegido, publico, supabase_migrations) e papéis sem senha; conteúdo do arquivo conferido", async () => {
    await mkdir(join(pasta, "b2"), { recursive: true });
    const t0 = agora();
    await ferramenta("pg_dump", ["--format=custom", "--schema=protegido", "--schema=publico", "--schema=supabase_migrations", `--file=${dumpB2()}`], nomeS);
    await ferramenta("pg_dumpall", ["--roles-only", "--no-role-passwords", `--file=${join(pasta, "b2", "papeis.sql")}`], "postgres");
    const ms = Math.round(agora() - t0);
    const { stdout: versao } = await ferramenta("pg_dump", ["--version"], nomeS);
    const { stdout: servidor } = await ferramenta("psql", ["-X", "-A", "-t", "-c", "select current_setting('server_version') || ' / PostGIS ' || extversion from pg_extension where extname = 'postgis'"], nomeS);
    // Índice do arquivo: o pg_restore lê o dump e lista os objetos (arquivo legível e completo).
    const { stdout: lista } = await ferramenta("pg_restore", ["--list", dumpB2()], nomeS);
    const tipos = {};
    for (const linha of lista.split(/\r?\n/).filter((l) => /^\d+;/.test(l))) {
      const tipo = linha.replace(/^\d+; \d+ \d+ /, "").match(/^(TABLE DATA|ROW SECURITY|SEQUENCE SET|DEFAULT ACL|MATERIALIZED VIEW|[A-Z]+(?: [A-Z]+)?)/)?.[1] ?? "?";
      tipos[tipo] = (tipos[tipo] ?? 0) + 1;
    }
    const papeis = await readFile(join(pasta, "b2", "papeis.sql"), "utf8");
    assert.doesNotMatch(papeis, /PASSWORD\s+'/i, "papéis exportados sem senha");
    assert.match(papeis, /CREATE ROLE bemtevi_leitura/);
    assert.ok(tipos["TABLE DATA"] >= 19 && tipos["ROW SECURITY"] >= 19 && tipos.ACL > 0 && tipos.VIEW >= 13, JSON.stringify(tipos));
    R.etapas.B2 = {
      ms, pg_dump: versao.trim(), servidor: servidor.trim(), bytes_dump: (await stat(dumpB2())).size, sha256_dump: await shaArquivo(dumpB2()),
      sha256_papeis: await shaArquivo(join(pasta, "b2", "papeis.sql")), objetos_no_indice: tipos, papeis_sem_senha: true, tls: ambientePg(nomeS).PGSSLMODE,
    };
  });

  test("B3 (V1, V2): conferência do backup próprio numa restauração isolada (PGlite): nenhum problema", async () => {
    const t0 = agora();
    const r = await conferirBackup(join(pasta, "b1"));
    assert.deepEqual(r.problemas, []);
    R.etapas.B3 = { ms: Math.round(agora() - t0), tabelas: r.tabelas, linhas: r.linhas, chaves_estrangeiras: r.chaves_estrangeiras, problemas: r.problemas };
  });

  test("B4 e B5 (V3–V7): pg_restore num banco novo; dados, estrutura, sequências, views e rotas idênticos à origem e ao backup próprio", async () => {
    ({ nome: nomeC, url: urlC } = await cluster.criarBanco("bemtevi_e4_copia"));
    copia = sessao(urlC);
    // Pré-requisitos do destino (fora do dump): schema e extensão como no Supabase, e o USAGE que as migrações 1–8 dão.
    await copia.unsafe("create schema extensions; create extension postgis with schema extensions; grant usage on schema extensions to bemtevi_leitura;");
    const t0 = agora();
    await ferramenta("pg_restore", ["--exit-on-error", "--single-transaction", `--dbname=${nomeC}`, dumpB2()], nomeC); // V3
    const ms = Math.round(agora() - t0);
    await copia.unsafe("analyze");
    // V4: manifesto da cópia (mesma ferramenta e mesma expressão de MD5) = manifesto do B1, tabela por tabela.
    const mC = await manifestoDe(urlC, join(pasta, "b5"));
    assert.deepEqual(porTabela(mC), porTabela(manifestoB1));
    assert.deepEqual(mC.migracoes, manifestoB1.migracoes);
    // V5: estrutura (colunas, restrições, índices, views, funções, gatilhos, RLS, privilégios) = a do B1 e a da origem.
    const eC = await estruturaDe(copia);
    assert.deepEqual(comparar(estruturaB1, eC), {});
    assert.deepEqual(comparar(await estruturaDe(origemSupabase), eC), {});
    assert.deepEqual(await sequencias(copia), await sequencias(origemSupabase));
    // V6: contagens das views públicas, pelo papel do site.
    const contagens = await contagensPublicas(copia);
    assert.deepEqual(contagens, R.origem.contagens_publicas);
    // V7: rotas da API com o papel do site: mesmo padrão da origem (1–8: busca e perfil 500; demais 200).
    const r = await rotas(copia, especie);
    assert.deepEqual(r, R.origem.rotas);
    assert.deepEqual({ busca: r.busca, perfil: r.perfil }, { busca: 500, perfil: 500 });
    const estado = await estadoDe(copia);
    assert.deepEqual(estado, { migracoes: R.origem.migracoes, objetos: R.origem.objetos, tem_busca_palavra: false, tem_indice_busca: false,
      leitura_usa_extensions: R.origem.leitura_usa_extensions, iucn_legivel: false });
    R.etapas.B4_B5 = {
      ms_restauracao: ms, V3_restauracao: "ok (--exit-on-error --single-transaction)", V4_tabelas_iguais_ao_B1: mC.tabelas.length,
      V5_estrutura_igual: true, sequencias_iguais: true, V6_contagens_publicas: contagens, V7_rotas: r, estado,
      geometrias: mC.tabelas.filter((t) => t.geometrias?.length).map((t) => t.tabela),
    };
  });

  test("B6: sobre a cópia restaurada, migrações 9–19 pelo roteiro (simular → revisar → executar) e publicação sintética pelo adaptador", async () => {
    process.env.BEMTEVI_TESTE_POSTGRES_LOCAL = urlC;
    let t0 = agora();
    const s = await simular("migracao", join(pasta, "b6-migracao"));
    const token = sha256(await readFile(join(pasta, "b6-migracao", "revisao.sql"), "utf8"));
    assert.equal(token, s.token);
    await executar("migracao", join(pasta, "b6-migracao"), token);
    const msMigracao = Math.round(agora() - t0);
    // Origem da publicação: mesmo histórico da cópia (1–8, dados, 9–19) e os lotes novos sintéticos (6–12, regra v1).
    const { url: urlO } = await cluster.criarBanco("bemtevi_e4_origem_publicacao");
    const o = sessao(urlO);
    await prepararComoSupabase(o, { ate: "20261118180000", sinteticos: true });
    await baseComum(semReconstrucao(comoPGlite(o)));
    for (const m of (await listarMigracoes()).filter((x) => x.nome >= "20261118180000")) {
      await o.begin(async (tx) => {
        await tx.unsafe(m.sql);
        await tx`insert into supabase_migrations.schema_migrations (version, name, statements) values (${m.nome.slice(0, 14)}, ${m.nome.slice(15, -4)}, ${[m.sql]})`;
      });
      await o.unsafe("reset search_path");
    }
    await o.unsafe("select protegido.reconstruir_indice_busca()");
    const origem = comoPGlite(o);
    await lotesNovos(origem);
    const opcoes = { manifestoMma: await gravarManifesto(pasta), recorteLote10: "ligados" };
    t0 = agora();
    const conexao = criarConexao("publicacao", driverLocal("publicacao", urlC));
    abertos.push({ end: () => conexao.encerrar() });
    const plano = await simularPublicacao(origem, conexao, opcoes);
    const relatorio = await executarPlano(plano, plano.token, conexao, { origem, opcoes });
    const msPublicacao = Math.round(agora() - t0);
    const inseridas = relatorio.filter((x) => !x.operacao).reduce((n, x) => n + x.inseridas, 0);
    assert.ok(inseridas > 0);
    const estado = await estadoDe(copia);
    assert.deepEqual({ m: estado.migracoes, bp: estado.tem_busca_palavra, ib: estado.tem_indice_busca, ext: estado.leitura_usa_extensions, iucn: estado.iucn_legivel },
      { m: 19, bp: true, ib: true, ext: false, iucn: false });
    const r = await rotas(copia, especie);
    assert.ok(Object.values(r).every((x) => x === 200), JSON.stringify(r));
    R.etapas.B6 = { ms_migracoes_9_19: msMigracao, ms_publicacao: msPublicacao, linhas_publicadas: inseridas, estado, rotas: r };
  });

  test("B7a: pg_restore --clean --if-exists --single-transaction NÃO devolve a cópia ao estado do B1 (objetos das migrações 9–19 ficam ou impedem)", async () => {
    const falha = await falhaDe(ferramenta("pg_restore", ["--clean", "--if-exists", "--exit-on-error", "--single-transaction", `--dbname=${nomeC}`, dumpB2()], nomeC));
    const estado = await estadoDe(copia);
    if (falha) {
      // Tudo ou nada: a transação foi desfeita e a cópia continua migrada e publicada.
      assert.equal(estado.migracoes, 19);
      assert.equal(estado.tem_busca_palavra, true);
    } else {
      // Se concluísse, sobrariam objetos que o dump não conhece: o estado não seria o do B1.
      assert.ok(estado.tem_busca_palavra || estado.tem_indice_busca || estado.objetos !== R.origem.objetos, JSON.stringify(estado));
    }
    R.etapas.B7a = { concluiu: !falha, motivo: falha?.split(/\r?\n/).find((l) => /ERROR|ERRO/.test(l))?.slice(0, 300) ?? null, estado_depois: estado, suficiente: false };
  });

  test("B7b (N4): retorno numa transação só — remover protegido, publico e supabase_migrations, restaurar o dump e reaplicar a reversão da 9 — volta ao estado do B1", async () => {
    const pre = join(pasta, "b7", "pre.sql");
    const restauracao = join(pasta, "b7", "restauracao.sql");
    await mkdir(join(pasta, "b7"), { recursive: true });
    await writeFile(pre, "drop schema if exists protegido cascade;\ndrop schema if exists publico cascade;\ndrop schema if exists supabase_migrations cascade;\n");
    // O dump vira SQL (sem conexão) e entra na MESMA transação: qualquer erro desfaz tudo (ON_ERROR_STOP).
    await ferramenta("pg_restore", [`--file=${restauracao}`, dumpB2()], nomeC);
    const t0 = agora();
    await ferramenta("psql", ["-X", "-q", "--single-transaction", "-v", "ON_ERROR_STOP=1", "-f", pre, "-f", restauracao, "-f", REVERSAO_9], nomeC);
    const ms = Math.round(agora() - t0);
    await copia.unsafe("analyze");
    const mR = await manifestoDe(urlC, join(pasta, "b7", "manifesto"));
    assert.deepEqual(porTabela(mR), porTabela(manifestoB1));
    assert.deepEqual(mR.migracoes, manifestoB1.migracoes);
    assert.deepEqual(comparar(estruturaB1, await estruturaDe(copia)), {});
    assert.deepEqual(await sequencias(copia), await sequencias(origemSupabase));
    const estado = await estadoDe(copia);
    assert.deepEqual(estado, { migracoes: 8, objetos: R.origem.objetos, tem_busca_palavra: false, tem_indice_busca: false,
      leitura_usa_extensions: R.origem.leitura_usa_extensions, iucn_legivel: false });
    assert.deepEqual(await contagensPublicas(copia), R.origem.contagens_publicas);
    assert.deepEqual(await rotas(copia, especie), R.origem.rotas);
    R.etapas.B7b = { ms, sha256_reversao_9: await shaArquivo(REVERSAO_9), tabelas_iguais_ao_B1: mR.tabelas.length, estrutura_igual: true, sequencias_iguais: true, estado,
      contagens_publicas_iguais: true, rotas_iguais: true };
  });

  test("cifragem do arquivo (opção C do D7): gpg AES-256 simétrico, ida e volta com SHA-256 igual, sem texto aberto no cifrado", { skip: !GPG && "gpg não encontrado" }, async () => {
    const chave = join(pasta, "gpg", "frase");
    const casa = join(pasta, "gpg", "casa");
    await mkdir(casa, { recursive: true });
    await writeFile(chave, randomBytes(32).toString("hex"));
    // O gpg do Git para Windows é um binário MSYS: caminhos no formato /c/… (C:/… seria tratado como relativo).
    const barra = (p) => (GPG.includes("/Git/") ? p.replaceAll("\\", "/").replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`) : p);
    const gpg = (args) => execucao(GPG, ["--homedir", barra(casa), "--batch", "--yes", "--pinentry-mode", "loopback", "--passphrase-file", barra(chave), ...args], { maxBuffer: 1 << 26 });
    const cifrado = join(pasta, "gpg", "bemtevi.dump.gpg");
    const decifrado = join(pasta, "gpg", "bemtevi.dump");
    try {
      await gpg(["--symmetric", "--cipher-algo", "AES256", "--output", barra(cifrado), barra(dumpB2())]);
      await gpg(["--decrypt", "--output", barra(decifrado), barra(cifrado)]);
    } finally {
      // Encerra o agente iniciado para esta pasta (senão ele segura os arquivos e a pasta não é apagada).
      const gpgconf = GPG.replace(/gpg(\.exe)?$/, (_, e) => `gpgconf${e ?? ""}`);
      if (existsSync(gpgconf)) await execucao(gpgconf, ["--homedir", barra(casa), "--kill", "all"]).catch(() => {});
      await rm(chave, { force: true });
    }
    const conteudo = await readFile(cifrado);
    assert.ok(!conteudo.includes(Buffer.from("Sinteticus")), "o arquivo cifrado não contém texto aberto");
    assert.equal(await shaArquivo(decifrado), await shaArquivo(dumpB2()));
    await ferramenta("pg_restore", ["--list", decifrado], nomeC);
    const { stdout } = await execucao(GPG, ["--version"]);
    R.etapas.cifragem_gpg = { gpg: stdout.split(/\r?\n/)[0], algoritmo: "AES256 (simétrico)", bytes_cifrado: conteudo.byteLength, sha256_ida_e_volta_igual: true, texto_aberto_no_cifrado: false };
  });
});
