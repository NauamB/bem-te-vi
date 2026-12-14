// Garantias do Assistente Bem-te-vi (lib/assistente/). Valem para o provedor por regras de hoje e para qualquer
// provedor futuro (ex.: modelo generativo), que deve passar pelos mesmos testes: só categorias, datas e atos presentes
// nos dados; avaliada não é ameaçada; níveis global, nacional e estadual separados; nenhum risco local deduzido; nenhuma
// ameaça inventada.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { situacaoConservacao } from "../../lib/assistente/conservacao.ts";
import { CONSERVACAO } from "../../lib/assistente/fontes-de-conservacao.ts";
import { presencaEmMatoGrosso, provedorPorRegras } from "../../lib/assistente/regras.ts";
import { PERGUNTAS } from "../../lib/assistente/tipos.ts";

const FONTES = { global: true, nacional: true, estadual: false, ameacas: false };
const g = (categoria, registros, extra = {}) => ({ categoria, categoria_nome: null, avaliada: categoria !== "NE", ameacada: ["CR", "EN", "VU"].includes(categoria), registros, concordancia: "unica", ...extra });
const n = (categoria, taxon, extra = {}) => ({
  categoria, categoria_nome: null, ameacada: ["CR", "CR (PE)", "EN", "VU"].includes(categoria), taxon_avaliado: taxon, metodo_associacao: "nome_exato_aceito",
  nova_inclusao: false, ato_normativo: "[SINTÉTICO] Portaria nº 1/2026", ato_publicado_em: "2026-01-02", versao_fonte: "[SINTÉTICO] versão", ...extra,
});
const base = {
  nome: "[SINTÉTICO] Especie teste",
  grupo: "flora",
  sensivel: false,
  ocorrencias: 9,
  municipios: 2,
  porMunicipio: [
    { nome: "[SINTÉTICO] Município A", registros: 7, registros_so_por_municipio: 1 },
    { nome: "[SINTÉTICO] Município B", registros: 2, registros_so_por_municipio: 0 },
  ],
  dominios: ["Cerrado", "Amazônia"],
  referencia: { nome: "[SINTÉTICO] Referência", versao: "1", termos: "CC-BY-4.0" },
  conservacao: { fontes_carregadas: FONTES, global: [], nacional: [] },
};
const com = (conservacao, extra = {}) => ({ ...base, ...extra, conservacao: { fontes_carregadas: FONTES, global: [], nacional: [], ...conservacao } });
const divergente = (cats) => cats.map(([c, r]) => g(c, r, { concordancia: "divergente" }));
const contextos = {
  "sem nenhuma categoria": base,
  "global LC": com({ global: [g("LC", 10)] }),
  "global NE": com({ global: [g("NE", 4)] }),
  "global divergente": com({ global: divergente([["LC", 95], ["NE", 9]]) }),
  "global EN e nacional VU, sensível": com({ global: [g("EN", 3)], nacional: [n("VU", "[SINTÉTICO] Especie teste")] }, { sensivel: true }),
  "sensível sem categoria pública": com({ global: [g("LC", 2)] }, { sensivel: true }),
  "nacional infraespecífico CR (PE)": com({ nacional: [n("CR (PE)", "[SINTÉTICO] Especie teste var. minor", { metodo_associacao: "nome_exato_infraespecifico", nova_inclusao: true })] }),
  "sem registros": com({}, { ocorrencias: 0, municipios: 0, porMunicipio: [] }),
  "contagens carregando": com({ global: [g("LC", 1)] }, { porMunicipio: null }),
};
const texto = (r) => r.trechos.map((t) => t.texto).join(" ");
const responder = (p, ctx) => provedorPorRegras.responder(p, ctx);
const codigosDoContexto = (ctx) => new Set([...ctx.conservacao.global, ...ctx.conservacao.nacional].map((c) => c.categoria.replace(" (PE)", "")));

