// Linha de base da consulta de espécies (Fase 12.1.1) sobre a amostra REAL de tests/banco/fixtures/amostra-busca/
// (recorte da Flora e Funga do Brasil v393.433 e da classificação do GBIF; ver manifesto.json). A amostra é carregada
// pelo mesmo carregador da produção e consultada pela mesma função da rota /api/v1/especies, como bemtevi_leitura,
// em transação READ ONLY. Sem rede, sem banco local, sem Supabase.
//
// Dois tipos de teste:
// - "hoje": o comportamento ATUAL, inclusive os defeitos já comprovados. Passam agora; quando uma correção mudar
//   o comportamento, o teste correspondente deve ser trocado pelo esperado (a Fase 12.1.2 já trocou os de hífen,
//   espaço e busca por palavra).
// - "esperado" (todo): o comportamento desejado, com a fase que o entrega. Falham hoje e o node:test os relata como
//   todo, sem reprovar a suíte.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { strToU8, zipSync } from "fflate";
import * as v1 from "../../lib/api/v1.ts";
import { carregarFloraFunga, lerPacoteFloraFunga, MANIFESTO } from "../../scripts/ingestao/flora-funga.mjs";
import { aplicarRegras } from "../../scripts/banco/regras-nome-popular.mjs";
import { aplicarTratamentos, ARQUIVO_TRATAMENTOS } from "../../scripts/banco/tratamentos-nome-popular.mjs";
import { lerManifesto } from "../../scripts/ingestao/manifesto.mjs";
import { chaveBusca, normalizarBusca } from "../../scripts/ingestao/texto.mjs";
import { PASTA_AMOSTRA, sha256Lf } from "../../scripts/testes/amostra-busca.mjs";
import { criarBanco } from "./apoio.mjs";

let db;
let manifestoAmostra;
const consultar = async (texto, parametros = []) => {
  await db.exec("begin read only; set local role bemtevi_leitura");
  try {
    return (await db.query(texto, parametros)).rows;
  } finally {
    await db.exec("rollback");
  }
};

// Primeira página da busca (limite máximo da rota, 50), como a rota a devolve.
async function buscar(q, grupo) {
  const resposta = await v1.rotaEspecies(new URLSearchParams({ q, ...(grupo ? { grupo } : {}), limite: "50" }), consultar);
  assert.equal(resposta.status, 200);
  return (await resposta.json()).dados;
}
const nomes = (dados) => dados.especies.map((e) => e.nome).sort();

// Classificação de fauna gravada como em scripts/ingestao/gbif.mjs (fonte, lote, nome recebido, espécie, nome tratado,
// índice de busca).
async function carregarFauna(texto) {
  const [cabecalho, ...linhas] = texto.trim().split(/\r?\n/).map((l) => l.split("\t"));
  const registros = linhas.map((l) => Object.fromEntries(cabecalho.map((c, i) => [c, l[i] || null])));
  await db.transaction(async (tx) => {
    await tx.query(
      `insert into protegido.fonte (codigo, nome, papel, url, nota_publica) values ('gbif-taxonomia', 'GBIF Backbone Taxonomy (classificação atribuída pelo GBIF)',
       'taxonomia', 'https://doi.org/10.15468/39omei', 'Referência provisória: classificação atribuída pelo GBIF às ocorrências (GBIF Backbone Taxonomy). Não é o catálogo taxonômico oficial brasileiro.')`,
    );
    const lote = (
      await tx.query(
        `insert into protegido.lote (fonte_codigo, descricao, filtros, doi, citacao, versao_fonte, versao_conector, obtido_em)
         values ('gbif-taxonomia', 'Amostra de testes: classificação do GBIF para espécies do download de fauna', '{}', '10.15468/39omei',
                 'GBIF Secretariat (2023). GBIF Backbone Taxonomy. Checklist dataset https://doi.org/10.15468/39omei', '2023-08-28', 'gbif@1', now()) returning id`,
      )
    ).rows[0].id;
    for (const r of registros) {
      await tx.query(
        `insert into protegido.nome_recebido (lote_id, taxon_id, nome, rank, status, reino, filo, classe, ordem, familia, genero)
         values ($1, $2, $3, 'SPECIES', 'ACCEPTED', $4, $5, $6, $7, $8, $9)`,
        [lote, r.speciesKey, r.species, r.kingdom, r.phylum, r.class, r.order, r.family, r.genus],
      );
    }
    await tx.query(
      `insert into protegido.especie (nome, familia, genero, lote_id, taxon_id, reino, filo, classe, ordem)
       select nome, familia, genero, lote_id, taxon_id, reino, filo, classe, ordem from protegido.nome_recebido where lote_id = $1`,
      [lote],
    );
    await tx.query(
      `insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, rank, status, nome_canonico, nome_busca, especie_id)
       select n.lote_id, n.id, n.taxon_id, n.nome, 'especie', 'aceito', n.nome, lower(n.nome), e.id
       from protegido.nome_recebido n join protegido.especie e on e.lote_id = n.lote_id and e.taxon_id = n.taxon_id
       where n.lote_id = $1`,
      [lote],
    );
    await tx.query("select protegido.reconstruir_indice_busca()");
  });
}

before(async () => {
  manifestoAmostra = JSON.parse(await readFile(join(PASTA_AMOSTRA, "manifesto.json"), "utf8"));
  const arquivosFlora = {};
  for (const nome of Object.keys(manifestoAmostra.arquivos).filter((f) => f.startsWith("flora-funga/"))) {
    arquivosFlora[nome.slice("flora-funga/".length)] = strToU8(await readFile(join(PASTA_AMOSTRA, nome), "utf8"));
  }
  const manifestoFlora = await lerManifesto(MANIFESTO);
  db = await criarBanco();
  await carregarFloraFunga(db, { manifesto: { ...manifestoFlora, descricao: `${manifestoFlora.descricao} — amostra de testes` }, ...lerPacoteFloraFunga(zipSync(arquivosFlora)) });
  await carregarFauna(await readFile(join(PASTA_AMOSTRA, "fauna-gbif-taxonomia.tsv"), "utf8"));
});
after(() => db?.close());

describe("amostra real: integridade e proveniência", () => {
  test("cada arquivo confere com o SHA-256 do manifesto (fim de linha LF)", async () => {
    for (const [nome, hash] of Object.entries(manifestoAmostra.arquivos)) {
      assert.equal(sha256Lf(await readFile(join(PASTA_AMOSTRA, nome), "utf8")), hash, nome);
    }
  });

  test("manifesto registra fonte, versão, licença, citação, data de obtenção e original", () => {
    for (const f of manifestoAmostra.fontes) {
      for (const campo of ["nome", "versao", "doi", "licenca", "citacao", "obtido_em", "alteracao"]) assert.ok(f[campo], `${f.nome}: ${campo}`);
      assert.match(f.original.sha256, /^[0-9a-f]{64}$/);
      assert.equal(f.licenca, "CC-BY-4.0");
    }
    assert.equal(manifestoAmostra.fontes[0].versao, "v393.433");
  });

  test("a amostra carrega flora e fauna pelo caminho real", async () => {
    const { rows } = await db.query("select e.nome, l.fonte_codigo from protegido.especie e join protegido.lote l on l.id = e.lote_id order by 1");
    assert.ok(rows.some((r) => r.nome === "Caryocar brasiliense" && r.fonte_codigo === "flora-funga-brasil"));
    assert.ok(rows.some((r) => r.nome === "Hoplias malabaricus" && r.fonte_codigo === "gbif-taxonomia"));
  });
});

