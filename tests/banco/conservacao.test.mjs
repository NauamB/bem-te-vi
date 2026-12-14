// Fase 16: categoria IUCN (global) e listas nacionais oficiais (MMA) na camada pública. Só dados SINTÉTICOS
// ("Sinteticus *", fontes "teste-sintetico-*"), num banco em memória.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { carregarListas, lerLista } from "../../scripts/ingestao/mma-ameacadas.mjs";
import { sha256 } from "../../scripts/ingestao/manifesto.mjs";
import { auditarBase } from "../../scripts/auditoria/base-taxonomica.mjs";
import { criarBanco } from "./apoio.mjs";

let db;
const comoLeitura = async (sql, p = []) => {
  await db.exec("begin read only; set local role bemtevi_leitura");
  try {
    return (await db.query(sql, p)).rows;
  } finally {
    await db.exec("rollback");
  }
};
const idEspecie = async (nome) => Number((await db.query("select id from protegido.especie where nome = $1 order by id limit 1", [nome])).rows[0].id);
// publico.avaliacao_iucn não tem leitura pública (migração 17, decisão da Fase 20.3): a lógica da view é conferida pelo
// dono do banco; a negação para o papel de leitura tem teste próprio abaixo.
const comoDono = async (sql, p = []) => (await db.query(sql, p)).rows;

// Táxons sintéticos de flora e fauna para a associação com a lista nacional.
async function taxonomiaSintetica() {
  await db.exec(`
    insert into protegido.lote (fonte_codigo, descricao, versao_conector, situacao, concluido_em)
    values ('teste-sintetico-taxonomia', 'sintetico-taxonomia-fase16', 'teste', 'ok', now());`);
  const lote = (await db.query("select id from protegido.lote where descricao = 'sintetico-taxonomia-fase16'")).rows[0].id;
  // [taxon_id, nome, rank, status, espécie aceita (nome), reino]
  const taxons = [
    ["F1", "Sinteticus florens", "especie", "aceito", "Sinteticus florens", "Plantae"],
    ["F2", "Sinteticus herbaceus", "especie", "aceito", "Sinteticus herbaceus", "Plantae"],
    ["F3", "Sinteticus vetustus", "especie", "sinonimo", "Sinteticus herbaceus", "Plantae"],
    ["F4", "Sinteticus frutex", "especie", "aceito", "Sinteticus frutex", "Plantae"],
    ["F5", "Sinteticus frutex var. minor", "variedade", "aceito", "Sinteticus frutex", "Plantae"],
    ["F6", "Sinteticus duplex", "especie", "aceito", "Sinteticus duplex", "Plantae"],
    ["F7", "Sinteticus duplex", "especie", "aceito", "Sinteticus duplex (homônimo)", "Plantae"],
    ["A1", "Sinteticus zoo", "especie", "aceito", "Sinteticus zoo", "Animalia"],
  ];
  for (const [taxon, nome, rank, status, aceita, reino] of taxons) {
    await db.query("insert into protegido.nome_recebido (lote_id, taxon_id, nome, rank, status) values ($1, $2, $3, $4, $5)", [lote, taxon, nome, rank, status]);
    if (status === "aceito" && rank === "especie") {
      await db.query("insert into protegido.especie (nome, familia, genero, lote_id, taxon_id, reino) values ($1, 'Sinteticaceae', 'Sinteticus', $2, $3, $4)", [aceita, lote, taxon, reino]);
    }
  }
  // Nomes aceitos primeiro; o sinônimo aponta o nome aceito da espécie (nome_aceito_id).
  for (const [taxon, nome, rank, status, aceita] of [...taxons].sort((a, b) => (a[3] === "sinonimo") - (b[3] === "sinonimo"))) {
    await db.query(
      `insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, rank, status, especie_id, nome_canonico, nome_busca, nome_aceito_id)
       select $1, r.id, $2, $3, $4, $5, e.id, $3, lower($3),
              case when $5 = 'sinonimo' then (select n.id from protegido.nome_cientifico n where n.especie_id = e.id and n.status = 'aceito' and n.rank = 'especie') end
       from protegido.nome_recebido r, protegido.especie e where r.lote_id = $1 and r.taxon_id = $2 and e.nome = $6`,
      [lote, taxon, nome, rank, status, aceita],
    );
  }
}

