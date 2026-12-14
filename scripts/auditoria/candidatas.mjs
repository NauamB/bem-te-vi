// Análise individual das correspondências CANDIDATAS (Etapa 2.2, 07/12/2026). Só leitura: nada é efetivado.
//
// Uso: node scripts/auditoria/candidatas.mjs [criterio] [--csv arquivo]
//   (padrão: sinonimo_no_ctfb_confirmado_col_xr — as que o CTFB e o COL XR levam ao mesmo nome aceito)
//
// Para cada candidata, junta: o nome recebido do GBIF (espécie da base, id interno e speciesKey), o táxon aceito do
// CTFB (taxonID, nome com autoria, família), o sinônimo do CTFB que tem o nome da base (taxonID, autoria), a resposta
// do COL XR (ids e nome aceito) e o efeito que a efetivação teria (registros públicos, nomes, lista nacional).
// A recomendação é só uma proposta: efetivar exige decisão humana registrada.
import { readFileSync, readdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";

// Tipo de mudança de nome, pelos epítetos: só o gênero mudou; o epíteto mudou só na terminação (concordância de gênero
// gramatical, ex.: alburna → alburnus); ou o epíteto é outro (sinonímia com outra espécie: o conceito da espécie muda).
export function tipoDeMudanca(recebido, aceito) {
  const [ga, ea] = recebido.split(" ");
  const [gb, eb] = aceito.split(" ");
  if (ea === eb) return ga === gb ? "mesmo nome" : "mudança de gênero (mesmo epíteto)";
  const raiz = (e) => e.replace(/(us|a|um|is|e|i|ae|orum|arum)$/, "");
  if (raiz(ea) === raiz(eb) && raiz(ea).length >= 4) return ga === gb ? "correção de grafia (terminação do epíteto)" : "mudança de gênero com ajuste de terminação";
  return "sinonímia com outro epíteto";
}

// alvosRepetidos: quantas candidatas do conjunto levam ao mesmo táxon aceito do CTFB.
export function recomendar(c, alvosRepetidos = 1) {
  const motivos = [];
  if (c.sinonimos_ctfb_com_o_nome !== 1) motivos.push(`${c.sinonimos_ctfb_com_o_nome} táxons do CTFB com o nome recebido (homônimo possível)`);
  if (c.familia_base && c.familia_ctfb && c.familia_base !== c.familia_ctfb && c.familia_col && c.familia_col !== c.familia_ctfb) motivos.push("família do COL difere da do CTFB");
  if (c.col_aceito !== c.nome_ctfb) motivos.push("COL leva a outro aceito");
  if (c.ctfb_aceito_ja_e_especie_da_base) motivos.push("o aceito do CTFB já é outra espécie da base (efetivar fundiria duas espécies)");
  if (alvosRepetidos > 1) motivos.push(`${alvosRepetidos} espécies da base levam ao mesmo aceito (efetivar fundiria espécies)`);
  const tipo = tipoDeMudanca(c.nome_recebido, c.nome_ctfb);
  if (motivos.length) return { tipo, recomendacao: "manter pendente (conflito)", motivos };
  if (tipo === "sinonímia com outro epíteto") {
    return { tipo, recomendacao: "manter pendente (revisão especializada)", motivos: ["CTFB e COL XR concordam, mas o nome recebido é sinônimo de OUTRA espécie: os registros identificados com ele passariam a contar para ela"] };
  }
  return { tipo, recomendacao: "efetivar após decisão registrada", motivos: ["CTFB (sinônimo → aceito) e COL XR (sinônimo → aceito) concordam pelo nome exato; sem homônimo no CTFB; mesma espécie com outro gênero ou grafia"] };
}

if (import.meta.main) {
  const { abrirBancoLocal, RAIZ } = await import("../banco/local.mjs");
  const criterio = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "sinonimo_no_ctfb_confirmado_col_xr";
  const pasta = join(RAIZ, "dados", "originais", "ctfb");
  const zip = readFileSync(join(pasta, readdirSync(pasta).find((f) => f.endsWith(".zip"))));
  const taxa = strFromU8(unzipSync(zip, { filter: (f) => f.name === "taxon.txt" })["taxon.txt"]).split(/\r?\n/).slice(1).filter(Boolean).map((l) => l.split("\t"));
  // colunas do meta.xml do CTFB: 0 id, 2 acceptedNameUsageID, 4 scientificName, 14 family, 18 genus, 20 specificEpithet, 21 infra, 22 rank, 23 autoria, 24 status
  const porBinomio = new Map();
  for (const c of taxa) {
    if (c[22] !== "species" || c[21] || !c[18] || !c[20]) continue;
    const b = `${c[18]} ${c[20]}`;
    if (!porBinomio.has(b)) porBinomio.set(b, []);
    porBinomio.get(b).push({ id: c[0], nome: c[4], autoria: c[23], status: c[24], aceito: c[2], familia: c[14] });
  }
  const db = await abrirBancoLocal();
  let linhas;
  try {
    await db.exec("begin read only");
    linhas = (await db.query(
      `select e.id::int as especie_id, e.nome as nome_recebido, e.taxon_id as gbif_species_key, e.familia as familia_base,
              c.taxon_id_fonte as ctfb_taxon_id, c.nome_fonte as nome_ctfb, c.evidencia,
              (select count(*)::int from publico.ocorrencia o where o.especie_id = e.id) as registros_publicos,
              (select count(*)::int from publico.nome_popular n where n.especie_id = e.id) as nomes_populares,
              (select string_agg(distinct a.categoria, ', ') from publico.avaliacao_nacional a where a.especie_id = e.id) as categoria_nacional,
              exists (select 1 from protegido.especie x where x.nome = c.nome_fonte and x.reino = 'Animalia' and x.id <> e.id) as ctfb_aceito_ja_e_especie_da_base
       from protegido.correspondencia_taxonomica c join protegido.especie e on e.id = c.especie_id
       where c.situacao = 'candidata' and c.criterio = $1 order by e.nome`, [criterio])).rows;
    await db.exec("rollback");
  } finally {
    await db.close();
  }
  const casos = linhas.map((l) => {
    const sin = (porBinomio.get(l.nome_recebido) ?? []);
    const aceito = (porBinomio.get(l.nome_ctfb) ?? []).find((t) => t.id === l.ctfb_taxon_id);
    const col = l.evidencia.col_xr ?? {};
    const caso = {
      nome_recebido: l.nome_recebido, especie_id: l.especie_id, gbif_species_key: l.gbif_species_key,
      nome_ctfb: l.nome_ctfb, ctfb_taxon_id: l.ctfb_taxon_id, ctfb_autoria: aceito?.autoria ?? null,
      sinonimo_ctfb_taxon_id: sin.filter((t) => t.status !== "accepted").map((t) => t.id).join(" | ") || null,
      sinonimo_ctfb_autoria: sin.filter((t) => t.status !== "accepted").map((t) => t.autoria).join(" | ") || null,
      sinonimos_ctfb_com_o_nome: sin.length,
      col_id_do_nome: col.col_id ?? null, col_situacao: col.col_situacao ?? null, col_aceito: col.col_aceito ?? null, col_aceito_id: col.col_aceito_id ?? null, familia_col: col.col_familia ?? null,
      familia_base: l.familia_base, familia_ctfb: aceito?.familia ?? null,
      registros_publicos: l.registros_publicos, nomes_populares: l.nomes_populares, categoria_nacional: l.categoria_nacional,
      ctfb_aceito_ja_e_especie_da_base: l.ctfb_aceito_ja_e_especie_da_base,
      tipo_de_correspondencia: "sinônimo no CTFB do táxon aceito, confirmado pelo COL XR (nome exato)",
    };
    return caso;
  });
  const porAlvo = casos.reduce((m, c) => ((m[c.ctfb_taxon_id] = (m[c.ctfb_taxon_id] ?? 0) + 1), m), {});
  for (const c of casos) {
    const r = recomendar(c, porAlvo[c.ctfb_taxon_id]);
    Object.assign(c, { tipo_de_mudanca: r.tipo, recomendacao: r.recomendacao, motivos: r.motivos.join("; ") });
  }
  console.log(JSON.stringify(casos.map((c) => `${c.nome_recebido} → ${c.nome_ctfb} [${c.tipo_de_mudanca}]: ${c.recomendacao}`), null, 1));
  const destino = process.argv.includes("--csv") ? process.argv[process.argv.indexOf("--csv") + 1] : null;
  if (destino) {
    const cab = Object.keys(casos[0]);
    const q = (v) => (v === null || v === undefined ? "" : /[",;\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    await writeFile(destino, [cab.join(","), ...casos.map((c) => cab.map((k) => q(c[k])).join(","))].join("\n") + "\n");
  }
}
