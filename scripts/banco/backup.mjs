// Backup lógico e restauração em ambiente isolado (Fase 20.4).
//
// exportarBackup(leitura, pasta, { registro }): num ÚNICO snapshot de leitura (repeatable read, read only):
//   - todas as tabelas de `protegido`, uma por arquivo NDJSON (linha = JSON da linha; geometrias em EWKB hexadecimal),
//     com contagem, MD5 do conteúdo e SHA-256 do arquivo;
//   - o registro das migrações aplicadas (nome e SHA-256 do texto aplicado);
//   - a estrutura (scripts/banco/estrutura.mjs: colunas, restrições, índices, views, funções, gatilhos, RLS, privilégios);
//   - contagens das views públicas.
//   Versões, licenças e proveniência estão nas próprias tabelas (fonte, lote, arquivo_original, licenca_do_lote,
//   conjunto_dados, revisao_conjunto) e vão no backup como dado.
//   `leitura(fn)` abre o snapshot e chama fn(q), com q(sql, params) → linhas. No Supabase seria
//   criarConexao("backup", driverSupabase("backup")).leitura (credencial do dono, só leitura) — NÃO executado.
//
// restaurarBackup(pasta, db): num banco NOVO e isolado (PGlite, ou PostgreSQL real com a mesma interface nos testes da
// Fase 20.5), confere o formato do manifesto e o SHA-256 da estrutura, aplica as mesmas migrações (arquivos locais com
// o mesmo SHA-256), carrega as tabelas com gatilhos suspensos, ajusta sequências, refaz o índice de busca e confere:
// contagem e MD5 por tabela, SHA-256 dos arquivos, estrutura e integridade de todas as chaves estrangeiras.
// Exportação e restauração exigem sessão em UTC (o MD5 usa to_jsonb, que escreve timestamptz no fuso da sessão).
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { comparar, estrutura } from "./estrutura.mjs";
import { listarMigracoes } from "./local.mjs";

const LOTE = 5000;
const FORMATO = "bem-te-vi/backup-logico@1";
const sha256 = (x) => createHash("sha256").update(x).digest("hex");

// Projeção de uma tabela: to_jsonb da linha, com as colunas que o JSON do JavaScript deformaria como TEXTO:
// geometria (EWKB hexadecimal, preserva o SRID), numeric (preserva escala e precisão: 1002.0 não vira 1002) e bigint
// (acima de 2^53 perderia precisão como número do JavaScript). Achado no ensaio com o volume real (Fase 20.4).
async function projecao(q, tabela) {
  const colunas = await q(
    "select column_name, udt_name from information_schema.columns where table_schema = 'protegido' and table_name = $1 order by ordinal_position",
    [tabela],
  );
  const geometrias = colunas.filter((c) => c.udt_name === "geometry").map((c) => c.column_name);
  const comoTexto = colunas.filter((c) => ["geometry", "numeric", "int8"].includes(c.udt_name)).map((c) => c.column_name);
  const chave = (await q(
    `select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
     where i.indrelid = format('protegido.%I', $1::text)::regclass and i.indisprimary order by array_position(i.indkey, a.attnum)`,
    [tabela],
  )).map((r) => r.attname);
  const extra = comoTexto.length ? ` || jsonb_build_object(${comoTexto.map((g) => `'${g}', t.${g}::text`).join(", ")})` : "";
  return { expressao: `to_jsonb(t)${extra}`, chave, geometrias };
}

const md5Sql = (tabela, p) =>
  `select count(*)::int as linhas, md5(coalesce(string_agg((${p.expressao})::text, E'\\n' order by ${p.chave.length ? p.chave.map((c) => `t.${c}`).join(", ") : `(${p.expressao})::text`}), '')) as md5 from protegido.${tabela} t`;