// Ocorrências sintéticas com a categoria IUCN informada pelo GBIF.
async function ocorrenciasComCategoria() {
  // [gbif, conjunto, nome, categoria, removido na fonte]
  const linhas = [
    ["I1", "S1", "Sinteticus communis", "LC", false],
    ["I2", "S1", "Sinteticus communis", "LC", false],
    ["I3", "S1", "Sinteticus vetus", "NE", false], // sinônimo de communis, pareado pelo GBIF a outro táxon
    ["I4", "S3", "Sinteticus communis", "VU", false], // conjunto sem revisão: não é publicado
    ["I5", "S1", "Sinteticus rarus", "EN", false],
    ["I6", "S1", "Sinteticus rarus", "CR", true], // removido na fonte: não é publicado
  ];
  for (const [gbif, chave, nome, categoria, removido] of linhas) {
    await db.query(
      `insert into protegido.ocorrencia_recebida (lote_id, conjunto_id, gbif_id, occurrence_id, scientific_name, decimal_latitude, decimal_longitude, license, iucn_red_list_category)
       select l.id, c.id, $1, 'occ-' || $1, $2, '0.5', '0.5', 'teste', $3
       from protegido.lote l, protegido.conjunto_dados c where l.descricao = 'sintetico-ocorrencias' and c.chave_externa = $4`,
      [gbif, nome, categoria, chave],
    );
    await db.query(
      `insert into protegido.ocorrencia (recebida_id, fonte_codigo, id_externo, conjunto_id, lote_id, nome_recebido, nome_cientifico_id, conciliacao, ano, geom, licenca_efetiva, removido_na_fonte, url_origem)
       select r.id, 'teste-sintetico-ocorrencias', r.gbif_id, r.conjunto_id, r.lote_id, r.scientific_name, n.id, 'conciliado', 2020,
              st_setsrid(st_makepoint(0.5, 0.5), 4674), c.licenca, $2, 'https://teste.invalid/' || r.gbif_id
       from protegido.ocorrencia_recebida r join protegido.conjunto_dados c on c.id = r.conjunto_id
       join protegido.nome_cientifico n on n.nome = r.scientific_name
       where r.gbif_id = $1`,
      [gbif, removido],
    );
  }
}

const CSV_FLORA = [
  "Nº;#;Família;Espécie ou Subespécie/Variedade;Categoria de Risco",
  "1; ;Sintéticaceae;Sinteticus florens;EN",
  "2;*;Sintéticaceae;Sinteticus vetustus;VU",
  "3; ;Sintéticaceae;Sinteticus  frutex var. minor ;CR (PE)",
  "4; ;Sintéticaceae;Sinteticus duplex;VU",
  "5; ;Sintéticaceae;Sinteticus zoo;EN",
  "6; ;Sintéticaceae;Sinteticus inexistens;CR",
].join("\r\n");
const bytesFlora = Buffer.from(CSV_FLORA, "latin1");
const manifestoSintetico = (bytes = bytesFlora) => ({
  fonte: { codigo: "teste-sintetico-mma", nome: "[SINTÉTICO] Lista nacional de teste", url: "https://teste.invalid/mma", papel: "conservacao" },
  licenca: "CC-BY-4.0",
  licenca_evidencia: "[SINTÉTICO] teste",
  citacao: "[SINTÉTICO] citação",
  obtido_em: "2026-12-01T00:00:00Z",
  arquivos: [
    {
      nome: "[SINTÉTICO] flora",
      papel: "lista",
      grupo: "flora",
      url: "https://teste.invalid/mma/flora.csv",
      caminho_local: "flora.csv",
      tamanho_bytes: bytes.byteLength,
      sha256: sha256(bytes),
      last_modified_servidor: "teste",
      colunas: { linha: 0, nova_inclusao: 1, familia: 2, nome: 3, categoria: 4 },
      ato_normativo: "[SINTÉTICO] Portaria nº 1/2026",
      ato_publicado_em: "2026-01-02",
    },
  ],
});

before(async () => {
  db = await criarBanco({ sinteticos: true });
  await taxonomiaSintetica();
  await ocorrenciasComCategoria();
  await carregarListas(db, { manifesto: manifestoSintetico(), arquivos: { "flora.csv": bytesFlora } });
});
after(() => db?.close());

