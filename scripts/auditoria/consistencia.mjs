// Auditoria de consistência do percurso público (Fase 19): busca → perfil → mapa (municípios e células) →
// registros → fatos do Assistente, sempre pelas MESMAS funções das rotas /api/v1 e com uma função de consulta
// recebida de fora (somente leitura). Nada é gravado.
//
// Uso:
//   - testes: auditar(consultar, ids) sobre o banco sintético (tests/banco/fase19-auditoria.test.mjs);
//   - banco local: node scripts/auditoria/consistencia.mjs [ids separados por vírgula]  (PGlite em dados/banco-local);
//   - Supabase: só com autorização explícita (roteiro em docs/operacao/VALIDACAO_REMOTA.md), com o papel de leitura.
//
// Cada verificação devolve { especie, verificacao, ok, detalhe }. Nenhuma tolerância: os números precisam bater.
import * as v1 from "../../lib/api/v1.ts";
import { montarFatos, LICENCAS_PARA_O_MODELO } from "../../lib/assistente/fatos.ts";
import { NOME_CATEGORIA } from "../../lib/assistente/fontes-de-conservacao.ts";

const LICENCAS_VALIDAS = new Set(["CC0-1.0", "CC-BY-4.0", "CC-BY-NC-4.0"]);

async function obter(resposta) {
  const corpo = await resposta.json();
  if (resposta.status !== 200) throw new Error(`HTTP ${resposta.status}: ${JSON.stringify(corpo).slice(0, 200)}`);
  return corpo;
}

// Todas as páginas de /api/v1/ocorrencias?especie=ID.
async function todasAsOcorrencias(consultar, id) {
  const lista = [];
  let apos;
  do {
    const r = await obter(await v1.rotaOcorrencias(new URLSearchParams({ especie: String(id), limite: "100", ...(apos ? { apos } : {}) }), consultar));
    lista.push(...r.dados.ocorrencias);
    apos = r.paginacao.proximo;
  } while (apos);
  return lista;
}

