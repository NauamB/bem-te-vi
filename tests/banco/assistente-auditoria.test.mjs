// Auditoria do Assistente (Fase 17.1): categorias NE e DD, barreira de licença dos dados enviados ao modelo, vínculo
// entre fatos e fontes, dados pessoais e alternância para as regras. fetch do Gemini SIMULADO (nenhuma chamada ao
// Google). Dados SINTÉTICOS.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { situacaoConservacao } from "../../lib/assistente/conservacao.ts";
import { LICENCAS_PARA_O_MODELO, montarFatos, TEXTO_REGISTROS_RETIDOS } from "../../lib/assistente/fatos.ts";
import { NOME_CATEGORIA } from "../../lib/assistente/fontes-de-conservacao.ts";
import { criarProvedorGemini, extrairJson, montarRequisicao, removerDadosPessoais, RespostaReprovada } from "../../lib/assistente/gemini.ts";
import { responderPorRegras } from "../../lib/assistente/regras.ts";
import { responderAssistente } from "../../lib/assistente/servico.ts";
import { PERGUNTAS } from "../../lib/assistente/tipos.ts";
import { criarBanco } from "./apoio.mjs";

const CHAVE = "CHAVE-DE-TESTE-NAO-REAL-456";
const FONTES = { global: true, nacional: true, estadual: false, ameacas: false };
const g = (categoria, registros = 3) => ({ categoria, categoria_nome: null, avaliada: categoria !== "NE", ameacada: ["CR", "EN", "VU"].includes(categoria), registros, concordancia: "unica" });
const nac = (categoria) => ({
  categoria, categoria_nome: null, ameacada: ["CR", "CR (PE)", "EN", "VU"].includes(categoria), taxon_avaliado: "Sinteticus exemplaris", metodo_associacao: "nome_exato_aceito",
  nova_inclusao: false, ato_normativo: "[SINTÉTICO] Portaria nº 1/2026", ato_publicado_em: "2026-01-02", versao_fonte: "[SINTÉTICO]",
});
const perfil = ({ global = [], nacional = [], termos = "CC-BY-4.0", licencaNomes = "CC-BY-4.0" } = {}) => ({
  especie: {
    id: 7, nome: "Sinteticus exemplaris", grupo: "fauna", classificacao: { reino: "Animalia", familia: "Sinteticidae", genero: "Sinteticus" }, sensivel: false,
    ocorrencias_publicas: 9, municipios_com_registro: 2, nomes_cientificos: [{ nome: "Sinteticus exemplaris", status: "aceito" }, { nome: "Sinteticus antiquus", status: "sinonimo" }],
    nomes_populares: [{ nome: "[SINTÉTICO] bicho-exemplo", natureza: "original", nome_recebido: "[SINTÉTICO] bicho-exemplo", idioma: "PORTUGUES", regiao_do_nome: null, proveniencia: { licenca: licencaNomes } }],
    distribuicao: [{ dominios: ["Cerrado"] }], perfil: { formas_de_vida: ["[SINTÉTICO] forma"], habitats: ["[SINTÉTICO] hábitat"], vegetacao: [] },
    conservacao: { fontes_carregadas: FONTES, global, nacional },
  },
  referencia: { nome: "[SINTÉTICO] Referência", versao: "1", url: "https://teste.invalid/referencia", termos_de_uso: termos, doi: null },
});
const MUNICIPIOS = [{ nome: "[SINTÉTICO] Município A", registros: 7, registros_so_por_municipio: 0 }, { nome: "[SINTÉTICO] Município B", registros: 2, registros_so_por_municipio: 0 }];
const REGISTROS = { municipios: MUNICIPIOS, semMunicipio: 0 };
const contextoDe = (p) => ({
  nome: p.especie.nome, grupo: p.especie.grupo, sensivel: false, ocorrencias: 9, municipios: 2, porMunicipio: MUNICIPIOS, dominios: ["Cerrado"],
  referencia: { nome: p.referencia.nome, versao: "1", termos: p.referencia.termos_de_uso }, conservacao: p.especie.conservacao,
});
const textoDe = (r) => [...r.trechos.map((t) => t.texto), ...r.limites].join(" ");
const fatoDe = (fatos, tema) => fatos.find((f) => f.tema === tema);