describe("categoria IUCN global na camada pública", () => {
  test("só registros publicados (conjunto aprovado, não removido na fonte); categorias divergentes aparecem todas, sem escolha", async () => {
    const communis = await comoDono("select categoria, registros, registros_com_categoria, concordancia, avaliada, ameacada from publico.avaliacao_iucn where especie_id = $1 order by categoria", [await idEspecie("Sinteticus communis")]);
    assert.deepEqual(communis, [
      { categoria: "LC", registros: 2, registros_com_categoria: 3, concordancia: "divergente", avaliada: true, ameacada: false },
      { categoria: "NE", registros: 1, registros_com_categoria: 3, concordancia: "divergente", avaliada: false, ameacada: false },
    ]);
    const rarus = await comoDono("select categoria, categoria_nome, registros, concordancia, avaliada, ameacada from publico.avaliacao_iucn where especie_id = $1", [await idEspecie("Sinteticus rarus")]);
    assert.deepEqual(rarus, [{ categoria: "EN", categoria_nome: "Em Perigo", registros: 1, concordancia: "unica", avaliada: true, ameacada: true }]);
  });

  test("escopo global, fonte e licença identificadas; ano, identificador e versão da avaliação nulos (não informados pelo registro)", async () => {
    const [r] = await comoDono("select * from publico.avaliacao_iucn where especie_id = $1", [await idEspecie("Sinteticus rarus")]);
    assert.equal(r.escopo, "global");
    assert.match(r.fonte, /IUCN Red List.*GBIF/);
    assert.equal(r.doi_fonte, "10.15468/0qnb58");
    assert.equal(r.licenca, "CC-BY-4.0");
    assert.equal(r.identificador_avaliacao, null);
    assert.equal(r.ano_avaliacao, null);
    assert.equal(r.versao_lista, null);
    assert.ok(r.metodo_associacao);
  });

test("sem leitura pública: o papel de leitura recebe permission denied (migração 17)", async () => {    await assert.rejects(comoLeitura("select 1 from publico.avaliacao_iucn limit 1"), /permission denied/);  });
  test("espécie sem categoria nos registros publicados não tem linha (nada é deduzido)", async () => {
    assert.deepEqual(await comoDono("select * from publico.avaliacao_iucn where especie_id = $1", [await idEspecie("Sinteticus florens")]), []);
  });

  test("nomes das categorias", async () => {
    const { rows } = await db.query(
      "select protegido.nome_categoria_conservacao(c) as n from unnest(array['EX','EW','RE','CR (PE)','CR','EN','VU','NT','LC','DD','NE','XX']) with ordinality as t(c, i) order by i",
    );
    assert.deepEqual(rows.map((r) => r.n), [
      "Extinta", "Extinta na Natureza", "Regionalmente Extinta", "Criticamente em Perigo (Possivelmente Extinta)", "Criticamente em Perigo", "Em Perigo",
      "Vulnerável", "Quase Ameaçada", "Menos Preocupante", "Dados Insuficientes", "Não Avaliada", null,
    ]);
  });
});

describe("listas nacionais oficiais (MMA): carga", () => {
  test("leitura em Latin-1, linhas como recebidas, marca de nova inclusão e nome com espaços normalizados", () => {
    const linhas = lerLista(bytesFlora, manifestoSintetico().arquivos[0]);
    assert.equal(linhas.length, 6);
    assert.deepEqual(linhas[0], { linha: 1, nova_inclusao: false, grupo_taxonomico: null, classe: null, ordem: null, familia: "Sintéticaceae", nome: "Sinteticus florens", nome_normalizado: "Sinteticus florens", categoria: "EN" });
    assert.equal(linhas[1].nova_inclusao, true);
    assert.deepEqual([linhas[2].nome, linhas[2].nome_normalizado, linhas[2].categoria], ["Sinteticus  frutex var. minor", "Sinteticus frutex var. minor", "CR (PE)"]);
  });

  test("categoria fora das listas oficiais é recusada", () => {
    const ruim = Buffer.from("Nº;#;Família;Espécie;Categoria\r\n1; ;X;Sinteticus x;LC", "latin1");
    assert.throws(() => lerLista(ruim, manifestoSintetico(ruim).arquivos[0]), /categoria desconhecida "LC"/);
  });

  test("lote com fonte, licença, arquivo original e contagens; carregar de novo não duplica", async () => {
    const { rows } = await db.query(
      `select l.id, l.fonte_codigo, l.recebidos, l.relatorio, ll.licenca, a.sha256, (select count(*)::int from protegido.avaliacao_nacional_recebida r where r.lote_id = l.id) as linhas
       from protegido.lote l join protegido.licenca_do_lote ll on ll.lote_id = l.id join protegido.arquivo_original a on a.lote_id = l.id
       where l.fonte_codigo = 'teste-sintetico-mma'`,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].recebidos, 6);
    assert.equal(rows[0].linhas, 6);
    assert.equal(rows[0].licenca, "CC-BY-4.0");
    assert.equal(rows[0].sha256, sha256(bytesFlora));
    assert.deepEqual(rows[0].relatorio, { por_categoria: { EN: 2, VU: 2, "CR (PE)": 1, CR: 1 }, novas_inclusoes: 1 });
    const relatorio = await carregarListas(db, { manifesto: manifestoSintetico(), arquivos: { "flora.csv": bytesFlora } });
    assert.match(relatorio[0], /já carregado/);
    assert.equal((await db.query("select count(*)::int as n from protegido.avaliacao_nacional_recebida")).rows[0].n, 6);
  });

  test("arquivo diferente do manifesto é recusado", async () => {
    await assert.rejects(carregarListas(db, { manifesto: manifestoSintetico(), arquivos: { "flora.csv": Buffer.from("outro", "latin1") } }), /SHA-256 difere/);
  });

  test("linhas recebidas são somente inserção e invisíveis ao papel do site", async () => {
    await db.exec("begin");
    try {
      await assert.rejects(db.query("update protegido.avaliacao_nacional_recebida set categoria = 'VU'"), /somente inserção/);
    } finally {
      await db.exec("rollback");
    }
    await assert.rejects(comoLeitura("select * from protegido.avaliacao_nacional_recebida"), /permission denied/);
  });
});