export async function exportarBackup(leitura, pasta, { registro = "bemtevi_local.migracao", descricao = "" } = {}) {
  await mkdir(pasta, { recursive: true });
  return leitura(async (q) => {
    // MD5 e arquivos usam to_jsonb(linha), que escreve timestamptz no fuso da sessão: backup e restauração em UTC.
    const [{ tz }] = await q("select current_setting('TimeZone') as tz");
    if (tz !== "UTC") throw new Error(`a sessão de exportação está no fuso ${tz}: o backup exige UTC`);
    const tabelas = (await q("select tablename from pg_tables where schemaname = 'protegido' order by 1")).map((r) => r.tablename);
    const manifesto = { formato: FORMATO, gerado_em: new Date().toISOString(), descricao, tabelas: [], migracoes: [], estrutura_sha256: null, contagens_publicas: {} };
    for (const tabela of tabelas) {
      const p = await projecao(q, tabela);
      const ordem = p.chave.length ? p.chave.map((c) => `t.${c}`).join(", ") : `(${p.expressao})::text`;
      const linhas = [];
      for (let desloc = 0; ; desloc += LOTE) {
        const pagina = await q(`select (${p.expressao}) as l from protegido.${tabela} t order by ${ordem} limit ${LOTE} offset ${desloc}`);
        linhas.push(...pagina.map((r) => JSON.stringify(r.l)));
        if (pagina.length < LOTE) break;
      }
      const conteudo = linhas.join("\n");
      const arquivo = `${tabela}.ndjson`;
      await writeFile(join(pasta, arquivo), conteudo);
      const [m] = await q(md5Sql(tabela, p));
      if (m.linhas !== linhas.length) throw new Error(`${tabela}: ${linhas.length} linhas exportadas, ${m.linhas} no banco`);
      manifesto.tabelas.push({ tabela, linhas: m.linhas, md5: m.md5, arquivo, sha256_arquivo: sha256(conteudo), chave: p.chave, geometrias: p.geometrias });
    }
    // Registro das migrações (local: bemtevi_local.migracao; Supabase: supabase_migrations.schema_migrations).
    manifesto.migracoes = registro === "bemtevi_local.migracao"
      ? (await q("select nome, sha256 from bemtevi_local.migracao order by nome"))
      : (await q("select version || '_' || name || '.sql' as nome, encode(sha256(convert_to(statements[1], 'UTF8')), 'hex') as sha256 from supabase_migrations.schema_migrations order by version"));
    const e = await estrutura(async (sql) => q(sql.startsWith("set ") ? sql.replace("set ", "set local ") : sql));
    await writeFile(join(pasta, "estrutura.json"), JSON.stringify(e));
    manifesto.estrutura_sha256 = sha256(JSON.stringify(e));
    for (const v of (await q("select viewname from pg_views where schemaname = 'publico' order by 1")).map((r) => r.viewname)) {
      if (v === "avaliacao_iucn" || v === "especie") continue; // sem leitura pública / subconsultas caras: fora das contagens
      manifesto.contagens_publicas[v] = Number((await q(`select count(*)::int as n from publico.${v}`))[0].n);
    }
    await writeFile(join(pasta, "manifesto.json"), JSON.stringify(manifesto, null, 2));
    return manifesto;
  });
}

