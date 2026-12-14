// Comparação entre duas versões da Flora e Funga do Brasil (Etapa 2.1, 07/12/2026). Só leitura: não carrega nada.
//
// Uso: node scripts/auditoria/comparar-flora.mjs <zip-da-versao-nova>
//   compara com o arquivo arquivado em dados/originais/flora-funga/ e mede, no banco local (só leitura), quais
//   alterações tocam espécies com ocorrência pública, nome popular público ou categoria nacional.
//
// Por taxonID: adicionados, removidos e alterados (nome, autoria, rank, situação, aceito indicado, família). Um taxonID
// removido ou um aceito que vira sinônimo é o que pode quebrar ids internos (a espécie perderia o nome aceito).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";

const CAMPOS = { scientificName: "nome", scientificNameAuthorship: "autoria", taxonRank: "rank", taxonomicStatus: "situacao", acceptedNameUsageID: "aceito", family: "familia" };

export function lerVersao(zip) {
  const arquivos = unzipSync(zip, { filter: (f) => ["taxon.txt", "vernacularname.txt", "eml.xml"].includes(f.name) });
  const tabela = (nome) => {
    const [cab, ...linhas] = strFromU8(arquivos[nome]).split(/\r?\n/).filter(Boolean).map((l) => l.split("\t"));
    return linhas.map((l) => Object.fromEntries(cab.map((c, i) => [c, l[i] ?? ""])));
  };
  const eml = strFromU8(arquivos["eml.xml"] ?? new Uint8Array());
  return {
    versao: eml.match(/packageId="[^"]*\/v([\d.]+)"/)?.[1] ?? null,
    licencaCcBy4: /licenses\/by\/4\.0/.test(eml),
    taxa: new Map(tabela("taxon.txt").map((t) => [t.taxonID, t])),
    vernaculos: new Set(tabela("vernacularname.txt").map((v) => `${v.id}|${v.vernacularName}`)),
  };
}

export function compararVersoes(a, b) {
  const adicionados = [...b.taxa.keys()].filter((k) => !a.taxa.has(k));
  const removidos = [...a.taxa.keys()].filter((k) => !b.taxa.has(k));
  const alterados = [];
  for (const [k, t] of a.taxa) {
    const u = b.taxa.get(k);
    if (!u) continue;
    const campos = Object.entries(CAMPOS).filter(([c]) => (t[c] ?? "") !== (u[c] ?? "")).map(([, n]) => n);
    if (campos.length) alterados.push({ taxonID: k, nome: t.scientificName, campos, de: t.taxonomicStatus, para: u.taxonomicStatus, aceitoParaSinonimo: t.taxonomicStatus === "NOME_ACEITO" && u.taxonomicStatus !== "NOME_ACEITO" });
  }
  const porTipo = (ids, m) => ids.reduce((r, k) => { const t = m.get(k); const x = `${t.taxonRank}/${t.taxonomicStatus || "sem situação"}`; r[x] = (r[x] ?? 0) + 1; return r; }, {});
  return {
    versoes: [a.versao, b.versao], licenca_cc_by_4: [a.licencaCcBy4, b.licencaCcBy4],
    taxa: [a.taxa.size, b.taxa.size], adicionados: adicionados.length, removidos: removidos.length, alterados: alterados.length,
    adicionados_por_tipo: porTipo(adicionados, b.taxa), removidos_por_tipo: porTipo(removidos, a.taxa),
    aceitos_que_viram_sinonimo: alterados.filter((x) => x.aceitoParaSinonimo),
    alteracoes: alterados,
    nomes_populares: { antes: a.vernaculos.size, depois: b.vernaculos.size, novos: [...b.vernaculos].filter((x) => !a.vernaculos.has(x)).length, retirados: [...a.vernaculos].filter((x) => !b.vernaculos.has(x)).length },
  };
}

if (import.meta.main) {
  const novo = process.argv[2];
  if (!novo) {
    console.error("uso: node scripts/auditoria/comparar-flora.mjs <zip-da-versao-nova>");
    process.exit(2);
  }
  const { abrirBancoLocal, RAIZ } = await import("../banco/local.mjs");
  const pasta = join(RAIZ, "dados", "originais", "flora-funga");
  const a = lerVersao(readFileSync(join(pasta, readdirSync(pasta).find((f) => f.endsWith(".zip")))));
  const b = lerVersao(readFileSync(novo));
  const r = compararVersoes(a, b);
  // Impacto no banco local: o taxonID alterado (ou o aceito dele) pertence a espécie com ocorrência, nome ou categoria?
  const db = await abrirBancoLocal();
  try {
    await db.exec("begin read only");
    const ids = r.alteracoes.flatMap((x) => [x.taxonID, a.taxa.get(x.taxonID).acceptedNameUsageID].filter(Boolean));
    r.impacto = (
      await db.query(
        `select count(distinct e.id) filter (where exists (select 1 from publico.ocorrencia o where o.especie_id = e.id))::int as com_ocorrencia,
                count(distinct e.id) filter (where exists (select 1 from publico.nome_popular n where n.especie_id = e.id))::int as com_nome_popular,
                count(distinct e.id) filter (where exists (select 1 from publico.avaliacao_nacional n where n.especie_id = e.id))::int as com_categoria_nacional,
                count(distinct e.id)::int as especies_tocadas
         from protegido.especie e join protegido.lote l on l.id = e.lote_id
         where l.fonte_codigo = 'flora-funga-brasil' and e.taxon_id = any($1::text[])`,
        [ids],
      )
    ).rows[0];
    await db.exec("rollback");
  } finally {
    await db.close();
  }
  const { alteracoes, ...resumo } = r;
  console.log(JSON.stringify({ ...resumo, alteracoes: alteracoes.map((x) => `${x.nome}: ${x.campos.join(", ")}`) }, null, 2));
}
