// CTFB como referência da fauna, recorte MT (Etapa 2.2; ensaiado na 2.1). Exige a migração 20261207120000.
//
//   node scripts/ingestao/ctfb-referencia.mjs carregar   carrega o recorte no banco local (dados/banco-local)
//   node scripts/ingestao/ctfb-referencia.mjs reverter   retira o lote do recorte (dados derivados e originais dele)
//
// Os nomes populares chegam às espécies novas pelo taxonID da mesma fonte (migração 20261207120000), sem associação
// extra. A distribuição declarada guardada é só a de MT (BR-MT) nesta etapa.
//
// Planejamento (função pura planejarReferencia), para cada espécie ACEITA do CTFB com distribuição declarada em MT:
//   ja_na_base            o binômio é de uma espécie da fauna já associada a este táxon (migração 18): recebe a
//                         correspondência EFETIVA; o id interno não muda;
//   nova                  ausente da base, binômio único no CTFB e nenhum sinônimo dela é nome de espécie da base:
//                         vira espécie nova do lote da referência, com sinônimos, subespécies, autoria e família;
//   conflito (não entra)  binômio ambíguo no CTFB; binômio na base sem associação única; ou um sinônimo dela no CTFB
//                         é o nome de uma espécie da base (o mesmo táxon com nome antigo: vira correspondência
//                         CANDIDATA, com a evidência do COL XR quando houver).
// Espécies da base sem correspondência continuam com a classificação do GBIF (provisória). Para elas, o COL XR só
// gera candidatas. Nada é associado por semelhança de texto, e a distribuição declarada nunca vira ocorrência.
import { copiar } from "../banco/copiar.mjs";
import { abrirDwca } from "./dwca.mjs";

export const DESCRICAO_LOTE = "Catálogo Taxonômico da Fauna do Brasil — referência taxonômica da fauna, recorte de espécies declaradas para MT";
const VERSAO_CONECTOR = "ctfb-referencia@1";
// UFs da distribuição declarada guardadas (decisão da Etapa 2.2: só Mato Grosso).
export const UFS_GUARDADAS = new Set(["BR-MT"]);

const binomio = (t) => (t.genus && t.specificEpithet ? `${t.genus} ${t.specificEpithet}` : null);

export function lerPacoteReferencia(zip) {
  const dwca = abrirDwca(zip);
  if (dwca.nucleo.tipo !== "Taxon") throw new Error(`núcleo ${dwca.nucleo.tipo} (esperado Taxon)`);
  const eml = new TextDecoder().decode(dwca.arquivo("eml.xml") ?? new Uint8Array());
  if (!/creativecommons\.org\/licenses\/by\/4\.0/.test(eml)) throw new Error("eml.xml não declara CC BY 4.0");
  const dist = dwca.extensao("Distribution");
  if (!dist) throw new Error("o pacote não tem a extensão Distribution");
  const taxa = new Map();
  for (const t of dwca.linhas(dwca.nucleo)) taxa.set(t.taxonID, t);
  const distribuicao = [...dwca.linhas(dist)].filter((d) => /^BR-[A-Z]{2}$/.test(d.locationID ?? "")).map((d) => ({ taxonID: d.id, uf: d.locationID, estabelecimento: d.establishmentMeans || null }));
  return { taxa, distribuicao };
}