function gemini(saida, { status = 200, corpo, erroDeRede = false } = {}) {
  const chamadas = [];
  const buscar = async (url, init) => {
    chamadas.push({ url, corpo: JSON.parse(init.body) });
    if (erroDeRede) throw new TypeError("fetch failed");
    const json = corpo ?? { candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(saida) }] } }] };
    return new Response(JSON.stringify(json), { status, headers: { "content-type": "application/json" } });
  };
  return { provedor: criarProvedorGemini({ chave: CHAVE, fetch: buscar }), chamadas };
}
const responderModelo = (p, saida) =>
  gemini(saida).provedor.conversar({ pergunta: "Ela está ameaçada?", historico: [], contexto: { nome: p.especie.nome }, fatos: montarFatos(p, MUNICIPIOS, { incluirIucn: true, registros: REGISTROS }) });

// Afirmações de risco baixo ou de ausência de ameaça (depois de tirar as ressalvas "não significa…", "nem…").
const RISCO_BAIXO = /risco baixo|baixo risco|não está ameaçada|não corre risco|sem risco|fora de perigo|não é uma categoria de ameaça/i;
const semRessalvas = (t) => t.replace(/(não (significa|indica|permite concluir|é possível dizer)|\bnem\b)[^.;:]*/gi, "");

describe("categorias: nomes oficiais em português", () => {
  test("NE, DD, LC, NT, VU, EN e CR com os nomes exigidos, inclusive quando o banco grava outro nome", () => {
    assert.deepEqual(
      ["NE", "DD", "LC", "NT", "VU", "EN", "CR"].map((c) => NOME_CATEGORIA[c]),
      ["Não Avaliada", "Dados Insuficientes", "Pouco Preocupante", "Quase Ameaçada", "Vulnerável", "Em Perigo", "Criticamente em Perigo"],
    );
    const [global] = situacaoConservacao(false, { fontes_carregadas: FONTES, global: [{ ...g("LC"), categoria_nome: "Menos Preocupante" }], nacional: [] });
    assert.match(global.texto, /LC — Pouco Preocupante/);
    assert.equal(global.categorias[0].nome, "Pouco Preocupante");
  });
});

describe("NE nunca é interpretada como risco baixo", () => {
  const p = perfil({ global: [g("NE", 1)], nacional: [nac("VU")] });

  test("regras: nenhuma pergunta apresenta NE como risco baixo ou como 'não ameaçada'", async () => {
    for (const { id } of PERGUNTAS) {
      const t = textoDe(responderPorRegras(id, contextoDe(p)));
      const global = t.match(/[^.]*\bNE\b[^.]*\./g) ?? [];
      for (const frase of global) assert.doesNotMatch(semRessalvas(frase), RISCO_BAIXO, `${id}: ${frase}`);
    }
    const conservacao = textoDe(responderPorRegras("conservacao", contextoDe(p)));
    assert.match(conservacao, /NE — Não Avaliada: ainda não foi avaliada .*não significa risco baixo nem ausência de ameaça/);
    assert.match(conservacao, /não é possível dizer se a espécie está ou não ameaçada/);
    assert.doesNotMatch(conservacao, /NE[^.]*Não é uma categoria de ameaça/);
    assert.match(textoDe(responderPorRegras("risco-local", contextoDe(p))), /NE significa Não Avaliada\. Isso não indica risco baixo/);
  });

  test("caso real de referência (Haasica balzani: NE global, VU nacional) com dados sintéticos de mesmo formato", () => {
    const t = textoDe(responderPorRegras("risco-local", contextoDe(p)));
    assert.doesNotMatch(semRessalvas(t), /risco baixo|não está ameaçada/);
    assert.match(t, /lista nacional oficial reconhece a espécie como ameaçada/);
  });

  test("modelo: NE apresentada como risco baixo é reprovada, inclusive em frase separada", async () => {
    for (const texto of [
      "A categoria global é NE, portanto a espécie não está ameaçada.",
      "Como é NE (Não Avaliada), o risco é baixo.",
      "Na avaliação global, a categoria é NE. Ela não corre risco de extinção.",
    ]) {
      await assert.rejects(responderModelo(p, { trechos: [{ nivel: "Global", texto, fatos: ["F7"] }], limites: [] }), (e) => e instanceof RespostaReprovada && /risco baixo|ausência de ameaça/.test(e.message), texto);
    }
  });

  test("modelo: NE explicada corretamente passa", async () => {
    const r = await responderModelo(p, { trechos: [{ nivel: "Global", texto: "Na avaliação global, a categoria é NE (Não Avaliada): não significa risco baixo nem ausência de ameaça.", fatos: ["F7"] }], limites: [] });
    assert.equal(r.trechos.length, 1);
  });
});