describe("listas nacionais oficiais (MMA): associação às espécies", () => {
  const nacional = async (nome) =>
    comoLeitura(
      "select categoria, categoria_nome, ameacada, taxon_avaliado, metodo_associacao, nova_inclusao, ato_normativo, ato_publicado_em::text as publicado, licenca, escopo from publico.avaliacao_nacional where especie_id = $1",
      [await idEspecie(nome)],
    );

  test("nome aceito exato", async () => {
    assert.deepEqual(await nacional("Sinteticus florens"), [
      { categoria: "EN", categoria_nome: "Em Perigo", ameacada: true, taxon_avaliado: "Sinteticus florens", metodo_associacao: "nome_exato_aceito", nova_inclusao: false, ato_normativo: "[SINTÉTICO] Portaria nº 1/2026", publicado: "2026-01-02", licenca: "CC-BY-4.0", escopo: "nacional" },
    ]);
  });

  test("sinônimo exato: associado à espécie aceita, com o nome da lista e o método", async () => {
    const [r] = await nacional("Sinteticus herbaceus");
    assert.deepEqual([r.categoria, r.taxon_avaliado, r.metodo_associacao, r.nova_inclusao], ["VU", "Sinteticus vetustus", "nome_exato_sinonimo", true]);
  });

  test("táxon infraespecífico: a avaliação é da variedade, e isso fica explícito", async () => {
    const [r] = await nacional("Sinteticus frutex");
    assert.deepEqual([r.categoria, r.categoria_nome, r.taxon_avaliado, r.metodo_associacao], ["CR (PE)", "Criticamente em Perigo (Possivelmente Extinta)", "Sinteticus  frutex var. minor", "nome_exato_infraespecifico"]);
  });

  test("nome ambíguo (duas espécies), de outro grupo ou inexistente não é associado", async () => {
    assert.deepEqual(await nacional("Sinteticus duplex"), []);
    assert.deepEqual(await nacional("Sinteticus duplex (homônimo)"), []);
    assert.deepEqual(await nacional("Sinteticus zoo"), []);
    const { rows } = await db.query("select count(distinct especie_id)::int as n from publico.avaliacao_nacional");
    assert.equal(rows[0].n, 3);
  });

  test("a lista nacional não altera a categoria global, e vice-versa", async () => {
    assert.deepEqual(await comoDono("select * from publico.avaliacao_iucn where especie_id = $1", [await idEspecie("Sinteticus florens")]), []);
    assert.deepEqual(await nacional("Sinteticus rarus"), []);
  });
});

