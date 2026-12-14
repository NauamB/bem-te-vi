// Apoio aos testes contra PostgreSQL REAL, LOCAL e DESCARTÁVEL (Fase 20.5). Nada aqui acessa o Supabase nem o banco
// local persistente do Bem-te-vi (PGlite em dados/): cada teste cria bancos próprios no cluster de TESTE_POSTGRES_URL
// e os apaga no fim. Papéis são do cluster inteiro: o cluster deve ser exclusivo destes testes, e os arquivos rodam um
// de cada vez (--test-concurrency=1). Procedimento de instalação e limpeza: docs/operacao/POSTGRES_DESCARTAVEL.md.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import postgres from "postgres";
import { TIPO_JSON } from "../../scripts/banco/adaptador-remoto.mjs";
import { listarMigracoes } from "../../scripts/banco/local.mjs";

export const URL_TESTE = process.env.TESTE_POSTGRES_URL?.trim();
export const pular = !URL_TESTE && "sem TESTE_POSTGRES_URL: teste NÃO executado (não há PostgreSQL local)";

// Só loopback, sem parâmetros (o postgres.js deixa `?host=` substituir o servidor) e sem lista de servidores.
export function exigirLocal(url) {
  const u = new URL(url);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(u.hostname) || [...u.searchParams].length) {
    throw new Error("TESTE_POSTGRES_URL deve apontar para um PostgreSQL local (127.0.0.1, localhost ou ::1), sem parâmetros");
  }
  return u;
}

// json/jsonb como no PGlite e no adaptador (TIPO_JSON), para as funções do projeto receberem a mesma semântica.
export const conectar = (url, opcoes = {}) => postgres(url, { max: 1, onnotice: () => {}, types: { json: TIPO_JSON }, ...opcoes });
export const urlDoBanco = (banco) => Object.assign(exigirLocal(URL_TESTE), { pathname: `/${banco}` }).toString();
// Papéis do projeto, da proposta de papéis mínimos e da simulação do dono do Supabase (tests/postgres/papeis-minimos).
const PAPEIS = ["bemtevi_migracao", "bemtevi_reversao", "bemtevi_publicacao", "bemtevi_backup", "bemtevi_validacao", "bemtevi_dono",
  "teste_sem_bypassrls", "teste_dono_demo", "bemtevi_site", "bemtevi_leitura", "anon", "authenticated", "postgres_simulado"];

// Cluster descartável: recusa cluster que já tenha os papéis do projeto (seria um banco de verdade ou outro teste).
export async function abrirCluster() {
  exigirLocal(URL_TESTE);
  const admin = conectar(URL_TESTE);
  const existentes = (await admin`select rolname from pg_roles where rolname = any(${PAPEIS})`).map((r) => r.rolname);
  if (existentes.length) {
    await admin.end();
    throw new Error(`o cluster já tem ${existentes.join(", ")}: use um servidor descartável`);
  }
  const bancos = [];
  return {
    admin,
    async criarBanco(prefixo) {
      const nome = `${prefixo}_${Date.now()}_${bancos.length}`;
      await admin.unsafe(`create database ${nome}`);
      bancos.push(nome);
      return { nome, url: urlDoBanco(nome) };
    },
    // Banco criado pelo próprio teste (ex.: com outro dono), para ser apagado no fim.
    registrarBanco(nome) {
      bancos.push(nome);
    },
    async encerrar() {
      for (const b of bancos) await admin.unsafe(`drop database if exists ${b} with (force)`);
      for (const p of PAPEIS) await admin.unsafe(`drop role if exists ${p}`).catch(() => {});
      await admin.end();
    },
  };
}

// Interface do PGlite (exec, query, transaction) sobre postgres.js, para reaproveitar as funções do projeto
// (restaurarBackup, carregarListas). Sem parâmetros, o comando vai pelo protocolo simples (várias instruções).
export function comoPGlite(sql) {
  const sobre = (s) => ({
    exec: async (texto) => [{ rows: [...(await s.unsafe(texto))] }],
    query: async (texto, p = []) => ({ rows: [...(p.length ? await s.unsafe(texto, p) : await s.unsafe(texto))] }),
  });
  return { ...sobre(sql), transaction: (fn) => sql.begin((tx) => fn(sobre(tx))), close: () => sql.end() };
}