describe("DD nunca é interpretada como ausência de ameaça", () => {
  const p = perfil({ global: [g("DD", 2)] });

  test("regras: DD tem frase própria e nunca 'não é uma categoria de ameaça'", () => {
    const [global] = situacaoConservacao(false, p.especie.conservacao);
    assert.equal(global.situacao, "dados_insuficientes");
    assert.match(global.texto, /DD — Dados Insuficientes: .*não significa ausência de ameaça nem risco baixo.*DD não indica ausência de ameaça/);
    assert.doesNotMatch(global.texto, /Não é uma categoria de ameaça/);
    const local = textoDe(responderPorRegras("risco-local", contextoDe(p)));
    assert.match(local, /DD significa Dados Insuficientes\. Isso não indica risco baixo nem ausência de ameaça/);
    const divergente = situacaoConservacao(false, { ...p.especie.conservacao, global: [g("LC", 5), g("DD", 1)] })[0];
    assert.match(divergente.texto, /DD \(Dados Insuficientes\) não indica risco baixo nem ausência de ameaça/);
  });

  test("modelo: DD como ausência de ameaça é reprovada; 'não há ameaças documentadas' continua permitido", async () => {
    for (const texto of ["Com categoria DD, não há ameaça para a espécie.", "A categoria global é DD, então ela está segura."]) {
      await assert.rejects(responderModelo(p, { trechos: [{ nivel: "Global", texto, fatos: ["F7"] }], limites: [] }), (e) => e instanceof RespostaReprovada && /NE ou DD/.test(e.message), texto);
    }
    const r = await responderModelo(p, { trechos: [{ texto: "Não há ameaças documentadas nas fontes integradas ao Bem-te-vi.", fatos: ["F10"] }], limites: [] });
    assert.equal(r.trechos.length, 1);
  });

  test("modelo: sem LC ou NT nos fatos, 'não está ameaçada' é reprovada mesmo sem citar NE ou DD", async () => {
    await assert.rejects(
      responderModelo(perfil(), { trechos: [{ texto: "A espécie não está ameaçada.", fatos: ["F8"] }], limites: [] }),
      (e) => e instanceof RespostaReprovada && /sem avaliação LC ou NT/.test(e.message),
    );
  });
});

describe("dados enviados ao modelo: barreira de licença", () => {
  test("padrão: só CC0 e CC BY", () => {
    assert.deepEqual([...LICENCAS_PARA_O_MODELO], ["CC0-1.0", "CC-BY-4.0"]);
  });

  test("referência CC BY-NC ou sem termos registrados: classificação, características e domínios não saem; fonte e licença ficam", () => {
    for (const termos of ["CC-BY-NC-4.0. termos sintéticos", null]) {
      const fatos = montarFatos(perfil({ termos }), MUNICIPIOS, { registros: REGISTROS });
      const id = fatoDe(fatos, "identificação");
      assert.match(id.texto, /^Nome científico aceito: Sinteticus exemplaris\. Grupo: fauna\. A classificação.*não é enviado a este modelo/);
      assert.doesNotMatch(id.texto, /Sinteticidae|Sinteticus antiquus/);
      assert.doesNotMatch(JSON.stringify(fatos), /\[SINTÉTICO\] forma|\[SINTÉTICO\] hábitat|Cerrado/);
      assert.equal(id.fonte.titulo, "[SINTÉTICO] Referência, versão 1");
      assert.equal(id.fonte.licenca, termos ? "CC-BY-NC-4.0" : null);
      assert.match(id.texto, termos ? /licença CC-BY-NC-4\.0 da fonte/ : /termos de uso da fonte .* não estão registrados/);
    }
    const autorizados = montarFatos(perfil({ termos: "CC-BY-NC-4.0" }), MUNICIPIOS, { registros: REGISTROS, licencas: [...LICENCAS_PARA_O_MODELO, "CC-BY-NC-4.0"] });
    assert.match(fatoDe(autorizados, "identificação").texto, /Sinteticidae/);
  });

  test("nomes populares sob CC BY-NC não saem sem autorização", () => {
    const f = fatoDe(montarFatos(perfil({ licencaNomes: "CC-BY-NC-4.0" }), MUNICIPIOS, { registros: REGISTROS }), "nomes populares");
    assert.doesNotMatch(f.texto, /bicho-exemplo/);
    assert.match(f.texto, /não são enviados a este modelo/);
    assert.equal(f.fonte.licenca, "CC-BY-NC-4.0");
  });

  test("sem as contagens filtradas por licença, nenhuma contagem de registros sai", () => {
    const f = fatoDe(montarFatos(perfil(), MUNICIPIOS), "registros em Mato Grosso");
    assert.equal(f.texto, TEXTO_REGISTROS_RETIDOS);
    assert.doesNotMatch(f.texto, /\d/);
  });
});