describe("situação de conservação", () => {
  test("três níveis, sempre na mesma ordem; estadual sem fonte", () => {
    for (const [rotulo, ctx] of Object.entries(contextos)) {
      const s = situacaoConservacao(ctx.sensivel, ctx.conservacao);
      assert.deepEqual(s.map((x) => x.nivel), ["Global", "Nacional", "Mato Grosso"], rotulo);
      assert.equal(s[2].situacao, "fonte_nao_carregada", rotulo);
      assert.equal(s[0].data, null, `${rotulo}: o registro do GBIF não traz data da avaliação`);
    }
  });

  test("global: categoria única documentada, NE como não avaliada, divergência sem escolha, ausência explícita", () => {
    const [lc] = situacaoConservacao(false, contextos["global LC"].conservacao);
    assert.deepEqual([lc.situacao, lc.categorias.map((c) => c.codigo)], ["categoria_documentada", ["LC"]]);
    assert.match(lc.texto, /Não é uma categoria de ameaça/);
    const [ne] = situacaoConservacao(false, contextos["global NE"].conservacao);
    assert.equal(ne.situacao, "nao_avaliada");
    assert.match(ne.texto, /não significa risco baixo/);
    const [div] = situacaoConservacao(false, contextos["global divergente"].conservacao);
    assert.equal(div.situacao, "divergente");
    assert.deepEqual(div.categorias.map((c) => c.codigo), ["LC", "NE"]);
    assert.match(div.texto, /não escolhe uma/);
    const [nada] = situacaoConservacao(false, base.conservacao);
    assert.deepEqual([nada.situacao, nada.fonte, nada.categorias], ["sem_categoria_publicada", null, []]);
  });

  test("espécie protegida sem categoria de ameaça publicada: a proteção é explicada, nenhuma categoria é inventada", () => {
    const [s] = situacaoConservacao(true, contextos["sensível sem categoria pública"].conservacao);
    assert.deepEqual(s.categorias.map((c) => c.codigo), ["LC"]);
    assert.match(s.texto, /conjuntos de dados ainda não publicados/);
  });

  test("nacional: categoria, ato e data do DOU só quando documentados; 'não consta' não é avaliação", () => {
    const [, nac] = situacaoConservacao(true, contextos["global EN e nacional VU, sensível"].conservacao);
    assert.deepEqual([nac.situacao, nac.ato, nac.data], ["categoria_documentada", "[SINTÉTICO] Portaria nº 1/2026", "2026-01-02"]);
    assert.match(nac.texto, /02\/01\/2026/);
    const [, ausente] = situacaoConservacao(false, base.conservacao);
    assert.deepEqual([ausente.situacao, ausente.ato, ausente.data, ausente.categorias], ["nao_consta", null, null, []]);
    assert.match(ausente.texto, /não constar não é uma avaliação de risco baixo/);
    const [, infra] = situacaoConservacao(false, contextos["nacional infraespecífico CR (PE)"].conservacao);
    assert.match(infra.texto, /táxon infraespecífico/);
    assert.match(infra.texto, /não constava na lista anterior/);
  });
});