export async function auditarEspecie(consultar, id) {
  const resultado = [];
  const conferir = (verificacao, ok, detalhe = "") => resultado.push({ especie: id, verificacao, ok: Boolean(ok), detalhe });
  const perfil = await obter(await v1.rotaEspecie(String(id), new URLSearchParams(), consultar));
  const e = perfil.dados.especie;
  const rotulo = `${e.nome} (${e.grupo}${e.sensivel ? ", sensível" : ""})`;
  const q = new URLSearchParams({ especie: String(id) });
  const respostaMunicipios = await obter(await v1.rotaMunicipios(q, consultar));
  const municipios = { ...respostaMunicipios.dados, licencas: respostaMunicipios.metadados.licencas };
  const celulas = (await obter(await v1.rotaCelulas(q, consultar))).dados;
  const ocorrencias = await todasAsOcorrencias(consultar, id);

  // Busca pelo nome aceito: a espécie aparece, com o mesmo número de registros do perfil. Espécie SUBSTITUÍDA numa versão
  // nova da referência (Etapa 2.2: o nome aceito passou a sinônimo; id preservado): a busca pelo nome antigo leva à
  // espécie substituta, como sinônimo, e o id antigo não aparece.
  const busca = (await obter(await v1.rotaEspecies(new URLSearchParams({ q: e.nome, limite: "50" }), consultar))).dados.especies;
  const naBusca = busca.find((b) => b.id === e.id);
  const [substituida] = await consultar("select substituta_id::int as substituta from publico.especie_substituida where especie_id = $1", [id]);
  if (substituida) {
    const substituta = busca.find((b) => b.id === substituida.substituta);
    conferir("espécie substituída: a busca pelo nome antigo leva à substituta, como sinônimo", substituta?.tipo_encontrado === "sinonimo", `${e.nome} → ${substituta?.nome ?? "não encontrada"}`);
    conferir("espécie substituída: o id antigo não aparece na busca", !naBusca);
    conferir("espécie substituída: sem registros próprios", e.ocorrencias_publicas === 0, String(e.ocorrencias_publicas));
  } else {
    conferir("busca encontra a espécie pelo nome aceito", naBusca, rotulo);
    conferir("busca e perfil: mesmo número de registros", naBusca?.ocorrencias_publicas === e.ocorrencias_publicas, `${naBusca?.ocorrencias_publicas} × ${e.ocorrencias_publicas}`);
    conferir("busca e perfil: mesmo nome e grupo", naBusca?.nome === e.nome && naBusca?.grupo === e.grupo);
  }

  // Perfil × mapa × lista de registros.
  const somaMunicipios = municipios.municipios.reduce((s, m) => s + m.registros, 0) + municipios.registros_sem_municipio;
  conferir("perfil e mapa por município: mesmo total", somaMunicipios === e.ocorrencias_publicas, `${somaMunicipios} × ${e.ocorrencias_publicas}`);
  conferir("perfil e mapa: mesmo número de municípios", municipios.municipios.filter((m) => m.registros > 0).length === e.municipios_com_registro);
  const somaCelulas = celulas.features.reduce((s, c) => s + c.properties.registros, 0) + celulas.registros_so_por_municipio;
  conferir("perfil e mapa por célula: mesmo total", somaCelulas === e.ocorrencias_publicas, `${somaCelulas} × ${e.ocorrencias_publicas}`);
  conferir("perfil e lista de registros: mesmo total", ocorrencias.length === e.ocorrencias_publicas, `${ocorrencias.length} × ${e.ocorrencias_publicas}`);
  conferir("lista de registros: todos desta espécie", ocorrencias.every((o) => o.especie?.id === e.id));

  // Espécie sensível: nada fora do município.
  if (e.sensivel) {
    conferir("sensível: nenhuma célula", celulas.features.length === 0);
    conferir("sensível: registros só por município, sem data exata nem link", ocorrencias.every((o) => o.protecao === "municipio" && !o.data_evento && !o.url_origem));
  }
  // Registro protegido nunca traz célula nem link.
  conferir("registro só por município: sem link de origem", ocorrencias.filter((o) => o.protecao === "municipio").every((o) => !o.url_origem && !o.celula));

  // Licenças: só as conhecidas, as mesmas na lista e no mapa.
  const licencasLista = new Set(ocorrencias.map((o) => o.licenca));
  conferir("licenças dos registros conhecidas", [...licencasLista].every((l) => LICENCAS_VALIDAS.has(l)), [...licencasLista].join(", "));
  conferir("licenças: mapa e lista coincidem", [...licencasLista].sort().join() === [...municipios.licencas].sort().join(), `${[...licencasLista].sort()} × ${[...municipios.licencas].sort()}`);

  // Conservação: nomes de categoria da tabela do Bem-te-vi.
  for (const c of [...(e.conservacao?.global ?? []), ...(e.conservacao?.nacional ?? [])]) {
    if (NOME_CATEGORIA[c.categoria]) conferir(`categoria ${c.categoria}: nome padronizado`, c.categoria_nome === NOME_CATEGORIA[c.categoria], c.categoria_nome);
  }

  // Assistente: fatos com as contagens filtradas por licença nunca passam do total do perfil e nunca trazem CC BY-NC.
  const doModelo = await (async () => {
    const { distribuicaoPorMunicipio } = await import("../../lib/modulos/mapa/distribuicao.ts");
    return distribuicaoPorMunicipio(consultar, { especie: id, licencas: [...LICENCAS_PARA_O_MODELO] });
  })();
  const fatos = montarFatos(perfil.dados, municipios.municipios, { registros: { municipios: doModelo.municipios, semMunicipio: doModelo.registros_sem_municipio } });
  const totalModelo = doModelo.municipios.reduce((s, m) => s + m.registros, 0) + doModelo.registros_sem_municipio;
  const nc = ocorrencias.filter((o) => o.licenca === "CC-BY-NC-4.0").length;
  conferir("Assistente: contagem enviada = total − registros CC BY-NC", totalModelo === e.ocorrencias_publicas - nc, `${totalModelo} = ${e.ocorrencias_publicas} − ${nc}`);
  conferir("Assistente: categoria IUCN fora dos fatos por padrão", !fatos.some((f) => f.nivel === "Global" && /categoria informada pelo GBIF/.test(f.texto)));
  return resultado;
}

export async function auditar(consultar, ids) {
  const todos = [];
  for (const id of ids) todos.push(...(await auditarEspecie(consultar, id)));
  return todos;
}

// Execução direta sobre o banco local (PGlite), somente leitura.
if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, "/").replace(/^\//, "")}`) {
  const { PGlite } = await import("@electric-sql/pglite");
  const { postgis } = await import("@electric-sql/pglite-postgis");
  const { PASTA_BANCO_LOCAL } = await import("../banco/local.mjs");
  const db = await PGlite.create({ dataDir: PASTA_BANCO_LOCAL, extensions: { postgis } });
  const consultar = async (sql, p = []) => {
    await db.exec("begin read only; set local role bemtevi_leitura");
    try {
      return (await db.query(sql, p)).rows;
    } finally {
      await db.exec("rollback");
    }
  };
  const ids = process.argv[2]?.split(",").map(Number).filter(Boolean) ?? [];
  const resultado = await auditar(consultar, ids);
  for (const r of resultado) console.log(`${r.ok ? "OK  " : "FALHA"} [${r.especie}] ${r.verificacao}${r.detalhe ? ` — ${r.detalhe}` : ""}`);
  const falhas = resultado.filter((r) => !r.ok).length;
  console.log(`\n${resultado.length} verificações, ${falhas} falhas, ${ids.length} espécies.`);
  await db.close();
  process.exitCode = falhas ? 1 : 0;
}
