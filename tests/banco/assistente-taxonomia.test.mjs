// Assistente Bem-te-vi: identificação, nomes populares e características (temas por regras), com o bloco de taxonomia
// montado do perfil publicado (lib/assistente/taxonomia.ts). Confere que nada é completado nem inventado: campo sem
// valor vira "não informado", ausência de fonte é dita, e a associação por nome científico (CTFB) é declarada.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { classificarPergunta } from "../../lib/assistente/classificar.ts";
import { contextoDoPerfil } from "../../lib/assistente/fatos.ts";
import { conversarPorRegras, responderPorRegras } from "../../lib/assistente/regras.ts";
import { ASSOCIACAO_POR_NOME, registroDoTaxon, taxonomiaDoPerfil, valorTaxonomico } from "../../lib/assistente/taxonomia.ts";
import { responderAssistente } from "../../lib/assistente/servico.ts";
import { criarBanco } from "./apoio.mjs";

const CONSERVACAO = { fontes_carregadas: { global: false, nacional: true, estadual: false, ameacas: false }, global: [], nacional: [] };
// Perfis no formato da API (/api/v1/especies/{id}); marcados [SINTÉTICO].
const perfilFlora = {
  especie: {
    id: 1, nome: "Sinteticus arboreus", grupo: "flora", sensivel: false, ocorrencias_publicas: 3, municipios_com_registro: 1,
    classificacao: { reino: "Plantae", filo: "NA", classe: null, ordem: "[SINTÉTICO] Ordem", familia: "Sinteticaceae", genero: "Sinteticus" },
    nomes_cientificos: [{ nome: "Sinteticus arboreus", autoria: "Teste", status: "aceito" }, { nome: "Sinteticus vetus", autoria: null, status: "sinonimo" }],
    nomes_populares: [{ nome: "[SINTÉTICO] árvore-de-teste", idioma: "PORTUGUES", regiao_do_nome: "MT", natureza: "original", nome_recebido: "[SINTÉTICO] árvore-de-teste", proveniencia: { licenca: "CC-BY-4.0", fonte: "flora-funga-brasil", metodo_associacao: "taxon_id_aceito" } }],
    distribuicao: [{ dominios: ["Cerrado"] }],
    perfil: { formas_de_vida: ["Árvore"], habitats: ["Terrícola"], vegetacao: ["Cerrado (lato sensu)"] },
    conservacao: CONSERVACAO,
  },
  referencia: { nome: "Flora e Funga do Brasil", versao: "v393.433", url: null, termos_de_uso: "CC-BY-4.0. [SINTÉTICO]", doi: "10.15468/1mtkaw" },
};
const perfilFauna = {
  especie: {
    id: 2, nome: "Sinteticus piscis", grupo: "fauna", sensivel: false, ocorrencias_publicas: 0, municipios_com_registro: 0,
    classificacao: { reino: "Animalia", filo: "Chordata", classe: null, ordem: "Characiformes", familia: "Erythrinidae", genero: "Sinteticus" },
    nomes_cientificos: [{ nome: "Sinteticus piscis", autoria: null, status: "aceito" }],
    nomes_populares: [{ nome: "[SINTÉTICO] Peixe-de-teste, Outro-nome", idioma: "Portuguese", regiao_do_nome: "Brazil", natureza: "original", nome_recebido: "[SINTÉTICO] Peixe-de-teste, Outro-nome", proveniencia: { licenca: "CC-BY-4.0", fonte: "ctfb", metodo_associacao: ASSOCIACAO_POR_NOME } }],
    distribuicao: [],
    perfil: null,
    conservacao: CONSERVACAO,
  },
  referencia: { nome: "GBIF Backbone Taxonomy", versao: "2023-08-28", url: null, termos_de_uso: "CC-BY-4.0. [SINTÉTICO]", doi: "10.15468/39omei" },
};
const ctx = (p, municipios = []) => contextoDoPerfil(p, municipios);
const texto = (r) => r.trechos.map((t) => t.texto).join(" ");

