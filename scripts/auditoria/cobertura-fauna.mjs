// Cobertura da fauna (Etapa 2, 07/12/2026). Só leitura. Compara três coisas que a base precisa manter separadas:
//   1. espécie conhecida taxonomicamente   — táxon aceito de rank espécie no CTFB (arquivo original arquivado);
//   2. distribuição declarada em MT          — linha BR-MT do distribution.txt do CTFB (declaração do catálogo, não registro);
//   3. presença na base do Bem-te-vi         — espécie da referência provisória da fauna (GBIF, só espécies com registro
//                                              no recorte do download de 16/11/2026).
// E cruza com as linhas de fauna das listas nacionais (MMA 2026) que ficaram sem espécie na base.
//
// Uso: node scripts/auditoria/cobertura-fauna.mjs [--csv arquivo]   (lista as espécies ameaçadas declaradas em MT e
// ausentes da base). Nada é gravado no banco; nenhum dado é inferido: o binômio só conta quando é de um único táxon
// aceito do CTFB.
import { readFileSync, readdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";

const linhas = (texto) => texto.split(/\r?\n/).slice(1).filter(Boolean).map((l) => l.split("\t"));

// Arquivos do DwC-A do CTFB → binômio aceito único → taxonID; táxons com BR-MT; táxons com nome popular.
export function lerCtfb(arquivos) {
  const binomio = new Map();
  for (const c of linhas(arquivos["taxon.txt"])) {
    // colunas do meta.xml: 18 genus, 20 specificEpithet, 21 infraspecificEpithet, 22 taxonRank, 24 taxonomicStatus
    if (c[22] !== "species" || c[24] !== "accepted" || !c[18] || !c[20] || c[21]) continue;
    const b = `${c[18]} ${c[20]}`;
    binomio.set(b, binomio.has(b) ? null : c[0]);
  }
  const mt = new Set(linhas(arquivos["distribution.txt"]).filter((c) => c[1] === "BR-MT").map((c) => c[0]));
  const comNome = new Set(linhas(arquivos["vernacularname.txt"]).map((c) => c[0]));
  return { binomio, mt, comNome };
}

// faunaBase: nomes das espécies de fauna da base; listaSemEspecie: [{ nome, categoria, lote }] da lista nacional.
export function cruzar({ binomio, mt, comNome }, faunaBase, listaSemEspecie) {
  const aceitos = [...binomio].filter(([, t]) => t);
  const naBase = new Set(faunaBase);
  const ameacadasAusentes = listaSemEspecie
    .map((l) => ({ ...l, taxon_ctfb: binomio.get(l.nome) ?? null }))
    .filter((l) => l.taxon_ctfb && mt.has(l.taxon_ctfb))
    .map((l) => ({ nome: l.nome, categoria_nacional: l.categoria, lote_lista: l.lote, taxon_ctfb: l.taxon_ctfb, nome_popular_no_ctfb: comNome.has(l.taxon_ctfb) }));
  const baseNoCtfb = [...naBase].filter((n) => binomio.get(n));
  return {
    ctfb_especies_aceitas_binomio_unico: aceitos.length,
    ctfb_com_distribuicao_declarada_mt: aceitos.filter(([, t]) => mt.has(t)).length,
    ctfb_mt_com_nome_popular: aceitos.filter(([, t]) => mt.has(t) && comNome.has(t)).length,
    ctfb_mt_ja_na_base: aceitos.filter(([b, t]) => mt.has(t) && naBase.has(b)).length,
    fauna_na_base: naBase.size,
    fauna_na_base_com_aceito_unico_no_ctfb: baseNoCtfb.length,
    fauna_na_base_sem_mt_declarado_no_ctfb: baseNoCtfb.filter((n) => !mt.has(binomio.get(n))).length,
    lista_nacional_fauna_sem_especie: listaSemEspecie.length,
    lista_nacional_sem_especie_aceito_unico_no_ctfb: listaSemEspecie.filter((l) => binomio.get(l.nome)).length,
    ameacadas_declaradas_mt_ausentes_da_base: ameacadasAusentes.sort((a, b) => a.nome.localeCompare(b.nome)),
  };
}

if (import.meta.main) {
  const { abrirBancoLocal, RAIZ } = await import("../banco/local.mjs");
  const pasta = join(RAIZ, "dados", "originais", "ctfb");
  const zip = readFileSync(join(pasta, readdirSync(pasta).find((f) => f.endsWith(".zip"))));
  const nomes = ["taxon.txt", "distribution.txt", "vernacularname.txt"];
  const arquivos = Object.fromEntries(Object.entries(unzipSync(zip, { filter: (f) => nomes.includes(f.name) })).map(([k, v]) => [k, strFromU8(v)]));
  const db = await abrirBancoLocal();
  let fauna, lista;
  try {
    await db.exec("begin read only");
    fauna = (await db.query("select nome from protegido.especie where reino = 'Animalia'")).rows.map((r) => r.nome);
    lista = (
      await db.query(`select r.nome_normalizado as nome, r.categoria, r.lote_id as lote from protegido.avaliacao_nacional_recebida r
                      where r.grupo_lista = 'fauna'
                        and not exists (select 1 from publico.avaliacao_nacional a where a.lote_id = r.lote_id and a.linha_original = r.linha)`)
    ).rows;
    await db.exec("rollback");
  } finally {
    await db.close();
  }
  const r = cruzar(lerCtfb(arquivos), fauna, lista);
  const { ameacadas_declaradas_mt_ausentes_da_base: lista66, ...resumo } = r;
  console.log(resumo);
  console.log(`ameaçadas (lista nacional) declaradas em MT pelo CTFB e ausentes da base: ${lista66.length}`);
  const destino = process.argv.includes("--csv") ? process.argv[process.argv.indexOf("--csv") + 1] : null;
  if (destino) {
    const cab = Object.keys(lista66[0]);
    await writeFile(destino, [cab.join(","), ...lista66.map((l) => cab.map((k) => l[k]).join(","))].join("\n") + "\n");
  }
}
