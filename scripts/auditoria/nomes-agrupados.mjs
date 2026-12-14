// Nomes populares do CTFB recebidos como lista num só campo (Etapa 2, 07/12/2026). Só analisa: não divide, não grava
// no banco. Para cada caso, reúne evidências que ajudam a decisão humana sobre um eventual tratamento versionado.
//
// Uso: node scripts/auditoria/nomes-agrupados.mjs [--csv arquivo]
//   lê dados/originais/ctfb/*.zip (vernacularname.txt) e as associações do banco local (só leitura).
//
// Evidências por caso:
//   - separador (vírgula, ponto e vírgula, barra);
//   - quantas partes já existem, no mesmo táxon, como nome isolado (indicaria lista redundante);
//   - quantas partes existem como nome isolado em QUALQUER táxon do catálogo (o termo é usado sozinho pela fonte);
//   - localidade também em lista (não se sabe qual nome vale para qual região).
// A classificação proposta é só uma ordem de revisão; nenhuma classe autoriza dividir sem decisão registrada.
import { readFileSync, readdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";

const SEPARADOR = /[,;/]/;
const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const tipoDe = (nome) => (nome.includes(";") ? "ponto e vírgula" : nome.includes("/") ? "barra" : "vírgula");

// linhas: [{ taxon, nome, idioma, localidade }] do vernacularname.txt; associados: Set de taxonID associados.
export function analisarAgrupados(linhas, associados) {
  const porTaxon = new Map();
  const isolados = new Set();
  for (const l of linhas) {
    if (!porTaxon.has(l.taxon)) porTaxon.set(l.taxon, new Set());
    porTaxon.get(l.taxon).add(norm(l.nome));
    if (!SEPARADOR.test(l.nome)) isolados.add(norm(l.nome));
  }
  return linhas
    .filter((l) => associados.has(l.taxon) && SEPARADOR.test(l.nome))
    .map((l) => {
      const partes = l.nome.split(/\s*[,;/]\s*/).map((p) => p.trim()).filter(Boolean);
      const noTaxon = partes.filter((p) => porTaxon.get(l.taxon).has(norm(p))).length;
      const isoladas = partes.filter((p) => isolados.has(norm(p))).length;
      const localidadeEmLista = /,/.test(l.localidade ?? "");
      const evidencia = isoladas === partes.length ? "completa" : isoladas > 0 ? "parcial" : "nenhuma";
      return {
        taxon: l.taxon, nome: l.nome, idioma: l.idioma || null, localidade: l.localidade || null, separador: tipoDe(l.nome),
        partes: partes.length, partes_no_mesmo_taxon: noTaxon, partes_usadas_isoladas_no_catalogo: isoladas,
        localidade_em_lista: localidadeEmLista, evidencia_interna: evidencia,
        proposta: localidadeEmLista
          ? "manter como recebido: a localidade também é lista e não pode ser repartida entre os nomes"
          : evidencia === "completa"
            ? "candidato a separação, com decisão humana registrada"
            : evidencia === "parcial"
              ? "revisar com documento externo; separar só as partes documentadas"
              : "manter como recebido até haver documento que mostre os nomes separados",
      };
    })
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt") || a.taxon.localeCompare(b.taxon));
}

export function lerVernaculares(zip) {
  const texto = strFromU8(unzipSync(zip, { filter: (f) => f.name === "vernacularname.txt" })["vernacularname.txt"]);
  return texto.split(/\r?\n/).slice(1).filter(Boolean).map((l) => {
    const [taxon, nome, idioma, localidade] = l.split("\t");
    return { taxon, nome, idioma, localidade };
  });
}

const csv = (linhas) => {
  const colunas = Object.keys(linhas[0]);
  const c = (v) => (v === null || v === undefined ? "" : /[",\n;]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [colunas.join(","), ...linhas.map((l) => colunas.map((k) => c(l[k])).join(","))].join("\n") + "\n";
};

if (import.meta.main) {
  const { abrirBancoLocal, RAIZ } = await import("../banco/local.mjs");
  const pasta = join(RAIZ, "dados", "originais", "ctfb");
  const zip = readFileSync(join(pasta, readdirSync(pasta).find((f) => f.endsWith(".zip"))));
  const db = await abrirBancoLocal();
  let associados;
  try {
    await db.exec("begin read only");
    associados = new Set((await db.query("select taxon_id from protegido.associacao_por_nome_cientifico")).rows.map((r) => r.taxon_id));
    await db.exec("rollback");
  } finally {
    await db.close();
  }
  const casos = analisarAgrupados(lerVernaculares(zip), associados);
  const conta = (k) => casos.reduce((m, x) => ((m[x[k]] = (m[x[k]] ?? 0) + 1), m), {});
  console.log(`casos: ${casos.length}`, conta("separador"), conta("evidencia_interna"), `localidade em lista: ${casos.filter((x) => x.localidade_em_lista).length}`);
  const destino = process.argv.includes("--csv") ? process.argv[process.argv.indexOf("--csv") + 1] : null;
  if (destino) await writeFile(destino, csv(casos));
}
