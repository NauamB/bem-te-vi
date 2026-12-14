// Etapa 2.2 (07/12/2026): verificações da consolidação local da base taxonômica. Só o banco LOCAL.
//
//   node scripts/banco/etapa22.mjs retrato <saida.json>             retrato (MD5 por tabela/view, espécies existentes,
//                                                                     proteção e tamanhos) do banco persistente, só leitura
//   node scripts/banco/etapa22.mjs verificar <antes.json> [saida]    confere o banco persistente depois da carga (só leitura)
//   node scripts/banco/etapa22.mjs testar-reversao <retrato.json>    numa CÓPIA do banco persistente: retira a regra de
//                                                                     divulgação, o recorte do CTFB e a migração 19, e
//                                                                     compara com o retrato de antes da etapa
//   node scripts/banco/etapa22.mjs ensaiar-flora <zip> <manifesto.json>   numa CÓPIA: aplica a atualização da Flora e
//                                                                     Funga, confere, reaplica (idempotência), reverte e
//                                                                     compara com o retrato da cópia antes de aplicar
// As cópias ficam numa pasta temporária, apagada no fim. O banco persistente só é aberto para leitura (retrato).
import { readFileSync } from "node:fs";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import { auditarBase } from "../auditoria/base-taxonomica.mjs";
import { DESCRICAO_LOTE, reverterReferencia } from "../ingestao/ctfb-referencia.mjs";
import { lerPacoteFloraFunga } from "../ingestao/flora-funga.mjs";
import { aplicarAtualizacao, lerVigente, planejarAtualizacao, reverterAtualizacao } from "../ingestao/flora-funga-atualizacao.mjs";
import * as v1 from "../../lib/api/v1.ts";
import { diferencas, EXISTENTES, RETRATO, retrato, TAMANHOS } from "./ensaio-referencia-fauna.mjs";
import { abrirBancoLocal, PASTA_BANCO_LOCAL, RAIZ } from "./local.mjs";
import { reverterRegra } from "./sensibilidade.mjs";

const MIGRACAO = "20261207120000_referencia_fauna_e_divulgacao.sql";

async function comCopia(fazer) {
  const pasta = await mkdtemp(join(tmpdir(), "bemtevi-etapa22-"));
  await cp(PASTA_BANCO_LOCAL, pasta, { recursive: true });
  const db = await PGlite.create({ dataDir: pasta, extensions: { postgis } });
  try {
    return await fazer(db);
  } finally {
    await db.close();
    await rm(pasta, { recursive: true, force: true });
  }
}

export async function testarReversao(retratoAntes) {
  return comCopia(async (db) => {
    const lote = (await db.query("select id from protegido.lote where fonte_codigo = 'ctfb' and descricao = $1", [DESCRICAO_LOTE])).rows[0]?.id;
    const passos = { regra: await reverterRegra(db), recorte: lote ? await reverterReferencia(db, lote) : null };
    await db.exec(await readFile(join(RAIZ, "supabase", "reversao", "20261207120000.reverter.sql"), "utf8"));
    await db.query("delete from bemtevi_local.migracao where nome = $1", [MIGRACAO]);
    const depois = await retrato(db, RETRATO);
    return { passos, diferencas: diferencas(retratoAntes, depois), igual: diferencas(retratoAntes, depois).length === 0 };
  });
}

