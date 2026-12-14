// Fase 19: auditoria integrada do percurso público (busca → perfil → mapa → registros → Assistente) sobre o banco
// SINTÉTICO, contrato entre a API real e a API sintética dos testes de navegador, e a busca sem a subconsulta por
// espécie que a deixava lenta.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import * as v1 from "../../lib/api/v1.ts";
import { buscarEspecies } from "../../lib/modulos/taxonomia/busca.ts";
import { auditar } from "../../scripts/auditoria/consistencia.mjs";
import { CELULAS, ESPECIE, MUNICIPIOS, OCORRENCIA, PERFIL } from "../support/api-sintetica.ts";
import { criarBanco } from "./apoio.mjs";

let db;
const consultas = [];
const consultar = async (sql, p = []) => {
  consultas.push(sql);
  await db.exec("begin read only; set local role bemtevi_leitura");
  try {
    return (await db.query(sql, p)).rows;
  } finally {
    await db.exec("rollback");
  }
};
const ids = async () => (await db.query("select id::int8 as id, nome from protegido.especie order by id")).rows.map((r) => ({ id: Number(r.id), nome: r.nome }));
const dados = async (resposta) => {
  assert.equal(resposta.status, 200);
  return (await resposta.json()).dados;
};

before(async () => {
  db = await criarBanco({ sinteticos: true });
});
after(() => db?.close());

describe("auditoria integrada (banco sintético)", () => {
  test("todas as espécies: busca, perfil, mapa, registros, licenças e fatos do Assistente coincidem", async () => {
    const especies = await ids();
    assert.ok(especies.length >= 2);
    const resultado = await auditar(consultar, especies.map((e) => e.id));
    const falhas = resultado.filter((r) => !r.ok);
    assert.deepEqual(falhas, [], falhas.map((f) => `[${f.especie}] ${f.verificacao} ${f.detalhe}`).join("\n"));
    // A auditoria cobre a espécie sensível e o conjunto CC BY-NC aprovado do banco sintético.
    assert.ok(resultado.some((r) => r.verificacao.startsWith("sensível:")));
    assert.ok(resultado.some((r) => r.verificacao.startsWith("Assistente: contagem enviada") && / − [1-9]/.test(r.detalhe)));
  });

  test("a auditoria acusa divergência (contagem do perfil alterada numa consulta adulterada)", async () => {
    const [primeira] = await ids();
    const adulterada = async (sql, p) => {
      const linhas = await consultar(sql, p);
      return /from publico\.especie where id = \$1/.test(sql) ? linhas.map((l) => ({ ...l, ocorrencias_publicas: Number(l.ocorrencias_publicas) + 1 })) : linhas;
    };
    const resultado = await auditar(adulterada, [primeira.id]);
    assert.ok(resultado.some((r) => !r.ok && r.verificacao === "perfil e lista de registros: mesmo total"));
  });
});

describe("busca: desempenho", () => {
  test("a ordem não usa a coluna ocorrencias de publico.especie (subconsulta por espécie)", async () => {
    consultas.length = 0;
    await buscarEspecies(consultar, { termo: "sinteticus", limite: 20 });
    const sql = consultas.join("\n");
    assert.doesNotMatch(sql, /\be\.ocorrencias\b/);
    assert.match(sql, /from publico\.ocorrencia po/);
  });

  test("registros na busca = coluna ocorrencias da view, para todas as espécies", async () => {
    const r = await buscarEspecies(consultar, { termo: "sinteticus", limite: 50 });
    const view = await consultar("select id::int8 as id, ocorrencias::int as n from publico.especie");
    const porId = new Map(view.map((v) => [Number(v.id), Number(v.n)]));
    assert.ok(r.especies.length >= 2);
    for (const e of r.especies) assert.equal(e.ocorrencias_publicas, porId.get(e.id), e.nome);
  });
});

describe("contrato: API sintética dos testes de navegador × API real", () => {
  const chaves = (o) => Object.keys(o).sort();

  test("mesmas chaves em busca, perfil, municípios, células e registros", async () => {
    const [primeira] = await ids();
    const busca = await dados(await v1.rotaEspecies(new URLSearchParams({ q: "sinteticus" }), consultar));
    assert.deepEqual(chaves(ESPECIE), chaves(busca.especies[0]), "busca");
    const perfil = await dados(await v1.rotaEspecie(String(primeira.id), new URLSearchParams(), consultar));
    assert.deepEqual(chaves(PERFIL), chaves(perfil), "perfil");
    assert.deepEqual(chaves(PERFIL.referencia), chaves(perfil.referencia), "perfil.referencia");
    assert.deepEqual(chaves(PERFIL.especie).filter((k) => k !== "conservacao"), chaves(perfil.especie).filter((k) => k !== "conservacao"), "perfil.especie");
    const q = new URLSearchParams({ especie: String(primeira.id) });
    const municipios = await dados(await v1.rotaMunicipios(q, consultar));
    assert.deepEqual(chaves(MUNICIPIOS), chaves(municipios), "municípios (licenças vêm em metadados)");
    assert.deepEqual(chaves(MUNICIPIOS.municipios[0]), chaves(municipios.municipios[0]), "município");
    const celulas = await dados(await v1.rotaCelulas(new URLSearchParams(), consultar));
    assert.deepEqual(chaves(CELULAS), chaves(celulas), "células");
    const ocorrencias = await dados(await v1.rotaOcorrencias(q, consultar));
    const sintetica = chaves(OCORRENCIA(1));
    for (const k of sintetica) assert.ok(k in ocorrencias.ocorrencias[0], `registro: ${k} não existe na API real`);
  });
});

describe("ponte de consulta remota (Fase 20.1), sem rede", () => {
  test("recusa usuário administrador e trata falha de conexão como banco indisponível", async () => {
    const { criarConsultaRemota } = await import("../../scripts/auditoria/consulta-remota.mjs");
    const { ErroBancoIndisponivel } = await import("../../lib/banco/tipos.ts");
    const anterior = process.env.BANCO_LEITURA_URL;
    try {
      process.env.BANCO_LEITURA_URL = "postgresql://postgres.projeto:x@exemplo.invalid:5432/postgres";
      assert.throws(() => criarConsultaRemota(), /nunca um usuário administrador/);
      // Endereço reservado (.invalid): a conexão falha sem sair da máquina; o erro vira ErroBancoIndisponivel (503).
      process.env.BANCO_LEITURA_URL = "postgresql://bemtevi_site.projeto:x@exemplo.invalid:5432/postgres";
      const { consultar, encerrar } = criarConsultaRemota();
      await assert.rejects(consultar("select 1"), (e) => e instanceof ErroBancoIndisponivel && !/x@exemplo/.test(e.message));
      await encerrar();
    } finally {
      if (anterior === undefined) delete process.env.BANCO_LEITURA_URL;
      else process.env.BANCO_LEITURA_URL = anterior;
    }
  });
});