describe("provedor por regras", () => {
  test("responde a todas as perguntas, sempre com limites declarados", async () => {
    for (const [rotulo, ctx] of Object.entries(contextos)) {
      for (const p of PERGUNTAS) {
        const r = await responder(p.id, ctx);
        assert.ok(r.trechos.length > 0, `${rotulo}/${p.id}`);
        assert.ok(r.limites.length > 0, `${rotulo}/${p.id}`);
      }
    }
  });

  test("só cita categorias presentes nos dados (CR, EN e VU juntos aparecem apenas como a definição de 'ameaça')", async () => {
    for (const [rotulo, ctx] of Object.entries(contextos)) {
      const permitidas = codigosDoContexto(ctx);
      for (const p of PERGUNTAS) {
        const t = texto(await responder(p.id, ctx)).replace(/CR, EN (ou|e) VU/g, "").replace(/CR \(PE\)/g, "CR");
        for (const sigla of t.match(/\b(EX|EW|RE|CR|EN|VU|NT|LC|DD|NE)\b/g) ?? []) assert.ok(permitidas.has(sigla), `${rotulo}/${p.id}: ${sigla}`);
      }
    }
  });

  test("avaliada não é ameaçada: LC e NE nunca são apresentadas como ameaça", async () => {
    for (const rotulo of ["global LC", "global NE"]) {
      const t = texto(await responder("conservacao", contextos[rotulo]));
      assert.doesNotMatch(t, /É uma categoria de ameaça/, rotulo);
      const significado = texto(await responder("significado", contextos[rotulo]));
      assert.doesNotMatch(significado, /É uma categoria de ameaça/, rotulo);
    }
    assert.match(texto(await responder("significado", contextos["global EN e nacional VU, sensível"])), /EN \(Em Perigo\): .*É uma categoria de ameaça/);
  });

  test("risco em Mato Grosso nunca é deduzido de avaliação global nem nacional", async () => {
    for (const [rotulo, ctx] of Object.entries(contextos)) {
      const r = await responder("risco-local", ctx);
      assert.match(r.trechos.find((t) => t.nivel === "Mato Grosso").texto, /não atribui risco/, rotulo);
      assert.doesNotMatch(texto(r), /(está|é considerada|corre) (em risco|ameaçada) em Mato Grosso/i, rotulo);
    }
    const ameacada = texto(await responder("risco-local", contextos["global EN e nacional VU, sensível"]));
    assert.match(ameacada, /não diz, sozinha, qual é o risco em Mato Grosso/);
    assert.match(ameacada, /não diz qual é o risco especificamente em Mato Grosso/);
  });

  test("ameaças: nenhuma é listada nem atribuída por bioma, e nenhuma fonte é citada", async () => {
    for (const [rotulo, ctx] of Object.entries(contextos)) {
      const r = await responder("ameacas", ctx);
      assert.equal(r.trechos[0].texto, CONSERVACAO.ameacas, rotulo);
      assert.deepEqual(r.fontes, [], rotulo);
    }
    assert.match(texto(await responder("ameacas", contextos["global EN e nacional VU, sensível"])), /não são atribuídas automaticamente/);
  });

  test("datas: só as do DOU presentes nos dados e a da conferência das fontes; ano da avaliação global nunca é inventado", async () => {
    for (const [rotulo, ctx] of Object.entries(contextos)) {
      const permitidas = new Set([CONSERVACAO.verificadoEm, ...ctx.conservacao.nacional.map((x) => x.ato_publicado_em.split("-").reverse().join("/"))]);
      for (const p of PERGUNTAS) {
        const r = await responder(p.id, ctx);
        for (const d of `${texto(r)} ${r.limites.join(" ")}`.match(/\b\d{2}\/\d{2}\/\d{4}\b/g) ?? []) assert.ok(permitidas.has(d), `${rotulo}/${p.id}: ${d}`);
      }
    }
    assert.match(texto(await responder("datas", contextos["global LC"])), /não informa o ano nem o identificador da avaliação/);
  });

  test("divergência global: a resposta mostra todas as categorias e não escolhe uma", async () => {
    const t = texto(await responder("conservacao", contextos["global divergente"]));
    assert.match(t, /LC.*95 registros.*NE.*9 registros/);
    assert.match(t, /não escolhe uma/);
  });

  test("domínios fitogeográficos aparecem como distribuição declarada, nunca como registros", async () => {
    const r = await responder("mato-grosso", base);
    const dominio = r.trechos.find((t) => t.texto.includes("domínios fitogeográficos"));
    assert.match(dominio.texto, /não uma contagem de registros em Mato Grosso/);
    assert.equal(dominio.nivel, undefined);
  });

  test("presença em Mato Grosso usa só as contagens recebidas", () => {
    assert.equal(
      presencaEmMatoGrosso(base),
      "Há 9 registros públicos em 2 municípios. Os municípios com mais registros são [SINTÉTICO] Município A (7), [SINTÉTICO] Município B (2).",
    );
    assert.match(presencaEmMatoGrosso({ ...base, ocorrencias: 0 }), /Não há registro público/);
    assert.equal(presencaEmMatoGrosso({ ...base, porMunicipio: null }), "Há 9 registros públicos em 2 municípios.");
  });

  test("o provedor se identifica como sem IA generativa", () => {
    assert.equal(provedorPorRegras.id, "regras");
    assert.match(provedorPorRegras.descricao, /sem IA generativa/);
  });
});