// Volume SINTÉTICO de taxonomia do tamanho do Supabase (Fase 20.6), para medir bloqueios e durações das migrações que
// constroem o índice de busca. Exige os dados sintéticos carregados (lote 'sintetico-taxonomia'). Nomes "Sinteticus *".
// Supabase em 18/11/2026: 60.154 espécies e 18.232 nomes populares; o número de sinônimos não foi medido, por isso o
// padrão (140 mil) é uma estimativa conservadora, acima do esperado.
export async function gerarVolume(sql, { especies = 60_154, sinonimos = 140_000, populares = 18_232 } = {}) {
  const lote = "(select id from protegido.lote where descricao = 'sintetico-taxonomia')";
  await sql.unsafe(`
    insert into protegido.nome_recebido (lote_id, taxon_id, nome, autoria, rank, status, accepted_name_usage_id, familia, genero)
      select ${lote}, 'VA' || g, 'Sinteticus volumen ' || g, 'Teste', 'ESPECIE', 'NOME_ACEITO', null, 'Sinteticaceae', 'Sinteticus' from generate_series(1, ${especies}) g
      union all
      select ${lote}, 'VS' || g, 'Sinteticus synonymus ' || g, 'Teste', 'ESPECIE', 'SINONIMO', 'VA' || (1 + g % ${especies}), 'Sinteticaceae', 'Sinteticus' from generate_series(1, ${sinonimos}) g;
    insert into protegido.especie (nome, familia, genero, lote_id, taxon_id, reino)
      select 'Sinteticus volumen ' || g, 'Sinteticaceae', 'Sinteticus', ${lote}, 'VA' || g, 'Plantae' from generate_series(1, ${especies}) g;
    insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, autoria, rank, status, especie_id, nome_canonico, nome_busca)
      select r.lote_id, r.id, r.taxon_id, r.nome, r.autoria, 'especie', 'aceito', e.id, r.nome, lower(r.nome)
      from protegido.nome_recebido r join protegido.especie e on e.lote_id = r.lote_id and e.taxon_id = r.taxon_id where r.taxon_id like 'VA%';
    insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, autoria, rank, status, nome_aceito_id, especie_id, nome_canonico, nome_busca)
      select r.lote_id, r.id, r.taxon_id, r.nome, r.autoria, 'especie', 'sinonimo', a.id, a.especie_id, r.nome, lower(r.nome)
      from protegido.nome_recebido r join protegido.nome_cientifico a on a.lote_id = r.lote_id and a.taxon_id = r.accepted_name_usage_id where r.taxon_id like 'VS%';
    insert into protegido.nome_popular_recebido (lote_id, taxon_id, nome, idioma, nome_busca)
      select ${lote}, 'VA' || (1 + g % ${especies}), '[SINTÉTICO] nome popular ' || g, 'PORTUGUES', '[sintetico] nome popular ' || g from generate_series(1, ${populares}) g;
    analyze;`);
}

// Banco "como o Supabase": anon e authenticated, supabase_migrations.schema_migrations e as migrações até `ate`
// (exclusive, pelo prefixo), cada uma na sua transação e registrada. Opcionalmente, os dados SINTÉTICOS dos testes.
export async function prepararComoSupabase(sql, { ate, sinteticos = false } = {}) {
  await sql.unsafe("do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;");
  await sql.unsafe("do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;");
  await sql.unsafe("create schema supabase_migrations; create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text);");
  const todas = await listarMigracoes();
  for (const m of todas.filter((x) => !ate || x.nome < ate)) {
    await sql.begin(async (tx) => {
      await tx.unsafe(m.sql);
      await tx`insert into supabase_migrations.schema_migrations (version, name, statements) values (${m.nome.slice(0, 14)}, ${m.nome.slice(15, -4)}, ${[m.sql]})`;
    });
  }
  if (sinteticos) {
    await sql.unsafe(await readFile(join(import.meta.dirname, "..", "banco", "fixtures", "sinteticos.sql"), "utf8"));
    await sql.unsafe("reset search_path");
  }
  return todas;
}