describe("índice de busca: segurança (Fase 12.1.2)", () => {
  for (const sql of [
    "select * from protegido.indice_busca limit 1",
    "select protegido.chave_busca('x')",
    "select protegido.reconstruir_indice_busca()",
  ]) {
    test(`bemtevi_leitura não pode: ${sql}`, async () => {
      await db.exec("begin read only; set local role bemtevi_leitura");
      try {
        await assert.rejects(db.query(sql), /permission denied/);
      } finally {
        await db.exec("rollback");
      }
    });
  }

  test("o índice é derivado: reconstruído, tem o mesmo conteúdo", async () => {
    const conteudo = "select md5(string_agg(concat_ws('|', especie_id, tipo, texto, chave, posicao, sufixo), ',' order by especie_id, tipo, texto, posicao)) as h, count(*)::int as n from protegido.indice_busca";
    const antes = (await db.query(conteudo)).rows[0];
    await db.exec("select protegido.reconstruir_indice_busca()");
    assert.deepEqual((await db.query(conteudo)).rows[0], antes);
    assert.ok(antes.n > 100);
  });
});

describe("hífen e espaço (Fase 12.1.2)", () => {
  for (const q of ["ipê-roxo", "ipe-roxo", "ipe roxo", "IPÊ_ROXO", "ipe – roxo"]) {
    test(`'${q}' encontra as duas espécies de Handroanthus`, async () => {
      const d = await buscar(q);
      assert.equal(d.termo, "ipe roxo");
      assert.deepEqual(nomes(d), ["Handroanthus heptaphyllus", "Handroanthus impetiginosus"]);
      assert.equal(d.total, 2);
      assert.ok(d.especies.every((e) => e.tipo_encontrado === "popular"));
    });
  }
});

describe("busca por início de palavra (Fase 12.1.2)", () => {
  test("'roxo' encontra as seis espécies da amostra com a palavra roxo no nome popular", async () => {
    // batatão-roxo, ipe-roxo (2), bacuparí-cipó-roxo, trevo-roxo, lambari-roxo (conferidos no vernacularname.txt da amostra).
    const d = await buscar("roxo");
    assert.deepEqual(nomes(d), ["Distimake aegyptius", "Handroanthus heptaphyllus", "Handroanthus impetiginosus", "Peritassa hatschbachii", "Scutellaria agrestis", "Tradescantia zebrina"]);
    assert.equal(d.total, 6);
    assert.ok(d.especies.every((e) => e.tipo_encontrado === "popular"));
  });

  test("termo de várias palavras a partir do meio do nome: 'cipo roxo' encontra bacuparí-cipó-roxo", async () => {
    const d = await buscar("cipo roxo");
    assert.deepEqual(d.especies.map((e) => [e.nome, e.nome_encontrado]), [["Peritassa hatschbachii", "bacuparí-cipó-roxo"]]);
  });

  test("o meio de uma palavra não é encontrado: 'oxo' não acha 'roxo'", async () => {
    assert.equal((await buscar("oxo")).total, 0);
  });
});

describe("ordem dos resultados (Fase 12.1.2)", () => {
  // 0 = chave exata, 1 = início do nome, 2 = início de outra palavra; desempate pelo nome científico.
  const correspondencia = (termo, encontrado) => {
    const chave = chaveBusca(encontrado);
    return chave === termo ? 0 : chave.startsWith(termo) ? 1 : 2;
  };
  const conferirOrdem = (d) => {
    const ordem = d.especies.map((e) => [correspondencia(d.termo, e.nome_encontrado), e.nome]);
    const ordenado = [...ordem].sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
    assert.deepEqual(ordem, ordenado);
    return ordem;
  };

  test("'pequi': as correspondências exatas vêm antes das parciais, em ordem alfabética", async () => {
    const ordem = conferirOrdem(await buscar("pequi"));
    assert.deepEqual(ordem.filter(([c]) => c === 0).map(([, n]) => n), ["Caryocar brasiliense", "Caryocar pallidum", "Caryocar villosum", "Terminalia glabrescens"]);
    assert.ok(ordem.some(([c]) => c === 1));
    assert.equal(ordem.length, 11);
  });

  test("nome científico exato vem antes dos que só começam igual", async () => {
    const d = await buscar("Handroanthus impetiginosus");
    assert.equal(d.especies[0].nome, "Handroanthus impetiginosus");
    assert.equal(d.especies[0].tipo_encontrado, "cientifico");
    conferirOrdem(d);
  });

  test("paginação segue a mesma ordem, sem repetir nem pular espécies", async () => {
    const vistos = [];
    let apos = null;
    for (let i = 0; i < 10; i++) {
      const resposta = await v1.rotaEspecies(new URLSearchParams({ q: "pequi", limite: "3", ...(apos ? { apos } : {}) }), consultar);
      const corpo = await resposta.json();
      vistos.push(...corpo.dados.especies.map((e) => e.nome));
      apos = corpo.paginacao.proximo;
      if (!apos) break;
    }
    assert.deepEqual(vistos, (await buscar("pequi")).especies.map((e) => e.nome));
  });
});

describe("mínimo de três letras", () => {
  for (const q of ["ip", "i-p", "---", " a  b ", "i.p"]) {
    test(`'${q}' é recusado (400, parâmetro q)`, async () => {
      const resposta = await v1.rotaEspecies(new URLSearchParams({ q }), consultar);
      assert.equal(resposta.status, 400);
      assert.equal((await resposta.json()).erro.parametro, "q");
    });
  }

  test("'ipe' (três letras) é aceito", async () => {
    assert.ok((await buscar("ipe")).total >= 2);
  });
});

