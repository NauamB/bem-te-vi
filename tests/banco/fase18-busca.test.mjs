// Fase 18: ordem e apresentação da busca de espécies (/api/v1/especies). Banco SINTÉTICO, acrescido de espécies
// fictícias para os casos de ordem: sinônimo × nome aceito, presença de registro e homônimos.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import * as v1 from "../../lib/api/v1.ts";
import { criarBanco } from "./apoio.mjs";

let db;
const consultar = async (sql, p = []) => {
  await db.exec("begin read only; set local role bemtevi_leitura");
  try {
    return (await db.query(sql, p)).rows;
  } finally {
    await db.exec("rollback");
  }
};
const buscar = async (q, extra = {}) => {
  const r = await v1.rotaEspecies(new URLSearchParams({ q, ...extra }), consultar);
  assert.equal(r.status, 200);
  return r.json();
};

before(async () => {
  db = await criarBanco({ sinteticos: true });
  // Espécies fictícias sem registros: "Sinteticus abditus" (vem antes de communis pelo alfabeto), um homônimo de
  // "Sinteticus rarus" com outra autoria e "Aaa sinteticoides", cujo SINÔNIMO "Sinteticus antiquus" casa com "sinteticus".
  await db.exec(`
    insert into protegido.nome_recebido (lote_id, taxon_id, nome, autoria, rank, status, accepted_name_usage_id, familia, genero)
    select l.id, v.taxon_id, v.nome, v.autoria, 'ESPECIE', v.status, v.aceito, 'Sinteticaceae', v.genero
    from protegido.lote l,
      (values ('T90', 'Sinteticus abditus', 'Autor A', 'NOME_ACEITO', null, 'Sinteticus'),
              ('T91', 'Sinteticus rarus', 'Autor Homônimo', 'NOME_ACEITO', null, 'Sinteticus'),
              ('T92', 'Aaa sinteticoides', 'Autor B', 'NOME_ACEITO', null, 'Aaa'),
              ('T93', 'Sinteticus antiquus', 'Autor C', 'SINONIMO', 'T92', 'Sinteticus')) as v(taxon_id, nome, autoria, status, aceito, genero)
    where l.descricao = 'sintetico-taxonomia';
    insert into protegido.especie (nome, familia, genero, lote_id)
    select v.nome, 'Sinteticaceae', v.genero, l.id from protegido.lote l,
      (values ('Sinteticus abditus', 'Sinteticus'), ('Sinteticus rarus', 'Sinteticus'), ('Aaa sinteticoides', 'Aaa')) as v(nome, genero)
    where l.descricao = 'sintetico-taxonomia';
    insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, autoria, rank, status, especie_id, nome_canonico, nome_busca)
    select r.lote_id, r.id, r.taxon_id, r.nome, r.autoria, 'especie', 'aceito', e.id, r.nome, lower(r.nome)
    from protegido.nome_recebido r
    join protegido.especie e on e.nome = r.nome and e.id = (select max(id) from protegido.especie x where x.nome = r.nome)
    where r.taxon_id in ('T90', 'T91', 'T92');
    insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, autoria, rank, status, nome_aceito_id, especie_id, nome_canonico, nome_busca)
    select r.lote_id, r.id, r.taxon_id, r.nome, r.autoria, 'especie', 'sinonimo', a.id, a.especie_id, r.nome, lower(r.nome)
    from protegido.nome_recebido r join protegido.nome_cientifico a on a.taxon_id = 'T92'
    where r.taxon_id = 'T93';
    select protegido.reconstruir_indice_busca();
  `);
});
after(() => db?.close());

