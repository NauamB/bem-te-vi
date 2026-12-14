// Auditoria da base taxonômica (scripts/auditoria/base-taxonomica.mjs): cada verificação de falha precisa DETECTAR um
// defeito injetado. Os defeitos são criados dentro de uma transação desfeita ao fim de cada teste; a base sintética
// volta ao estado original. Compara-se o total da verificação antes e depois (a base sintética tem lacunas próprias,
// como espécies sem taxon_id, que não interessam aqui).
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { auditarBase, IDS_VERIFICACOES } from "../../scripts/auditoria/base-taxonomica.mjs";
import { cruzar, lerCtfb } from "../../scripts/auditoria/cobertura-fauna.mjs";
import { compararVersoes } from "../../scripts/auditoria/comparar-flora.mjs";
import { recomendar, tipoDeMudanca } from "../../scripts/auditoria/candidatas.mjs";
import { analisarAgrupados } from "../../scripts/auditoria/nomes-agrupados.mjs";
import { criarBanco } from "./apoio.mjs";

let db;
const consultar = async (sql, p = []) => (await db.query(sql, p)).rows;
const total = async (id) => (await auditarBase(consultar)).verificacoes.find((v) => v.id === id).total;
const um = async (sql, p = []) => (await db.query(sql, p)).rows[0];

// Executa o defeito e devolve o total da verificação antes e depois; desfaz tudo no fim.
async function comDefeito(id, defeito) {
  const antes = await total(id);
  await db.exec("begin");
  try {
    await defeito();
    return { antes, depois: await total(id) };
  } finally {
    await db.exec("rollback");
  }
}

before(async () => {
  db = await criarBanco({ sinteticos: true });
});
after(() => db?.close());

describe("auditoria da base: estrutura do resultado", () => {
  test("todas as verificações aparecem, com nível, explicação e amostra; só falhas reprovam", async () => {
    const r = await auditarBase(consultar);
    assert.deepEqual(r.verificacoes.map((v) => v.id), IDS_VERIFICACOES);
    for (const v of r.verificacoes) {
      assert.ok(["falha", "alerta", "info"].includes(v.nivel), v.id);
      assert.ok(v.explicacao.length > 20, v.id);
      assert.ok(Array.isArray(v.amostra) && v.amostra.length <= 25, v.id);
      assert.equal(v.situacao, v.nivel === "falha" ? (v.total ? "falha" : "ok") : v.nivel, v.id);
    }
    assert.equal(r.falhas, r.verificacoes.filter((v) => v.situacao === "falha").length);
    assert.ok(r.cobertura.length > 0);
  });

  test("a auditoria não grava nada (roda inteira dentro de uma transação só de leitura)", async () => {
    await db.exec("begin read only");
    try {
      await auditarBase(consultar);
    } finally {
      await db.exec("rollback");
    }
  });
});