export async function ensaiarFlora(zip, manifesto) {
  const novo = lerPacoteFloraFunga(new Uint8Array(zip));
  return comCopia(async (db) => {
    const antes = await retrato(db, RETRATO);
    const consultar = async (sql, p = []) => (await db.query(sql, p)).rows;
    const especiesAntes = (await db.query("select count(*)::int as n, max(id)::bigint as m from protegido.especie")).rows[0];
    const t0 = Date.now();
    const aplicada = await aplicarAtualizacao(db, novo, manifesto);
    const segundos = Math.round((Date.now() - t0) / 1000);
    const lote = aplicada.lote;
    // Idempotência: a mesma versão de novo não faz nada; e o estado vigente já não difere do arquivo novo.
    const segunda = await aplicarAtualizacao(db, novo, manifesto);
    const { vigente, populares } = await lerVigente(db);
    const residual = planejarAtualizacao(vigente, populares, novo);
    const verificacoes = {
      especies: { antes: especiesAntes.n, depois: (await db.query("select count(*)::int as n from protegido.especie")).rows[0].n },
      ids_existentes_preservados: (await db.query("select count(*)::int as n from protegido.especie where id <= $1", [especiesAntes.m])).rows[0].n === especiesAntes.n,
      substituidas: await consultar(
        `select e.nome as especie, s.especie_id, sub.nome as substituta, s.substituta_id,
                (select count(*)::int from protegido.nome_cientifico c where c.especie_id = s.especie_id) as nomes_restantes_na_antiga
         from protegido.especie_substituida s join protegido.especie e on e.id = s.especie_id left join protegido.especie sub on sub.id = s.substituta_id where s.lote_id = $1`, [lote]),
      nomes_populares_novos_publicos: (await db.query("select count(*)::int as n from publico.nome_popular where lote_id = $1", [lote])).rows[0].n,
      busca_nome_corrigido: await consultar("select texto from publico.busca where chave like 'pyracantha koidzumi%'"),
      ocorrencias_alteradas: null,
      auditoria: null,
      segunda_aplicacao: segunda.situacao,
      diferencas_residuais: { adicionados: residual.adicionados.length, alterados: residual.alterados.length, removidos: residual.removidos.length, populares: residual.popularesNovos.length },
    };
    const meio = await retrato(db, RETRATO);
    verificacoes.ocorrencias_alteradas = ["ocorrencia", "v_ocorrencia", "v_municipio", "v_celulas"].filter((k) => meio[k].h !== antes[k].h || meio[k].n !== antes[k].n);
    const aud = await auditarBase(consultar);
    verificacoes.auditoria = { falhas: aud.falhas, amostras: aud.verificacoes.filter((x) => x.situacao === "falha").map((x) => ({ id: x.id, amostra: x.amostra })) };
    const revertida = await reverterAtualizacao(db, lote);
    const final = await retrato(db, RETRATO);
    return { aplicada: { ...aplicada, segundos }, verificacoes, revertida, diferencas_apos_reverter: diferencas(antes, final) };
  });
}

// Retrato completo: tabelas e views, espécies existentes (até o maior id) e tamanhos.
export async function retratoCompleto(db, ultimoId) {
  const ultimo = ultimoId ?? (await db.query("select max(id)::bigint as m from protegido.especie")).rows[0].m;
  return {
    ultimo_id: Number(ultimo),
    banco_bytes: Number((await db.query("select pg_database_size(current_database())::bigint as b")).rows[0].b),
    tabelas_bytes: Object.fromEntries((await db.query(TAMANHOS)).rows.map((r) => [r.tabela, Number(r.bytes)])),
    geral: await retrato(db, RETRATO),
    existentes: await retrato(db, EXISTENTES, [ultimo]),
    protecao: (await db.query("select protecao, count(*)::int as n from publico.ocorrencia group by 1 order by 1")).rows,
  };
}