describe("fontes e referências vinculadas aos fatos", () => {
  test("cada fato tem fonte com título e natureza; dado de terceiros enviado tem licença autorizada", () => {
    const fatos = montarFatos(perfil({ global: [g("EN")], nacional: [nac("VU")] }), MUNICIPIOS, { registros: REGISTROS, incluirIucn: true });
    assert.deepEqual(fatos.map((f) => f.id), Array.from({ length: 12 }, (_, i) => `F${i + 1}`));
    for (const f of fatos) {
      assert.ok(f.fonte.titulo, f.id);
      assert.ok(["dado de terceiros", "texto do Bem-te-vi"].includes(f.fonte.natureza), f.id);
      if (f.fonte.natureza === "dado de terceiros") for (const l of f.fonte.licenca.split(", ")) assert.ok(LICENCAS_PARA_O_MODELO.includes(l), `${f.id}: ${l}`);
    }
    assert.equal(fatoDe(fatos, "avaliação nacional").fonte.url, "https://dados.mma.gov.br/pt_BR/dataset/especies-ameacadas");
  });

  test("a requisição leva fonte e licença junto de cada fato; as referências da resposta vêm dos fatos citados", async () => {
    const p = perfil({ nacional: [nac("VU")] });
    const fatos = montarFatos(p, MUNICIPIOS, { registros: REGISTROS });
    const texto = montarRequisicao({ pergunta: "x", historico: [], contexto: { nome: p.especie.nome }, fatos }).contents.at(-1).parts[0].text;
    for (const f of fatos) assert.ok(texto.includes(`[${f.id}] (${f.tema}`) && texto.includes(`fonte: ${f.fonte.titulo}`), f.id);
    assert.match(texto, /\[F8\] \(avaliação nacional; nível Nacional; fonte: Listas Nacionais Oficiais.*licença CC-BY-4\.0\)/);
    const r = await responderModelo(p, { trechos: [{ nivel: "Nacional", texto: "No Brasil, a espécie é VU (Vulnerável) pela lista nacional oficial.", fatos: ["F8"] }, { texto: "Há 9 registros públicos.", fatos: ["F5"] }], limites: [] });
    assert.deepEqual(r.referencias.map((x) => [x.id, x.licenca, x.natureza]), [["F8", "CC-BY-4.0", "dado de terceiros"], ["F5", "CC0-1.0, CC-BY-4.0", "dado de terceiros"]]);
    assert.deepEqual(r.trechos.map((t) => t.fatos), [["F8"], ["F5"]]);
  });
});

describe("integração técnica com o Gemini (simulada)", () => {
  test("partes de raciocínio (thought: true) não entram na resposta; thinkingLevel mínimo é pedido", () => {
    const saida = extrairJson({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "pensando…", thought: true }, { text: '{"trechos":[],"limites":[]}' }] } }] });
    assert.deepEqual(saida, { trechos: [], limites: [] });
    const p = perfil();
    const req = montarRequisicao({ pergunta: "x", historico: [], contexto: { nome: p.especie.nome }, fatos: [] });
    assert.deepEqual(req.generationConfig.thinkingConfig, { thinkingLevel: "minimal" });
  });

  test("dados pessoais digitados saem da pergunta e do histórico antes do envio", () => {
    assert.equal(removerDadosPessoais("meu email é fulano@exemplo.invalid e CPF 123.456.789-09"), "meu email é [dado pessoal removido] e CPF [dado pessoal removido]");
    assert.equal(removerDadosPessoais("liga (65) 99999-1234"), "liga [dado pessoal removido]");
    assert.equal(removerDadosPessoais("Há 120 registros em 2026?"), "Há 120 registros em 2026?");
    const req = montarRequisicao({ pergunta: "fulano@exemplo.invalid pergunta", historico: [{ papel: "visitante", texto: "tel 65999991234" }], contexto: { nome: "x" }, fatos: [] });
    assert.doesNotMatch(JSON.stringify(req), /fulano@|65999991234/);
  });
});

