// Medição controlada dos tempos das migrações 9 a 19 (Etapa 4, plano de segurança) no PostgreSQL LOCAL e DESCARTÁVEL
// (docs/operacao/POSTGRES_DESCARTAVEL.md). Nada aqui acessa o Supabase nem abre o banco local persistente: a origem é
// uma CÓPIA de dados/banco-local em pasta temporária, apagada no fim, com os bancos e papéis criados.
//
//   node --env-file=%LOCALAPPDATA%\bemtevi-pg-teste\ambiente.env scripts/banco/medir-tempos-etapa4.mjs <saida.json> [--rodadas 3]
//
// 1. Banco "como o Supabase" (migrações 1–8; lotes 1 e 2 no estado anterior à atualização da Flora; ocorrências dos
//    conjuntos aprovados), montado como em ensaio-etapa4.mjs, e usado como MODELO (create database … template).
// 2. Em cada rodada, num banco novo copiado do modelo:
//    a. a consulta de prontidão do índice (scripts/auditoria/prontidao.mjs), 3 vezes: é a mesma medida feita, só
//       lendo, no Supabase; a razão migração ÷ consulta na mesma máquina converte a medida remota em estimativa;
//    b. cada migração de 9 a 19 numa transação própria (15+16+17 numa só, como o grupo atômico), sem limites de tempo,
//       com a duração da transação (= tempo em que a busca fica bloqueada, nas que removem o índice no início);
//    c. o REFRESH do índice (protegido.reconstruir_indice_busca), 2 vezes: a maior instrução isolada.
// Resultado: só tempos e contagens (sem dados), em <saida.json>.
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import postgres from "postgres";
import { TIPO_JSON } from "./adaptador-remoto.mjs";
import { listarMigracoes, PASTA_BANCO_LOCAL, RAIZ } from "./local.mjs";
import { destinoRemoto, origemPglite, publicarLote } from "./publicar-ocorrencias.mjs";
import { TABELAS_REFERENCIA } from "./publicar.mjs";
import { reverterRegra } from "./sensibilidade.mjs";
import { reverterAtualizacao } from "../ingestao/flora-funga-atualizacao.mjs";
import { consultaDoIndice } from "../auditoria/prontidao.mjs";

const URL_CLUSTER = process.env.TESTE_POSTGRES_URL?.trim();
export const PAPEIS = ["bemtevi_leitura", "bemtevi_site", "anon", "authenticated"];
const GRUPO = ["20261201140000", "20261201150000", "20261202120000"];
const log = (...a) => console.error(new Date().toISOString().slice(11, 19), ...a);
const ms = (t0) => Math.round(performance.now() - t0);

export function urlLocal(banco) {
  const u = new URL(URL_CLUSTER);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(u.hostname) || [...u.searchParams].length) throw new Error("TESTE_POSTGRES_URL precisa ser loopback, sem parâmetros");
  if (banco) u.pathname = `/${banco}`;
  return u.toString();
}
export const conectar = (url) => postgres(url, { max: 1, onnotice: () => {}, types: { json: TIPO_JSON }, connection: { TimeZone: "UTC" } });

// Igual a prepararBase de ensaio-etapa4.mjs (migrações 1–8, referências por COPY, ocorrências pelo publicador real).
export async function prepararBase(sql, origemBase) {
  await sql.unsafe("create role anon nologin; create role authenticated nologin;");
  await sql.unsafe("create schema supabase_migrations; create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text);");
  const migracoes8 = (await listarMigracoes()).filter((x) => x.nome < "20261118180000");
  for (const m of migracoes8) {
    await sql.begin(async (tx) => {
      await tx.unsafe(m.sql);
      await tx`insert into supabase_migrations.schema_migrations (version, name, statements) values (${m.nome.slice(0, 14)}, ${m.nome.slice(15, -4)}, ${[m.sql]})`;
    });
  }
  await sql.unsafe("reset search_path");
  const filtro = { fonte: "codigo in ('ibge-malha-municipal', 'flora-funga-brasil')", lote: "id in (1, 2)" };
  await sql.begin(async (tx) => {
    await tx.unsafe("set local time zone 'UTC'");
    for (const t of TABELAS_REFERENCIA) {
      const cols = (await origemBase.query("select string_agg(format('%I', column_name), ', ' order by ordinal_position) as c from information_schema.columns where table_schema = 'protegido' and table_name = $1", [t])).rows[0].c;
      const { blob } = await origemBase.query(`copy (select ${cols} from protegido.${t} where ${filtro[t] ?? "lote_id in (1, 2)"}) to '/dev/blob'`);
      const dados = blob ? Buffer.from(await blob.arrayBuffer()) : Buffer.alloc(0);
      if (dados.byteLength) await pipeline(Readable.from([dados]), await tx.unsafe(`copy protegido.${t} (${cols}) from stdin`).writable());
      if (cols.startsWith("id,")) await tx.unsafe(`select setval(pg_get_serial_sequence('protegido.${t}', 'id'), greatest((select max(id) from protegido.${t}), 1))`);
    }
  });
  const origem = { ...origemPglite(origemBase), migracoes: async () => migracoes8.map((m) => ({ nome: m.nome, sha256: m.sha256 })) };
  for (const { versao_fonte: d } of (await origemBase.query("select versao_fonte from protegido.lote where fonte_codigo = 'gbif' order by id")).rows) {
    await publicarLote(origem, destinoRemoto(sql), d);
  }
  await sql.unsafe("vacuum analyze");
}

async function contagens(sql) {
  return (await sql`select (select count(*)::int from publico.ocorrencia_celula) as ocorrencias_publicas, (select count(*)::int from protegido.especie) as especies,
    (select count(*)::int from protegido.nome_cientifico) as nomes_cientificos, (select count(*)::int from publico.nome_popular) as nomes_populares,
    pg_database_size(current_database())::int8 as bytes`)[0];
}