// Verificação do banco persistente depois da carga da Etapa 2.2, contra o retrato de antes.
export async function verificar(db, antes) {
  const consultar = async (sql, p = []) => (await db.query(sql, p)).rows;
  const um = async (sql, p = []) => (await db.query(sql, p)).rows[0];
  const agora = await retratoCompleto(db, antes.ultimo_id);
  const v = {};
  v.existentes_que_mudaram = diferencas(antes.existentes, agora.existentes);
  v.registros_de_ocorrencia_mudaram = agora.geral.ocorrencia.h !== antes.geral.ocorrencia.h;
  v.especies = await consultar(
    `select case e.reino when 'Plantae' then 'flora' when 'Fungi' then 'fungos' when 'Animalia' then 'fauna' else 'outro' end as grupo,
            l.fonte_codigo as referencia, count(*)::int as n from protegido.especie e join protegido.lote l on l.id = e.lote_id group by 1, 2 order by 1, 2`);
  v.classificacao_fauna = await consultar(
    `select referencia, provisoria, count(*)::int as n from publico.classificacao_vigente c join protegido.especie e on e.id = c.especie_id
     where e.reino = 'Animalia' group by 1, 2 order by 1, 2`);
  v.correspondencias = await consultar("select situacao, criterio, count(*)::int as n from protegido.correspondencia_taxonomica group by 1, 2 order by 1, 2");
  v.candidatas_com_efeito = (await um(
    `select count(*)::int as n from protegido.correspondencia_taxonomica c join publico.classificacao_vigente v on v.especie_id = c.especie_id
     where c.situacao = 'candidata' and v.referencia = 'ctfb'`)).n;
  v.distribuicao = await um("select count(*)::int as linhas, count(distinct especie_id)::int as especies, count(*) filter (where uf <> 'BR-MT')::int as fora_de_mt from publico.distribuicao_declarada");
  v.novas_com_ocorrencia = (await um("select count(*)::int as n from publico.ocorrencia where especie_id > $1", [antes.ultimo_id])).n;
  v.protecao = {
    especies_sensiveis: (await um("select count(*)::int as n from protegido.especie e where exists (select 1 from protegido.taxon_sensivel t where t.especie_id = e.id)")).n,
    por_escopo: await consultar("select escopo, categoria_nacional, count(distinct especie_id)::int as n from publico.protecao_especie group by 1, 2 order by 1, 2"),
    ocorrencias_por_protecao_antes_e_depois: { antes: antes.protecao ?? null, depois: await consultar("select protecao, count(*)::int as n from publico.ocorrencia group by 1 order by 1") },
    ameacadas_nacionais_com_celula: (await um(
      `select count(*)::int as n from publico.ocorrencia o where o.protecao <> 'municipio'
       and exists (select 1 from publico.avaliacao_nacional a where a.especie_id = o.especie_id and a.ameacada)`)).n,
  };
  const busca = async (q) => (await (await v1.rotaEspecies(new URLSearchParams({ q, limite: "5" }), consultar)).json()).dados.especies.map((e) => `${e.nome} (${e.tipo_encontrado})`);
  v.buscas = {};
  for (const q of ["onça-pintada", "Panthera onca", "lobo-guará", "pequi", "traíra", "Hoplias malabaricus"]) v.buscas[q] = await busca(q);
  const onca = (await um("select id from protegido.especie where nome = 'Panthera onca'"))?.id;
  if (onca) {
    const perfil = (await (await v1.rotaEspecie(String(onca), new URLSearchParams(), consultar)).json()).dados;
    v.panthera_onca = {
      id: Number(onca), referencia: perfil.referencia.codigo, familia: perfil.especie.classificacao.familia,
      autoria: perfil.especie.nomes_cientificos.find((n) => n.status === "aceito")?.autoria, nomes_populares: perfil.especie.nomes_populares.map((n) => n.nome),
      nacional: perfil.especie.conservacao.nacional.map((n) => n.categoria), sensivel: perfil.especie.sensivel,
      distribuicao: await consultar("select uf, natureza from publico.distribuicao_declarada where especie_id = $1", [onca]),
      ocorrencias: perfil.especie.ocorrencias_publicas, celulas: (await um("select count(*)::int as n from publico.ocorrencia_celula where especie_id = $1", [onca])).n,
      protecao: await consultar("select escopo, categoria_nacional, nivel_divulgacao from publico.protecao_especie where especie_id = $1", [onca]),
    };
  }
  const lista66 = readFileSync(join(RAIZ, "docs", "dados", "FAUNA_AMEACADA_DECLARADA_MT_AUSENTE.csv"), "utf8").trim().split("\n").slice(1).map((l) => l.split(",")[0]);
  v.ameacadas_66 = await um(
    `select count(e.id)::int as na_base,
       count(e.id) filter (where exists (select 1 from publico.avaliacao_nacional a where a.especie_id = e.id))::int as com_categoria,
       count(e.id) filter (where exists (select 1 from publico.distribuicao_declarada d where d.especie_id = e.id))::int as declaradas_mt,
       count(e.id) filter (where exists (select 1 from protegido.taxon_sensivel t where t.especie_id = e.id))::int as sensiveis,
       count(e.id) filter (where exists (select 1 from publico.ocorrencia o where o.especie_id = e.id))::int as com_ocorrencia
     from unnest($1::text[]) n(nome) left join protegido.especie e on e.nome = n.nome and e.reino = 'Animalia'`, [lista66]);
  const aud = await auditarBase(consultar);
  v.auditoria = { falhas: aud.falhas, totais: Object.fromEntries(aud.verificacoes.map((x) => [x.id, x.total])) };
  const porTabela = Object.fromEntries(Object.keys(agora.tabelas_bytes).map((t) => [t, agora.tabelas_bytes[t] - (antes.tabelas_bytes[t] ?? 0)]).filter(([, d]) => d !== 0));
  v.volume = { banco_antes: antes.banco_bytes, banco_depois: agora.banco_bytes, acrescimo: agora.banco_bytes - antes.banco_bytes, por_tabela: porTabela };
  return v;
}

