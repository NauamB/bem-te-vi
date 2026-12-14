// Atualização INCREMENTAL da Flora e Funga do Brasil para uma versão nova (Etapa 2.2, 07/12/2026). Exige a migração
// 20261207120000. Não duplica espécies: cada taxonID continua ligado ao mesmo id interno.
//
// planejarAtualizacao(vigente, novo) compara a versão nova com o estado VIGENTE de cada taxonID (o original mais recente
// da fonte no banco) e separa adicionados, removidos e alterados. aplicarAtualizacao grava, numa transação, um lote
// sucessor com:
//   - os originais NOVOS e ALTERADOS, como recebidos (nome_recebido do lote novo; o original anterior fica intacto);
//   - os nomes populares novos (pares taxonID + nome ainda não recebidos), com a procedência do lote novo;
//   - espécies novas só para aceitos novos; nomes científicos dos táxons novos (sinônimos ligados ao aceito em
//     qualquer lote da fonte);
//   - para cada táxon alterado, o nome científico EXISTENTE atualizado no lugar (mesmo id: ocorrências e nomes
//     populares continuam ligados), com o estado antes e depois em protegido.atualizacao_referencia;
//   - aceito que passou a sinônimo: a espécie (id preservado) vai para protegido.especie_substituida, apontando para a
//     espécie do novo aceito, e os nomes ligados a ela seguem para a substituta;
//   - táxon removido na fonte: só registrado (nunca apagado).
// reverterAtualizacao desfaz tudo pelo registro. Aplicar a mesma versão duas vezes não faz nada (idempotente).
// Distribuição e perfil NÃO são atualizados por este mecanismo (ficam os da carga original).
import { copiar } from "../banco/copiar.mjs";
import { CODIGO_FONTE, NOME_CANONICO } from "./flora-funga.mjs";
import { normalizarBusca } from "./texto.mjs";

const VERSAO_CONECTOR = "flora-funga-atualizacao@1";
const CAMPOS = [
  ["scientificName", "nome"], ["scientificNameAuthorship", "autoria"], ["taxonRank", "rank"], ["taxonomicStatus", "status"],
  ["acceptedNameUsageID", "accepted_name_usage_id"], ["parentNameUsageID", "parent_name_usage_id"], ["family", "familia"],
  ["genus", "genero"], ["specificEpithet", "especifico"], ["infraspecificEpithet", "infraespecifico"],
];
const v = (x) => (x === undefined || x === null || x === "" ? null : String(x));

// vigente: Map(taxonID → linha de nome_recebido mais recente da fonte); novo: { nomes, populares } (lerPacoteFloraFunga).
export function planejarAtualizacao(vigente, recebidosPopulares, novo) {
  const ids = new Set(novo.nomes.map((t) => t.taxonID));
  const adicionados = [], alterados = [];
  for (const t of novo.nomes) {
    const a = vigente.get(t.taxonID);
    if (!a) {
      adicionados.push(t);
      continue;
    }
    const campos = CAMPOS.filter(([dwc, col]) => v(t[dwc]) !== v(a[col])).map(([, col]) => col);
    if (campos.length) alterados.push({ taxon: t, campos, antes: a });
  }
  const removidos = [...vigente.keys()].filter((k) => !ids.has(k));
  const popularesNovos = [...new Map(novo.populares.filter((p) => !recebidosPopulares.has(`${p.taxonID}|${p.nome}`)).map((p) => [`${p.taxonID}|${p.nome}`, p])).values()];
  return { adicionados, alterados, removidos, popularesNovos, vazio: !adicionados.length && !alterados.length && !removidos.length && !popularesNovos.length };
}