// base: { fauna: [{ id, nome, familia }], associacoes: Map(taxonID CTFB → especie_id) }; col: Map(nome → resposta)
export function planejarReferencia({ taxa, distribuicao }, base, col = new Map()) {
  const mt = new Set(distribuicao.filter((d) => d.uf === "BR-MT").map((d) => d.taxonID));
  // Alvo de cada táxon de rank espécie com binômio (aceito: ele mesmo; sinônimo: o aceito indicado).
  const alvosPorBinomio = new Map();
  for (const t of taxa.values()) {
    if (t.taxonRank !== "species" || t.infraspecificEpithet) continue;
    const b = binomio(t);
    if (!b) continue;
    const alvo = t.taxonomicStatus === "accepted" ? t.taxonID : t.acceptedNameUsageID || `sem-alvo:${t.taxonID}`;
    if (!alvosPorBinomio.has(b)) alvosPorBinomio.set(b, new Set());
    alvosPorBinomio.get(b).add(alvo);
  }
  const unicoAceito = (b) => {
    const a = alvosPorBinomio.get(b);
    if (!a || a.size !== 1) return null;
    const t = taxa.get([...a][0]);
    return t && t.taxonomicStatus === "accepted" && binomio(t) === b ? t : null;
  };
  // Sinônimos e subespécies por espécie aceita (resolve sinônimo de subespécie até a espécie).
  const especieDe = (t) => {
    let x = t.taxonomicStatus === "accepted" ? t : taxa.get(t.acceptedNameUsageID);
    for (let i = 0; x && x.taxonRank === "subspecies" && i < 5; i++) x = taxa.get(x.parentNameUsageID);
    return x && x.taxonRank === "species" && x.taxonomicStatus === "accepted" ? x.taxonID : null;
  };
  const ligados = new Map();
  for (const t of taxa.values()) {
    if (t.taxonID === undefined || !["species", "subspecies"].includes(t.taxonRank)) continue;
    if (t.taxonomicStatus === "accepted" && t.taxonRank === "species") continue;
    const e = especieDe(t);
    if (!e) continue;
    if (!ligados.has(e)) ligados.set(e, []);
    ligados.get(e).push(t);
  }
  const baseNomes = new Map();
  for (const f of base.fauna) {
    if (!baseNomes.has(f.nome)) baseNomes.set(f.nome, []);
    baseNomes.get(f.nome).push(f);
  }
  const associadaA = new Map([...base.associacoes].map(([taxon, especie]) => [especie, taxon]));

  const novas = [], jaNaBase = [], conflitos = [], candidatas = [];
  for (const t of taxa.values()) {
    if (t.taxonRank !== "species" || t.taxonomicStatus !== "accepted" || t.infraspecificEpithet || !mt.has(t.taxonID)) continue;
    const b = binomio(t);
    if (!b) continue;
    if (!unicoAceito(b)) {
      conflitos.push({ taxon: t.taxonID, nome: b, motivo: "binomio_ambiguo_no_ctfb" });
      continue;
    }
    const naBase = baseNomes.get(b);
    if (naBase) {
      const especie = base.associacoes.get(t.taxonID);
      if (especie && naBase.length === 1 && naBase[0].id === especie) jaNaBase.push({ taxon: t.taxonID, nome: b, especie_id: especie, familia_ctfb: t.family, familia_base: naBase[0].familia, autoria: t.scientificNameAuthorship || null });
      else conflitos.push({ taxon: t.taxonID, nome: b, motivo: "binomio_na_base_sem_associacao_unica", especies_base: naBase.map((x) => x.id) });
      continue;
    }
    const sinonimosNaBase = (ligados.get(t.taxonID) ?? []).filter((s) => s.taxonomicStatus !== "accepted" && s.taxonRank === "species" && baseNomes.has(binomio(s)));
    if (sinonimosNaBase.length) {
      conflitos.push({ taxon: t.taxonID, nome: b, motivo: "sinonimo_no_ctfb_e_nome_de_especie_da_base", sinonimos: sinonimosNaBase.map(binomio) });
      for (const s of sinonimosNaBase) {
        for (const e of baseNomes.get(binomio(s))) {
          if (associadaA.has(e.id)) continue;
          const r = col.get(e.nome);
          const confirma = r?.correspondencia === "exata" && r.col_aceito === b;
          candidatas.push({ especie_id: e.id, nome_base: e.nome, taxon: t.taxonID, nome_ctfb: b, criterio: confirma ? "sinonimo_no_ctfb_confirmado_col_xr" : "sinonimo_no_ctfb", col: r ?? null });
        }
      }
      continue;
    }
    novas.push(t);
  }
  // Espécies da base sem correspondência e ainda sem candidata: o COL XR leva o nome a um aceito único do CTFB?
  const comCandidata = new Set(candidatas.map((c) => c.especie_id));
  for (const f of base.fauna) {
    if (associadaA.has(f.id) || comCandidata.has(f.id)) continue;
    const r = col.get(f.nome);
    if (r?.correspondencia !== "exata" || !r.col_aceito || r.col_aceito === f.nome) continue; // só nome exato: nada por aproximação
    const alvo = unicoAceito(r.col_aceito);
    if (alvo) candidatas.push({ especie_id: f.id, nome_base: f.nome, taxon: alvo.taxonID, nome_ctfb: r.col_aceito, criterio: "col_xr_aceito_unico_no_ctfb", col: r });
  }
  // Uma candidata por par espécie × táxon (dois sinônimos com o mesmo binômio levariam ao mesmo par).
  const unicas = [...new Map(candidatas.map((c) => [`${c.especie_id}|${c.taxon}`, c])).values()];
  candidatas.length = 0;
  candidatas.push(...unicas);
  const idsNovas = new Set(novas.map((t) => t.taxonID));
  const taxonsDoLote = [...novas, ...novas.flatMap((t) => ligados.get(t.taxonID) ?? [])];
  const ufsDe = new Set([...idsNovas, ...jaNaBase.map((j) => j.taxon)]);
  return {
    novas,
    ligados,
    taxonsDoLote,
    jaNaBase,
    conflitos,
    candidatas,
    distribuicao: distribuicao.filter((d) => ufsDe.has(d.taxonID) && UFS_GUARDADAS.has(d.uf)),
    provisorias: base.fauna.filter((f) => !associadaA.has(f.id)).length,
  };
}