if (import.meta.main) {
  const [comando, a, b] = process.argv.slice(2);
  if (comando === "retrato") {
    const db = await abrirBancoLocal();
    try {
      await db.exec("begin read only");
      const r = await retratoCompleto(db);
      await db.exec("rollback");
      await writeFile(a, `${JSON.stringify(r, null, 2)}\n`);
      console.log({ ultimo_id: r.ultimo_id, banco_bytes: r.banco_bytes });
    } finally {
      await db.close();
    }
  } else if (comando === "verificar") {
    const db = await abrirBancoLocal();
    try {
      await db.exec("begin read only");
      const r = await verificar(db, JSON.parse(await readFile(a, "utf8")));
      await db.exec("rollback");
      if (b) await writeFile(b, `${JSON.stringify(r, null, 2)}\n`);
      console.log(JSON.stringify(r, null, 2));
    } finally {
      await db.close();
    }
  } else if (comando === "testar-reversao-flora") {
    // Numa cópia: reverte a atualização da Flora e Funga da versão do manifesto e compara com o retrato de antes dela.
    const antes = JSON.parse(await readFile(a, "utf8"));
    const versao = JSON.parse(await readFile(b, "utf8")).versao;
    const r = await comCopia(async (db) => {
      const lote = (await db.query("select id from protegido.lote where fonte_codigo = 'flora-funga-brasil' and versao_fonte = $1", [versao])).rows[0]?.id;
      const revertida = await reverterAtualizacao(db, lote);
      const depois = await retratoCompleto(db, antes.ultimo_id);
      return { lote, revertida, diferencas_geral: diferencas(antes.geral, depois.geral), diferencas_existentes: diferencas(antes.existentes, depois.existentes), protecao_igual: JSON.stringify(antes.protecao) === JSON.stringify(depois.protecao) };
    });
    console.log(JSON.stringify(r, null, 2));
  } else if (comando === "testar-reversao") {
    console.log(JSON.stringify(await testarReversao(JSON.parse(await readFile(a, "utf8")).geral), null, 2));
  } else if (comando === "ensaiar-flora") {
    console.log(JSON.stringify(await ensaiarFlora(await readFile(a), JSON.parse(await readFile(b, "utf8"))), null, 2));
  } else {
    console.error("uso: node scripts/banco/etapa22.mjs retrato <saida> | testar-reversao <retrato> | ensaiar-flora <zip> <manifesto>");
    process.exitCode = 2;
  }
}
