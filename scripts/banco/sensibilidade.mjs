// Regra de divulgação geográfica (Etapa 2.2, 07/12/2026). Exige a migração 20261207120000.
//
//   node scripts/banco/sensibilidade.mjs aplicar    registra a regra v1 e sincroniza as espécies sensíveis pela lista nacional
//   node scripts/banco/sensibilidade.mjs reverter   retira a marca nacional e a regra (volta ao estado anterior)
//
// Quatro coisas separadas: a CATEGORIA (dado da fonte, em publico.avaliacao_nacional / IUCN nos registros), a FONTE e
// a VERSÃO (lote), a DATA (do ato normativo; a data da avaliação em si não vem nas fontes) e a REGRA de divulgação
// (protegido.regra_divulgacao, decisão humana). A marca de espécie sensível (protegido.taxon_sensivel) é derivada:
// categoria da regra no escopo da regra → divulgação só por município (as views públicas já aplicam isso).
// A categoria global da IUCN continua sem redistribuição: a regra só a usa para PROTEGER, como antes.

export const REGRA_V1 = {
  versao: 1,
  categorias: ["CR", "CR (PE)", "EN", "VU"],
  nivel: "municipio",
  justificativa:
    "Regra conservadora inicial (Etapa 2.2, 07/12/2026): espécie com categoria de ameaça (CR, CR (PE), EN ou VU) na avaliação global (IUCN, informada pelo GBIF nos registros) ou na lista nacional oficial (MMA, 2026) tem a divulgação geográfica limitada ao município, sem célula, sem data exata e sem link do registro. Não há lista estadual oficial de Mato Grosso.",
  decidido_por: "Responsável pelo projeto Bem-te-vi",
};
const NOME_LISTA = "Lista Nacional Oficial de Espécies Ameaçadas (MMA, 2026) — CR, CR (PE), EN, VU";
const GRAVIDADE = "array_position(array['CR (PE)', 'CR', 'EN', 'VU'], categoria)";

export async function aplicarRegra(db, { decididoEm = new Date().toISOString() } = {}) {
  return db.transaction(async (tx) => {
    for (const escopo of ["global", "nacional"]) {
      await tx.query(
        `insert into protegido.regra_divulgacao (versao, escopo, categorias, nivel, justificativa, decidido_por, decidido_em)
         values ($1, $2, $3, $4, $5, $6, $7) on conflict (versao, escopo) do nothing`,
        [REGRA_V1.versao, escopo, REGRA_V1.categorias, REGRA_V1.nivel, REGRA_V1.justificativa, REGRA_V1.decidido_por, decididoEm],
      );
    }
    // Uma lista de referência por lote da lista nacional (portaria), e as espécies ameaçadas associadas a ela.
    const lotes = (await tx.query(
      `select l.id, min(r.ato_normativo) as ato, min(r.ato_publicado_em) as publicada
       from protegido.lote l join protegido.fonte f on f.codigo = l.fonte_codigo and f.papel = 'conservacao'
       join protegido.avaliacao_nacional_recebida r on r.lote_id = l.id group by l.id order by l.id`)).rows;
    const resultado = { listas: 0, inseridas: 0, retiradas: 0 };
    for (const l of lotes) {
      let lista = (await tx.query("select id from protegido.lista_referencia where lote_id = $1 and nome = $2", [l.id, NOME_LISTA])).rows[0]?.id;
      if (!lista) {
        lista = (await tx.query("insert into protegido.lista_referencia (lote_id, nome, ato_normativo, publicada_em) values ($1, $2, $3, $4) returning id", [l.id, NOME_LISTA, l.ato, l.publicada])).rows[0].id;
        resultado.listas++;
      }
      resultado.retiradas += (await tx.query(
        `delete from protegido.taxon_sensivel t where t.lista_id = $1
         and not exists (select 1 from publico.avaliacao_nacional a where a.lote_id = $2 and a.especie_id = t.especie_id and a.categoria = any($3::text[]))`,
        [lista, l.id, REGRA_V1.categorias])).affectedRows ?? 0;
      resultado.inseridas += (await tx.query(
        `insert into protegido.taxon_sensivel (especie_id, lista_id, categoria)
         select distinct on (a.especie_id) a.especie_id, $1, a.categoria from publico.avaliacao_nacional a
         where a.lote_id = $2 and a.categoria = any($3::text[])
         order by a.especie_id, ${GRAVIDADE.replace("categoria", "a.categoria")}
         on conflict (especie_id, lista_id) do nothing`,
        [lista, l.id, REGRA_V1.categorias])).affectedRows ?? 0;
    }
    return resultado;
  });
}

export async function reverterRegra(db) {
  return db.transaction(async (tx) => {
    const listas = (await tx.query("select id from protegido.lista_referencia where nome = $1", [NOME_LISTA])).rows.map((r) => r.id);
    const r = {
      sensiveis: (await tx.query("delete from protegido.taxon_sensivel where lista_id = any($1::bigint[])", [listas])).affectedRows ?? 0,
      listas: (await tx.query("delete from protegido.lista_referencia where id = any($1::bigint[])", [listas])).affectedRows ?? 0,
    };
    await tx.exec("alter table protegido.regra_divulgacao disable trigger somente_insercao");
    r.regras = (await tx.query("delete from protegido.regra_divulgacao where versao = $1", [REGRA_V1.versao])).affectedRows ?? 0;
    await tx.exec("alter table protegido.regra_divulgacao enable trigger somente_insercao");
    return r;
  });
}

if (import.meta.main) {
  const comando = process.argv[2];
  const { abrirBancoLocal } = await import("./local.mjs");
  const db = await abrirBancoLocal();
  try {
    if (comando === "aplicar") console.log(await aplicarRegra(db));
    else if (comando === "reverter") console.log(await reverterRegra(db));
    else {
      console.error("uso: node scripts/banco/sensibilidade.mjs aplicar | reverter");
      process.exitCode = 2;
    }
  } finally {
    await db.close();
  }
}