async function rodada(url, consulta, migracoes) {
  const sql = conectar(url);
  const r = { consulta_ms: [], migracoes: [], refresh_ms: [] };
  try {
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      const [{ linhas }] = await sql.unsafe(consulta);
      r.consulta_ms.push(ms(t0));
      r.consulta_linhas = linhas;
    }
    const pendentes = migracoes.filter((m) => m.nome >= "20261118180000");
    const blocos = [];
    for (const m of pendentes) {
      if (GRUPO.includes(m.nome.slice(0, 14))) {
        if (m.nome.startsWith(GRUPO[0])) blocos.push(pendentes.filter((x) => GRUPO.includes(x.nome.slice(0, 14))));
      } else blocos.push([m]);
    }
    for (const bloco of blocos) {
      const t0 = performance.now();
      await sql.begin(async (tx) => {
        await tx.unsafe("set local time zone 'UTC'; set local statement_timeout = 0; set local lock_timeout = 0");
        for (const m of bloco) {
          await tx.unsafe(m.sql);
          await tx`insert into supabase_migrations.schema_migrations (version, name, statements) values (${m.nome.slice(0, 14)}, ${m.nome.slice(15, -4)}, ${[m.sql]})`;
        }
      });
      await sql.unsafe("reset search_path");
      r.migracoes.push({ migracoes: bloco.map((m) => m.nome.slice(0, 14)), ms: ms(t0) });
      log(`   ${bloco.map((m) => m.nome.slice(0, 14)).join("+")}: ${r.migracoes.at(-1).ms} ms`);
    }
    for (let i = 0; i < 2; i++) {
      const t0 = performance.now();
      await sql.unsafe("select protegido.reconstruir_indice_busca()");
      r.refresh_ms.push(ms(t0));
    }
    r.linhas_indice_19 = (await sql`select count(*)::int as n from protegido.indice_busca`)[0].n;
    r.contagens_19 = await contagens(sql);
  } finally {
    await sql.end();
  }
  return r;
}

async function principal() {
  const [saidaArg] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const iR = process.argv.indexOf("--rodadas");
  const rodadas = iR > 0 ? Number(process.argv[iR + 1]) : 3;
  if (!URL_CLUSTER || !saidaArg) throw new Error("uso: node --env-file=<ambiente.env> scripts/banco/medir-tempos-etapa4.mjs <saida.json> [--rodadas 3]");
  const saida = resolve(saidaArg);
  if (saida.toLowerCase().startsWith(resolve(RAIZ).toLowerCase())) throw new Error("o arquivo de saída deve ficar fora do repositório");
  const admin = conectar(urlLocal());
  const existentes = (await admin`select rolname from pg_roles where rolname = any(${PAPEIS})`).map((r) => r.rolname);
  if (existentes.length) { await admin.end(); throw new Error(`o cluster já tem ${existentes.join(", ")}: use um servidor descartável limpo`); }
  const [{ ver }] = await admin`select version() as ver`;
  const modelo = `bemtevi_tempos_${Date.now()}`;
  const criados = [modelo];
  const tmp = await mkdtemp(join(tmpdir(), "bemtevi-tempos-"));
  const R = { iniciado_em: new Date().toISOString(), servidor: ver, rodadas: [] };
  try {
    const origemPasta = join(tmp, "origem-base");
    log(">> cópia do banco local e retorno ao estado do Supabase (regra v1 e lote 12 revertidos na cópia)");
    await cp(PASTA_BANCO_LOCAL, origemPasta, { recursive: true });
    const db = await PGlite.create({ dataDir: origemPasta, extensions: { postgis } });
    await db.exec("set time zone 'UTC'");
    await reverterRegra(db);
    await reverterAtualizacao(db, 12);
    await admin.unsafe(`create database ${modelo}`);
    log(">> banco modelo (1–8)");
    const sqlModelo = conectar(urlLocal(modelo));
    try {
      await prepararBase(sqlModelo, db);
      R.contagens_modelo = await contagens(sqlModelo);
    } finally {
      await sqlModelo.end();
      await db.close();
    }
    await rm(origemPasta, { recursive: true, force: true });
    const consulta = await consultaDoIndice();
    const migracoes = await listarMigracoes();
    for (let i = 1; i <= rodadas; i++) {
      const banco = `${modelo}_r${i}`;
      criados.push(banco);
      await admin.unsafe(`create database ${banco} template ${modelo}`);
      const sqlR = conectar(urlLocal(banco));
      await sqlR.unsafe("vacuum analyze");
      await sqlR.end();
      log(`>> rodada ${i}`);
      R.rodadas.push(await rodada(urlLocal(banco), consulta, migracoes));
      await admin.unsafe(`drop database if exists ${banco} with (force)`);
      await writeFile(saida, JSON.stringify(R, null, 2));
    }
  } finally {
    for (const b of criados.reverse()) await admin.unsafe(`drop database if exists ${b} with (force)`).catch(() => {});
    for (const p of PAPEIS) await admin.unsafe(`drop role if exists ${p}`).catch(() => {});
    await admin.end();
    await rm(tmp, { recursive: true, force: true });
    R.terminado_em = new Date().toISOString();
    await writeFile(saida, JSON.stringify(R, null, 2));
  }
  return R;
}

if (import.meta.main) {
  try {
    const r = await principal();
    console.log(JSON.stringify(r.rodadas.map((x) => ({ consulta: x.consulta_ms, migracoes: x.migracoes.map((m) => `${m.migracoes.join("+")}=${m.ms}`), refresh: x.refresh_ms })), null, 1));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