describe("auditoria da base: cada falha injetada é detectada", () => {
  const especie = (nome) => um("select id, lote_id, taxon_id from protegido.especie where nome = $1", [nome]);

  test("T02: segundo nome aceito de rank espécie para a mesma espécie", async () => {
    const e = await especie("Sinteticus communis");
    const r = await comDefeito("T02", async () => {
      const rec = await um("insert into protegido.nome_recebido (lote_id, taxon_id, nome, rank, status) values ($1, 'T-DUP', 'Sinteticus communis duplicata', 'ESPECIE', 'NOME_ACEITO') returning id", [e.lote_id]);
      await db.query(
        `insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, rank, status, nome_canonico, nome_busca, especie_id)
         values ($1, $2, 'T-DUP', 'Sinteticus communis duplicata', 'especie', 'aceito', 'Sinteticus communis duplicata', 'sinteticus communis duplicata', $3)`,
        [e.lote_id, rec.id, e.id],
      );
    });
    assert.equal(r.depois, r.antes + 1);
  });

  test("T03: identificador da espécie que não existe nos nomes recebidos", async () => {
    const r = await comDefeito("T03", () => db.query("update protegido.especie set taxon_id = 'inexistente-na-fonte' where nome = 'Sinteticus communis'"));
    assert.equal(r.depois, r.antes + 1);
  });

  test("T04: nome científico apontando para espécie de outra referência", async () => {
    const e = await especie("Sinteticus communis");
    const outro = await um("select id from protegido.lote where id <> $1 order by id limit 1", [e.lote_id]);
    const r = await comDefeito("T04", () => db.query("update protegido.nome_cientifico set lote_id = $1 where especie_id = $2 and status = 'aceito'", [outro.id, e.id]));
    assert.ok(r.depois > r.antes);
  });

  test("T05: sinônimo movido para outra espécie que não a do seu aceito", async () => {
    const rarus = await especie("Sinteticus rarus");
    const r = await comDefeito("T05", () => db.query("update protegido.nome_cientifico set especie_id = $1 where status = 'sinonimo' and nome_aceito_id is not null", [rarus.id]));
    assert.ok(r.depois > r.antes);
  });

  test("N04: nomes populares originais diferentes da contagem registrada na carga", async () => {
    const lote = await um("select lote_id as id from protegido.nome_popular_recebido limit 1");
    const r = await comDefeito("N04", () =>
      db.query("update protegido.lote set relatorio = jsonb_build_object('validacao', jsonb_build_object('nomes_populares_recebidos', 999999)) where id = $1", [lote.id]),
    );
    assert.equal(r.depois, r.antes + 1);
  });

  test("N06: tratamento de nome popular sem decisão humana", async () => {
    const nome = await um("select id from protegido.nome_popular_recebido limit 1");
    const r = await comDefeito("N06", () =>
      db.query(
        `insert into protegido.tratamento_nome_popular (nome_popular_id, tipos, justificativa, fonte_documental, proposta_por)
         values ($1, array['separacao_de_citacao'], '[SINTÉTICO] justificativa', '[SINTÉTICO] documento', '[SINTÉTICO] proponente')`,
        [nome.id],
      ),
    );
    assert.equal(r.depois, r.antes + 1);
  });

  test("O02: fonte de taxonomia sem termos de uso registrados", async () => {
    const r = await comDefeito("O02", () => db.query("insert into protegido.fonte (codigo, nome, papel, url) values ('teste-sem-termos', '[SINTÉTICO] Fonte', 'taxonomia', 'https://teste.invalid')"));
    assert.equal(r.depois, r.antes + 1);
  });

  test("depois de cada teste, a base sintética volta ao estado original", async () => {
    const r = await auditarBase(consultar);
    const t = Object.fromEntries(r.verificacoes.map((v) => [v.id, v.total]));
    assert.equal(t.T02, 0);
    assert.equal(t.T03, 0);
    assert.equal(t.T05, 0);
    assert.equal(t.N04, 0);
    assert.equal(t.N06, 0);
  });
});

