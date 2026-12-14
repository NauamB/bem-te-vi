// Banco LOCAL de desenvolvimento: PGlite + PostGIS persistido em dados/banco-local/ (ignorado pelo Git).
// Aplica as migrações de supabase/migrations/ ainda não aplicadas, registrando nome e SHA-256 de cada uma.
// Não se conecta a nenhum serviço externo.
//
// Uso: node scripts/banco/local.mjs          (cria ou atualiza o banco local e mostra o estado)
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";

export const RAIZ = join(import.meta.dirname, "..", "..");
export const PASTA_BANCO_LOCAL = join(RAIZ, "dados", "banco-local");
const PASTA_MIGRACOES = join(RAIZ, "supabase", "migrations");

export async function listarMigracoes() {
  const arquivos = (await readdir(PASTA_MIGRACOES)).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort();
  return Promise.all(
    arquivos.map(async (nome) => {
      const sql = await readFile(join(PASTA_MIGRACOES, nome), "utf8");
      return { nome, sql, sha256: createHash("sha256").update(sql).digest("hex") };
    }),
  );
}

// Grupos atômicos (Fase 20.3): migrações que só podem existir JUNTAS num banco. As pendentes de um grupo são aplicadas
// numa única transação, então nenhum estado intermediário chega a ser confirmado (DDL é transacional no PostgreSQL:
// outra sessão só vê o resultado depois do commit, e uma falha desfaz o grupo inteiro).
//   15 categoria_iucn_publica cria publico.avaliacao_iucn COM leitura para bemtevi_leitura; 16 (listas do MMA) depende
//   da 15; 17 retira essa leitura. Juntas, a categoria da IUCN nunca fica legível pelo papel do site, sem editar a 15.
export const GRUPOS_ATOMICOS = [["20261201140000", "20261201150000", "20261202120000"]];

// Lotes de aplicação, em ordem: cada migração pendente sozinha, ou as pendentes de um grupo atômico juntas (no lugar
// da primeira delas). Um grupo com membro ausente da lista de arquivos é erro (não se aplica grupo incompleto).
export function planejarLotes(migracoes, jaAplicada, grupos = GRUPOS_ATOMICOS) {
  const grupoDe = (m) => grupos.find((g) => g.some((prefixo) => m.nome.startsWith(prefixo)));
  for (const g of grupos) {
    const presentes = g.filter((prefixo) => migracoes.some((m) => m.nome.startsWith(prefixo)));
    if (presentes.length && presentes.length !== g.length) throw new Error(`grupo atômico incompleto: faltam ${g.filter((p) => !presentes.includes(p)).join(", ")}`);
  }
  const lotes = [];
  const usados = new Set();
  for (const m of migracoes) {
    if (jaAplicada(m) || usados.has(m.nome)) continue;
    const g = grupoDe(m);
    const lote = g ? migracoes.filter((x) => g.some((p) => x.nome.startsWith(p)) && !jaAplicada(x)) : [m];
    lote.forEach((x) => usados.add(x.nome));
    lotes.push(lote);
  }
  return lotes;
}

// Aplica as migrações pendentes. Uma migração já aplicada e depois editada é erro: corrige-se com migração nova.
export async function aplicarMigracoes(db) {
  await db.exec(`
    create schema if not exists bemtevi_local;
    create table if not exists bemtevi_local.migracao (
      nome text primary key, sha256 text not null, aplicada_em timestamptz not null default now());
    revoke all on schema bemtevi_local from public;`);
  const aplicadas = new Map((await db.query("select nome, sha256 from bemtevi_local.migracao")).rows.map((r) => [r.nome, r.sha256]));
  const migracoes = await listarMigracoes();
  for (const m of migracoes) {
    if (aplicadas.has(m.nome) && aplicadas.get(m.nome) !== m.sha256) throw new Error(`migração ${m.nome} foi alterada depois de aplicada`);
  }
  const novas = [];
  for (const lote of planejarLotes(migracoes, (m) => aplicadas.has(m.nome))) {
    await db.transaction(async (tx) => {
      for (const m of lote) {
        await tx.exec(m.sql);
        await tx.query("insert into bemtevi_local.migracao (nome, sha256) values ($1, $2)", [m.nome, m.sha256]);
      }
    });
    novas.push(...lote.map((m) => m.nome));
  }
  return novas;
}

export async function abrirBancoLocal() {
  await mkdir(PASTA_BANCO_LOCAL, { recursive: true });
  const db = await PGlite.create({ dataDir: PASTA_BANCO_LOCAL, extensions: { postgis } });
  await aplicarMigracoes(db);
  return db;
}

if (import.meta.main) {
  const db = await abrirBancoLocal();
  const { rows } = await db.query("select nome, aplicada_em from bemtevi_local.migracao order by nome");
  console.log(`banco local: ${PASTA_BANCO_LOCAL}`);
  for (const r of rows) console.log(`  aplicada  ${r.nome}  (${r.aplicada_em.toISOString()})`);
  const contagens = await db.query(`
    select 'municípios' as item, count(*)::int as n from protegido.municipio
    union all select 'ocorrências', count(*)::int from protegido.ocorrencia
    union all select 'nomes científicos', count(*)::int from protegido.nome_cientifico`);
  for (const c of contagens.rows) console.log(`  ${c.item}: ${c.n}`);
  await db.close();
}
