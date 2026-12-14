// ENSAIO LOCAL da Etapa 2.1 (07/12/2026): CTFB como referência da fauna, recorte MT. Nunca toca o banco local
// persistente nem o Supabase: copia dados/banco-local para uma pasta temporária, trabalha na cópia e a apaga no fim.
// Desde a Etapa 2.2 a proposta virou a migração 20261207120000: o ensaio aplica as migrações pendentes na cópia e
// só faz sentido sobre um banco ainda SEM o recorte (o banco local persistente já o tem). RETRATO e retrato() servem
// também a scripts/banco/etapa22.mjs.
//
//   node scripts/banco/ensaio-referencia-fauna.mjs [--manter] [--json arquivo]
//
// Passos: retrato inicial (contagem e MD5 por tabela e por view) → proposta supabase/propostas/20261207120000 →
// carga do recorte (scripts/ingestao/ctfb-referencia.mjs) → volume medido → verificações (ids, ocorrências, nomes,
// lista nacional, Panthera onca e as 66 ameaçadas, provisórias, auditoria) → reversão do lote e da estrutura →
// retrato final, que tem de ser IGUAL ao inicial.
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import * as v1 from "../../lib/api/v1.ts";
import { auditarBase } from "../auditoria/base-taxonomica.mjs";
import { carregarReferencia, lerPacoteReferencia, planejarReferencia, reverterReferencia } from "../ingestao/ctfb-referencia.mjs";
import { ARQUIVO_PONTE } from "../ingestao/col-ponte.mjs";
import { aplicarMigracoes, PASTA_BANCO_LOCAL, RAIZ } from "./local.mjs";

const MIGRACAO = "20261207120000_referencia_fauna_e_divulgacao.sql";
const REVERSAO = join(RAIZ, "supabase", "reversao", "20261207120000.reverter.sql");

// Retrato: o que precisa voltar igual depois da reversão (e não mudar para as espécies existentes durante o ensaio).
export const RETRATO = {
  especie: "select md5(string_agg(e::text, '|' order by id)) as h, count(*)::int as n from protegido.especie e",
  nome_cientifico: "select md5(string_agg(n::text, '|' order by id)) as h, count(*)::int as n from protegido.nome_cientifico n",
  nome_recebido: "select md5(string_agg(n::text, '|' order by id)) as h, count(*)::int as n from protegido.nome_recebido n",
  nome_popular_recebido: "select md5(string_agg(n::text, '|' order by id)) as h, count(*)::int as n from protegido.nome_popular_recebido n",
  associacao: "select md5(string_agg(a::text, '|' order by id)) as h, count(*)::int as n from protegido.associacao_por_nome_cientifico a",
  lote: "select md5(string_agg(l::text, '|' order by id)) as h, count(*)::int as n from protegido.lote l",
  ocorrencia: "select md5(string_agg(o.id::text || ':' || o.nome_cientifico_id || ':' || o.conciliacao, '|' order by o.id)) as h, count(*)::int as n from protegido.ocorrencia o",
  avaliacao_nacional_recebida: "select md5(string_agg(r::text, '|' order by id)) as h, count(*)::int as n from protegido.avaliacao_nacional_recebida r",
  indice_busca: "select md5(string_agg(especie_id || ':' || tipo || ':' || chave || ':' || posicao, '|' order by especie_id, tipo, chave, posicao)) as h, count(*)::int as n from protegido.indice_busca",
  v_ocorrencia: "select md5(string_agg(id::text || ':' || especie_id, '|' order by id)) as h, count(*)::int as n from publico.ocorrencia",
  v_municipio: "select md5(string_agg(codigo_ibge || ':' || ocorrencias || ':' || especies, '|' order by codigo_ibge)) as h, count(*)::int as n from publico.municipio",
  v_celulas: "select md5(string_agg(id::text || ':' || coalesce(celula_x10::text, '') || ':' || coalesce(celula_y10::text, ''), '|' order by id)) as h, count(*)::int as n from publico.ocorrencia_celula",
  v_nome_popular: "select md5(string_agg(especie_id || ':' || nome || ':' || metodo_associacao, '|' order by especie_id, lower(nome), nome)) as h, count(*)::int as n from publico.nome_popular",
  v_avaliacao_nacional: "select md5(string_agg(especie_id || ':' || lote_id || ':' || linha_original || ':' || categoria || ':' || metodo_associacao, '|' order by especie_id, lote_id, linha_original)) as h, count(*)::int as n from publico.avaliacao_nacional",
  taxon_sensivel: "select md5(coalesce(string_agg(especie_id || ':' || lista_id || ':' || categoria, '|' order by especie_id, lista_id), '')) as h, count(*)::int as n from protegido.taxon_sensivel",
  lista_referencia: "select md5(coalesce(string_agg(l::text, '|' order by id), '')) as h, count(*)::int as n from protegido.lista_referencia l",
};
// As mesmas views, restritas às espécies que já existiam (ids < primeiro id novo): não podem mudar durante o ensaio.
export const EXISTENTES = {
  especie: "select md5(string_agg(e::text, '|' order by id)) as h, count(*)::int as n from protegido.especie e where id <= $1",
  nome_cientifico: "select md5(string_agg(n::text, '|' order by id)) as h, count(*)::int as n from protegido.nome_cientifico n where especie_id <= $1 or (especie_id is null and lote_id in (select lote_id from protegido.especie where id <= $1))",
  v_nome_popular: "select md5(string_agg(especie_id || ':' || nome || ':' || metodo_associacao, '|' order by especie_id, lower(nome), nome)) as h, count(*)::int as n from publico.nome_popular where especie_id <= $1",
  v_avaliacao_nacional: "select md5(string_agg(especie_id || ':' || lote_id || ':' || linha_original || ':' || categoria || ':' || metodo_associacao, '|' order by especie_id, lote_id, linha_original)) as h, count(*)::int as n from publico.avaliacao_nacional where especie_id <= $1",
  busca_existentes: "select md5(string_agg(especie_id || ':' || tipo || ':' || chave || ':' || posicao, '|' order by especie_id, tipo, chave, posicao)) as h, count(*)::int as n from protegido.indice_busca where especie_id <= $1",
};
export const TAMANHOS = `select c.relname as tabela, pg_total_relation_size(c.oid)::bigint as bytes from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'protegido' and c.relkind in ('r', 'm') order by 1`;