// Estado vigente lido do banco: o original mais recente de cada taxonID da fonte.
export async function lerVigente(db) {
  const linhas = (await db.query(
    `select distinct on (r.taxon_id) r.taxon_id, r.nome, r.autoria, r.rank, r.status, r.accepted_name_usage_id, r.parent_name_usage_id, r.familia, r.genero, r.especifico, r.infraespecifico
     from protegido.nome_recebido r join protegido.lote l on l.id = r.lote_id and l.fonte_codigo = $1
     order by r.taxon_id, r.lote_id desc`, [CODIGO_FONTE])).rows;
  const populares = new Set((await db.query(
    "select p.taxon_id || '|' || p.nome as k from protegido.nome_popular_recebido p join protegido.lote l on l.id = p.lote_id and l.fonte_codigo = $1", [CODIGO_FONTE])).rows.map((r) => r.k));
  return { vigente: new Map(linhas.map((r) => [r.taxon_id, r])), populares };
}

const LOTES_DA_FONTE = `(select id from protegido.lote where fonte_codigo = '${CODIGO_FONTE}')`;

export async function aplicarAtualizacao(db, novo, manifesto) {
  const ja = (await db.query("select id from protegido.lote where fonte_codigo = $1 and versao_fonte = $2", [CODIGO_FONTE, manifesto.versao])).rows[0];
  if (ja) return { situacao: "ja_aplicada", lote: ja.id };
  const { vigente, populares } = await lerVigente(db);
  const plano = planejarAtualizacao(vigente, populares, novo);
  if (plano.vazio) return { situacao: "nada_a_atualizar" };
  return db.transaction(async (tx) => {
    await tx.exec("set local search_path = protegido, extensions, public");
    const lote = (await tx.query(
      `insert into protegido.lote (fonte_codigo, descricao, filtros, doi, citacao, versao_fonte, versao_conector, obtido_em)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [CODIGO_FONTE, `Flora e Funga do Brasil — atualização incremental para ${manifesto.versao} (só táxons novos e alterados e nomes populares novos)`,
        JSON.stringify({ base: "estado vigente da fonte no banco" }), manifesto.doi, manifesto.citacao, manifesto.versao, VERSAO_CONECTOR, manifesto.obtido_em])).rows[0].id;
    await tx.query("insert into protegido.licenca_do_lote (lote_id, licenca, evidencia) values ($1, $2, $3)", [lote, manifesto.licenca, manifesto.licenca_evidencia]);
    for (const a of manifesto.arquivos) {
      await tx.query("insert into protegido.arquivo_original (lote_id, caminho, tipo, tamanho_bytes, sha256) values ($1, $2, 'application/zip', $3, $4)", [lote, a.url, a.tamanho_bytes, a.sha256]);
    }
    // 1. Originais (novos e alterados) e nomes populares novos, como recebidos.
    const originais = [...plano.adicionados, ...plano.alterados.map((x) => x.taxon)];
    await copiar(tx, "protegido.nome_recebido",
      ["lote_id", "taxon_id", "nome", "autoria", "rank", "status", "accepted_name_usage_id", "parent_name_usage_id", "reino", "filo", "classe", "ordem", "familia", "genero", "especifico", "infraespecifico", "status_nomenclatural"],
      originais.map((t) => [lote, t.taxonID, t.scientificName, v(t.scientificNameAuthorship), v(t.taxonRank), v(t.taxonomicStatus), v(t.acceptedNameUsageID), v(t.parentNameUsageID), v(t.kingdom), v(t.phylum), v(t.class), v(t.order), v(t.family), v(t.genus), v(t.specificEpithet), v(t.infraspecificEpithet), v(t.nomenclaturalStatus)]));
    await copiar(tx, "protegido.nome_popular_recebido", ["lote_id", "taxon_id", "nome", "idioma", "localidade", "nome_busca"],
      plano.popularesNovos.map((p) => [lote, p.taxonID, p.nome, p.idioma, p.localidade, normalizarBusca(p.nome)]));

    // 2. Táxons NOVOS: espécies (aceitos de rank espécie) e nomes científicos, como na carga original.
    const novos = plano.adicionados.map((t) => t.taxonID);
    await tx.query(
      `insert into protegido.especie (nome, familia, genero, lote_id, taxon_id, reino, filo, classe, ordem)
       select n.genero || ' ' || n.especifico, n.familia, n.genero, n.lote_id, n.taxon_id, n.reino, n.filo, n.classe, n.ordem
       from protegido.nome_recebido n
       where n.lote_id = $1 and n.taxon_id = any($2::text[]) and n.rank = 'ESPECIE' and n.status = 'NOME_ACEITO' and n.genero is not null and n.especifico is not null`,
      [lote, novos]);
    const especieDoAceito = `case when n.status <> 'NOME_ACEITO' then null
           when n.rank = 'ESPECIE' then (select e.id from protegido.especie e where e.lote_id in ${LOTES_DA_FONTE} and e.taxon_id = n.taxon_id order by e.lote_id desc limit 1)
           when n.rank in ('VARIEDADE', 'SUB_ESPECIE', 'FORMA') then
             (select min(e.id) from protegido.especie e left join protegido.especie_substituida s on s.especie_id = e.id
              where e.lote_id in ${LOTES_DA_FONTE} and s.especie_id is null and e.nome = n.genero || ' ' || n.especifico having count(*) = 1)
      end`;
    await tx.query(
      `insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, autoria, rank, status, nome_canonico, nome_busca, especie_id)
       select n.lote_id, n.id, n.taxon_id, n.nome, n.autoria, coalesce(lower(n.rank), 'desconhecido'),
              case when n.status = 'NOME_ACEITO' then 'aceito' else 'outro' end, ${NOME_CANONICO}, lower(${NOME_CANONICO}), ${especieDoAceito}
       from protegido.nome_recebido n
       where n.lote_id = $1 and n.taxon_id = any($2::text[]) and (n.status is distinct from 'SINONIMO' or n.accepted_name_usage_id is null
         or not exists (select 1 from protegido.nome_recebido a join protegido.lote la on la.id = a.lote_id and la.fonte_codigo = '${CODIGO_FONTE}' where a.taxon_id = n.accepted_name_usage_id))`,
      [lote, novos]);
    for (let passada = 0; ; passada++) {
      const { affectedRows } = await tx.query(
        `insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, autoria, rank, status, nome_aceito_id, nome_canonico, nome_busca, especie_id)
         select n.lote_id, n.id, n.taxon_id, n.nome, n.autoria, coalesce(lower(n.rank), 'desconhecido'), 'sinonimo', a.id, ${NOME_CANONICO}, lower(${NOME_CANONICO}), a.especie_id
         from protegido.nome_recebido n
         join lateral (select x.id, x.especie_id from protegido.nome_cientifico x where x.lote_id in ${LOTES_DA_FONTE} and x.taxon_id = n.accepted_name_usage_id order by x.lote_id desc limit 1) a on true
         where n.lote_id = $1 and n.taxon_id = any($2::text[]) and n.status = 'SINONIMO'
           and not exists (select 1 from protegido.nome_cientifico y where y.recebido_id = n.id)`,
        [lote, novos]);
      if (!affectedRows) break;
      if (passada > 20) throw new Error("cadeia de sinônimos não converge");
    }
    await tx.query(
      `insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, autoria, rank, status, nome_canonico, nome_busca)
       select n.lote_id, n.id, n.taxon_id, n.nome, n.autoria, coalesce(lower(n.rank), 'desconhecido'), 'outro', ${NOME_CANONICO}, lower(${NOME_CANONICO})
       from protegido.nome_recebido n where n.lote_id = $1 and n.taxon_id = any($2::text[])
         and not exists (select 1 from protegido.nome_cientifico y where y.recebido_id = n.id)`,
      [lote, novos]);

    // 3. Táxons ALTERADOS: o nome científico existente (mesmo id) passa a refletir o original novo; antes e depois
    //    registrados. Processados depois dos novos, porque o novo aceito pode ser um táxon novo.
    const registrar = (tipo, taxon, id, antes, depois) =>
      tx.query("insert into protegido.atualizacao_referencia (lote_id, tipo, taxon_id, nome_cientifico_id, antes, depois) values ($1, $2, $3, $4, $5, $6)", [lote, tipo, taxon, id, JSON.stringify(antes), JSON.stringify(depois)]);
    const resumo = { aceitos_que_viraram_sinonimo: [], nomes_alterados: 0, nomes_que_seguiram_a_especie: 0 };
    for (const { taxon } of plano.alterados) {
      const atual = (await tx.query(
        `select to_jsonb(c) as nc, c.id, c.especie_id, c.status, c.rank, (select to_jsonb(e) from protegido.especie e where e.id = c.especie_id and e.taxon_id = c.taxon_id) as especie
         from protegido.nome_cientifico c where c.lote_id in ${LOTES_DA_FONTE} and c.taxon_id = $1 order by c.lote_id limit 1`, [taxon.taxonID])).rows[0];
      if (!atual) continue;
      const novoEstado = (await tx.query(
        `select n.nome, n.autoria, coalesce(lower(n.rank), 'desconhecido') as rank,
                case when n.status = 'NOME_ACEITO' then 'aceito' when n.status = 'SINONIMO' and a.id is not null then 'sinonimo' else 'outro' end as status,
                case when n.status = 'SINONIMO' then a.id end as nome_aceito_id,
                case when n.status = 'SINONIMO' then a.especie_id when n.status = 'NOME_ACEITO' and n.rank = 'ESPECIE' then $3::bigint else ${especieDoAceito} end as especie_id,
                ${NOME_CANONICO} as nome_canonico, lower(${NOME_CANONICO}) as nome_busca, n.genero || ' ' || n.especifico as binomio
         from protegido.nome_recebido n
         left join lateral (select x.id, x.especie_id from protegido.nome_cientifico x where x.lote_id in ${LOTES_DA_FONTE} and x.taxon_id = n.accepted_name_usage_id and x.id <> $4 order by x.lote_id desc limit 1) a on true
         where n.lote_id = $1 and n.taxon_id = $2`, [lote, taxon.taxonID, atual.especie?.id ?? null, atual.id])).rows[0];
      const eraAceitoDaEspecie = Boolean(atual.especie) && atual.status === "aceito";
      const deixouDeSerAceito = eraAceitoDaEspecie && novoEstado.status !== "aceito";
      await tx.query(
        `update protegido.nome_cientifico set nome = $2, autoria = $3, rank = $4, status = $5, nome_aceito_id = $6, especie_id = $7, nome_canonico = $8, nome_busca = $9 where id = $1`,
        [atual.id, novoEstado.nome, novoEstado.autoria, novoEstado.rank, novoEstado.status, novoEstado.nome_aceito_id, novoEstado.especie_id, novoEstado.nome_canonico, novoEstado.nome_busca]);
      let especieDepois = null;
      if (eraAceitoDaEspecie && !deixouDeSerAceito && atual.especie.nome !== novoEstado.binomio) {
        await tx.query("update protegido.especie set nome = $2 where id = $1", [atual.especie.id, novoEstado.binomio]);
        especieDepois = { ...atual.especie, nome: novoEstado.binomio };
      }
      const depois = (await tx.query("select to_jsonb(c) as nc from protegido.nome_cientifico c where id = $1", [atual.id])).rows[0].nc;
      await registrar(deixouDeSerAceito ? "aceito_passou_a_sinonimo" : "nome_alterado", taxon.taxonID, atual.id, { nc: atual.nc, especie: especieDepois ? atual.especie : null }, { nc: depois, especie: especieDepois });
      if (deixouDeSerAceito) {
        await tx.query("insert into protegido.especie_substituida (especie_id, substituta_id, lote_id, motivo) values ($1, $2, $3, 'aceito_passou_a_sinonimo')", [atual.especie.id, novoEstado.especie_id, lote]);
        resumo.aceitos_que_viraram_sinonimo.push({ nome: atual.nc.nome, especie_id: atual.especie.id, substituta_id: novoEstado.especie_id });
        // Os outros nomes da espécie substituída seguem para a espécie do novo aceito (mesmos ids).
        for (const s of (await tx.query("select to_jsonb(c) as nc, c.id, c.taxon_id from protegido.nome_cientifico c where c.especie_id = $1 and c.id <> $2", [atual.especie.id, atual.id])).rows) {
          await tx.query("update protegido.nome_cientifico set especie_id = $2 where id = $1", [s.id, novoEstado.especie_id]);
          await registrar("nome_alterado", s.taxon_id, s.id, { nc: s.nc, especie: null }, { nc: { ...s.nc, especie_id: novoEstado.especie_id }, especie: null });
          resumo.nomes_que_seguiram_a_especie++;
        }
      } else resumo.nomes_alterados++;
    }
    for (const t of plano.removidos) await registrar("removido_na_fonte", t, null, vigente.get(t), {});

    await tx.query("select protegido.reconstruir_indice_busca()");
    const c = (await tx.query(
      `select (select count(*)::int from protegido.nome_recebido where lote_id = $1) as originais,
              (select count(*)::int from protegido.especie where lote_id = $1) as especies_novas,
              (select count(*)::int from protegido.nome_cientifico where lote_id = $1) as nomes_cientificos_novos,
              (select count(*)::int from protegido.nome_popular_recebido where lote_id = $1) as nomes_populares_novos,
              (select count(*)::int from protegido.atualizacao_referencia where lote_id = $1) as registros_de_mudanca,
              (select count(*)::int from protegido.especie_substituida where lote_id = $1) as especies_substituidas`, [lote])).rows[0];
    if (c.nomes_cientificos_novos !== plano.adicionados.length) throw new Error(`nomes científicos novos ${c.nomes_cientificos_novos} ≠ táxons novos ${plano.adicionados.length}`);
    const relatorio = { ...c, adicionados: plano.adicionados.length, alterados: plano.alterados.length, removidos: plano.removidos.length, ...resumo };
    await tx.query("update protegido.lote set situacao = 'ok', concluido_em = now(), recebidos = $2, aceitos = $3, rejeitados = 0, relatorio = $4 where id = $1",
      [lote, c.originais, c.especies_novas, JSON.stringify({ validacao: relatorio })]);
    return { situacao: "aplicada", lote, ...relatorio };
  });
}

// Desfaz uma atualização pelo registro: restaura os nomes (e espécies) alterados, depois retira o lote sucessor.
export async function reverterAtualizacao(db, lote) {
  return db.transaction(async (tx) => {
    const l = (await tx.query("select fonte_codigo, versao_conector from protegido.lote where id = $1", [lote])).rows[0];
    if (!l || l.fonte_codigo !== CODIGO_FONTE || l.versao_conector !== VERSAO_CONECTOR) throw new Error(`lote ${lote} não é uma atualização da Flora e Funga`);
    const posterior = (await tx.query("select count(*)::int as n from protegido.lote where fonte_codigo = $1 and id > $2", [CODIGO_FONTE, lote])).rows[0].n;
    if (posterior) throw new Error("há atualização posterior: reverta primeiro a mais recente");
    const usado = (await tx.query("select count(*)::int as n from protegido.ocorrencia o join protegido.nome_cientifico n on n.id = o.nome_cientifico_id where n.lote_id = $1", [lote])).rows[0].n;
    if (usado) throw new Error(`reversão recusada: ${usado} ocorrências usam nomes do lote ${lote}`);
    const registros = (await tx.query("select id, nome_cientifico_id, antes from protegido.atualizacao_referencia where lote_id = $1 and nome_cientifico_id is not null order by id desc", [lote])).rows;
    for (const r of registros) {
      await tx.query(
        `update protegido.nome_cientifico c set (nome, autoria, rank, status, nome_aceito_id, especie_id, nome_canonico, nome_busca) =
           (select x.nome, x.autoria, x.rank, x.status, x.nome_aceito_id, x.especie_id, x.nome_canonico, x.nome_busca from jsonb_populate_record(null::protegido.nome_cientifico, $2) x)
         where c.id = $1`, [r.nome_cientifico_id, JSON.stringify(r.antes.nc)]);
      if (r.antes.especie) await tx.query("update protegido.especie set nome = $2 where id = $1", [r.antes.especie.id, r.antes.especie.nome]);
    }
    const apagados = {};
    const apagar = async (nome, sql) => (apagados[nome] = (await tx.query(sql, [lote])).affectedRows ?? 0);
    const insercao = ["nome_recebido", "nome_popular_recebido", "arquivo_original", "licenca_do_lote"];
    for (const t of insercao) await tx.exec(`alter table protegido.${t} disable trigger somente_insercao`);
    await apagar("especies_substituidas", "delete from protegido.especie_substituida where lote_id = $1");
    await apagar("registros", "delete from protegido.atualizacao_referencia where lote_id = $1");
    await apagar("nomes_cientificos", "delete from protegido.nome_cientifico where lote_id = $1");
    await apagar("especies", "delete from protegido.especie where lote_id = $1");
    await apagar("nomes_populares", "delete from protegido.nome_popular_recebido where lote_id = $1");
    await apagar("nomes_recebidos", "delete from protegido.nome_recebido where lote_id = $1");
    await apagar("arquivos", "delete from protegido.arquivo_original where lote_id = $1");
    await apagar("licencas", "delete from protegido.licenca_do_lote where lote_id = $1");
    await apagar("lote", "delete from protegido.lote where id = $1");
    for (const t of insercao) await tx.exec(`alter table protegido.${t} enable trigger somente_insercao`);
    await tx.query("select protegido.reconstruir_indice_busca()");
    return { restaurados: registros.length, ...apagados };
  });
}

// Uso: node scripts/ingestao/flora-funga-atualizacao.mjs aplicar <manifesto.json>   (banco local; confere o SHA-256)
//      node scripts/ingestao/flora-funga-atualizacao.mjs reverter <manifesto.json>  (retira o lote dessa versão)
if (import.meta.main) {
  const [comando, caminho] = process.argv.slice(2);
  if (!["aplicar", "reverter"].includes(comando) || !caminho) {
    console.error("uso: node scripts/ingestao/flora-funga-atualizacao.mjs aplicar|reverter <manifesto.json>");
    process.exit(2);
  }
  const { lerArquivo, lerManifesto, sha256 } = await import("./manifesto.mjs");
  const { lerPacoteFloraFunga } = await import("./flora-funga.mjs");
  const { abrirBancoLocal } = await import("../banco/local.mjs");
  const manifesto = await lerManifesto(caminho);
  const db = await abrirBancoLocal();
  try {
    if (comando === "aplicar") {
      const zip = await lerArquivo(manifesto.arquivos[0]);
      if (sha256(zip) !== manifesto.arquivos[0].sha256) throw new Error(`SHA-256 do arquivo difere do manifesto: ${sha256(zip)}`);
      const novo = lerPacoteFloraFunga(zip);
      console.log(JSON.stringify(await aplicarAtualizacao(db, novo, manifesto), null, 2));
    } else {
      const lote = (await db.query("select id from protegido.lote where fonte_codigo = $1 and versao_fonte = $2", [CODIGO_FONTE, manifesto.versao])).rows[0]?.id;
      console.log(lote ? JSON.stringify(await reverterAtualizacao(db, lote), null, 2) : `versão ${manifesto.versao} não aplicada; nada a fazer.`);
    }
  } finally {
    await db.close();
  }
}
