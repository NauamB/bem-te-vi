// Evidências das fichas com DADOS REAIS: busca e perfil pelas mesmas funções das rotas /api/v1 (lib/api/v1.ts), contra
// uma CÓPIA do banco local (papel de leitura do site, transação só de leitura), já com o enriquecimento
// (lib/conteudo/enriquecimento/especies.json). Grava as respostas do perfil (para as capturas de tela) e um resumo.
// Não acessa o Supabase nem serviço externo.
//
// Uso: node scripts/enriquecimento/evidencias-fichas.mjs <copia-do-banco> <pasta-de-saida>
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import * as v1 from "../../lib/api/v1.ts";

const [banco, saida] = process.argv.slice(2);
if (!banco || !saida) throw new Error("uso: node scripts/enriquecimento/evidencias-fichas.mjs <copia-do-banco> <pasta-de-saida>");
await mkdir(join(saida, "perfis"), { recursive: true });
const db = await PGlite.create({ dataDir: banco, extensions: { postgis } });
const consultar = async (sql, p = []) => {
  await db.exec("begin read only; set local role bemtevi_leitura");
  try { return (await db.query(sql, p)).rows; } finally { await db.exec("rollback"); }
};
const json = async (r) => (await r).json();

const BUSCAS = ["onça-pintada", "Panthera onca", "jatobá", "Hymenaea", "Hymenaea courbaril", "pequi", "ipê-roxo", "Tabebuia impetiginosa", "traíra", "lobo-guará", "buriti", "lambari"];
try {
  const buscas = {};
  const ids = new Set();
  for (const q of BUSCAS) {
    const r = await json(v1.rotaEspecies(new URLSearchParams({ q, limite: "6" }), consultar));
    buscas[q] = (r.dados?.especies ?? []).map((e) => ({ id: e.id, nome: e.nome, grupo: e.grupo, encontrado: `${e.tipo_encontrado}: ${e.nome_encontrado}`, popular: e.nome_popular?.nome ?? null, registros: e.ocorrencias_publicas }));
    for (const e of buscas[q].slice(0, 3)) ids.add(e.id);
  }
  const fichas = [];
  for (const id of ids) {
    const r = await json(v1.rotaEspecie(String(id), new URLSearchParams(), consultar));
    await writeFile(join(saida, "perfis", `${id}.json`), JSON.stringify(r));
    const p = r.dados;
    const c = p.conhecer;
    fichas.push({
      id, nome: p.especie.nome, grupo: p.especie.grupo, sensivel: p.especie.sensivel, registros: p.especie.ocorrencias_publicas,
      popular: (p.especie.nomes_populares.find((n) => n.idioma_iso === "pt") ?? p.especie.nomes_populares[0])?.nome ?? null,
      sinonimos: p.especie.nomes_cientificos.filter((n) => n.status === "sinonimo").length,
      foto: c.imagens[0] ? `${c.imagens[0].fonte} · ${c.imagens[0].licenca} · ${c.imagens[0].autor}` : null,
      fotos: c.imagens.length,
      caracteristicas: { formas: p.especie.perfil?.formas_de_vida ?? [], substrato: p.especie.perfil?.habitats ?? [], modo_de_vida: c.fauna?.modos_de_vida ?? [] },
      habitat: { vegetacao: p.especie.perfil?.vegetacao ?? [], dominios: [...new Set(p.especie.distribuicao.flatMap((d) => d.dominios))], ambiente: c.fauna?.habitats ?? [] },
      descricao: c.descricao ? `${c.descricao.texto.slice(0, 120)}…` : null,
      wikidata: c.wikidata, gbif: c.gbif,
    });
  }
  const resumo = { gerado_em: new Date().toISOString(), banco: "cópia de dados/banco-local, papel bemtevi_leitura, só leitura", buscas, fichas };
  await writeFile(join(saida, "evidencias-fichas.json"), JSON.stringify(resumo, null, 1));
  console.log(JSON.stringify(resumo, null, 1));
} finally {
  await db.close();
}