// Grava o plano num lote novo do CTFB, numa transação. Devolve o relatório com as conferências.
export async function carregarReferencia(db, plano, manifesto) {
  return db.transaction(async (tx) => {
    const lote = (
      await tx.query(
        `insert into protegido.lote (fonte_codigo, descricao, filtros, doi, citacao, versao_fonte, versao_conector, obtido_em)
         values ('ctfb', $1, $2, $3, $4, $5, $6, $7) returning id`,
        [DESCRICAO_LOTE, JSON.stringify({ recorte: "espécies aceitas com BR-MT no distribution.txt, seus sinônimos e subespécies" }), manifesto.doi, manifesto.citacao, manifesto.versao, VERSAO_CONECTOR, manifesto.obtido_em],
      )
    ).rows[0].id;
    await tx.query("insert into protegido.licenca_do_lote (lote_id, licenca, evidencia) values ($1, $2, $3)", [lote, manifesto.licenca, manifesto.licenca_evidencia]);
    for (const a of manifesto.arquivos) {
      await tx.query("insert into protegido.arquivo_original (lote_id, caminho, tipo, tamanho_bytes, sha256) values ($1, $2, 'application/zip', $3, $4)", [lote, a.url, a.tamanho_bytes, a.sha256]);
    }
    // 1. Originais do recorte, como recebidos.
    await copiar(tx, "protegido.nome_recebido",
      ["lote_id", "taxon_id", "nome", "autoria", "rank", "status", "accepted_name_usage_id", "parent_name_usage_id", "reino", "filo", "classe", "ordem", "familia", "genero", "especifico", "infraespecifico", "status_nomenclatural"],
      plano.taxonsDoLote.map((t) => [lote, t.taxonID, t.scientificName, t.scientificNameAuthorship || null, t.taxonRank, t.taxonomicStatus, t.acceptedNameUsageID || null, t.parentNameUsageID || null, t.kingdom, t.phylum || null, t.class || null, t.order || null, t.family || null, t.genus || null, t.specificEpithet || null, t.infraspecificEpithet || null, t.nomenclaturalStatus || null]));
    await copiar(tx, "protegido.distribuicao_declarada", ["lote_id", "taxon_id", "uf", "estabelecimento"],
      [...new Map(plano.distribuicao.map((d) => [`${d.taxonID}|${d.uf}|${d.estabelecimento}`, d])).values()].map((d) => [lote, d.taxonID, d.uf, d.estabelecimento]));
    // 2. Espécies novas (dado tratado a partir do original).
    await tx.query(
      `insert into protegido.especie (nome, familia, genero, lote_id, taxon_id, reino, filo, classe, ordem)
       select genero || ' ' || especifico, familia, genero, lote_id, taxon_id, reino, filo, classe, ordem
       from protegido.nome_recebido where lote_id = $1 and rank = 'species' and status = 'accepted'`,
      [lote],
    );
    // 3. Nomes científicos: aceitos (espécie e subespécie), depois sinônimos ligados ao aceito que indicam.
    const canonicoSql = "btrim(concat_ws(' ', n.genero, n.especifico, n.infraespecifico))";
    await tx.query(
      `insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, autoria, rank, status, nome_canonico, nome_busca, especie_id)
       select n.lote_id, n.id, n.taxon_id, n.nome, n.autoria, case n.rank when 'species' then 'especie' else 'sub_especie' end, 'aceito',
              ${canonicoSql}, lower(${canonicoSql}),
              (select e.id from protegido.especie e where e.lote_id = n.lote_id and e.nome = n.genero || ' ' || n.especifico)
       from protegido.nome_recebido n where n.lote_id = $1 and n.status = 'accepted'`,
      [lote],
    );
    await tx.query(
      `insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, autoria, rank, status, nome_aceito_id, nome_canonico, nome_busca, especie_id)
       select n.lote_id, n.id, n.taxon_id, n.nome, n.autoria, case n.rank when 'species' then 'especie' else 'sub_especie' end, 'sinonimo', a.id,
              ${canonicoSql}, lower(${canonicoSql}), a.especie_id
       from protegido.nome_recebido n
       join protegido.nome_cientifico a on a.lote_id = n.lote_id and a.taxon_id = n.accepted_name_usage_id
       where n.lote_id = $1 and n.status <> 'accepted'`,
      [lote],
    );
    // Sinônimo cujo aceito indicado não está no recorte (cadeia fora do recorte): entra sem espécie, como "outro".
    await tx.query(
      `insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, autoria, rank, status, nome_canonico, nome_busca)
       select n.lote_id, n.id, n.taxon_id, n.nome, n.autoria, case n.rank when 'species' then 'especie' else 'sub_especie' end, 'outro',
              ${canonicoSql}, lower(${canonicoSql})
       from protegido.nome_recebido n
       where n.lote_id = $1 and not exists (select 1 from protegido.nome_cientifico x where x.recebido_id = n.id)`,
      [lote],
    );
    // 4. Correspondências. Efetivas: todas as espécies da base já associadas pela migração 18 (não só as declaradas
    //    em MT) e as espécies novas. Candidatas: com a evidência do CTFB e do COL XR, para decisão humana.
    const versao = manifesto.versao;
    await tx.query(
      `insert into protegido.correspondencia_taxonomica (especie_id, fonte_codigo, versao_fonte, taxon_id_fonte, nome_fonte, situacao, criterio, evidencia)
       select a.especie_id, 'ctfb', $1, a.taxon_id, a.nome_fonte, 'efetiva', a.criterio,
              jsonb_build_object('familia_ctfb', a.familia_fonte, 'familia_base', a.familia_especie, 'origem', 'associacao_por_nome_cientifico (migração 18)', 'associacao_id', a.id)
       from protegido.associacao_por_nome_cientifico a where a.criterio = 'binomio_identico_aceito_unico'`,
      [versao],
    );
    await copiar(tx, "protegido.correspondencia_taxonomica", ["especie_id", "fonte_codigo", "versao_fonte", "taxon_id_fonte", "nome_fonte", "situacao", "criterio", "evidencia"],
      plano.candidatas.map((c) => [c.especie_id, "ctfb", versao, c.taxon, c.nome_ctfb, "candidata", c.criterio, JSON.stringify({ nome_base: c.nome_base, col_xr: c.col })]));
    await tx.query(
      `insert into protegido.correspondencia_taxonomica (especie_id, fonte_codigo, versao_fonte, taxon_id_fonte, nome_fonte, situacao, criterio, evidencia)
       select e.id, 'ctfb', $2, e.taxon_id, r.nome, 'efetiva', 'taxon_id_da_referencia', jsonb_build_object('lote', e.lote_id)
       from protegido.especie e join protegido.nome_recebido r on r.lote_id = e.lote_id and r.taxon_id = e.taxon_id where e.lote_id = $1`,
      [lote, versao],
    );
    await tx.query("select protegido.reconstruir_indice_busca()");

    const c = (
      await tx.query(
        `select (select count(*)::int from protegido.nome_recebido where lote_id = $1) as nomes_recebidos,
                (select count(*)::int from protegido.especie where lote_id = $1) as especies_novas,
                (select count(*)::int from protegido.nome_cientifico where lote_id = $1) as nomes_cientificos,
                (select count(*)::int from protegido.nome_cientifico where lote_id = $1 and status = 'sinonimo') as sinonimos,
                (select count(*)::int from protegido.nome_cientifico where lote_id = $1 and status = 'outro') as sem_aceito_no_recorte,
                (select count(*)::int from protegido.nome_cientifico where lote_id = $1 and autoria is null) as nomes_sem_autoria,
                (select count(*)::int from protegido.distribuicao_declarada where lote_id = $1) as distribuicoes,
                (select count(*)::int from publico.nome_popular n join protegido.especie e on e.id = n.especie_id where e.lote_id = $1) as nomes_populares_das_novas,
                (select count(*)::int from protegido.correspondencia_taxonomica where situacao = 'efetiva') as correspondencias_efetivas,
                (select count(*)::int from protegido.correspondencia_taxonomica where situacao = 'candidata') as correspondencias_candidatas`,
        [lote],
      )
    ).rows[0];
    const erros = [];
    if (c.nomes_recebidos !== plano.taxonsDoLote.length) erros.push(`nomes recebidos ${c.nomes_recebidos} ≠ plano ${plano.taxonsDoLote.length}`);
    if (c.especies_novas !== plano.novas.length) erros.push(`espécies novas ${c.especies_novas} ≠ plano ${plano.novas.length}`);
    if (c.nomes_cientificos !== c.nomes_recebidos) erros.push("nem todo nome recebido virou nome científico");
    if (erros.length) throw new Error(`carga da referência não conferiu:\n  ${erros.join("\n  ")}`);
    await tx.query(
      "update protegido.lote set situacao = 'ok', concluido_em = now(), recebidos = $2, aceitos = $3, rejeitados = 0, relatorio = $4 where id = $1",
      [lote, c.nomes_recebidos, c.especies_novas, JSON.stringify({ validacao: { ...c, conflitos: plano.conflitos.length, provisorias: plano.provisorias } })],
    );
    return { lote, ...c };
  });
}

