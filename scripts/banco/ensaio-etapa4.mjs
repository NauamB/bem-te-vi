// Ensaio da Etapa 4 (P4) no PostgreSQL LOCAL e DESCARTÁVEL (docs/operacao/POSTGRES_DESCARTAVEL.md). Nada aqui acessa
// o Supabase nem abre o banco local persistente: as origens são CÓPIAS de dados/banco-local em pasta temporária.
//
//   node --env-file=%LOCALAPPDATA%\bemtevi-pg-teste\ambiente.env scripts/banco/ensaio-etapa4.mjs <pasta-de-saida> [--manter]
//
// Sequência (docs/infra/ETAPA4_PREPARACAO_LOCAL.md, seção 3):
//   0. banco "como o Supabase": migrações 1 a 8 registradas em supabase_migrations; referências (lotes 1 e 2, no estado
//      ANTERIOR à atualização da Flora e Funga) e ocorrências dos conjuntos aprovados (publicar-ocorrencias.mjs);
//   1–2. backup pelo roteiro (executar-etapa backup) e conferência num PGlite isolado;
//   3. migrações 9 a 14 pelo roteiro; reversão estrutural até a 8 pelo roteiro (estrutura comparada) e reaplicação;
//   4. grupo 15+16+17 numa transação; 5. migrações 18 e 19; 6. rotas da API com o papel de leitura;
//   7. reconciliação antes, publicação do bloco C (recorte do lote 10 em --lote10, padrão "ligados", SÓ PARA O ENSAIO),
//      reconciliação depois, idempotência; 8. rotas, proteção e distribuição declarada;
//   9. backup depois e restauração completa num PostgreSQL NOVO; 10. reversão dos dados publicados (funções locais);
//   11. índice de busca: REFRESH comum × REFRESH CONCURRENTLY com índice único criado SÓ NO BANCO DO ENSAIO.
// Durante tudo, uma sessão com o papel de leitura consulta a busca e os nomes populares a cada ~200 ms (corte de 8 s,
// como o site) e outra mede o tamanho do banco a cada ~300 ms. Resultado em <saida>/ensaio.json; os backups (com
// coordenadas precisas) e as cópias são apagados no fim, salvo --manter.
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import postgres from "postgres";
import { TIPO_JSON } from "./adaptador-remoto.mjs";
import { restaurarBackup } from "./backup.mjs";
import { comparar, estrutura } from "./estrutura.mjs";
import { backup, conferirBackup, executar, reconciliar, simular } from "./executar-etapa.mjs";
import { listarMigracoes, PASTA_BANCO_LOCAL, RAIZ } from "./local.mjs";
import { destinoRemoto, origemPglite, publicarLote } from "./publicar-ocorrencias.mjs";
import { TABELAS_REFERENCIA } from "./publicar.mjs";
import { reverterRegra } from "./sensibilidade.mjs";
import { reverterReferencia } from "../ingestao/ctfb-referencia.mjs";
import { reverterAtualizacao } from "../ingestao/flora-funga-atualizacao.mjs";
import * as v1 from "../../lib/api/v1.ts";
import { rotaAssistente } from "../../lib/api/assistente.ts";

const URL_CLUSTER = process.env.TESTE_POSTGRES_URL?.trim();
const PAPEIS = ["bemtevi_leitura", "bemtevi_site", "anon", "authenticated"];
const sha256 = (t) => createHash("sha256").update(t).digest("hex");
const agora = () => performance.now();
const log = (...a) => console.error(new Date().toISOString().slice(11, 19), ...a);
const mb = (b) => +(Number(b) / 1048576).toFixed(1);