describe("nomes agrupados do CTFB (scripts/auditoria/nomes-agrupados.mjs): só evidência, nunca divisão", () => {
  const linhas = [
    { taxon: "1", nome: "[SINTÉTICO] Traíra, [SINTÉTICO] Lobó", idioma: "Portuguese", localidade: "Brasil" },
    { taxon: "2", nome: "[SINTÉTICO] Traíra", idioma: "Portuguese", localidade: "Brasil" },
    { taxon: "3", nome: "[SINTÉTICO] Lobó", idioma: "Portuguese", localidade: "" },
    { taxon: "4", nome: "[SINTÉTICO] Peixe-x; Peixe-y", idioma: "Portuguese", localidade: "Norte, Sul" },
    { taxon: "5", nome: "[SINTÉTICO] Nome-a, Nome-b", idioma: "Portuguese", localidade: "Brasil" },
    { taxon: "6", nome: "[SINTÉTICO] Fora, Da-associação", idioma: "Portuguese", localidade: "Brasil" },
  ];
  const casos = analisarAgrupados(linhas, new Set(["1", "2", "4", "5"]));

  test("só nomes de táxons associados e com separador; o nome original volta intacto", () => {
    assert.deepEqual(casos.map((c) => c.nome).sort(), ["[SINTÉTICO] Nome-a, Nome-b", "[SINTÉTICO] Peixe-x; Peixe-y", "[SINTÉTICO] Traíra, [SINTÉTICO] Lobó"]);
    assert.deepEqual(linhas[0].nome, "[SINTÉTICO] Traíra, [SINTÉTICO] Lobó");
  });

  test("evidência interna: completa quando cada parte é usada sozinha no catálogo; nenhuma quando nenhuma é", () => {
    const por = Object.fromEntries(casos.map((c) => [c.taxon, c]));
    assert.equal(por["1"].evidencia_interna, "completa");
    assert.equal(por["1"].partes_usadas_isoladas_no_catalogo, 2);
    assert.match(por["1"].proposta, /decisão humana registrada/);
    assert.equal(por["5"].evidencia_interna, "nenhuma");
    assert.match(por["5"].proposta, /manter como recebido/);
  });

  test("localidade em lista: proposta é manter, porque a região não pode ser repartida entre os nomes", () => {
    const c = casos.find((x) => x.taxon === "4");
    assert.equal(c.separador, "ponto e vírgula");
    assert.equal(c.localidade_em_lista, true);
    assert.match(c.proposta, /^manter como recebido: a localidade também é lista/);
  });
});

describe("cobertura da fauna (scripts/auditoria/cobertura-fauna.mjs): conhecida, declarada em MT e presente na base são coisas distintas", () => {
  // taxon.txt sintético com as colunas do meta.xml do CTFB (só as usadas são preenchidas).
  const taxon = (id, genero, epiteto, rank = "species", status = "accepted", infra = "") => {
    const c = Array(31).fill("");
    Object.assign(c, { 0: id, 18: genero, 20: epiteto, 21: infra, 22: rank, 24: status });
    return c.join("\t");
  };
  const arquivos = {
    "taxon.txt": ["cabecalho", taxon("1", "Sinteticus", "felinus"), taxon("2", "Sinteticus", "communis"), taxon("3", "Sinteticus", "duplex"), taxon("4", "Sinteticus", "duplex"), taxon("5", "Sinteticus", "velhus", "species", "synonym")].join("\n"),
    "distribution.txt": ["id\tlocationID\tcountryCode\testablishmentMeans", "1\tBR-MT\tBR\tnative", "2\tBR-MT\tBR\tnative", "3\tBR-MT\tBR\tnative"].join("\n"),
    "vernacularname.txt": ["id\tvernacularName\tlanguage\tlocality", "1\t[SINTÉTICO] gato-de-teste\tPortuguese\tBrasil"].join("\n"),
  };
  const r = cruzar(lerCtfb(arquivos), ["Sinteticus communis"], [
    { nome: "Sinteticus felinus", categoria: "VU", lote: 7 },
    { nome: "Sinteticus duplex", categoria: "EN", lote: 7 },
    { nome: "Sinteticus velhus", categoria: "CR", lote: 7 },
  ]);

  test("só binômio de um único táxon aceito conta; sinônimo e binômio repetido ficam de fora", () => {
    assert.equal(r.ctfb_especies_aceitas_binomio_unico, 2);
    assert.equal(r.lista_nacional_sem_especie_aceito_unico_no_ctfb, 1);
  });

  test("ameaçada declarada em MT e ausente da base aparece com o taxonID do CTFB e se tem nome popular", () => {
    assert.deepEqual(r.ameacadas_declaradas_mt_ausentes_da_base, [{ nome: "Sinteticus felinus", categoria_nacional: "VU", lote_lista: 7, taxon_ctfb: "1", nome_popular_no_ctfb: true }]);
    assert.equal(r.ctfb_mt_ja_na_base, 1);
    assert.equal(r.fauna_na_base_sem_mt_declarado_no_ctfb, 0);
  });
});