describe("API: bloco de conservação do perfil", () => {
  // Estes testes cobrem a categoria IUCN PUBLICADA (PUBLICAR_CATEGORIA_IUCN=sim). O padrão, desligado, está no bloco
  // seguinte (Fase 19). Como a migração 17 retira a leitura pública da view, o grant abaixo SIMULA, só neste banco de
  // teste em memória, a futura migração que a concederia depois da decisão sobre a licença; é revogado ao fim.
  before(async () => {
    process.env.PUBLICAR_CATEGORIA_IUCN = "sim";
    await db.exec("grant select on publico.avaliacao_iucn to bemtevi_leitura");
  });
  after(async () => {
    delete process.env.PUBLICAR_CATEGORIA_IUCN;
    await db.exec("revoke select on publico.avaliacao_iucn from bemtevi_leitura");
  });
  const perfil = async (nome) => {
    const { rotaEspecie } = await import("../../lib/api/v1.ts");
    const consultar = async (sql, p = []) => comoLeitura(sql, p);
    const resposta = await rotaEspecie(String(await idEspecie(nome)), new URLSearchParams(), consultar);
    assert.equal(resposta.status, 200);
    return (await resposta.json()).dados.especie.conservacao;
  };

  test("global e nacional separados, com fonte, ato e data; fontes carregadas declaradas", async () => {
    const rarus = await perfil("Sinteticus rarus");
    assert.deepEqual(rarus.fontes_carregadas, { global: true, nacional: true, estadual: false, ameacas: false });
    assert.equal(rarus.global.length, 1);
    assert.deepEqual([rarus.global[0].categoria, rarus.global[0].ameacada, rarus.global[0].ano_avaliacao, rarus.global[0].identificador_avaliacao], ["EN", true, null, null]);
    assert.deepEqual(rarus.nacional, []);
    const herbaceus = await perfil("Sinteticus herbaceus");
    assert.deepEqual(herbaceus.global, []);
    assert.deepEqual(
      [herbaceus.nacional[0].categoria, herbaceus.nacional[0].taxon_avaliado, herbaceus.nacional[0].metodo_associacao, herbaceus.nacional[0].ato_publicado_em, herbaceus.nacional[0].licenca],
      ["VU", "Sinteticus vetustus", "nome_exato_sinonimo", "2026-01-02", "CC-BY-4.0"],
    );
  });

  test("divergência global chega à API com todas as categorias", async () => {
    const communis = await perfil("Sinteticus communis");
    assert.deepEqual(communis.global.map((x) => [x.categoria, x.registros, x.concordancia]), [["LC", 2, "divergente"], ["NE", 1, "divergente"]]);
  });
});

describe("API: categoria IUCN não publicada por padrão (Fase 19)", () => {
  test("sem PUBLICAR_CATEGORIA_IUCN, o perfil não consulta avaliacao_iucn e declara a fonte global como não carregada", async () => {
    const { rotaEspecie } = await import("../../lib/api/v1.ts");
    const { situacaoConservacao } = await import("../../lib/assistente/conservacao.ts");
    delete process.env.PUBLICAR_CATEGORIA_IUCN;
    const sqls = [];
    const consultar = async (sql, p = []) => {
      sqls.push(sql);
      return comoLeitura(sql, p);
    };
    const resposta = await rotaEspecie(String(await idEspecie("Sinteticus rarus")), new URLSearchParams(), consultar);
    assert.equal(resposta.status, 200);
    const c = (await resposta.json()).dados.especie.conservacao;
    assert.deepEqual([c.fontes_carregadas.global, c.global], [false, []]);
    assert.ok(!sqls.some((s) => /avaliacao_iucn/.test(s)), "não consulta a view (inexistente no Supabase)");
    const [global] = situacaoConservacao(false, c);
    assert.equal(global.situacao, "fonte_nao_carregada");
    assert.match(global.texto, /não é publicada pelo Bem-te-vi.*Isso não indica risco baixo/);
    assert.doesNotMatch(global.texto, /Nenhum registro publicado do GBIF traz categoria/);
  });
});

// Etapa 2: a auditoria da base (scripts/auditoria/base-taxonomica.mjs) confere escopo, procedência e marca de ameaça.
describe("auditoria da conservação", () => {
  test("nenhuma falha de conservação: escopos separados, ato e data na nacional, fonte e DOI na global, ameaça só em CR/EN/VU", async () => {
    const r = await auditarBase(async (sql, p = []) => (await db.query(sql, p)).rows);
    for (const v of r.verificacoes.filter((x) => x.grupo === "conservacao" && x.nivel === "falha")) assert.equal(v.situacao, "ok", `${v.id}: ${JSON.stringify(v.amostra)}`);
    const linhas = r.verificacoes.find((x) => x.id === "C08");
    const recebidas = Number((await db.query("select count(*) from protegido.avaliacao_nacional_recebida")).rows[0].count);
    const associadas = Number((await db.query("select count(distinct (lote_id, linha_original)) from publico.avaliacao_nacional")).rows[0].count);
    assert.equal(linhas.total, recebidas - associadas);
  });
});
