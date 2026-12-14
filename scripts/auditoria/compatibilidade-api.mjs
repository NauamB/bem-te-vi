// Compatibilidade da API pública atual com cada estado de migração (Etapa 4, diagnóstico, 07/12/2026). Só local:
// bancos PGlite EM MEMÓRIA com as migrações até N e os dados sintéticos de teste; chama cada rota /api/v1 com o papel
// de leitura do site, como o Supabase faria. Nada acessa o banco persistente nem o Supabase.
//
// Uso: node scripts/auditoria/compatibilidade-api.mjs [--json arquivo]
//   Estados: 8 (último estado conhecido do Supabase), 9, 14, 17 (sem CTFB), 18 e 19 (banco local).
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import * as v1 from "../../lib/api/v1.ts";
import { listarMigracoes, RAIZ } from "../banco/local.mjs";

const ESTADOS = [8, 9, 14, 17, 18, 19];

async function bancoAte(todas, n) {
  const db = await PGlite.create({ extensions: { postgis } });
  await db.exec("create role anon nologin; create role authenticated nologin;");
  for (const m of todas.slice(0, n)) await db.exec(m.sql);
  await db.exec(await readFile(join(RAIZ, "tests", "banco", "fixtures", "sinteticos.sql"), "utf8"));
  return db;
}

export async function verificarEstado(todas, n) {
  const db = await bancoAte(todas, n);
  const consultar = async (sql, p = []) => {
    await db.exec("begin read only; set local role bemtevi_leitura");
    try {
      return (await db.query(sql, p)).rows;
    } finally {
      await db.exec("rollback");
    }
  };
  const especie = Number((await db.query("select id from protegido.especie order by id limit 1")).rows[0].id);
  const q = (o) => new URLSearchParams(o);
  const rotas = {
    "GET /api/v1/especies?q=sint": () => v1.rotaEspecies(q({ q: "sint" }), consultar),
    "GET /api/v1/especies/{id}": () => v1.rotaEspecie(String(especie), q({}), consultar),
    "GET /api/v1/ocorrencias?especie": () => v1.rotaOcorrencias(q({ especie: String(especie) }), consultar),
    "GET /api/v1/distribuicao/celulas": () => v1.rotaCelulas(q({}), consultar),
    "GET /api/v1/distribuicao/municipios": () => v1.rotaMunicipios(q({}), consultar),
    "GET /api/v1/territorio/municipios": () => v1.rotaMalha(q({}), consultar),
    "GET /api/v1/indicadores": () => v1.rotaIndicadores(q({}), consultar),
    "GET /api/v1/fontes": () => v1.rotaFontes(q({}), consultar),
  };
  const resultado = { migracoes: n, ultima: todas[n - 1].nome, rotas: {} };
  for (const [nome, chamar] of Object.entries(rotas)) {
    try {
      const r = await chamar();
      const corpo = await r.json();
      resultado.rotas[nome] = { status: r.status, erro: r.status >= 400 ? (corpo.erro?.detalhe ?? corpo.erro?.mensagem ?? null) : null };
      if (nome === "GET /api/v1/especies/{id}" && r.status === 200) {
        const e = corpo.dados.especie;
        resultado.rotas[nome].campos_etapa3 = { classificacao_vigente: e.classificacao_vigente !== null, protecao: e.protecao.length, nomes_anteriores: Array.isArray(e.nomes_anteriores) };
      }
    } catch (erro) {
      resultado.rotas[nome] = { status: "exceção", erro: String(erro?.message ?? erro).slice(0, 200) };
    }
  }
  // Leitura pública da categoria IUCN: nunca deve existir para o papel do site.
  resultado.iucn_legivel = (await db.query("select to_regclass('publico.avaliacao_iucn') is not null and has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as l")).rows[0].l;
  resultado.views_publicas = Number((await db.query("select count(*)::int as n from pg_views where schemaname = 'publico'")).rows[0].n);
  await db.close();
  return resultado;
}

if (import.meta.main) {
  const todas = await listarMigracoes();
  const resultados = [];
  for (const n of ESTADOS) {
    const r = await verificarEstado(todas, n);
    resultados.push(r);
    const falhas = Object.entries(r.rotas).filter(([, x]) => x.status !== 200);
    console.log(`até ${n} (${r.ultima}): ${falhas.length ? falhas.map(([k, x]) => `${k} → ${x.status}: ${x.erro}`).join(" | ") : "todas as rotas 200"}; IUCN legível: ${r.iucn_legivel}; views: ${r.views_publicas}`);
  }
  const destino = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1] : null;
  if (destino) await writeFile(destino, `${JSON.stringify({ gerado_em: new Date().toISOString(), resultados }, null, 2)}\n`);
}