function urlLocal(banco) {
  const u = new URL(URL_CLUSTER);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(u.hostname) || [...u.searchParams].length) throw new Error("TESTE_POSTGRES_URL precisa ser loopback, sem parâmetros");
  if (banco) u.pathname = `/${banco}`;
  return u.toString();
}
const conectar = (url, extra = {}) => postgres(url, { max: 1, onnotice: () => {}, types: { json: TIPO_JSON }, connection: { TimeZone: "UTC" }, ...extra });
const comoPGlite = (sql) => {
  const sobre = (s) => ({
    exec: async (t) => [{ rows: [...(await s.unsafe(t))] }],
    query: async (t, p = []) => {
      const r = p.length ? await s.unsafe(t, p) : await s.unsafe(t);
      return { rows: [...r], affectedRows: r.count };
    },
  });
  return { ...sobre(sql), transaction: (fn) => sql.begin((tx) => fn(sobre(tx))) };
};

// ---------- monitores: disponibilidade (papel de leitura, corte de 8 s) e tamanho ----------
function monitores(url) {
  const sonda = conectar(url);
  const medidor = conectar(url);
  const eventos = [];
  const tamanhos = [];
  let ativo = true;
  let fase = "inicio";
  let especie = null;
  const consultas = {
    busca: (tx) => tx`select count(*)::int as n from (select especie_id from publico.busca where chave like 'hoplias%' limit 20) x`,
    nome_popular: (tx) => tx`select count(*)::int as n from publico.nome_popular where especie_id = ${especie ?? 0}`,
  };
  const laco = (async () => {
    while (ativo) {
      for (const [alvo, q] of Object.entries(consultas)) {
        // A fase é a do INÍCIO da consulta: uma consulta presa atrás de um lock conta para a operação que a prendeu.
        const faseDaConsulta = fase;
        const t0 = agora();
        try {
          await sonda.begin("read only", async (tx) => {
            await tx.unsafe("set local role bemtevi_leitura");
            await tx.unsafe("set local statement_timeout = '8s'");
            await q(tx);
          });
          eventos.push({ t: Date.now(), fase: faseDaConsulta, alvo, ms: Math.round(agora() - t0), ok: true });
        } catch (e) {
          eventos.push({ t: Date.now(), fase: faseDaConsulta, alvo, ms: Math.round(agora() - t0), ok: false, erro: String(e.code ?? e.message).slice(0, 80) });
        }
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  })();
  const lacoTamanho = (async () => {
    while (ativo) {
      try {
        const [r] = await medidor`select pg_database_size(current_database())::int8 as b, (select count(*)::int from supabase_migrations.schema_migrations) as m`;
        tamanhos.push({ t: Date.now(), fase, bytes: Number(r.b), migracoes: r.m });
      } catch { /* banco em troca de estado: amostra perdida */ }
      await new Promise((r) => setTimeout(r, 300));
    }
  })();
  return {
    fase: (f) => { fase = f; },
    especie: (id) => { especie = id; },
    resumo(f) {
      const ev = eventos.filter((e) => e.fase === f);
      const tm = tamanhos.filter((e) => e.fase === f);
      const porAlvo = {};
      for (const alvo of Object.keys(consultas)) {
        const e = ev.filter((x) => x.alvo === alvo);
        let maior = 0;
        let inicio = null;
        for (const x of e) {
          if (!x.ok || x.ms > 2000) { inicio ??= x.t - x.ms; maior = Math.max(maior, x.t - inicio); } else inicio = null;
        }
        porAlvo[alvo] = { consultas: e.length, falhas: e.filter((x) => !x.ok).length, erros: [...new Set(e.filter((x) => !x.ok).map((x) => x.erro))],
          lentas_acima_2s: e.filter((x) => x.ok && x.ms > 2000).length, maior_ms: Math.max(0, ...e.map((x) => x.ms)), maior_janela_ruim_ms: maior };
      }
      return { disponibilidade: porAlvo, tamanho_max_mb: tm.length ? mb(Math.max(...tm.map((x) => x.bytes))) : null, tamanho_fim_mb: tm.length ? mb(tm.at(-1).bytes) : null };
    },
    eventos: () => eventos,
    transicoes: () => tamanhos.filter((x, i) => i && x.migracoes !== tamanhos[i - 1].migracoes).map((x) => ({ t: x.t, migracoes: x.migracoes })),
    async encerrar() {
      ativo = false;
      await laco;
      await lacoTamanho;
      await sonda.end();
      await medidor.end();
    },
  };
}

// ---------- rotas da API com o papel de leitura (como o site) ----------
async function rotas(sql, ids) {
  const consultar = (texto, p = []) => sql.begin("read only", async (tx) => {
    await tx.unsafe("set local role bemtevi_leitura");
    return [...(p.length ? await tx.unsafe(texto, p) : await tx.unsafe(texto))];
  });
  const q = (o) => new URLSearchParams(o);
  const r = {};
  const chamar = async (nome, fn, ler = () => ({})) => {
    const t0 = agora();
    try {
      const resp = await fn();
      const corpo = await resp.json();
      r[nome] = { status: resp.status, ms: Math.round(agora() - t0), ...(resp.status === 200 ? ler(corpo) : { erro: corpo.erro?.detalhe ?? corpo.erro?.mensagem }) };
    } catch (e) {
      r[nome] = { status: "exceção", erro: String(e.message).slice(0, 160) };
    }
  };
  await chamar("busca onça-pintada", () => v1.rotaEspecies(q({ q: "onça-pintada" }), consultar), (c) => ({ total: c.dados.total ?? c.dados.length, primeiro: (c.dados.especies ?? c.dados)[0]?.nome }));
  await chamar("busca hoplias", () => v1.rotaEspecies(q({ q: "hoplias" }), consultar), (c) => ({ primeiro: (c.dados.especies ?? c.dados)[0]?.nome }));
  for (const [rotulo, id] of Object.entries(ids)) {
    if (!id) continue;
    await chamar(`perfil ${rotulo}`, () => v1.rotaEspecie(String(id), q({}), consultar), (c) => {
      const e = c.dados.especie;
      return { nome: e.nome, distribuicao_declarada: e.distribuicao_declarada?.length ?? null, protecao: e.protecao?.length ?? null, provisoria: e.classificacao_vigente?.provisoria ?? null,
        nomes_anteriores: e.nomes_anteriores?.length ?? null, nacional: e.conservacao?.nacional?.length ?? null, global: e.conservacao?.global?.length ?? null };
    });
    await chamar(`ocorrências ${rotulo}`, () => v1.rotaOcorrencias(q({ especie: String(id) }), consultar), (c) => {
      const lista = c.dados.ocorrencias ?? c.dados;
      return { registros: Array.isArray(lista) ? lista.length : null, com_celula: Array.isArray(lista) ? lista.filter((o) => o.celula).length : null };
    });
    await chamar(`assistente ${rotulo}`, () => rotaAssistente(new Request("http://ensaio.invalid/api/assistente", { method: "POST", body: JSON.stringify({ especie: Number(id), pergunta: "Onde ocorre?" }) }),
      { consultar, permitir: () => ({ permitido: true }), config: { generativo: null } }), (c) => ({ provedor: c.dados.provedor, menciona_declarada: /declarad/i.test(JSON.stringify(c.dados.resposta)) }));
  }
  await chamar("células", () => v1.rotaCelulas(q({}), consultar));
  await chamar("municípios", () => v1.rotaMunicipios(q({}), consultar));
  await chamar("malha", () => v1.rotaMalha(q({}), consultar));
  await chamar("indicadores", () => v1.rotaIndicadores(q({}), consultar));
  await chamar("fontes", () => v1.rotaFontes(q({}), consultar));
  const [iucn] = await sql`select coalesce(has_table_privilege('bemtevi_leitura', to_regclass('publico.avaliacao_iucn'), 'SELECT'), false) as l`;
  r.iucn_legivel_pelo_site = iucn.l;
  return r;
}

const contagens = async (sql) => (await sql`select
    (select count(*)::int from publico.ocorrencia) as ocorrencias_publicas,
    (select count(*)::int from publico.ocorrencia where celula is null) as so_municipio,
    (select count(*)::int from protegido.especie) as especies,
    (select count(*)::int from protegido.lote) as lotes,
    (select count(*)::int from protegido.taxon_sensivel) as marcas_sensiveis,
    (select count(*)::int from publico.nome_popular) as nomes_populares_publicos`)[0];
const tamanho = async (sql) => mb((await sql`select pg_database_size(current_database())::int8 as b`)[0].b);

// ---------- 0. banco "como o Supabase" ----------
async function prepararBase(sql, origemBase) {
  await sql.unsafe("create role anon nologin; create role authenticated nologin;");
  await sql.unsafe("create schema supabase_migrations; create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text);");
  for (const m of (await listarMigracoes()).filter((x) => x.nome < "20261118180000")) {
    await sql.begin(async (tx) => {
      await tx.unsafe(m.sql);
      await tx`insert into supabase_migrations.schema_migrations (version, name, statements) values (${m.nome.slice(0, 14)}, ${m.nome.slice(15, -4)}, ${[m.sql]})`;
    });
  }
  await sql.unsafe("reset search_path");
  // Referências como publicar.mjs (lotes 1 e 2 e as duas fontes), por COPY, numa transação.
  const filtro = { fonte: "codigo in ('ibge-malha-municipal', 'flora-funga-brasil')", lote: "id in (1, 2)" };
  const referencias = {};
  await sql.begin(async (tx) => {
    await tx.unsafe("set local time zone 'UTC'");
    for (const t of TABELAS_REFERENCIA) {
      const cols = (await origemBase.query("select string_agg(format('%I', column_name), ', ' order by ordinal_position) as c from information_schema.columns where table_schema = 'protegido' and table_name = $1", [t])).rows[0].c;
      const onde = filtro[t] ?? "lote_id in (1, 2)";
      const { blob } = await origemBase.query(`copy (select ${cols} from protegido.${t} where ${onde}) to '/dev/blob'`);
      const dados = blob ? Buffer.from(await blob.arrayBuffer()) : Buffer.alloc(0);
      if (dados.byteLength) await pipeline(Readable.from([dados]), await tx.unsafe(`copy protegido.${t} (${cols}) from stdin`).writable());
      const [{ n }] = await tx.unsafe(`select count(*)::int as n from protegido.${t}`);
      referencias[t] = n;
      if (cols.startsWith("id,")) await tx.unsafe(`select setval(pg_get_serial_sequence('protegido.${t}', 'id'), greatest((select max(id) from protegido.${t}), 1))`);
    }
  });
  // Ocorrências dos conjuntos aprovados, pelo publicador real (origem vista com as migrações 1 a 8).
  const migracoes8 = (await listarMigracoes()).filter((x) => x.nome < "20261118180000").map((m) => ({ nome: m.nome, sha256: m.sha256 }));
  const origem = { ...origemPglite(origemBase), migracoes: async () => migracoes8 };
  const downloads = (await origemBase.query("select versao_fonte from protegido.lote where fonte_codigo = 'gbif' order by id")).rows.map((r) => r.versao_fonte);
  const ocorrencias = [];
  for (const d of downloads) {
    const r = await publicarLote(origem, destinoRemoto(sql), d);
    ocorrencias.push({ download: d, conjuntos: r.conjuntos_publicados_agora.length, publico: r.camada_publica.linhas });
  }
  await sql.unsafe("analyze");
  return { referencias, ocorrencias };
}

// Retrato por tabela de protegido (contagem e MD5), para comparar estados.
async function retrato(sql) {
  const r = {};
  for (const { tablename: t } of await sql`select tablename from pg_tables where schemaname = 'protegido' order by 1`) {
    const [x] = await sql.unsafe(`select count(*)::int as n, md5(coalesce(string_agg(to_jsonb(t)::text, E'\\n' order by to_jsonb(t)::text), '')) as h from protegido.${t} t`);
    r[t] = `${x.n}:${x.h}`;
  }
  return r;
}
const diferencas = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).map((k) => ({ tabela: k, antes: a[k]?.split(":")[0] ?? "ausente", depois: b[k]?.split(":")[0] ?? "ausente" }));

async function principal() {
  const [saidaArg] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const manter = process.argv.includes("--manter");
  const i10 = process.argv.indexOf("--lote10");
  const recorte = i10 > 0 ? process.argv[i10 + 1] : "ligados";
  if (!URL_CLUSTER || !saidaArg) throw new Error("uso: node --env-file=<ambiente.env> scripts/banco/ensaio-etapa4.mjs <pasta-de-saida> [--manter] [--lote10 ligados]");
  const saida = resolve(saidaArg);
  if (saida.toLowerCase().startsWith(resolve(RAIZ).toLowerCase())) throw new Error("a pasta de saída deve ficar fora do repositório");
  await mkdir(saida, { recursive: true });
  const admin = conectar(urlLocal());
  const existentes = (await admin`select rolname from pg_roles where rolname = any(${PAPEIS})`).map((r) => r.rolname);
  if (existentes.length) { await admin.end(); throw new Error(`o cluster já tem ${existentes.join(", ")}: use um servidor descartável limpo`); }
  const [{ ver }] = await admin`select version() as ver`;
  const banco = `bemtevi_etapa4_${Date.now()}`;
  const bancoRestauracao = `${banco}_restauracao`;
  const tmp = await mkdtemp(join(tmpdir(), "bemtevi-etapa4-"));
  const R = { iniciado_em: new Date().toISOString(), servidor: ver, recorte_lote10_do_ensaio: recorte, etapas: {} };
  const etapa = async (nome, fn) => {
    log(`>> ${nome}`);
    mon?.fase(nome);
    const t0 = agora();
    try {
      const r = await fn();
      R.etapas[nome] = { ok: true, segundos: +((agora() - t0) / 1000).toFixed(1), ...(r ?? {}), ...(mon ? mon.resumo(nome) : {}) };
    } catch (e) {
      R.etapas[nome] = { ok: false, segundos: +((agora() - t0) / 1000).toFixed(1), erro: String(e.message).slice(0, 2000), ...(mon ? mon.resumo(nome) : {}) };
      log(`!! ${nome}: ${e.message}`);
    }
    log(`   ${JSON.stringify(R.etapas[nome]).slice(0, 400)}`);
    await writeFile(join(saida, "ensaio.json"), JSON.stringify(R, null, 2));
    return R.etapas[nome];
  };
  let mon = null;
  let sql = null;
  try {
    // Origens: cópias do banco local (o persistente nunca é aberto).
    const origemCompleta = join(tmp, "origem-completa");
    const origemBasePasta = join(tmp, "origem-base");
    await cp(PASTA_BANCO_LOCAL, origemCompleta, { recursive: true });
    await cp(PASTA_BANCO_LOCAL, origemBasePasta, { recursive: true });
    await etapa("0a origem no estado do Supabase (cópia: regra v1 e lote 12 revertidos)", async () => {
      const db = await PGlite.create({ dataDir: origemBasePasta, extensions: { postgis } });
      await db.exec("set time zone 'UTC'");
      const regra = await reverterRegra(db);
      const lote12 = await reverterAtualizacao(db, 12);
      await db.close();
      return { regra, lote12 };
    });
    await admin.unsafe(`create database ${banco}`);
    const url = urlLocal(banco);
    sql = conectar(url);
    process.env.BEMTEVI_TESTE_POSTGRES_LOCAL = url;
    await etapa("0b banco como o Supabase (1–8, lotes 1–5 aprovados)", async () => {
      const db = await PGlite.create({ dataDir: origemBasePasta, extensions: { postgis } });
      await db.exec("set time zone 'UTC'");
      try {
        const r = await prepararBase(sql, db);
        return { ...r, contagens: await contagens(sql), tamanho_mb: await tamanho(sql) };
      } finally {
        await db.close();
      }
    });
    await rm(origemBasePasta, { recursive: true, force: true });
    const ids = Object.fromEntries((await sql`select
      (select id from protegido.especie where nome = 'Hoplias malabaricus' limit 1) as hoplias,
      (select id from protegido.especie where nome = 'Caryocar brasiliense' limit 1) as pequi`).flatMap((r) => Object.entries(r)));
    mon = monitores(url);
    mon.especie(ids.hoplias);
    const estrutura8 = await estrutura(async (s) => sql.unsafe(s.startsWith("set ") ? s : s));
    await sql.unsafe("reset search_path");
    const pasta = (n) => join(saida, n);

    await etapa("1 backup do estado 1–8 (roteiro)", () => backup(pasta("backup-antes")));
    await etapa("2 conferência do backup (PGlite isolado)", async () => {
      const r = await conferirBackup(pasta("backup-antes"));
      if (r.problemas.length) throw new Error(r.problemas.join("; "));
      return r;
    });
    const migrar = async (dir, ate) => {
      const s = await simular("migracao", pasta(dir), ate ? { ate } : {});
      const token = sha256(await readFile(join(pasta(dir), "revisao.sql"), "utf8"));
      if (token !== s.token) throw new Error("token diferente do revisao.sql");
      const t0 = Date.now();
      const feitos = await executar("migracao", pasta(dir), token);
      return { transacoes: s.transacoes, feitos, inicio: t0, fim: Date.now(), tamanho_mb: await tamanho(sql) };
    };
    const tempos = (e) => mon.transicoes().filter((x) => x.t >= e.inicio && x.t <= e.fim + 1000);
    let r3 = await etapa("3 migrações 9–14 (6 transações)", () => migrar("migracao-9-14", "20261201140000"));
    R.etapas["3 migrações 9–14 (6 transações)"].transicoes = tempos(r3);
    await etapa("3a rotas com 1–14 (busca 200; perfil 500 esperado)", async () => ({ rotas: await rotas(sql, { hoplias: ids.hoplias }) }));
    await etapa("3b reversão estrutural 14 → 8 (roteiro) e estrutura comparada", async () => {
      const s = await simular("reversao", pasta("reversao-14-8"), { alvo: "20261118120000" });
      const token = sha256(await readFile(join(pasta("reversao-14-8"), "revisao.sql"), "utf8"));
      const feitos = await executar("reversao", pasta("reversao-14-8"), token);
      const e = await estrutura(async (x) => sql.unsafe(x));
      await sql.unsafe("reset search_path");
      const dif = comparar(estrutura8, e);
      if (Object.keys(dif).length) throw new Error(`estrutura diferente da original: ${JSON.stringify(dif).slice(0, 600)}`);
      return { transacoes: s.transacoes, feitos: feitos.length, estrutura_identica: true, migracoes: (await sql`select count(*)::int as n from supabase_migrations.schema_migrations`)[0].n };
    });
    r3 = await etapa("3c migrações 9–14 reaplicadas", () => migrar("migracao-9-14-b", "20261201140000"));
    R.etapas["3c migrações 9–14 reaplicadas"].transicoes = tempos(r3);
    const r4 = await etapa("4 grupo 15+16+17 (1 transação)", async () => {
      const r = await migrar("migracao-15-17", "20261204120000");
      const [p] = await sql`select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as iucn, has_table_privilege('bemtevi_leitura', 'publico.avaliacao_nacional', 'SELECT') as nacional`;
      if (p.iucn) throw new Error("IUCN legível pelo papel de leitura");
      return { ...r, iucn_legivel: p.iucn, nacional_legivel: p.nacional };
    });
    R.etapas["4 grupo 15+16+17 (1 transação)"].transicoes = tempos(r4);
    const r5 = await etapa("5 migrações 18 e 19", () => migrar("migracao-18-19"));
    R.etapas["5 migrações 18 e 19"].transicoes = tempos(r5);
    await etapa("6 rotas com 1–19 antes da publicação", async () => ({ rotas: await rotas(sql, { hoplias: ids.hoplias }), contagens: await contagens(sql), tamanho_mb: await tamanho(sql) }));
    const retratoAntesPublicacao = await retrato(sql);

    await etapa("7a reconciliação antes (só leitura)", async () => {
      const r = await reconciliar(pasta("reconciliacao-antes"), { origem: origemCompleta, lote10: recorte });
      return { completa: r.completa, faltam: r.tabelas.filter((t) => t.faltam).map((t) => `${t.tabela}: ${t.faltam}`), views_diferentes: r.views.filter((v) => !v.igual).map((v) => v.view) };
    });
    await etapa("7b simulação com recorte completo (só contagem)", async () => {
      const s = await simular("publicacao", pasta("publicacao-completo"), { origem: origemCompleta, lote10: "completo" });
      const plano = JSON.parse(await readFile(join(pasta("publicacao-completo"), "plano.json"), "utf8"));
      return { token: s.token, linhas: plano.resumo.reduce((n, r) => n + (r.inserir ?? 0), 0), resumo: plano.resumo.filter((r) => r.inserir || r.atualizar) };
    });
    await etapa(`7c publicação (recorte ${recorte})`, async () => {
      const s = await simular("publicacao", pasta("publicacao"), { origem: origemCompleta, lote10: recorte });
      const token = sha256(await readFile(join(pasta("publicacao"), "revisao.sql"), "utf8"));
      const relatorio = await executar("publicacao", pasta("publicacao"), token, { origem: origemCompleta });
      return { token: s.token, linhas: relatorio.reduce((n, r) => n + r.inseridas, 0), relatorio, contagens: await contagens(sql), tamanho_mb: await tamanho(sql) };
    });
    await etapa("7d reconciliação depois (só leitura)", async () => {
      const r = await reconciliar(pasta("reconciliacao-depois"), { origem: origemCompleta, lote10: recorte });
      return { completa: r.completa, diferentes: [...r.tabelas.filter((t) => !t.igual).map((t) => t.tabela), ...r.views.filter((v) => !v.igual).map((v) => v.view)], views: r.views };
    });
    await etapa("7e idempotência (nova simulação)", async () => {
      await simular("publicacao", pasta("publicacao-2"), { origem: origemCompleta, lote10: recorte });
      const plano = JSON.parse(await readFile(join(pasta("publicacao-2"), "plano.json"), "utf8"));
      const pendentes = plano.resumo.filter((r) => r.inserir || r.atualizar);
      if (pendentes.length) throw new Error(`plano não vazio: ${JSON.stringify(pendentes)}`);
      return { linhas_a_inserir: 0, linhas_a_alterar: 0 };
    });
    const ids2 = Object.fromEntries((await sql`select
      (select id from protegido.especie where nome = 'Panthera onca' limit 1) as onca,
      (select ts.especie_id from protegido.taxon_sensivel ts join protegido.lista_referencia lr on lr.id = ts.lista_id join protegido.lote l on l.id = lr.lote_id
        join protegido.fonte f on f.codigo = l.fonte_codigo where f.papel = 'conservacao'
          and not exists (select 1 from protegido.taxon_sensivel t2 join protegido.lista_referencia l2 on l2.id = t2.lista_id where t2.especie_id = ts.especie_id and l2.lote_id in (3, 4))
          and exists (select 1 from publico.ocorrencia o where o.especie_id = ts.especie_id) order by ts.especie_id limit 1) as protegida_nacional,
      (select especie_id from protegido.especie_substituida order by 1 limit 1) as substituida`).flatMap((r) => Object.entries(r)));
    await etapa("8 rotas, proteção e distribuição declarada depois da publicação", async () => {
      const [m] = await sql`select count(*)::int as n, count(distinct o.especie_id)::int as especies from publico.ocorrencia o
        where o.celula is null and exists (select 1 from protegido.taxon_sensivel t join protegido.lista_referencia lr on lr.id = t.lista_id join protegido.lote l on l.id = lr.lote_id join protegido.fonte f on f.codigo = l.fonte_codigo where t.especie_id = o.especie_id and f.papel = 'conservacao')
          and not exists (select 1 from protegido.taxon_sensivel t join protegido.lista_referencia lr on lr.id = t.lista_id where t.especie_id = o.especie_id and lr.lote_id in (3, 4))`;
      return { ids: { ...ids, ...ids2 }, rotas: await rotas(sql, { hoplias: ids.hoplias, onca: ids2.onca, protegida_nacional: ids2.protegida_nacional, substituida: ids2.substituida, pequi: ids.pequi }),
        so_municipio_pela_lista_nacional: m };
    });
    await etapa("9a backup depois da publicação (roteiro)", () => backup(pasta("backup-depois")));
    await etapa("9b restauração completa num PostgreSQL novo", async () => {
      await admin.unsafe(`create database ${bancoRestauracao}`);
      const s2 = conectar(urlLocal(bancoRestauracao));
      try {
        const r = await restaurarBackup(pasta("backup-depois"), comoPGlite(s2));
        if (r.problemas.length) throw new Error(r.problemas.join("; ").slice(0, 1500));
        return { ...r, tamanho_mb: await tamanho(s2) };
      } finally {
        await s2.end();
      }
    });
    await etapa("10 reversão dos dados publicados (regra v1, lote 12, lote 11)", async () => {
      const db = comoPGlite(sql);
      const lote11 = Number((await sql`select id from protegido.lote where versao_conector = 'ctfb-referencia@1'`)[0].id);
      const regra = await reverterRegra(db);
      const lote12 = await reverterAtualizacao(db, 12);
      const ref = await reverterReferencia(db, lote11);
      const dif = diferencas(retratoAntesPublicacao, await retrato(sql));
      return { regra, lote12, lote11: ref, ainda_diferentes_do_estado_anterior: dif, contagens: await contagens(sql) };
    });
    await etapa("11a reconstrução do índice: REFRESH comum", async () => {
      const t0 = agora();
      await sql.unsafe("select protegido.reconstruir_indice_busca()");
      return { ms: Math.round(agora() - t0), tamanho_mb: await tamanho(sql) };
    });
    await etapa("11b índice único criado só no banco do ensaio", async () => {
      const [dup] = await sql`select count(*)::int as n from (select especie_id, tipo, texto, chave, posicao from protegido.indice_busca group by 1, 2, 3, 4, 5 having count(*) > 1) x`;
      const t0 = agora();
      await sql.unsafe("create unique index ensaio_indice_busca_unico on protegido.indice_busca (especie_id, tipo, texto, chave, posicao)");
      return { duplicadas: dup.n, criar_indice_ms: Math.round(agora() - t0) };
    });
    await etapa("11c REFRESH CONCURRENTLY", async () => {
      const t0 = agora();
      await sql.unsafe("refresh materialized view concurrently protegido.indice_busca");
      const conc = Math.round(agora() - t0);
      const [{ b }] = await sql`select pg_total_relation_size('protegido.indice_busca')::int8 as b`;
      return { refresh_concurrently_ms: conc, indice_busca_mb: mb(b), tamanho_mb: await tamanho(sql) };
    });
    await etapa("11d vacuum (espaço morto) e tamanho final", async () => {
      const antes = await tamanho(sql);
      await sql.unsafe("vacuum");
      return { antes_mb: antes, depois_mb: await tamanho(sql) };
    });
  } finally {
    if (mon) R.eventos_lentos_ou_falhos = mon.eventos().filter((e) => !e.ok || e.ms > 1000);
    await mon?.encerrar();
    await sql?.end();
    for (const b of [bancoRestauracao, banco]) await admin.unsafe(`drop database if exists ${b} with (force)`).catch(() => {});
    for (const p of PAPEIS) await admin.unsafe(`drop role if exists ${p}`).catch(() => {});
    await admin.end();
    await rm(tmp, { recursive: true, force: true });
    if (!manter) for (const d of ["backup-antes", "backup-depois"]) await rm(join(resolve(saidaArg), d), { recursive: true, force: true });
    R.terminado_em = new Date().toISOString();
    await writeFile(join(resolve(saidaArg), "ensaio.json"), JSON.stringify(R, null, 2));
  }
  return R;
}

if (import.meta.main) {
  try {
    const r = await principal();
    const falhas = Object.entries(r.etapas).filter(([, e]) => !e.ok).map(([n]) => n);
    console.log(JSON.stringify({ etapas: Object.keys(r.etapas).length, falhas }, null, 2));
    if (falhas.length) process.exitCode = 1;
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