describe("bloco de taxonomia do contexto", () => {
  test("'NA' e vazio viram não informado; sinônimos, autoria e nomes com fonte e associação", () => {
    assert.equal(valorTaxonomico("NA"), null);
    assert.equal(valorTaxonomico("  "), null);
    const t = taxonomiaDoPerfil(perfilFlora.especie);
    assert.deepEqual(t.classificacao, { reino: "Plantae", filo: null, classe: null, ordem: "[SINTÉTICO] Ordem", familia: "Sinteticaceae", genero: "Sinteticus" });
    assert.equal(t.autoria, "Teste");
    assert.deepEqual(t.sinonimos, ["Sinteticus vetus"]);
    assert.deepEqual(t.nomesPopulares[0], { nome: "[SINTÉTICO] árvore-de-teste", idioma: "PORTUGUES", regiao: "MT", fonte: "flora-funga-brasil", associacao: "taxon_id_aceito", natureza: "original" });
  });

  test("perfil sem formas de vida, hábitats nem vegetação vira null (não um perfil vazio)", () => {
    assert.equal(taxonomiaDoPerfil({ ...perfilFlora.especie, perfil: { formas_de_vida: [], habitats: [], vegetacao: [] } }).perfil, null);
  });

  test("o contexto montado no servidor (contextoDoPerfil) traz o bloco de taxonomia", () => {
    assert.equal(ctx(perfilFauna).taxonomia.classificacao.familia, "Erythrinidae");
  });
});

describe("temas por regras: identificação, nomes e características", () => {
  test("identificação: nome aceito com autoria, cada nível da classificação e sinônimos, com a fonte", () => {
    const r = responderPorRegras("identificacao", ctx(perfilFlora));
    const t = texto(r);
    assert.match(t, /Nome científico aceito: Sinteticus arboreus Teste\./);
    assert.match(t, /Reino: Plantae; Filo: não informado; Classe: não informado; Ordem: \[SINTÉTICO\] Ordem; Família: Sinteticaceae; Gênero: Sinteticus/);
    assert.match(t, /Sinônimos registrados na referência \(1\): Sinteticus vetus\./);
    assert.deepEqual(r.fontes, ["Flora e Funga do Brasil, versão v393.433"]);
  });

  test("autoria abreviada (terminada em ponto) não ganha ponto duplo", () => {
    const abreviada = { ...perfilFlora, especie: { ...perfilFlora.especie, nomes_cientificos: [{ nome: "Sinteticus arboreus", autoria: "Cambess.", status: "aceito" }, { nome: "Sinteticus vetus Wittm.", autoria: null, status: "sinonimo" }] } };
    const t = texto(responderPorRegras("identificacao", ctx(abreviada)));
    assert.match(t, /Sinteticus arboreus Cambess\. /);
    assert.match(t, /Sinteticus vetus Wittm\.$/);
    assert.doesNotMatch(t, /\.\./);
  });

  test("identificação na fauna: autoria não informada e aviso de referência provisória", () => {
    const r = responderPorRegras("identificacao", ctx(perfilFauna));
    assert.match(texto(r), /autoria não informada pela referência/);
    assert.match(texto(r), /Nenhum sinônimo registrado na referência\./);
    assert.ok(r.limites.some((l) => /referência provisória/.test(l)));
  });

  test("nomes: lista com idioma e região, fonte por extenso e a associação derivada do CTFB declarada", () => {
    const r = responderPorRegras("nomes", ctx(perfilFauna));
    assert.match(texto(r), /\[SINTÉTICO\] Peixe-de-teste, Outro-nome \(Portuguese, Brazil\)/);
    assert.match(texto(r), /Associação derivada: o nome científico desta espécie é idêntico ao de um único táxon aceito do catálogo/);
    assert.deepEqual(r.fontes, ["Catálogo Taxonômico da Fauna do Brasil (JBRJ)"]);
  });

  test("nomes: sem nome popular, diz que não há nas fontes carregadas, sem concluir que não exista", () => {
    const sem = { ...perfilFauna, especie: { ...perfilFauna.especie, nomes_populares: [] } };
    const r = responderPorRegras("nomes", ctx(sem));
    assert.match(texto(r), /Nenhum nome popular está registrado para esta espécie nas fontes carregadas\. Isso não significa que ela não tenha nome popular\./);
    assert.deepEqual(r.fontes, []);
  });

  test("características (flora): formas de vida, hábitats, vegetação e domínios declarados, separados dos registros", () => {
    const r = responderPorRegras("caracteristicas", ctx(perfilFlora, [{ nome: "[SINTÉTICO] Município", registros: 3, registros_so_por_municipio: 0 }]));
    const t = texto(r);
    assert.match(t, /formas de vida: Árvore; hábitats: Terrícola; vegetação: Cerrado \(lato sensu\)/);
    assert.match(t, /Domínios fitogeográficos declarados pela referência: Cerrado\. É a distribuição declarada para o Brasil, não uma contagem de registros\./);
    assert.ok(r.trechos.some((x) => x.nivel === "Mato Grosso" && /Há 3 registros públicos em 1 município/.test(x.texto)));
  });

  test("características (fauna sem perfil e sem registros): diz que a fonte não traz, e ausência de registro não é ausência da espécie", () => {
    const r = responderPorRegras("caracteristicas", ctx(perfilFauna));
    const t = texto(r);
    assert.match(t, /não traz forma de vida, hábitat nem vegetação para esta espécie, e o Bem-te-vi não tem essa informação de outra fonte/);
    assert.match(t, /Para a fauna, nenhuma fonte de características foi carregada/);
    assert.match(t, /Ausência de registro não significa ausência da espécie no estado/);
    assert.doesNotMatch(t, /Árvore|Terrícola|aquátic|rio|lago/i);
  });

  test("sem o bloco de taxonomia no contexto: diz que o dado não está disponível, sem deduzir", () => {
    const semBloco = { ...ctx(perfilFlora), taxonomia: undefined };
    for (const tema of ["identificacao", "nomes", "caracteristicas"]) {
      const r = responderPorRegras(tema, semBloco);
      assert.match(texto(r), /não está disponível nesta conversa/, tema);
      assert.deepEqual(r.fontes, [], tema);
    }
  });
});