describe("comparação de versões da Flora e Funga (scripts/auditoria/comparar-flora.mjs)", () => {
  const versao = (taxa, vern, v) => ({ versao: v, licencaCcBy4: true, taxa: new Map(taxa.map((t) => [t.taxonID, t])), vernaculos: new Set(vern) });
  const t = (taxonID, scientificName, taxonomicStatus = "NOME_ACEITO", acceptedNameUsageID = "") => ({ taxonID, scientificName, scientificNameAuthorship: "", taxonRank: "ESPECIE", taxonomicStatus, acceptedNameUsageID, family: "Sinteticaceae" });
  const a = versao([t("1", "[SINTÉTICO] Aaa bbb"), t("2", "[SINTÉTICO] Ccc ddd")], ["1|nome-a"], "1");
  const b = versao([t("1", "[SINTÉTICO] Aaa bbb"), t("2", "[SINTÉTICO] Ccc ddd", "SINONIMO", "1"), t("3", "[SINTÉTICO] Eee fff")], ["1|nome-a", "3|nome-c"], "2");

  test("adicionados, removidos, alterados e aceitos que viram sinônimo, por taxonID", () => {
    const r = compararVersoes(a, b);
    assert.deepEqual([r.adicionados, r.removidos, r.alterados], [1, 0, 1]);
    assert.deepEqual(r.aceitos_que_viram_sinonimo.map((x) => x.taxonID), ["2"]);
    assert.deepEqual(r.alteracoes[0].campos, ["situacao", "aceito"]);
    assert.deepEqual(r.nomes_populares, { antes: 1, depois: 2, novos: 1, retirados: 0 });
  });

  test("taxonID removido aparece como removido (é o que quebraria um id interno)", () => {
    assert.equal(compararVersoes(b, a).removidos, 1);
  });
});

describe("candidatas (scripts/auditoria/candidatas.mjs): recomendação nunca efetiva sozinha", () => {
  const base = { nome_recebido: "Velhus antiquus", nome_ctfb: "Novus nomen", col_aceito: "Novus nomen", sinonimos_ctfb_com_o_nome: 1, familia_base: "A", familia_ctfb: "B", familia_col: "B", ctfb_aceito_ja_e_especie_da_base: false };
  test("tipo de mudança pelos epítetos", () => {
    assert.equal(tipoDeMudanca("Astyanax xavante", "Psalidodon xavante"), "mudança de gênero (mesmo epíteto)");
    assert.equal(tipoDeMudanca("Curimatella alburna", "Curimatella alburnus"), "correção de grafia (terminação do epíteto)");
    assert.equal(tipoDeMudanca("Leptodactylus chaquensis", "Leptodactylus macrosternum"), "sinonímia com outro epíteto");
  });
  test("mesma espécie com outro gênero, CTFB e COL concordam, sem homônimo: proposta de efetivar após decisão registrada", () => {
    assert.equal(recomendar({ ...base, nome_ctfb: "Novus velhus", col_aceito: "Novus velhus", nome_recebido: "Velhus velhus" }).recomendacao, "efetivar após decisão registrada");
  });
  test("sinonímia com outro epíteto: revisão especializada", () => {
    assert.equal(recomendar(base).recomendacao, "manter pendente (revisão especializada)");
  });
  test("conflitos: homônimo, COL divergente, aceito já na base, dois nomes para o mesmo aceito, família do COL", () => {
    const c = { ...base, nome_ctfb: "Novus velhus", col_aceito: "Novus velhus", nome_recebido: "Velhus velhus" };
    assert.match(recomendar({ ...c, sinonimos_ctfb_com_o_nome: 2 }).motivos.join(), /homônimo/);
    assert.match(recomendar({ ...c, col_aceito: "Outro nomen" }).motivos.join(), /outro aceito/);
    assert.match(recomendar({ ...c, ctfb_aceito_ja_e_especie_da_base: true }).motivos.join(), /fundiria/);
    assert.match(recomendar(c, 2).motivos.join(), /mesmo aceito/);
    assert.match(recomendar({ ...c, familia_col: "C" }).motivos.join(), /família do COL/);
    assert.equal(recomendar(c, 2).recomendacao, "manter pendente (conflito)");
  });
});