export async function restaurarBackup(pasta, db) {
  const manifesto = JSON.parse(await readFile(join(pasta, "manifesto.json"), "utf8"));
  if (manifesto.formato !== FORMATO) throw new Error(`formato de backup não suportado: ${manifesto.formato}`);
  const textoEstrutura = await readFile(join(pasta, "estrutura.json"), "utf8");
  if (sha256(textoEstrutura) !== manifesto.estrutura_sha256) throw new Error("estrutura.json: SHA-256 diferente do manifesto (arquivo alterado)");
  const [{ tz }] = (await db.query("select current_setting('TimeZone') as tz")).rows;
  if (tz !== "UTC") throw new Error(`o banco de restauração está no fuso ${tz}: a conferência exige UTC`);
  // 1. Mesmas migrações, conferidas pelo SHA-256 do texto.
  const arquivos = new Map((await listarMigracoes()).map((m) => [m.nome, m]));
  // Papéis da API do Supabase só se existiam na origem (o banco local de desenvolvimento não os tem).
  const estruturaOrigem = JSON.parse(textoEstrutura);
  for (const papel of ["anon", "authenticated"]) {
    if (Object.keys(estruturaOrigem.schemas ?? {}).some((k) => k.startsWith(`${papel} `))) await db.exec(`create role ${papel} nologin`).catch(() => {});
  }
  await db.exec("create schema if not exists bemtevi_local; create table if not exists bemtevi_local.migracao (nome text primary key, sha256 text not null, aplicada_em timestamptz not null default now());");
  for (const { nome, sha256: sha } of manifesto.migracoes) {
    const m = arquivos.get(nome);
    if (!m) throw new Error(`migração do backup ausente nos arquivos locais: ${nome}`);
    if (m.sha256 !== sha) throw new Error(`migração ${nome} com SHA-256 diferente do backup`);
    await db.transaction(async (tx) => {
      await tx.exec(m.sql);
      await tx.query("insert into bemtevi_local.migracao (nome, sha256) values ($1, $2)", [nome, sha]);
    });
  }
  // 2. Dados: arquivos conferidos pelo SHA-256; carga com gatilhos suspensos (nada é recalculado na carga).
  const conteudos = new Map();
  for (const t of manifesto.tabelas) {
    const conteudo = await readFile(join(pasta, t.arquivo), "utf8");
    if (sha256(conteudo) !== t.sha256_arquivo) throw new Error(`${t.arquivo}: SHA-256 diferente do manifesto (arquivo alterado)`);
    conteudos.set(t.tabela, conteudo);
  }
  await db.transaction(async (tx) => {
    await tx.exec("set local session_replication_role = replica");
    for (const t of manifesto.tabelas) {
      const linhas = conteudos.get(t.tabela) ? conteudos.get(t.tabela).split("\n").map((l) => JSON.parse(l)) : [];
      for (let i = 0; i < linhas.length; i += LOTE) {
        await tx.query(`insert into protegido.${t.tabela} overriding system value select * from jsonb_populate_recordset(null::protegido.${t.tabela}, $1::jsonb)`, [JSON.stringify(linhas.slice(i, i + LOTE))]);
      }
      for (const s of (await tx.query(`select pg_get_serial_sequence(format('protegido.%I', c.relname), a.attname) as seq, a.attname as coluna
          from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'protegido' and c.relname = $1 and a.attidentity <> ''`, [t.tabela])).rows) {
        if (linhas.length) await tx.query(`select setval($1, (select max(${s.coluna}) from protegido.${t.tabela}))`, [s.seq]);
      }
    }
  });
  // 3. Derivados: índice de busca (view materializada) refeito.
  if ((await db.query("select to_regproc('protegido.reconstruir_indice_busca') is not null as e")).rows[0].e) await db.exec("select protegido.reconstruir_indice_busca()");
  // 4. Conferências.
  const problemas = [];
  const q = async (sql, p = []) => (await db.query(sql, p)).rows;
  for (const t of manifesto.tabelas) {
    const [m] = await q(md5Sql(t.tabela, await projecao(q, t.tabela)));
    if (m.linhas !== t.linhas || m.md5 !== t.md5) problemas.push(`${t.tabela}: ${m.linhas}/${m.md5} ≠ ${t.linhas}/${t.md5}`);
  }
  // Chaves estrangeiras (os gatilhos ficaram suspensos na carga): nenhuma linha órfã.
  const fks = await q(`select c.conname, c.conrelid::regclass::text as tabela, c.confrelid::regclass::text as ref,
      (select string_agg(format('f.%I', a.attname), ',' order by k.i) from unnest(c.conkey) with ordinality k(n, i) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n) as cols,
      (select string_agg(format('r.%I', a.attname), ',' order by k.i) from unnest(c.confkey) with ordinality k(n, i) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n) as refcols
    from pg_constraint c join pg_namespace n on n.oid = c.connamespace where c.contype = 'f' and n.nspname = 'protegido'`);
  for (const fk of fks) {
    const nulos = fk.cols.split(",").map((c) => `${c} is not null`).join(" and ");
    const [o] = await q(`select count(*)::int as n from ${fk.tabela} f where ${nulos} and not exists (select 1 from ${fk.ref} r where (${fk.refcols}) = (${fk.cols}))`);
    if (o.n) problemas.push(`chave estrangeira ${fk.conname}: ${o.n} linha(s) órfã(s)`);
  }
  const e = await estrutura(async (sql) => q(sql));
  await db.exec("reset search_path");
  const esperada = estruturaOrigem;
  const diferencas = comparar(esperada, e);
  if (Object.keys(diferencas).length) problemas.push(`estrutura diferente: ${JSON.stringify(diferencas).slice(0, 500)}`);
  for (const [v, n] of Object.entries(manifesto.contagens_publicas)) {
    const [r] = await q(`select count(*)::int as n from publico.${v}`);
    if (r.n !== n) problemas.push(`publico.${v}: ${r.n} ≠ ${n}`);
  }
  return { tabelas: manifesto.tabelas.length, linhas: manifesto.tabelas.reduce((s, t) => s + t.linhas, 0), chaves_estrangeiras: fks.length, problemas };
}