describe("perguntas livres: os temas novos são reconhecidos e os antigos não mudam", () => {
  for (const [pergunta, tema] of [
    ["Qual é a família desta espécie?", "identificacao"],
    ["Qual é a classificação taxonômica?", "identificacao"],
    ["Tem sinônimos?", "identificacao"],
    ["Quais são os nomes populares?", "nomes"],
    ["Como ela é chamada no Pantanal?", "nomes"],
    ["Quais são suas características e seu hábitat?", "caracteristicas"],
    ["Ela é uma árvore?", "caracteristicas"],
    ["Onde ela vive?", "caracteristicas"],
    ["Esta espécie está ameaçada?", "conservacao"],
    ["Onde existem registros dessa espécie no estado?", "mato-grosso"],
    ["Por que ela está ameaçada?", "ameacas"],
    ["Existe avaliação específica para Mato Grosso?", "risco-local"],
    ["Qual é sua categoria no Brasil?", "conservacao"],
    // "classificação" sem acento contém "caca": a regra de caça só vale no início da palavra.
    ["A caça ameaça esta espécie?", "ameacas"],
    ["Há caçadores na região?", "ameacas"],
  ]) {
    test(`"${pergunta}" → ${tema}`, () => assert.equal(classificarPergunta(pergunta).id, tema));
  }

  test("conversa por regras sobre a família responde com a classificação, dizendo o tema usado", () => {
    const r = conversarPorRegras("Qual é a família dela?", ctx(perfilFlora));
    assert.match(r.trechos[0].texto, /tema mais próximo.*classificação taxonômica/);
    assert.match(texto(r), /Família: Sinteticaceae/);
  });
});

describe("serviço do Assistente (banco sintético, sem provedor generativo)", () => {
  let db;
  const consultar = async (sql, p = []) => {
    await db.exec("begin read only; set local role bemtevi_leitura");
    try {
      return (await db.query(sql, p)).rows;
    } finally {
      await db.exec("rollback");
    }
  };
  before(async () => {
    db = await criarBanco({ sinteticos: true });
  });
  after(() => db?.close());

  test("pergunta sobre a família: o servidor lê o perfil publicado e responde por regras com a classificação e o sinônimo", async () => {
    const especie = Number((await db.query("select id from protegido.especie where nome = 'Sinteticus communis'")).rows[0].id);
    const r = await responderAssistente(consultar, { especie, pergunta: "Qual é a família desta espécie?", historico: [] }, { generativo: null });
    assert.equal(r.provedor, "regras");
    const t = texto(r.resposta);
    assert.match(t, /Família: Sinteticaceae/);
    assert.match(t, /Gênero: Sinteticus/);
    assert.match(t, /Sinteticus vetus/);
  });
});