describe("serviço (banco sintético): licença dos registros e alternância para as regras", () => {
  let db;
  const consultar = async (sql, p = []) => {
    await db.exec("begin read only; set local role bemtevi_leitura");
    try {
      return (await db.query(sql, p)).rows;
    } finally {
      await db.exec("rollback");
    }
  };
  const id = async (nome) => Number((await db.query("select id from protegido.especie where nome = $1", [nome])).rows[0].id);
  const contagem = async (especie, licencas) =>
    Number((await consultar("select count(*)::int as n from publico.ocorrencia_celula where especie_id = $1 and licenca_efetiva = any($2::text[])", [especie, licencas]))[0].n);
  before(async () => {
    db = await criarBanco({ sinteticos: true });
  });
  after(() => db?.close());

  test("registros de conjunto CC BY-NC (aprovado) não chegam ao provedor sem autorização; com ela, chegam", async () => {
    const especie = await id("Sinteticus communis");
    const nc = await contagem(especie, ["CC-BY-NC-4.0"]);
    const livres = await contagem(especie, ["CC0-1.0", "CC-BY-4.0"]);
    assert.ok(nc > 0 && livres > 0, "o banco sintético precisa de registros CC BY e CC BY-NC da mesma espécie");
    const enviado = async (config) => {
      const { provedor, chamadas } = gemini({ trechos: [{ texto: "Ok.", fatos: ["F12"] }], limites: [] });
      await responderAssistente(consultar, { especie, pergunta: "Onde há registros?", historico: [] }, { generativo: provedor, ...config });
      return chamadas[0].corpo.contents.at(-1).parts[0].text;
    };
    const padrao = await enviado({});
    assert.match(padrao, new RegExp(`Há ${livres} registros? públicos?`));
    assert.match(padrao, /registros sob outras licenças \(como CC BY-NC\) não são enviados/);
    assert.match(padrao, /\[F5\] \(registros em Mato Grosso; nível Mato Grosso; fonte: Registros de ocorrência do GBIF.*licença CC0-1\.0, CC-BY-4\.0\)/);
    const autorizado = await enviado({ incluirCcByNc: true });
    assert.match(autorizado, new RegExp(`Há ${livres + nc} registros públicos`));
  });

  test("a referência sintética não tem termos registrados: a classificação não sai do servidor", async () => {
    const { provedor, chamadas } = gemini({ trechos: [{ texto: "Ok.", fatos: ["F12"] }], limites: [] });
    await responderAssistente(consultar, { especie: await id("Sinteticus communis"), pergunta: "Qual a família?", historico: [] }, { generativo: provedor });
    assert.match(chamadas[0].corpo.contents.at(-1).parts[0].text, /termos de uso da fonte .* não estão registrados no Bem-te-vi/);
  });

  for (const [rotulo, opcoes, aviso, motivo] of [
    ["falha de rede", { erroDeRede: true }, /indisponível/, /falha de rede/],
    ["cota excedida (429)", { status: 429, corpo: {} }, /indisponível/, /limite de requisições/],
    ["chave recusada (403)", { status: 403, corpo: {} }, /indisponível/, /requisição recusada/],
    ["resposta reprovada na verificação", {}, /não passou na verificação/, /NE/],
  ]) {
    test(`falha do Gemini (${rotulo}): o provedor por regras responde, com aviso, sem expor a chave`, async () => {
      const saida = { trechos: [{ texto: "A categoria é NE, então ela não está ameaçada.", fatos: ["F7"] }], limites: [] };
      const { provedor } = gemini(saida, opcoes);
      const falhas = [];
      const r = await responderAssistente(consultar, { especie: await id("Sinteticus rarus"), pergunta: "Esta espécie está ameaçada?", historico: [] }, { generativo: provedor, incluirIucn: true, registrarFalha: (m) => falhas.push(m) });
      assert.equal(r.provedor, "regras");
      assert.match(r.aviso, aviso);
      assert.ok(r.resposta.trechos.length > 1);
      assert.equal(falhas.length, 1);
      assert.match(falhas[0], motivo);
      assert.ok(!JSON.stringify(r).includes(CHAVE) && !falhas[0].includes(CHAVE));
    });
  }
});