describe("busca científica continua funcionando", () => {
  test("gênero: 'Handroanthus' encontra as duas espécies pelo nome científico", async () => {
    const d = await buscar("Handroanthus");
    assert.deepEqual(nomes(d), ["Handroanthus heptaphyllus", "Handroanthus impetiginosus"]);
    assert.ok(d.especies.every((e) => e.tipo_encontrado === "cientifico"));
  });

  test("início do epíteto: 'Caryocar bras' encontra Caryocar brasiliense", async () => {
    assert.deepEqual((await buscar("Caryocar bras")).especies.map((e) => [e.nome, e.tipo_encontrado]), [["Caryocar brasiliense", "cientifico"]]);
  });

  test("epíteto sozinho: 'brasiliense' encontra Caryocar brasiliense (início de palavra)", async () => {
    assert.ok(nomes(await buscar("brasiliense")).includes("Caryocar brasiliense"));
  });

  test("'pequi' encontra Caryocar brasiliense, por nome popular", async () => {
    const d = await buscar("pequi");
    const pequi = d.especies.find((e) => e.nome === "Caryocar brasiliense");
    assert.equal(pequi.tipo_encontrado, "popular");
    assert.equal(d.total, d.especies.length);
  });
});

describe("chave em JavaScript = chave em SQL (Fase 12.1.2)", () => {
  // SQL sobre o texto cru e sobre o nome_busca gravado na carga (normalizarBusca), que é o que o índice usa.
  async function conferir(textos) {
    const { rows } = await db.query(
      "select t.texto, protegido.chave_busca(t.texto) as sql_cru, protegido.chave_busca(($2::text[])[t.i]) as sql_carga from unnest($1::text[]) with ordinality as t(texto, i)",
      [textos, textos.map((t) => normalizarBusca(t))],
    );
    const diferentes = rows.filter((r) => r.sql_cru !== chaveBusca(r.texto) || r.sql_carga !== chaveBusca(r.texto));
    assert.deepEqual(diferentes, []);
    return rows.length;
  }

  test("todos os nomes científicos e populares da amostra", async () => {
    const pasta = join(PASTA_AMOSTRA, "flora-funga");
    const textos = [];
    for (const [arquivo, coluna] of [["taxon.txt", "scientificName"], ["vernacularname.txt", "vernacularName"]]) {
      const [cabecalho, ...linhas] = (await readFile(join(pasta, arquivo), "utf8")).split(/\r?\n/).filter(Boolean).map((l) => l.split("\t"));
      const i = cabecalho.indexOf(coluna);
      textos.push(...linhas.map((l) => l[i]).filter(Boolean));
    }
    assert.ok((await conferir(textos)) > 120);
  });

  test("casos de borda: hífens tipográficos, espaço não separável, barra, ponto, sublinhado, acento decomposto", async () => {
    await conferir(["Ipê–Roxo", "Ipê—roxo", "ipê‑roxo", "Ipê Roxo", "A/B_C.D", "  --  ", "Pau-d'arco", "Pequí", "é", "São  João.", "Ñandú", "x−y"]);
  });

  test("cada letra de U+00C0 a U+024F", async () => {
    const letras = [];
    for (let c = 0xc0; c <= 0x24f; c++) letras.push(`a${String.fromCodePoint(c)}b`);
    await conferir(letras);
  });
});

describe("fauna: nomes populares", () => {
  test("hoje: o nome científico encontra a fauna", async () => {
    const d = await buscar("Astyanax bimaculatus");
    assert.deepEqual(d.especies.map((e) => [e.nome, e.grupo, e.tipo_encontrado]), [["Astyanax bimaculatus", "fauna", "cientifico"]]);
  });

  test("hoje: 'lambari' só encontra uma planta (homônimo na Flora e Funga); nenhum animal", async () => {
    const d = await buscar("lambari");
    assert.ok(d.total >= 1);
    assert.ok(d.especies.every((e) => e.grupo === "flora"));
    assert.equal((await buscar("lambari", "fauna")).total, 0);
  });

  test("hoje: 'traíra' não encontra nada", async () => {
    assert.equal((await buscar("traíra")).total, 0);
  });

  test("esperado: 'lambari' encontra Astyanax bimaculatus", { todo: "esta amostra não carrega o CTFB; coberto com dados reais em tests/banco/ctfb.test.mjs" }, async () => {
    assert.ok(nomes(await buscar("lambari", "fauna")).includes("Astyanax bimaculatus"));
  });

  test("esperado: 'traíra' encontra Hoplias malabaricus", { todo: "esta amostra não carrega o CTFB; coberto com dados reais em tests/banco/ctfb.test.mjs" }, async () => {
    assert.ok(nomes(await buscar("traíra", "fauna")).includes("Hoplias malabaricus"));
  });
});

describe("homônimo entre grupos", () => {
  test("hoje: 'tuiuiu' devolve só uma planta (Cayaponia tayuya), sem nenhum aviso de grupo", async () => {
    const d = await buscar("tuiuiu");
    assert.deepEqual(d.especies.map((e) => [e.nome, e.grupo, e.tipo_encontrado]), [["Cayaponia tayuya", "flora", "popular"]]);
    assert.equal(d.grupos, undefined);
  });

  test("esperado: a resposta informa a contagem por grupo, para o aviso de homônimo", { todo: "Fase 12.1.6 (homônimos)" }, async () => {
    const d = await buscar("tuiuiu");
    assert.deepEqual(d.grupos, { flora: 1 });
  });
});