// Desfaz a carga do recorte: confere que o lote é o desta referência, sem ocorrências ligadas; retira as linhas dele e
// as correspondências do CTFB nesta versão (inclusive das tabelas somente inserção, com o gatilho desligado só dentro
// desta transação) e reconstrói o índice. Nenhum outro lote é tocado.
export async function reverterReferencia(db, lote) {
  return db.transaction(async (tx) => {
    const l = (await tx.query("select fonte_codigo, descricao from protegido.lote where id = $1", [lote])).rows[0];
    if (!l || l.fonte_codigo !== "ctfb" || l.descricao !== DESCRICAO_LOTE) throw new Error(`lote ${lote} não é o lote do recorte da referência da fauna`);
    const usado = (await tx.query("select count(*)::int as n from protegido.ocorrencia o join protegido.nome_cientifico n on n.id = o.nome_cientifico_id where n.lote_id = $1", [lote])).rows[0].n;
    if (usado) throw new Error(`reversão recusada: ${usado} ocorrências usam nomes do lote ${lote}`);
    const insercao = ["correspondencia_taxonomica", "distribuicao_declarada", "nome_recebido", "arquivo_original", "licenca_do_lote"];
    for (const t of insercao) await tx.exec(`alter table protegido.${t} disable trigger somente_insercao`);
    const apagados = {};
    const apagar = async (nome, sql) => (apagados[nome] = (await tx.query(sql, [lote])).affectedRows ?? 0);
    await apagar("correspondencias", "delete from protegido.correspondencia_taxonomica where fonte_codigo = 'ctfb' and versao_fonte = (select versao_fonte from protegido.lote where id = $1)");
    await apagar("distribuicoes", "delete from protegido.distribuicao_declarada where lote_id = $1");
    await apagar("nomes_cientificos", "delete from protegido.nome_cientifico where lote_id = $1");
    await apagar("especies", "delete from protegido.especie where lote_id = $1");
    await apagar("nomes_recebidos", "delete from protegido.nome_recebido where lote_id = $1");
    await apagar("arquivos", "delete from protegido.arquivo_original where lote_id = $1");
    await apagar("licencas", "delete from protegido.licenca_do_lote where lote_id = $1");
    await apagar("lote", "delete from protegido.lote where id = $1");
    for (const t of insercao) await tx.exec(`alter table protegido.${t} enable trigger somente_insercao`);
    await tx.query("select protegido.reconstruir_indice_busca()");
    return apagados;
  });
}