describe("busca: ordem dos resultados", () => {
  test("nome aceito antes de sinônimo; com registro antes de sem registro; quantidade de registros não ordena", async () => {
    const r = await buscar("sinteticus");
    const linhas = r.dados.especies.map((e) => [e.nome, e.tipo_encontrado, e.ocorrencias_publicas > 0]);
    assert.deepEqual(linhas, [
      ["Sinteticus communis", "cientifico", true],
      ["Sinteticus rarus", "cientifico", true],
      ["Sinteticus abditus", "cientifico", false],
      ["Sinteticus rarus", "cientifico", false],
      ["Aaa sinteticoides", "sinonimo", false],
    ]);
  });

  test("quantidade de registros não ordena: com mais registros, rarus continua depois de communis", async () => {
    // Registros extras de rarus no conjunto aprovado S1 (cópias de G2, com outro identificador).
    await db.exec(`
      insert into protegido.ocorrencia_recebida (lote_id, conjunto_id, gbif_id, occurrence_id, scientific_name, verbatim_locality, decimal_latitude, decimal_longitude, license)
      select r.lote_id, r.conjunto_id, r.gbif_id || '-extra-' || g, r.occurrence_id || '-extra-' || g, r.scientific_name, r.verbatim_locality, r.decimal_latitude, r.decimal_longitude, r.license
      from protegido.ocorrencia_recebida r, generate_series(1, 10) g where r.gbif_id = 'G2';
      insert into protegido.ocorrencia (recebida_id, fonte_codigo, id_externo, conjunto_id, lote_id, nome_recebido, nome_cientifico_id, conciliacao,
                                        ano, geom, licenca_efetiva, generalizada_na_fonte, removido_na_fonte, url_origem)
      select r.id, o.fonte_codigo, r.gbif_id, o.conjunto_id, o.lote_id, o.nome_recebido, o.nome_cientifico_id, o.conciliacao,
             o.ano, o.geom, o.licenca_efetiva, o.generalizada_na_fonte, o.removido_na_fonte, o.url_origem
      from protegido.ocorrencia o join protegido.ocorrencia_recebida r on r.gbif_id like 'G2-extra-%' where o.id_externo = 'G2';
      insert into protegido.ocorrencia_municipio (ocorrencia_id, municipio_codigo, metodo, edicao_malha)
      select o.id, m.codigo_ibge, 'st_intersects', m.edicao_malha
      from protegido.ocorrencia o join protegido.municipio m on st_intersects(m.geom, o.geom) where o.id_externo like 'G2-extra-%';`);
    const [communis, rarus] = (await buscar("sinteticus")).dados.especies;
    assert.ok(rarus.ocorrencias_publicas > communis.ocorrencias_publicas, `${rarus.ocorrencias_publicas} > ${communis.ocorrencias_publicas}`);
    assert.deepEqual([communis.nome, rarus.nome], ["Sinteticus communis", "Sinteticus rarus"]);
  });

  test("paginação por cursor segue a mesma ordem, sem repetir nem pular", async () => {
    const todas = (await buscar("sinteticus")).dados.especies.map((e) => e.id);
    const vistas = [];
    let apos;
    do {
      const r = await buscar("sinteticus", { limite: "2", ...(apos ? { apos } : {}) });
      vistas.push(...r.dados.especies.map((e) => e.id));
      apos = r.paginacao.proximo;
    } while (apos);
    assert.deepEqual(vistas, todas);
  });

  test("cursor no formato antigo (3 posições) é recusado com 400", async () => {
    const antigo = Buffer.from(JSON.stringify([1, "Sinteticus communis", 1])).toString("base64url");
    const r = await v1.rotaEspecies(new URLSearchParams({ q: "sinteticus", apos: antigo }), consultar);
    assert.equal(r.status, 400);
  });
});

describe("busca: dados para distinguir os resultados", () => {
  test("homônimos trazem a autoria do nome aceito", async () => {
    const rarus = (await buscar("sinteticus rarus")).dados.especies;
    assert.equal(rarus.length, 2);
    assert.deepEqual(rarus.map((e) => e.autoria).sort(), ["Autor Homônimo", "Teste"]);
    assert.notEqual(rarus[0].id, rarus[1].id);
  });

  test("tipo de correspondência: exata, início do nome ou outra palavra", async () => {
    assert.deepEqual((await buscar("sinteticus communis")).dados.especies.map((e) => e.correspondencia), ["exata"]);
    assert.equal((await buscar("sinteticus comm")).dados.especies[0].correspondencia, "inicio");
    const palavra = (await buscar("communis")).dados.especies;
    assert.deepEqual(palavra.map((e) => [e.nome, e.correspondencia]), [["Sinteticus communis", "palavra"]]);
  });
});

describe("Assistente: classificação sem valor", () => {
  test("\"NA\" da referência vira \"não informado\" no fato de identificação", async () => {
    const { montarFatos } = await import("../../lib/assistente/fatos.ts");
    const perfil = {
      especie: {
        id: 1, nome: "Sinteticus communis", grupo: "flora", classificacao: { reino: "Plantae", familia: "NA", genero: "Sinteticus" }, sensivel: false,
        ocorrencias_publicas: 0, municipios_com_registro: 0, nomes_cientificos: [], nomes_populares: [], distribuicao: [], perfil: null,
      },
      referencia: { nome: "[SINTÉTICO]", versao: "1", url: null, termos_de_uso: "CC-BY-4.0", doi: null },
    };
    const [identificacao] = montarFatos(perfil, []);
    assert.match(identificacao.texto, /familia: não informado \(NA na referência\); genero: Sinteticus/);
  });
});