describe("nomes inválidos e genéricos", () => {
  test("sem regras aplicadas, 'desconhecido' aparece como nome popular de 3 espécies da amostra", async () => {
    const d = await buscar("desconhecido");
    assert.equal(d.total, 3);
    assert.ok(d.especies.every((e) => e.tipo_encontrado === "popular" && e.nome_encontrado === "desconhecido"));
  });

  test("o original 'desconhecido' fica preservado em protegido.nome_popular_recebido", async () => {
    const { rows } = await db.query("select count(*)::int as n from protegido.nome_popular_recebido where nome_busca = 'desconhecido'");
    assert.equal(rows[0].n, 3);
  });

  test("com a decisão aprovada em dados/referencias/regras-nome-popular.json, 'desconhecido' sai da consulta pública", async () => {
    const antes = await originais();
    await emTransacao(async () => {
      await aplicarRegras(db, { transacaoAberta: true });
      assert.equal((await buscarNaTransacao("desconhecido")).total, 0);
      assert.equal(await contarPublico("desconhecido"), 0);
      assert.equal((await buscarNaTransacao("eucalipto")).total, 3);
      assert.deepEqual(await originais(), antes);
    });
  });

  test("nome genérico 'eucalipto' continua encontrando as espécies (deve se manter após as exclusões)", async () => {
    const d = await buscar("eucalipto");
    assert.equal(d.total, 3);
    assert.ok(d.especies.every((e) => e.tipo_encontrado === "popular"));
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Pacote 2: qualidade e proveniência dos nomes populares.
// Os testes que gravam regras rodam numa transação desfeita no fim: a amostra volta ao estado original.

async function emTransacao(fn) {
  await db.exec("begin");
  try {
    return await fn();
  } finally {
    await db.exec("rollback");
  }
}
// Consulta como o site, dentro da transação aberta por emTransacao.
const consultarNaTransacao = async (texto, parametros = []) => {
  await db.exec("set role bemtevi_leitura");
  try {
    return (await db.query(texto, parametros)).rows;
  } finally {
    await db.exec("reset role");
  }
};
async function buscarNaTransacao(q) {
  const resposta = await v1.rotaEspecies(new URLSearchParams({ q, limite: "50" }), consultarNaTransacao);
  return (await resposta.json()).dados;
}
async function propor(alvo, valor, motivo = "marcador_sem_nome") {
  const { rows } = await db.query(
    `insert into protegido.regra_nome_popular (alvo, chave, nome_popular_id, motivo, evidencia, proposta_por)
     values ($1, $2, $3, $4, 'teste automatizado', 'teste') returning id`,
    [alvo, alvo === "chave" ? valor : null, alvo === "registro" ? valor : null, motivo],
  );
  return rows[0].id;
}
const decidir = (regra, situacao) =>
  db.query("insert into protegido.decisao_regra_nome_popular (regra_id, situacao, decidido_por, justificativa) values ($1, $2, 'teste', 'teste automatizado')", [regra, situacao]);
const reconstruir = () => db.exec("select protegido.reconstruir_indice_busca()");
const originais = async () =>
  (await db.query("select count(*)::int as n, md5(string_agg(concat_ws('|', id, lote_id, taxon_id, nome, idioma, localidade, nome_busca), ',' order by id)) as h from protegido.nome_popular_recebido")).rows[0];
const nomesPopularesPublicos = async (especie) =>
  (await consultarNaTransacao("select nome from publico.nome_popular where especie_id = (select id from publico.especie where nome = $1) order by nome", [especie])).map((r) => r.nome);
const contarPublico = async (nome) => (await consultarNaTransacao("select count(*)::int as n from publico.nome_popular where nome = $1", [nome]))[0].n;

describe("nomes populares: preservação dos originais (Pacote 2)", () => {
  test("todo nome do vernacularname.txt da amostra está em protegido.nome_popular_recebido, como recebido", async () => {
    const [cabecalho, ...linhas] = (await readFile(join(PASTA_AMOSTRA, "flora-funga", "vernacularname.txt"), "utf8")).split(/\r?\n/).filter(Boolean).map((l) => l.split("\t"));
    const c = (nome) => cabecalho.indexOf(nome);
    // O carregador só tira espaços das pontas do nome (vernacularName.trim()); o resto é gravado como veio.
    const doArquivo = linhas.filter((l) => l[c("vernacularName")]).map((l) => [l[c("id")], l[c("vernacularName")].trim(), l[c("language")] ?? "", l[c("locality")] ?? ""].join("|")).sort();
    const { rows } = await db.query("select taxon_id, nome, idioma, localidade from protegido.nome_popular_recebido");
    const doBanco = rows.map((r) => [r.taxon_id, r.nome, r.idioma ?? "", r.localidade ?? ""].join("|")).sort();
    assert.equal(doBanco.length, 107);
    assert.deepEqual(doBanco, doArquivo);
  });

  test("os originais não podem ser alterados nem apagados", async () => {
    await emTransacao(async () => {
      await assert.rejects(db.query("update protegido.nome_popular_recebido set nome = 'x' where nome = 'desconhecido'"), /somente inserção/);
    });
    await emTransacao(async () => {
      await assert.rejects(db.query("delete from protegido.nome_popular_recebido where nome = 'desconhecido'"), /somente inserção/);
    });
  });
});

describe("nomes populares: proveniência (Pacote 2)", () => {
  test("a API devolve a proveniência completa de cada nome popular (Caryocar brasiliense)", async () => {
    const { rows } = await db.query("select id, taxon_id from protegido.especie where nome = 'Caryocar brasiliense'");
    const manifesto = await lerManifesto(MANIFESTO);
    const resposta = await v1.rotaEspecie(String(rows[0].id), new URLSearchParams(), consultar);
    assert.equal(resposta.status, 200);
    const populares = (await resposta.json()).dados.especie.nomes_populares;
    assert.ok(populares.some((p) => p.nome === "pequi"));
    for (const p of populares) {
      assert.deepEqual(Object.keys(p).sort(), ["idioma", "idioma_iso", "natureza", "nome", "nome_recebido", "proveniencia", "regiao_do_nome", "tratamento"]);
      assert.equal(p.nome_recebido, p.nome);
      assert.equal(p.natureza, "original");
      assert.equal(p.tratamento, null);
      assert.deepEqual(
        { ...p.proveniencia, lote: typeof p.proveniencia.lote },
        { lote: "number", fonte: "flora-funga-brasil", versao: "v393.433", licenca: "CC-BY-4.0", citacao: manifesto.citacao, taxon_id_fonte: rows[0].taxon_id, metodo_associacao: "taxon_id_aceito" },
      );
      if (p.idioma === "PORTUGUES") assert.equal(p.idioma_iso, "pt");
    }
  });

  test("idioma ISO: os seis valores da Flora e Funga e null para o que não está mapeado", async () => {
    const { rows } = await db.query(
      "select protegido.idioma_iso(i) as iso from unnest(array['PORTUGUES','INGLES','ESPANHOL','FRANCES','HOLANDES','KAXINAWA','LATIM',null]) with ordinality as t(i, n) order by n",
    );
    assert.deepEqual(rows.map((r) => r.iso), ["pt", "en", "es", "fr", "nl", "cbs", null, null]);
  });

  test("nome sem região: regiao_do_nome nulo e a proveniência continua completa", async () => {
    const semRegiao = await emTransacao(() =>
      consultarNaTransacao("select nome, fonte_codigo, versao_fonte, licenca, citacao, taxon_id_fonte, metodo_associacao from publico.nome_popular where regiao_do_nome is null"),
    );
    assert.ok(semRegiao.length > 0);
    for (const r of semRegiao) assert.ok(r.fonte_codigo && r.versao_fonte && r.licenca && r.citacao && r.taxon_id_fonte && r.metodo_associacao, r.nome);
  });

  test("nome sem idioma (registro sintético, desfeito no fim): idioma e idioma_iso nulos, proveniência completa", async () => {
    await emTransacao(async () => {
      await db.query(
        `insert into protegido.nome_popular_recebido (lote_id, taxon_id, nome, idioma, localidade, nome_busca)
         select lote_id, taxon_id, '[SINTÉTICO] sem idioma', null, null, '[sintetico] sem idioma' from protegido.especie where nome = 'Caryocar brasiliense'`,
      );
      const [r] = await consultarNaTransacao("select idioma, idioma_iso, regiao_do_nome, licenca, fonte_codigo from publico.nome_popular where nome = '[SINTÉTICO] sem idioma'");
      assert.deepEqual(r, { idioma: null, idioma_iso: null, regiao_do_nome: null, licenca: "CC-BY-4.0", fonte_codigo: "flora-funga-brasil" });
    });
  });

  test("a view pública expõe só as colunas previstas (sem id interno nem chave de carga)", async () => {
    const { rows } = await db.query("select column_name from information_schema.columns where table_schema = 'publico' and table_name = 'nome_popular' order by ordinal_position");
    assert.deepEqual(rows.map((r) => r.column_name), [
      "especie_id", "nome", "idioma", "regiao_do_nome", "idioma_iso", "nome_recebido", "lote_id", "fonte_codigo", "versao_fonte", "citacao", "licenca",
      "taxon_id_fonte", "metodo_associacao", "natureza", "idioma_recebido", "regiao_recebida", "tipos_tratamento", "especime_testemunho",
      "anotacao_linguistica", "justificativa_tratamento", "fonte_tratamento", "referencia_tratamento", "tratamento_decidido_em",
    ]);
  });
});

describe("nomes populares: regras de exclusão (Pacote 2)", () => {
  test("sem regra aprovada nada é excluído (regra só proposta, ou rejeitada)", async () => {
    await emTransacao(async () => {
      const regra = await propor("chave", "desconhecido");
      await reconstruir();
      assert.equal((await buscarNaTransacao("desconhecido")).total, 3);
      await decidir(regra, "rejeitada");
      await reconstruir();
      assert.equal((await buscarNaTransacao("desconhecido")).total, 3);
      assert.equal(await contarPublico("desconhecido"), 3);
    });
  });

  test("regra por chave aprovada: o nome sai da view pública e da busca; originais intactos; eucalipto e ipê-roxo continuam", async () => {
    const antes = await originais();
    await emTransacao(async () => {
      await decidir(await propor("chave", "desconhecido"), "aprovada");
      await reconstruir();
      assert.equal((await buscarNaTransacao("desconhecido")).total, 0);
      assert.equal(await contarPublico("desconhecido"), 0);
      assert.equal((await buscarNaTransacao("eucalipto")).total, 3);
      assert.deepEqual(nomes(await buscarNaTransacao("ipe roxo")), ["Handroanthus heptaphyllus", "Handroanthus impetiginosus"]);
      assert.deepEqual(await originais(), antes);
    });
  });

  test("regra revogada depois de aprovada: o nome volta", async () => {
    await emTransacao(async () => {
      const regra = await propor("chave", "desconhecido");
      await decidir(regra, "aprovada");
      await decidir(regra, "revogada");
      await reconstruir();
      assert.equal((await buscarNaTransacao("desconhecido")).total, 3);
    });
  });

  test("regra por registro aprovada: só aquele registro sai; os outros nomes e espécies continuam", async () => {
    await emTransacao(async () => {
      const { rows } = await db.query(
        "select p.id from protegido.nome_popular_recebido p join protegido.especie e on e.lote_id = p.lote_id and e.taxon_id = p.taxon_id where e.nome = 'Caryocar brasiliense' and p.nome = 'pequi'",
      );
      assert.equal(rows.length, 1);
      const antes = await nomesPopularesPublicos("Caryocar brasiliense");
      await decidir(await propor("registro", rows[0].id, "outro"), "aprovada");
      await reconstruir();
      assert.deepEqual(await nomesPopularesPublicos("Caryocar brasiliense"), antes.filter((n) => n !== "pequi"));
      const d = await buscarNaTransacao("pequi");
      assert.ok(!d.especies.some((e) => e.nome === "Caryocar brasiliense" && e.nome_encontrado === "pequi"));
      assert.equal(d.especies.find((e) => e.nome === "Caryocar villosum")?.nome_encontrado, "pequi");
    });
  });

  test("a chave da regra precisa estar normalizada; regras e decisões não podem ser alteradas", async () => {
    await emTransacao(async () => {
      await assert.rejects(propor("chave", "Desconhecido"), /check/);
    });
    await emTransacao(async () => {
      const regra = await propor("chave", "desconhecido");
      await assert.rejects(db.query("update protegido.regra_nome_popular set motivo = 'outro' where id = $1", [regra]), /somente inserção/);
    });
    await emTransacao(async () => {
      const regra = await propor("chave", "desconhecido");
      await decidir(regra, "aprovada");
      await assert.rejects(db.query("delete from protegido.decisao_regra_nome_popular where regra_id = $1", [regra]), /somente inserção/);
    });
  });

  for (const objeto of ["regra_nome_popular", "decisao_regra_nome_popular", "regra_nome_popular_vigente", "licenca_do_lote"]) {
    test(`bemtevi_leitura não lê protegido.${objeto}`, async () => {
      await emTransacao(async () => {
        await db.exec("set local role bemtevi_leitura");
        await assert.rejects(db.query(`select * from protegido.${objeto} limit 1`), /permission denied/);
      });
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Camada de nomes populares tratados (migrações 20261201120000 e 20261201130000).
// Os registros reais da amostra são os mesmos do banco local (4499, 10031, 17105 e 17893), com outros ids: os
// tratamentos do arquivo versionado são aplicados com conferirId: false, sempre numa transação desfeita no fim.

const idOriginal = async (nome) => Number((await db.query("select id from protegido.nome_popular_recebido where nome = $1", [nome])).rows[0].id);
async function proporTratamento(original, { tipos = ["separacao_de_citacao"], nomes = [{ nome: "Mororó", especime_testemunho: "B. Pickel 221" }] } = {}) {
  const id = (
    await db.query(
      `insert into protegido.tratamento_nome_popular (nome_popular_id, tipos, justificativa, fonte_documental, proposta_por)
       values ($1, $2, 'teste automatizado', 'teste automatizado', 'teste') returning id`,
      [original, tipos],
    )
  ).rows[0].id;
  for (const [i, n] of nomes.entries()) {
    await db.query(
      `insert into protegido.nome_popular_tratado (tratamento_id, ordem, nome, idioma, regiao, especime_testemunho, anotacao_linguistica)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [id, i + 1, n.nome, n.idioma ?? null, n.regiao ?? null, n.especime_testemunho ?? null, n.anotacao_linguistica ?? null],
    );
  }
  return id;
}
const decidirTratamento = (tratamento, situacao, em = null) =>
  db.query(
    "insert into protegido.decisao_tratamento_nome_popular (tratamento_id, situacao, decidido_por, decidido_em, justificativa) values ($1, $2, 'teste', coalesce($3::timestamptz, now()), 'teste automatizado')",
    [tratamento, situacao, em],
  );
const nomesPublicos = async (especie) =>
  consultarNaTransacao(
    `select nome, idioma, regiao_do_nome, idioma_iso, nome_recebido, natureza, idioma_recebido, regiao_recebida, tipos_tratamento, especime_testemunho,
            anotacao_linguistica, fonte_tratamento, referencia_tratamento
     from publico.nome_popular where especie_id = (select id from publico.especie where nome = $1) order by nome`,
    [especie],
  );
const aplicarArquivo = (arquivo = ARQUIVO_TRATAMENTOS) => aplicarTratamentos(db, { arquivo, transacaoAberta: true, conferirId: false });
async function comArquivo(conteudo, fn) {
  const pasta = await mkdtemp(join(tmpdir(), "bemtevi-tratamentos-"));
  try {
    const arquivo = join(pasta, "tratamentos.json");
    await writeFile(arquivo, JSON.stringify(conteudo));
    return await fn(arquivo);
  } finally {
    await rm(pasta, { recursive: true, force: true });
  }
}
// Recusa esperada no meio de uma transação que continua depois dela.
async function recusaComSavepoint(fn, padrao) {
  await db.exec("savepoint recusa");
  await assert.rejects(fn, padrao);
  await db.exec("rollback to savepoint recusa");
}
const arquivoVersionado = async () => JSON.parse(await readFile(ARQUIVO_TRATAMENTOS, "utf8"));

describe("nomes tratados: estado da amostra antes dos tratamentos", () => {
  test("os quatro registros auditados estão na amostra exatamente como na fonte e aparecem como original", async () => {
    const { rows } = await db.query(
      "select taxon_id, nome, idioma, localidade from protegido.nome_popular_recebido where taxon_id in ('21701', '86838', '624126', '623952') order by taxon_id::int, nome",
    );
    assert.deepEqual(rows.map((r) => [r.taxon_id, r.nome, r.idioma, r.localidade]), [
      ["21701", "camarã0", "PORTUGUES", null],
      ["21701", "camarão-amarelo", "PORTUGUES", null],
      ["21701", "planta-camarão", "PORTUGUES", null],
      ["86838", "maronilla", "ESPANHOL", "Peru"],
      ["86838", "num-chí-(dialeto-ticuna)", "ESPANHOL", "Brasil e Colômbia"],
      ["623952", "Pé-de-cabra (L.A. Mattos-Silva et al. 505)", "PORTUGUES", "Bahia"],
      ["624126", "Mororó (B. Pickel 221)", "PORTUGUES", "Nordeste"],
    ]);
    await emTransacao(async () => {
      assert.deepEqual((await nomesPublicos("Bauhinia andrade-limae")).map((n) => [n.nome, n.natureza]), [["Mororó (B. Pickel 221)", "original"]]);
    });
    assert.equal((await buscar("pickel")).total, 1);
  });
});

describe("nomes tratados: estrutura e integridade", () => {
  test("tratamento sem registro original, sem tipo ou com tipo inválido é recusado", async () => {
    await emTransacao(async () => {
      await assert.rejects(proporTratamento(999999999), /foreign key/);
    });
    for (const tipos of [[], ["divisao_de_lista"], ["inventado"], [null]]) {
      await emTransacao(async () => {
        await assert.rejects(proporTratamento(await idOriginal("Mororó (B. Pickel 221)"), { tipos }), /check/, JSON.stringify(tipos));
      });
    }
  });

  test("nome tratado vazio, só com separadores ou com espaço nas pontas é recusado", async () => {
    for (const nome of ["", "  ", "---", " Mororó"]) {
      await emTransacao(async () => {
        await assert.rejects(proporTratamento(await idOriginal("Mororó (B. Pickel 221)"), { nomes: [{ nome }] }), /check/, JSON.stringify(nome));
      });
    }
  });

  test("cada campo tratado exige o tipo correspondente", async () => {
    const original = await idOriginal("num-chí-(dialeto-ticuna)");
    for (const [campo, padrao] of [
      [{ especime_testemunho: "x" }, /separacao_de_citacao/],
      [{ anotacao_linguistica: "x" }, /separacao_de_anotacao_linguistica/],
      [{ idioma: "TICUNA" }, /correcao_de_idioma/],
      [{ regiao: "Peru" }, /correcao_de_regiao/],
    ]) {
      await emTransacao(async () => {
        await assert.rejects(proporTratamento(original, { tipos: ["correcao_ortografica"], nomes: [{ nome: "num-chí", ...campo }] }), padrao);
      });
    }
  });

  test("decisão sobre tratamento sem nome tratado é recusada", async () => {
    await emTransacao(async () => {
      const t = await proporTratamento(await idOriginal("Mororó (B. Pickel 221)"), { nomes: [] });
      await assert.rejects(decidirTratamento(t, "aprovada"), /não tem nome tratado/);
    });
  });

  test("nome tratado não pode ser acrescentado depois da primeira decisão", async () => {
    await emTransacao(async () => {
      const t = await proporTratamento(await idOriginal("Mororó (B. Pickel 221)"));
      await decidirTratamento(t, "rejeitada");
      await assert.rejects(db.query("insert into protegido.nome_popular_tratado (tratamento_id, ordem, nome) values ($1, 2, 'outro')", [t]), /já tem decisão/);
    });
  });

  test("mais de um nome tratado (divisão de lista) não pode ser aprovado", async () => {
    await emTransacao(async () => {
      const t = await proporTratamento(await idOriginal("Mororó (B. Pickel 221)"), { tipos: ["correcao_ortografica"], nomes: [{ nome: "Mororó" }, { nome: "Pata-de-vaca" }] });
      await assert.rejects(decidirTratamento(t, "aprovada"), /divisão de nomes em lista/);
    });
  });

  test("um registro original tem no máximo um tratamento em vigor; revogado o primeiro, o segundo pode ser aprovado", async () => {
    await emTransacao(async () => {
      const original = await idOriginal("Mororó (B. Pickel 221)");
      const primeiro = await proporTratamento(original);
      await decidirTratamento(primeiro, "aprovada");
      const segundo = await proporTratamento(original, { nomes: [{ nome: "mororó", especime_testemunho: "B. Pickel 221" }] });
      await recusaComSavepoint(() => decidirTratamento(segundo, "aprovada"), /já tem outro tratamento em vigor/);
      await decidirTratamento(primeiro, "revogada");
      await decidirTratamento(segundo, "aprovada");
      const { rows } = await db.query("select id from protegido.tratamento_nome_popular_vigente where nome_popular_id = $1", [original]);
      assert.deepEqual(rows.map((r) => Number(r.id)), [Number(segundo)]);
    });
  });

  test("só tratamento em vigor pode ser revogado; decisão com data anterior à última é recusada", async () => {
    await emTransacao(async () => {
      const t = await proporTratamento(await idOriginal("Mororó (B. Pickel 221)"));
      await recusaComSavepoint(() => decidirTratamento(t, "revogada"), /só um tratamento em vigor/);
      await decidirTratamento(t, "aprovada", "2026-12-01T12:00:00Z");
      await assert.rejects(decidirTratamento(t, "revogada", "2026-11-30T12:00:00Z"), /anterior à última decisão/);
    });
  });

  const alteracoes = {
    tratamento_nome_popular: "update protegido.tratamento_nome_popular set proposta_por = 'x'",
    nome_popular_tratado: "update protegido.nome_popular_tratado set nome = 'x'",
    decisao_tratamento_nome_popular: "update protegido.decisao_tratamento_nome_popular set situacao = 'rejeitada'",
  };
  for (const [tabela, alteracao] of Object.entries(alteracoes)) {
    test(`protegido.${tabela} é somente inserção`, async () => {
      for (const sql of [alteracao, `delete from protegido.${tabela}`]) {
        await emTransacao(async () => {
          await decidirTratamento(await proporTratamento(await idOriginal("Mororó (B. Pickel 221)")), "aprovada");
          await assert.rejects(db.query(sql), /somente inserção/, sql);
        });
      }
    });
  }

  for (const objeto of ["tratamento_nome_popular", "nome_popular_tratado", "decisao_tratamento_nome_popular", "tratamento_nome_popular_vigente", "nome_popular_efetivo"]) {
    test(`bemtevi_leitura não lê protegido.${objeto}`, async () => {
      await emTransacao(async () => {
        await db.exec("set local role bemtevi_leitura");
        await assert.rejects(db.query(`select * from protegido.${objeto} limit 1`), /permission denied/);
      });
    });
  }
});

describe("nomes tratados: publicação dos tratamentos aprovados (arquivo versionado)", () => {
  test("o arquivo traz só 10031, 17105 e 17893, aprovados, e nada sobre 4499", async () => {
    const { tratamentos } = await arquivoVersionado();
    assert.deepEqual(tratamentos.map((t) => t.original.nome_popular_id), [10031, 17105, 17893]);
    for (const t of tratamentos) {
      assert.equal(t.decisoes.at(-1).situacao, "aprovada");
      for (const campo of ["justificativa", "fonte_documental", "referencia_url", "proposta_por", "proposta_em"]) assert.ok(t[campo], `${t.codigo}: ${campo}`);
    }
    assert.ok(!JSON.stringify(tratamentos).includes("camarã0"));
  });

  test("aplicado: os três nomes tratados são publicados com a proveniência; originais intactos (MD5)", async () => {
    const antes = await originais();
    await emTransacao(async () => {
      const relatorio = await aplicarArquivo();
      assert.equal(relatorio.length, 6);
      assert.deepEqual(await originais(), antes);

      const [guadua] = (await nomesPublicos("Guadua macrospiculata")).filter((n) => n.natureza === "tratado");
      assert.deepEqual(
        { ...guadua, fonte_tratamento: guadua.fonte_tratamento.startsWith("Londoño, X. & Clark, L.G. (2002)") },
        {
          nome: "num-chí", idioma: "ESPANHOL", regiao_do_nome: "Brasil e Colômbia", idioma_iso: "es", nome_recebido: "num-chí-(dialeto-ticuna)", natureza: "tratado",
          idioma_recebido: "ESPANHOL", regiao_recebida: "Brasil e Colômbia", tipos_tratamento: ["separacao_de_anotacao_linguistica"], especime_testemunho: null,
          anotacao_linguistica: "dialeto-ticuna", fonte_tratamento: true, referencia_tratamento: "https://archive.org/stream/biostor-64299/biostor-64299_djvu.txt",
        },
      );
      assert.deepEqual((await nomesPublicos("Guadua macrospiculata")).map((n) => n.nome), ["maronilla", "num-chí"]);

      const [mororo] = await nomesPublicos("Bauhinia andrade-limae");
      assert.deepEqual([mororo.nome, mororo.nome_recebido, mororo.especime_testemunho, mororo.regiao_do_nome, mororo.tipos_tratamento], [
        "Mororó", "Mororó (B. Pickel 221)", "B. Pickel 221", "Nordeste", ["separacao_de_citacao"],
      ]);
      const [peDeCabra] = await nomesPublicos("Bauhinia arleneae");
      assert.deepEqual([peDeCabra.nome, peDeCabra.nome_recebido, peDeCabra.especime_testemunho, peDeCabra.regiao_do_nome], [
        "Pé-de-cabra", "Pé-de-cabra (L.A. Mattos-Silva et al. 505)", "L.A. Mattos-Silva et al. 505", "Bahia",
      ]);
      assert.equal(await contarPublico("Mororó (B. Pickel 221)"), 0);
    });
  });

  test("4499 fica sem tratamento: 'camarã0' segue publicado como original e encontrável", async () => {
    await emTransacao(async () => {
      await aplicarArquivo();
      const camarao = await nomesPublicos("Pachystachys lutea");
      assert.deepEqual(camarao.map((n) => [n.nome, n.natureza]), [["camarã0", "original"], ["camarão-amarelo", "original"], ["planta-camarão", "original"]]);
      const { rows } = await db.query("select count(*)::int as n from protegido.tratamento_nome_popular t join protegido.nome_popular_recebido p on p.id = t.nome_popular_id where p.nome = 'camarã0'");
      assert.equal(rows[0].n, 0);
      assert.deepEqual(nomes(await buscarNaTransacao("camarã0")), ["Pachystachys lutea"]);
    });
  });

  test("busca: o nome tratado é encontrado; o texto separado (espécime, anotação) não; a API traz o original e o tratamento", async () => {
    await emTransacao(async () => {
      await aplicarArquivo();
      const mororo = await buscarNaTransacao("mororo");
      assert.deepEqual(mororo.especies.map((e) => [e.nome, e.nome_encontrado, e.tipo_encontrado]), [["Bauhinia andrade-limae", "Mororó", "popular"]]);
      assert.equal((await buscarNaTransacao("Mororó")).especies[0].nome, "Bauhinia andrade-limae");
      assert.deepEqual((await buscarNaTransacao("pe de cabra")).especies.map((e) => [e.nome, e.nome_encontrado]), [["Bauhinia arleneae", "Pé-de-cabra"]]);
      assert.deepEqual((await buscarNaTransacao("num-chi")).especies.map((e) => [e.nome, e.nome_encontrado]), [["Guadua macrospiculata", "num-chí"]]);
      assert.deepEqual((await buscarNaTransacao("cabra")).especies.map((e) => e.nome), ["Bauhinia arleneae"]);
      for (const q of ["pickel", "B. Pickel 221", "mattos", "dialeto", "ticuna", "221"]) assert.equal((await buscarNaTransacao(q)).total, 0, q);

      const { rows } = await db.query("select id from protegido.especie where nome = 'Bauhinia andrade-limae'");
      const corpo = await (await v1.rotaEspecie(String(rows[0].id), new URLSearchParams(), consultarNaTransacao)).json();
      const [p] = corpo.dados.especie.nomes_populares;
      assert.equal(p.nome, "Mororó");
      assert.equal(p.nome_recebido, "Mororó (B. Pickel 221)");
      assert.equal(p.natureza, "tratado");
      assert.deepEqual(Object.keys(p.tratamento).sort(), [
        "anotacao_linguistica", "decidido_em", "especime_testemunho", "fonte_documental", "idioma_recebido", "justificativa", "referencia_url", "regiao_recebida", "tipos",
      ]);
      assert.equal(p.tratamento.especime_testemunho, "B. Pickel 221");
      assert.deepEqual(p.tratamento.tipos, ["separacao_de_citacao"]);
      assert.match(p.tratamento.decidido_em, /^2026-12-01/);
      assert.equal(p.proveniencia.fonte, "flora-funga-brasil");
      assert.equal(p.proveniencia.licenca, "CC-BY-4.0");
    });
  });

  test("nenhuma regressão nas consultas existentes com os tratamentos aplicados", async () => {
    await emTransacao(async () => {
      const contagem = "select count(*)::int as n, count(*) filter (where natureza = 'tratado')::int as tratados from publico.nome_popular";
      const antes = (await db.query(contagem)).rows[0];
      await aplicarArquivo();
      assert.deepEqual(nomes(await buscarNaTransacao("ipe roxo")), ["Handroanthus heptaphyllus", "Handroanthus impetiginosus"]);
      assert.equal((await buscarNaTransacao("roxo")).total, 6);
      assert.equal((await buscarNaTransacao("pequi")).total, 11);
      assert.equal((await buscarNaTransacao("eucalipto")).total, 3);
      assert.equal((await buscarNaTransacao("desconhecido")).total, 3);
      assert.ok((await buscarNaTransacao("Handroanthus")).especies.every((e) => e.tipo_encontrado === "cientifico"));
      // Mesma quantidade de nomes públicos: três trocados pelo nome tratado.
      assert.deepEqual((await db.query(contagem)).rows[0], { n: antes.n, tratados: 3 });
      assert.equal(antes.tratados, 0);
    });
  });

  test("idempotente: aplicar de novo não grava nada e não muda a camada pública", async () => {
    await emTransacao(async () => {
      await aplicarArquivo();
      const publico = "select md5(string_agg(concat_ws('|', especie_id, nome, idioma, regiao_do_nome, nome_recebido, natureza), ',' order by especie_id, nome)) as h from publico.nome_popular";
      const antes = (await db.query(publico)).rows[0].h;
      assert.deepEqual(await aplicarArquivo(), []);
      assert.equal((await db.query(publico)).rows[0].h, antes);
      const { rows } = await db.query("select (select count(*) from protegido.tratamento_nome_popular)::int as t, (select count(*) from protegido.decisao_tratamento_nome_popular)::int as d");
      assert.deepEqual(rows[0], { t: 3, d: 3 });
    });
  });

  test("reversão: com a decisão 'revogada' no arquivo, o original volta à camada pública e à busca, e o histórico fica completo", async () => {
    const antes = await originais();
    await emTransacao(async () => {
      await aplicarArquivo();
      const conteudo = await arquivoVersionado();
      conteudo.tratamentos[1].decisoes.push({ situacao: "revogada", decidido_por: "teste", decidido_em: "2026-12-01T18:00:00Z", justificativa: "teste de reversão" });
      await comArquivo(conteudo, async (arquivo) => {
        assert.deepEqual(await aplicarArquivo(arquivo), ['tratamento mororo-bauhinia-andrade-limae: decisão "revogada" de 2026-12-01T18:00:00Z gravada']);
      });
      assert.deepEqual((await nomesPublicos("Bauhinia andrade-limae")).map((n) => [n.nome, n.natureza]), [["Mororó (B. Pickel 221)", "original"]]);
      assert.equal((await buscarNaTransacao("pickel")).total, 1);
      assert.deepEqual((await buscarNaTransacao("mororo")).especies.map((e) => e.nome_encontrado), ["Mororó (B. Pickel 221)"]);
      assert.equal((await nomesPublicos("Bauhinia arleneae"))[0].nome, "Pé-de-cabra");
      const { rows } = await db.query(
        `select d.situacao from protegido.decisao_tratamento_nome_popular d join protegido.tratamento_nome_popular t on t.id = d.tratamento_id
         join protegido.nome_popular_recebido p on p.id = t.nome_popular_id where p.nome = 'Mororó (B. Pickel 221)' order by d.decidido_em`,
      );
      assert.deepEqual(rows.map((r) => r.situacao), ["aprovada", "revogada"]);
      assert.deepEqual(await originais(), antes);
    });
  });

  test("conferência do original: se a fonte mudou, nada é gravado", async () => {
    const conteudo = await arquivoVersionado();
    conteudo.tratamentos[2].original.nome = "Pé-de-cabra";
    await comArquivo(conteudo, async (arquivo) => {
      await emTransacao(async () => {
        await assert.rejects(aplicarArquivo(arquivo), /encontrado 0 vezes/);
      });
    });
    const { rows } = await db.query("select count(*)::int as n from protegido.tratamento_nome_popular");
    assert.equal(rows[0].n, 0);
  });

  test("conferência do id: no banco da amostra os ids diferem dos do banco local, e o script recusa", async () => {
    assert.notEqual(await idOriginal("num-chí-(dialeto-ticuna)"), 10031);
    await emTransacao(async () => {
      await assert.rejects(aplicarTratamentos(db, { transacaoAberta: true }), /tem id \d+ neste banco; o arquivo diz 10031/);
    });
  });

  test("tratamento já gravado com conteúdo diferente do arquivo é recusado", async () => {
    await emTransacao(async () => {
      await aplicarArquivo();
      const conteudo = await arquivoVersionado();
      conteudo.tratamentos[0].nomes[0].nome = "Num-chí";
      await comArquivo(conteudo, async (arquivo) => {
        await assert.rejects(aplicarArquivo(arquivo), /conteúdo diferente do arquivo/);
      });
    });
  });

  test("exclusões: por registro tiram também o nome tratado; por chave comparam com o nome efetivo", async () => {
    await emTransacao(async () => {
      await aplicarArquivo();
      await decidir(await propor("registro", await idOriginal("Mororó (B. Pickel 221)"), "outro"), "aprovada");
      await reconstruir();
      assert.deepEqual(await nomesPublicos("Bauhinia andrade-limae"), []);
      assert.equal((await buscarNaTransacao("mororo")).total, 0);
    });
    await emTransacao(async () => {
      await aplicarArquivo();
      // A chave do original não exclui o nome tratado...
      await decidir(await propor("chave", "pe de cabra (l a mattos silva et al 505)", "outro"), "aprovada");
      await reconstruir();
      assert.equal((await nomesPublicos("Bauhinia arleneae"))[0]?.nome, "Pé-de-cabra");
      // ...e a chave do nome efetivo exclui.
      await decidir(await propor("chave", "pe de cabra", "outro"), "aprovada");
      await reconstruir();
      assert.deepEqual(await nomesPublicos("Bauhinia arleneae"), []);
      assert.equal((await buscarNaTransacao("pe de cabra")).total, 0);
    });
  });
});
