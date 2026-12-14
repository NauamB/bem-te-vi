// Consultas de prontidão para a execução controlada (revisão final; docs/operacao/VALIDACAO_REMOTA_FINAL.md).
// SÓ LEITURA: catálogo (P2–P6 de PRIVILEGIOS_E_CREDENCIAIS.md), contagens de nomes e o tempo da consulta que gera o
// índice de busca (migração 10), montada com o corpo de protegido.chave_busca embutido, porque a função só passa a
// existir com a própria migração 10. Usada pela parte C de validacao-remota.mjs; testada em
// tests/postgres/prontidao.test.mjs (contagem idêntica à do índice real e razão de tempo das migrações 12 e 14).
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { RAIZ } from "../banco/local.mjs";

const MIGRACAO_10 = join(RAIZ, "supabase", "migrations", "20261130120000_indice_de_busca_por_palavras.sql");

// Razão (duração da migração 12 ou 14, ou da reconstrução do índice) ÷ (tempo desta consulta), no mesmo banco.
// RAZAO_MIGRACAO_12_14 (6,5): teto da razão medida NA MÁQUINA LOCAL pelo teste (tests/postgres/prontidao.test.mjs), com
// a máquina possivelmente carregada: 4 rodadas de 03/12 deram 3,16; 3,71; 4,75; 5,37.
// RAZAO_CRITERIO_12_14 (3,75): fator do CRITÉRIO aplicado à medida no Supabase (Etapa 4, decisão D1): em condições
// controladas (11/12, 3 rodadas, variação < 3%; docs/infra/TEMPOS_ETAPA4.json) a maior razão foi 3,13; 3,75 = +20%.
// Critério (todos): consulta ≤ 7 s; estimativa de cada migração ≤ 40 s; estimativa × 2 < 60 s (limite por instrução).
export const RAZAO_MIGRACAO_12_14 = 6.5;
export const RAZAO_CRITERIO_12_14 = 3.75;
export const LIMITE_INSTRUCAO_MS = 60_000;
export const LIMITE_CONSULTA_MS = 7_000;
export const LIMITE_MIGRACAO_MS = 40_000;

// Critério de prontidão para a medida `ms` da consulta (Supabase, só leitura).
export function avaliarIndice(ms) {
  const estimado = Math.round(ms * RAZAO_CRITERIO_12_14);
  const condicoes = {
    consulta_ate_7s: ms <= LIMITE_CONSULTA_MS,
    migracao_ate_40s: estimado <= LIMITE_MIGRACAO_MS,
    estimativa_x2_abaixo_de_60s: estimado * 2 < LIMITE_INSTRUCAO_MS,
  };
  return {
    ms, fator: RAZAO_CRITERIO_12_14, estimativa_migracao_12_14_ms: estimado,
    criterio: `consulta ≤ ${LIMITE_CONSULTA_MS} ms; estimativa (× ${RAZAO_CRITERIO_12_14}) ≤ ${LIMITE_MIGRACAO_MS} ms; estimativa × 2 < ${LIMITE_INSTRUCAO_MS} ms`,
    condicoes, aprovado: Object.values(condicoes).every(Boolean),
  };
}

export async function consultaDoIndice() {
  const sql = await readFile(MIGRACAO_10, "utf8");
  const corpo = sql.match(/create function protegido\.chave_busca\(texto text\)[\s\S]*?\$\$\s*select (btrim\([\s\S]*?\))\s*\$\$;/)?.[1];
  const consulta = sql.match(/create materialized view protegido\.indice_busca as\n([\s\S]*?);\ncomment on materialized view/)?.[1];
  if (!corpo || !consulta || !corpo.includes("lower(texto)")) throw new Error("não foi possível montar a consulta do índice a partir da migração 10");
  const embutida = consulta.replace(/protegido\.chave_busca\(([a-z_.]+)\)/g, (_, arg) => `(${corpo.replace("lower(texto)", `lower(${arg})`)})`);
  if (embutida.includes("chave_busca")) throw new Error("chamada de chave_busca não substituída");
  return `select count(*)::int as linhas from (${embutida}) indice`;
}

// tx: transação SÓ LEITURA (tx`...` e tx.unsafe do postgres.js).
export async function verificarProntidao(tx) {
  const r = {};
  r.p2_schemas = await tx`select nspname as schema, nspowner::regrole::text as dono, nspacl::text as acl from pg_namespace
    where nspname in ('extensions', 'supabase_migrations', 'protegido', 'publico') order by 1`;
  r.p2_usage_postgres_extensions = (await tx`select has_schema_privilege('postgres', 'extensions', 'USAGE WITH GRANT OPTION') as com_opcao`)[0].com_opcao;
  r.p3_donos = await tx`select 'relacao' as tipo, relowner::regrole::text as dono, count(*)::int as n from pg_class
      where relnamespace in ('protegido'::regnamespace, 'publico'::regnamespace) group by 2
    union all select 'funcao', proowner::regrole::text, count(*)::int from pg_proc
      where pronamespace in ('protegido'::regnamespace, 'publico'::regnamespace) group by 2 order by 1, 2`;
  r.p4_registro = await tx`select relowner::regrole::text as dono, relacl::text as acl from pg_class where oid = to_regclass('supabase_migrations.schema_migrations')`;
  r.p5_gatilhos_de_evento = await tx`select evtname, evtevent, evtowner::regrole::text as dono, evtenabled from pg_event_trigger order by 1`;
  r.p6_createrole_self_grant = (await tx`select current_setting('createrole_self_grant', true) as v`)[0].v;
  r.limites_disponiveis = await tx`select name, setting from pg_settings where name in ('transaction_timeout', 'lock_timeout', 'idle_in_transaction_session_timeout', 'statement_timeout') order by 1`;
  r.contagens = (await tx`select (select count(*)::int from protegido.nome_cientifico) as nome_cientifico,
      (select count(*)::int from protegido.nome_cientifico where especie_id is not null and nome_busca is not null) as nome_cientifico_no_indice,
      (select count(*)::int from protegido.nome_popular_recebido) as nome_popular_recebido,
      (select count(*)::int from protegido.especie) as especie`)[0];
  await tx.unsafe(`set local statement_timeout = '${2 * LIMITE_INSTRUCAO_MS}ms'`);
  const t0 = performance.now();
  const [{ linhas }] = await tx.unsafe(await consultaDoIndice());
  r.indice = { linhas, ...avaliarIndice(Math.round(performance.now() - t0)) };
  return r;
}