// Registro do táxon na própria referência: indicação para o visitante complementar fora do Bem-te-vi. O endereço só
// existe quando a fonte o documenta (Flora e Funga: coluna `references` do taxon.txt; GBIF: speciesKey).
describe("registro do táxon na referência (fonte externa identificada)", () => {
  const comRegistro = (p, codigo, taxon_id) => ({ ...p, especie: { ...p.especie, taxon_id }, referencia: { ...p.referencia, codigo } });

  test("Flora e Funga e GBIF têm endereço documentado; outras referências, id ausente ou não numérico, nenhum", () => {
    assert.deepEqual(registroDoTaxon("flora-funga-brasil", "12"), {
      titulo: "Ficha do táxon na Flora e Funga do Brasil (FB12)",
      url: "http://reflora.jbrj.gov.br/reflora/listaBrasil/FichaPublicaTaxonUC/FichaPublicaTaxonUC.do?id=FB12",
    });
    assert.deepEqual(registroDoTaxon("gbif-taxonomia", "2353372"), { titulo: "Página da espécie no GBIF (2353372)", url: "https://www.gbif.org/species/2353372" });
    assert.equal(registroDoTaxon("ctfb", "123"), null);
    assert.equal(registroDoTaxon("sintetica", "123"), null);
    assert.equal(registroDoTaxon("gbif-taxonomia", null), null);
    assert.equal(registroDoTaxon("gbif-taxonomia", "12/../x"), null);
    assert.equal(registroDoTaxon(undefined, "12"), null);
  });

  test("o contexto leva o registro só quando a referência e o identificador o permitem", () => {
    assert.equal(ctx(comRegistro(perfilFlora, "flora-funga-brasil", "4924")).referencia.registro.url.endsWith("id=FB4924"), true);
    assert.equal(ctx(perfilFlora).referencia.registro, null);
  });

  test("temas da referência indicam o registro; conservação, risco e registros não", () => {
    const c = ctx(comRegistro(perfilFauna, "gbif-taxonomia", "555"));
    for (const tema of ["identificacao", "nomes", "caracteristicas", "fontes"]) {
      assert.deepEqual(responderPorRegras(tema, c).consultar, [{ titulo: "Página da espécie no GBIF (555)", url: "https://www.gbif.org/species/555" }], tema);
    }
    for (const tema of ["conservacao", "risco-local", "mato-grosso", "ameacas", "protecao"]) assert.equal(responderPorRegras(tema, c).consultar, undefined, tema);
    // A indicação não muda o conteúdo: nada da página externa entra na resposta.
    assert.equal(texto(responderPorRegras("caracteristicas", c)), texto(responderPorRegras("caracteristicas", ctx(perfilFauna))));
  });

  test("sem registro documentado, nenhuma indicação externa; a conversa livre preserva a indicação", () => {
    assert.equal(responderPorRegras("identificacao", ctx(perfilFlora)).consultar, undefined);
    const r = conversarPorRegras("Qual é a família?", ctx(comRegistro(perfilFlora, "flora-funga-brasil", "77")));
    assert.match(r.consultar[0].url, /id=FB77$/);
  });
});

describe("serviço: o registro do táxon é indicação ao visitante, nunca fato para o modelo", () => {
  let db;
  const consultar = async (sql, p = []) => {
    await db.exec("begin read only; set local role bemtevi_leitura");
    try {
      return (await db.query(sql, p)).rows;
    } finally {
      await db.exec("rollback");
    }
  };
  before(async () => {
    db = await criarBanco({ sinteticos: true });
  });
  after(() => db?.close());

  test("com provedor generativo (falso, sem rede), a resposta recebe o registro e os fatos enviados não o contêm", async () => {
    const [e] = (await db.query("select id from publico.especie where nome = 'Sinteticus communis'")).rows;
    // A base sintética não usa referência com endereço documentado: a linha da espécie é lida como se viesse do GBIF.
    const comoGbif = async (sql, p) => (await consultar(sql, p)).map((l) => ("referencia_nome" in l ? { ...l, referencia: "gbif-taxonomia", taxon_id: "555" } : l));
    let recebido = null;
    const generativo = {
      id: "falso",
      descricao: "[SINTÉTICO] provedor de teste",
      responder: async () => ({ trechos: [], fontes: [], limites: [] }),
      conversar: async (entrada) => {
        recebido = entrada;
        return { trechos: [{ texto: "[SINTÉTICO] resposta" }], fontes: [], limites: [] };
      },
    };
    const r = await responderAssistente(comoGbif, { especie: Number(e.id), pergunta: "Qual é a família?", historico: [] }, { generativo });
    assert.equal(r.provedor, "falso");
    assert.deepEqual(r.resposta.consultar, [{ titulo: "Página da espécie no GBIF (555)", url: "https://www.gbif.org/species/555" }]);
    assert.doesNotMatch(JSON.stringify(recebido.fatos), /gbif\.org\/species|reflora\.jbrj/);
    // Sem registro documentado (referência sintética), nenhuma indicação.
    const sem = await responderAssistente(consultar, { especie: Number(e.id), pergunta: "Qual é a família?", historico: [] }, { generativo });
    assert.equal(sem.resposta.consultar, undefined);
  });
});
