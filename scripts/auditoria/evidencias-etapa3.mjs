// Evidências da Etapa 3 com os DADOS REAIS do banco local (só leitura, papel de leitura do site): busca, perfil (ficha),
// mapa (municípios e células) e Assistente por regras, pelas mesmas funções das rotas /api/v1. Nada é gravado no banco.
//
// Uso: node scripts/auditoria/evidencias-etapa3.mjs [--json arquivo]
import { writeFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import * as v1 from "../../lib/api/v1.ts";
import { contextoDoPerfil } from "../../lib/assistente/fatos.ts";
import { responderPorRegras } from "../../lib/assistente/regras.ts";
import { PASTA_BANCO_LOCAL } from "../banco/local.mjs";

const db = await PGlite.create({ dataDir: PASTA_BANCO_LOCAL, extensions: { postgis } });
const consultar = async (sql, p = []) => {
  await db.exec("begin read only; set local role bemtevi_leitura");
  try {
    return (await db.query(sql, p)).rows;
  } finally {
    await db.exec("rollback");
  }
};
const json = async (resposta) => (await resposta).json();
const buscar = async (q) =>
  (await json(v1.rotaEspecies(new URLSearchParams({ q, limite: "5" }), consultar))).dados.especies.map((e) => ({
    id: e.id, nome: e.nome, encontrado: `${e.tipo_encontrado}: ${e.nome_encontrado}`, origem: e.origem_nome, registros: e.ocorrencias_publicas,
  }));
async function ficha(id) {
  const p = (await json(v1.rotaEspecie(String(id), new URLSearchParams(), consultar))).dados;
  const e = p.especie;
  const q = new URLSearchParams({ especie: String(id) });
  const municipios = (await json(v1.rotaMunicipios(q, consultar))).dados;
  const celulas = (await json(v1.rotaCelulas(q, consultar))).dados;
  const ctx = contextoDoPerfil(p, municipios.municipios);
  return {
    id: e.id, nome: e.nome, grupo: e.grupo,
    classificacao_vigente: e.classificacao_vigente && { referencia: e.classificacao_vigente.referencia, versao: e.classificacao_vigente.referencia_versao, provisoria: e.classificacao_vigente.provisoria, familia: e.classificacao_vigente.classificacao.familia, familia_anterior: e.classificacao_vigente.familia_na_referencia_anterior, autoria: e.classificacao_vigente.autoria },
    sinonimos: e.nomes_cientificos.filter((n) => n.status === "sinonimo").length,
    nomes_populares: e.nomes_populares.slice(0, 8).map((n) => `${n.nome} (${n.proveniencia.fonte} ${n.proveniencia.versao ?? ""})`),
    registros_publicos: e.ocorrencias_publicas,
    mapa: { municipios_com_registro: municipios.municipios.filter((m) => m.registros > 0).length, celulas: celulas.features.length, so_por_municipio: celulas.registros_so_por_municipio },
    distribuicao_declarada: e.distribuicao_declarada.map((d) => `${d.uf} (${d.natureza}, ${d.fonte} ${d.versao_fonte})`),
    conservacao: { nacional: e.conservacao.nacional.map((n) => `${n.categoria} (${n.ato_normativo})`), global_publicada: e.conservacao.global.length },
    sensivel: e.sensivel,
    protecao: e.protecao.map((x) => `${x.escopo}${x.categoria_nacional ? ` ${x.categoria_nacional}` : ""} → ${x.nivel_divulgacao}`),
    substituicao: e.substituicao,
    assistente_onde: responderPorRegras("mato-grosso", ctx).trechos.map((t) => t.texto),
  };
}
const idDe = async (nome) => Number((await db.query("select id from protegido.especie where nome = $1 order by id limit 1", [nome])).rows[0]?.id);

try {
  const evidencias = {
    gerado_em: new Date().toISOString(),
    banco: "dados/banco-local (persistente), papel bemtevi_leitura, transação só de leitura",
    buscas: {
      "onça-pintada": await buscar("onça-pintada"),
      "onca pintada": await buscar("onca pintada"),
      "ONÇA PINTADA": await buscar("ONÇA PINTADA"),
      "Panthera onca": await buscar("Panthera onca"),
      "lobo guara": await buscar("lobo guara"),
      "traíra": await buscar("traíra"),
      "Pleurophora anomala (nome substituído)": await buscar("Pleurophora anomala"),
      "Moenkhausia cosmops (nome antigo do GBIF, candidato pendente)": await buscar("Moenkhausia cosmops"),
      "Bario cosmops (aceito do CTFB, candidata não efetivada)": await buscar("Bario cosmops"),
    },
    fichas: {
      "Panthera onca (nova do CTFB, sem registro, VU nacional)": await ficha(await idDe("Panthera onca")),
      "Caryocar brasiliense (pequi, com registros)": await ficha(await idDe("Caryocar brasiliense")),
      "Hoplias malabaricus (fauna, correspondência exata no CTFB)": await ficha(await idDe("Hoplias malabaricus")),
      "Moenkhausia cosmops (GBIF provisória; candidata pendente)": await ficha(await idDe("Moenkhausia cosmops")),
      "Pleurophora anomala (substituída)": await ficha(3852),
      "Astyanax xavante (candidata pendente: segue provisória)": await ficha(await idDe("Astyanax xavante")),
    },
  };
  // Nome científico alternativo documentado: um sinônimo do CTFB de espécie nova do recorte MT (o primeiro em ordem).
  const [sinonimo] = (await db.query(
    `select n.nome_canonico from protegido.nome_cientifico n join protegido.lote l on l.id = n.lote_id
     where l.fonte_codigo = 'ctfb' and n.status = 'sinonimo' and n.rank = 'especie' and n.especie_id is not null order by n.nome_canonico limit 1`)).rows;
  evidencias.buscas[`${sinonimo.nome_canonico} (sinônimo do CTFB)`] = await buscar(sinonimo.nome_canonico);
  // Espécie protegida só pela lista nacional, com registros (efeito da regra v1 no mapa).
  const [protegida] = (await db.query(
    `select o.especie_id as id from publico.ocorrencia o
     where exists (select 1 from publico.protecao_especie p where p.especie_id = o.especie_id and p.escopo = 'nacional')
       and not exists (select 1 from publico.protecao_especie p where p.especie_id = o.especie_id and p.escopo = 'global')
     group by 1 order by count(*) desc limit 1`)).rows;
  evidencias.fichas["protegida só pela lista nacional (a com mais registros)"] = await ficha(Number(protegida.id));
  const destino = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1] : null;
  if (destino) await writeFile(destino, `${JSON.stringify(evidencias, null, 2)}\n`);
  console.log(JSON.stringify(evidencias, null, 2));
} finally {
  await db.close();
}