export async function retrato(db, consultas, p = []) {
  const r = {};
  for (const [k, sql] of Object.entries(consultas)) r[k] = (await db.query(sql, p)).rows[0];
  return r;
}
export const diferencas = (a, b) => Object.keys(a).filter((k) => a[k].h !== b[k].h || a[k].n !== b[k].n);

export async function executarEnsaio({ manter = false } = {}) {
  const pasta = await mkdtemp(join(tmpdir(), "bemtevi-ensaio-fauna-"));
  const resultado = { pasta_da_copia: manter ? pasta : "(apagada no fim)", etapas: {} };
  await cp(PASTA_BANCO_LOCAL, pasta, { recursive: true });
  const db = await PGlite.create({ dataDir: pasta, extensions: { postgis } });
  try {
    const consultar = async (sql, p = []) => (await db.query(sql, p)).rows;
    const migracoes = (await db.query("select count(*)::int as n from bemtevi_local.migracao")).rows[0].n;
    const ultimoId = (await db.query("select max(id)::bigint as m from protegido.especie")).rows[0].m;
    const antes = await retrato(db, RETRATO);
    const antesExistentes = await retrato(db, EXISTENTES, [ultimoId]);
    const tamanhoAntes = (await db.query("select pg_database_size(current_database())::bigint as b")).rows[0].b;
    const tabelasAntes = Object.fromEntries((await db.query(TAMANHOS)).rows.map((r) => [r.tabela, Number(r.bytes)]));
    resultado.etapas.inicio = { migracoes, especies: antes.especie.n, ultimo_id_existente: Number(ultimoId), banco_bytes: Number(tamanhoAntes) };

    // Migração (na cópia) + carga.
    await aplicarMigracoes(db);
    const manifesto = JSON.parse(await readFile(join(RAIZ, "dados", "referencias", "ctfb.json"), "utf8"));
    const zip = await readFile(join(RAIZ, manifesto.arquivos[0].caminho_local));
    const pacote = lerPacoteReferencia(new Uint8Array(zip));
    const fauna = await consultar("select e.id::int as id, e.nome, e.familia from protegido.especie e join protegido.lote l on l.id = e.lote_id where l.fonte_codigo = 'gbif-taxonomia'");
    const associacoes = new Map((await consultar("select taxon_id, especie_id::int as especie_id from protegido.associacao_por_nome_cientifico where criterio = 'binomio_identico_aceito_unico'")).map((r) => [r.taxon_id, r.especie_id]));
    const ponte = JSON.parse(await readFile(ARQUIVO_PONTE, "utf8"));
    const col = new Map(ponte.respostas.map((r) => [r.nome, r]));
    const plano = planejarReferencia(pacote, { fauna, associacoes }, col);
    const conta = (arr, k) => arr.reduce((m, x) => ((m[x[k]] = (m[x[k]] ?? 0) + 1), m), {});
    resultado.etapas.plano = {
      especies_mt_no_ctfb: plano.novas.length + plano.jaNaBase.length + plano.conflitos.length,
      novas: plano.novas.length, ja_na_base: plano.jaNaBase.length, conflitos: conta(plano.conflitos, "motivo"),
      candidatas: conta(plano.candidatas, "criterio"), provisorias_sem_correspondencia: plano.provisorias,
      taxons_do_lote: plano.taxonsDoLote.length, linhas_de_distribuicao: plano.distribuicao.length,
      exemplos_de_conflito: plano.conflitos.slice(0, 8),
    };
    const t0 = Date.now();
    const carga = await carregarReferencia(db, plano, manifesto);
    resultado.etapas.carga = { ...carga, segundos: Math.round((Date.now() - t0) / 1000) };

    // Volume medido.
    const tamanhoDepois = (await db.query("select pg_database_size(current_database())::bigint as b")).rows[0].b;
    const tabelasDepois = Object.fromEntries((await db.query(TAMANHOS)).rows.map((r) => [r.tabela, Number(r.bytes)]));
    const porTabela = Object.fromEntries(Object.keys(tabelasDepois).map((t) => [t, tabelasDepois[t] - (tabelasAntes[t] ?? 0)]).filter(([, d]) => d !== 0));
    resultado.etapas.volume = {
      banco_antes_bytes: Number(tamanhoAntes), banco_depois_bytes: Number(tamanhoDepois), acrescimo_banco_bytes: Number(tamanhoDepois - tamanhoAntes),
      acrescimo_por_tabela_bytes: porTabela, acrescimo_tabelas_bytes: Object.values(porTabela).reduce((s, d) => s + d, 0),
    };

    // Verificações.
    const v = {};
    const depoisExistentes = await retrato(db, EXISTENTES, [ultimoId]);
    v.existentes_inalterados = { mudaram: diferencas(antesExistentes, depoisExistentes) };
    const depois = await retrato(db, RETRATO);
    v.ocorrencias_e_mapa_inalterados = { mudaram: ["ocorrencia", "v_ocorrencia", "v_municipio", "v_celulas"].filter((k) => depois[k].h !== antes[k].h || depois[k].n !== antes[k].n) };
    v.novas_sem_ocorrencia = (await consultar("select count(*)::int as n from publico.ocorrencia o join protegido.especie e on e.id = o.especie_id where e.id > $1", [ultimoId]))[0].n;
    v.classificacao = (await consultar(
      `select referencia, provisoria, count(*)::int as n from publico.classificacao_vigente c join protegido.especie e on e.id = c.especie_id
       where publico.grupo_do_reino(e.reino) = 'fauna' group by 1, 2 order by 1, 2`));
    v.familia_mudou_para_ctfb = (await consultar("select count(*)::int as n from publico.classificacao_vigente where familia_na_referencia_anterior is not null"))[0].n;
    v.distribuicao = (await consultar(
      `select count(*)::int as linhas, count(distinct especie_id)::int as especies, count(*) filter (where uf = 'BR-MT')::int as mt,
              count(distinct especie_id) filter (where especie_id <= $1)::int as especies_existentes
       from publico.distribuicao_declarada`, [ultimoId]))[0];
    v.nomes_cientificos_novos = (await consultar(
      `select count(*)::int as total, count(*) filter (where n.autoria is distinct from r.autoria)::int as autoria_diferente_do_recebido,
              count(*) filter (where n.status = 'sinonimo' and n.especie_id is distinct from a.especie_id)::int as sinonimo_em_outra_especie
       from protegido.nome_cientifico n join protegido.nome_recebido r on r.id = n.recebido_id
       left join protegido.nome_cientifico a on a.id = n.nome_aceito_id where n.lote_id = $1`, [carga.lote]))[0];
    v.nomes_populares_novos = (await consultar(
      `select count(*)::int as nomes, count(distinct n.especie_id)::int as especies from publico.nome_popular n where n.especie_id > $1`, [ultimoId]))[0];
    v.lista_nacional_novas = (await consultar(
      `select categoria, count(distinct especie_id)::int as especies from publico.avaliacao_nacional where especie_id > $1 group by 1 order by 1`, [ultimoId]));
    // As 66 ameaçadas declaradas em MT e ausentes (lista da Etapa 2).
    const lista66 = (await readFile(join(RAIZ, "docs", "dados", "FAUNA_AMEACADA_DECLARADA_MT_AUSENTE.csv"), "utf8")).trim().split("\n").slice(1).map((l) => l.split(",")[0]);
    const situacao66 = await consultar(
      `select n.nome, e.id is not null as na_base, (e.id > $2) as nova,
              exists (select 1 from publico.avaliacao_nacional a where a.especie_id = e.id) as com_categoria_nacional,
              exists (select 1 from publico.distribuicao_declarada d where d.especie_id = e.id and d.uf = 'BR-MT') as declarada_mt,
              (select count(*) from publico.ocorrencia o where o.especie_id = e.id)::int as ocorrencias
       from unnest($1::text[]) as n(nome) left join protegido.especie e on e.nome = n.nome and e.reino = 'Animalia'`, [lista66, ultimoId]);
    v.ameacadas_66 = {
      total: lista66.length, na_base: situacao66.filter((x) => x.na_base).length, com_categoria_nacional: situacao66.filter((x) => x.com_categoria_nacional).length,
      declaradas_mt: situacao66.filter((x) => x.declarada_mt).length, com_ocorrencia: situacao66.filter((x) => x.ocorrencias > 0).length,
      fora: situacao66.filter((x) => !x.na_base).map((x) => x.nome),
    };
    // Panthera onca, pela API pública (as mesmas funções das rotas).
    const busca = await (await v1.rotaEspecies(new URLSearchParams({ q: "onça-pintada", limite: "5" }), consultar)).json();
    const onca = busca.dados?.especies?.find((e) => e.nome === "Panthera onca") ?? null;
    const perfil = onca ? await (await v1.rotaEspecie(String(onca.id), new URLSearchParams(), consultar)).json() : null;
    v.panthera_onca = onca && {
      id: onca.id, encontrada_por: `${onca.tipo_encontrado}: ${onca.nome_encontrado}`, ocorrencias_publicas: perfil.dados.especie.ocorrencias_publicas,
      referencia: perfil.dados.referencia.codigo, versao: perfil.dados.referencia.versao, familia: perfil.dados.especie.classificacao.familia,
      autoria: perfil.dados.especie.nomes_cientificos.find((n) => n.status === "aceito")?.autoria ?? null,
      sinonimos: perfil.dados.especie.nomes_cientificos.filter((n) => n.status === "sinonimo").length,
      nomes_populares: perfil.dados.especie.nomes_populares.map((n) => n.nome),
      nacional: perfil.dados.especie.conservacao?.nacional?.map((n) => `${n.categoria} (${n.ato_normativo})`) ?? [],
      ufs_declaradas: (await consultar("select string_agg(uf, ',' order by uf) as u from publico.distribuicao_declarada where especie_id = $1", [onca.id]))[0].u,
      celulas_no_mapa: (await consultar("select count(*)::int as n from publico.ocorrencia_celula where especie_id = $1", [onca.id]))[0].n,
    };
    const auditoria = await auditarBase(consultar);
    v.auditoria = { falhas: auditoria.falhas, totais: Object.fromEntries(auditoria.verificacoes.map((x) => [x.id, x.total])), amostras_de_falha: auditoria.verificacoes.filter((x) => x.situacao === "falha").map((x) => ({ id: x.id, amostra: x.amostra })) };
    resultado.etapas.verificacoes = v;

    // Reversão: dados do lote, depois a estrutura; o retrato tem de voltar ao inicial.
    const apagados = await reverterReferencia(db, carga.lote);
    await db.exec(await readFile(REVERSAO, "utf8"));
    await db.query("delete from bemtevi_local.migracao where nome = $1", [MIGRACAO]);
    const final = await retrato(db, RETRATO);
    const estrutura = (await db.query(`select count(*)::int as n from pg_class c join pg_namespace s on s.oid = c.relnamespace
                                         where s.nspname in ('protegido', 'publico') and c.relname in ('correspondencia_taxonomica', 'distribuicao_declarada', 'classificacao_vigente')`)).rows[0].n;
    const criterio = (await db.query("select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'associacao_por_nome_cientifico_criterio_check'")).rows[0].d;
    resultado.etapas.reversao = { apagados, objetos_novos_restantes: estrutura, restricao_criterio: criterio, diferencas_do_retrato_inicial: diferencas(antes, final) };
    resultado.aprovado =
      !v.existentes_inalterados.mudaram.length && !v.ocorrencias_e_mapa_inalterados.mudaram.length && v.novas_sem_ocorrencia === 0 &&
      v.auditoria.falhas === 0 && v.nomes_cientificos_novos.sinonimo_em_outra_especie === 0 && v.nomes_cientificos_novos.autoria_diferente_do_recebido === 0 &&
      !resultado.etapas.reversao.diferencas_do_retrato_inicial.length && estrutura === 0;
    return resultado;
  } finally {
    await db.close();
    if (!manter) await rm(pasta, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const r = await executarEnsaio({ manter: process.argv.includes("--manter") });
  const destino = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1] : null;
  if (destino) await writeFile(destino, `${JSON.stringify({ gerado_em: new Date().toISOString(), ...r }, null, 2)}\n`);
  console.log(JSON.stringify(r, null, 2));
  process.exitCode = r.aprovado ? 0 : 1;
}