if (import.meta.main) {
  const comando = process.argv[2];
  const { abrirBancoLocal, RAIZ } = await import("../banco/local.mjs");
  const { readFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { ARQUIVO_PONTE } = await import("./col-ponte.mjs");
  const db = await abrirBancoLocal();
  try {
    const existente = (await db.query("select id from protegido.lote where fonte_codigo = 'ctfb' and descricao = $1", [DESCRICAO_LOTE])).rows[0]?.id;
    if (comando === "carregar") {
      if (existente) {
        console.log(`o recorte do CTFB já está carregado (lote ${existente}); nada a fazer.`);
      } else {
        const manifesto = JSON.parse(await readFile(join(RAIZ, "dados", "referencias", "ctfb.json"), "utf8"));
        const pacote = lerPacoteReferencia(new Uint8Array(await readFile(join(RAIZ, manifesto.arquivos[0].caminho_local))));
        const fauna = (await db.query("select e.id::int as id, e.nome, e.familia from protegido.especie e join protegido.lote l on l.id = e.lote_id where l.fonte_codigo = 'gbif-taxonomia'")).rows;
        const associacoes = new Map((await db.query("select taxon_id, especie_id::int as especie_id from protegido.associacao_por_nome_cientifico where criterio = 'binomio_identico_aceito_unico'")).rows.map((r) => [r.taxon_id, r.especie_id]));
        const col = new Map(JSON.parse(await readFile(ARQUIVO_PONTE, "utf8")).respostas.map((r) => [r.nome, r]));
        const plano = planejarReferencia(pacote, { fauna, associacoes }, col);
        console.log(JSON.stringify(await carregarReferencia(db, plano, manifesto), null, 2));
      }
    } else if (comando === "reverter") {
      if (!existente) console.log("o recorte do CTFB não está carregado; nada a fazer.");
      else console.log(JSON.stringify(await reverterReferencia(db, existente), null, 2));
    } else {
      console.error("uso: node scripts/ingestao/ctfb-referencia.mjs carregar | reverter");
      process.exitCode = 2;
    }
  } finally {
    await db.close();
  }
}
