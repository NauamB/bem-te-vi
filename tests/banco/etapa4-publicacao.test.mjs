// Etapa 4/P2: publicação do bloco C ampliada (scripts/banco/publicar-dados.mjs) para os lotes de referência no formato
// dos lotes 10 (nomes do CTFB), 11 (CTFB recorte MT) e 12 (atualização incremental da Flora e Funga), as tabelas da
// migração 19 e a regra de divulgação v1. ORIGEM e DESTINO são bancos PGlite EM MEMÓRIA com os mesmos dados sintéticos
// de base (mesmos identificadores); só a origem recebe os lotes novos. Nada aqui acessa o banco local persistente nem
// o Supabase. Os nomes são sintéticos ("Sinteticus *", "[SINTÉTICO]"); o código de fonte "ctfb" é exigido pela
// restrição de protegido.correspondencia_taxonomica, e a fonte está marcada como sintética.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { aprovadosDoPlano, criarConexao, executarPlano, guardaDaFuncao, simularPublicacao } from "../../scripts/banco/adaptador-remoto.mjs";
import {
  planejarPublicacao, publicarDados, reconciliarPublicacao, resumoDoPlano, sqlAtualizacao, TABELAS,
} from "../../scripts/banco/publicar-dados.mjs";
import { criarBanco } from "./apoio.mjs";
import { baseComum, gravarManifesto, lotesNovos } from "./fixtures/etapa4-lotes.mjs";

let pasta;
let opcoesBase;
let origem;
let destino;
const contar = async (db, t) => Number((await db.query(`select count(*)::int as n from protegido.${t}`)).rows[0].n);
const linha = async (db, sql) => (await db.query(sql)).rows[0];
const retrato = async (db) => Object.fromEntries(await Promise.all(TABELAS.map(async (t) => [t.tabela, await contar(db, t.tabela)])));
const rarus = "select to_jsonb(c) as j from protegido.nome_cientifico c where c.taxon_id = 'T2'";

before(async () => {
  pasta = await mkdtemp(join(tmpdir(), "bemtevi-etapa4-"));
  opcoesBase = { manifestoMma: await gravarManifesto(pasta) };
});
after(() => rm(pasta, { recursive: true, force: true }));
beforeEach(async () => {
  await origem?.close();
  await destino?.close();
  origem = await criarBanco({ sinteticos: true });
  destino = await criarBanco({ sinteticos: true });
  await baseComum(origem);
  await baseComum(destino);
  await lotesNovos(origem);
});

describe("Etapa 4/P2: publicação dos lotes 10 a 12, da migração 19 e da regra v1 (bancos isolados)", () => {
  test("lote de nomes do CTFB sem recorte escolhido: interrompe (decisão humana pendente)", async () => {
    await assert.rejects(planejarPublicacao(origem, destino, opcoesBase), /decisão pendente: escolha o recorte do lote \d+ \(nomes do CTFB\)/);
    await assert.rejects(planejarPublicacao(origem, destino, { ...opcoesBase, recorteLote10: "metade" }), /recorte do lote 10 desconhecido/);
  });

  test("completo: tudo publicado numa transação; views públicas idênticas à origem; candidata fora; alteração do lote 12 aplicada", async () => {
    const antes = await reconciliarPublicacao(origem, destino, { ...opcoesBase, recorteLote10: "completo" });
    assert.equal(antes.completa, false);
    assert.ok(antes.tabelas.find((t) => t.tabela === "nome_cientifico (alteradas pela atualização)").faltam === 1);
    const relatorio = await publicarDados(origem, destino, { ...opcoesBase, recorteLote10: "completo" });
    const por = Object.fromEntries(relatorio.filter((r) => !r.operacao).map((r) => [r.tabela, r]));
    assert.equal(por.lote.inseridas, 4); // MMA + 3 de referência
    assert.equal(por.nome_popular_recebido.inseridas, 4);
    assert.equal(por.correspondencia_taxonomica.inseridas, 2, "só as efetivas");
    assert.equal(por.taxon_sensivel.inseridas, 1);
    assert.deepEqual(relatorio.filter((r) => r.operacao === "alteracao").map((r) => [r.tabela, r.atualizadas]), [["nome_cientifico", 1], ["especie", 1]]);
    const fim = relatorio.at(-1);
    assert.equal(fim.operacao, "conferencia");
    assert.equal(fim.marcas_nacionais, 1);
    assert.ok(fim.tamanho_depois_bytes > 0 && fim.tamanho_depois_bytes < fim.limite_bytes);
    assert.equal((await linha(destino, "select count(*)::int as n from protegido.correspondencia_taxonomica where situacao = 'candidata'")).n, 0);
    assert.deepEqual((await linha(destino, rarus)).j, (await linha(origem, rarus)).j);
    const depois = await reconciliarPublicacao(origem, destino, { ...opcoesBase, recorteLote10: "completo" });
    assert.equal(depois.completa, true, JSON.stringify(depois, null, 1));
    assert.equal((await destino.query("select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as l")).rows[0].l, false);
    // Distribuição declarada nunca vira ocorrência; a espécie nova não tem registro.
    const novus = (await linha(destino, "select id from protegido.especie where nome = 'Sinteticus novus'")).id;
    assert.equal((await linha(destino, `select count(*)::int as n from publico.distribuicao_declarada where especie_id = ${novus}`)).n, 1);
    assert.equal((await linha(destino, `select count(*)::int as n from publico.ocorrencia where especie_id = ${novus}`)).n, 0);
  });

  test("ligados: táxon sem ligação fica de fora e as views públicas continuam idênticas", async () => {
    await publicarDados(origem, destino, { ...opcoesBase, recorteLote10: "ligados" });
    assert.equal((await linha(destino, "select count(*)::int as n from protegido.nome_recebido where taxon_id = 'C2'")).n, 0);
    assert.equal((await linha(destino, "select count(*)::int as n from protegido.nome_popular_recebido where taxon_id = 'C2'")).n, 0);
    assert.equal((await linha(destino, "select count(*)::int as n from protegido.nome_popular_recebido where taxon_id in ('C1', 'C3')")).n, 2);
    const r = await reconciliarPublicacao(origem, destino, { ...opcoesBase, recorteLote10: "ligados" });
    assert.equal(r.completa, true, JSON.stringify(r.views));
  });

  test("associados: o nome da espécie do recorte MT fica de fora (a view de nomes populares difere da origem)", async () => {
    await publicarDados(origem, destino, { ...opcoesBase, recorteLote10: "associados" });
    assert.equal((await linha(destino, "select count(*)::int as n from protegido.nome_popular_recebido where taxon_id = 'C3'")).n, 0);
    const r = await reconciliarPublicacao(origem, destino, { ...opcoesBase, recorteLote10: "associados" });
    assert.ok(r.tabelas.every((t) => t.igual), "as tabelas conferem com o próprio recorte");
    assert.equal(r.views.find((v) => v.view === "publico.nome_popular").igual, false);
    assert.equal(r.views.find((v) => v.view === "publico.classificacao_vigente").igual, true, "a classificação continua idêntica");
  });

  test("idempotente: a segunda publicação não insere nem altera nada", async () => {
    const primeira = await publicarDados(origem, destino, { ...opcoesBase, recorteLote10: "ligados" });
    const segunda = await publicarDados(origem, destino, { ...opcoesBase, recorteLote10: "ligados" });
    assert.ok(segunda.every((r) => r.inseridas === 0 && !r.atualizadas));
    assert.deepEqual(segunda.filter((r) => r.md5).map((r) => [r.tabela, r.depois, r.md5]), primeira.filter((r) => r.md5).map((r) => [r.tabela, r.depois, r.md5]));
  });

  test("destino já no estado final da linha alterada: nada a alterar; em estado desconhecido: interrompe", async () => {
    await destino.exec("update protegido.nome_cientifico set nome = 'Sinteticus rarissimus', nome_canonico = 'Sinteticus rarissimus', nome_busca = 'sinteticus rarissimus' where taxon_id = 'T2'");
    const plano = await planejarPublicacao(origem, destino, { ...opcoesBase, recorteLote10: "completo" });
    assert.equal(plano.atualizacoes.find((a) => a.tabela === "nome_cientifico").atualizar.length, 0);
    await destino.exec("update protegido.nome_cientifico set autoria = 'outra pessoa' where taxon_id = 'T2'");
    await assert.rejects(planejarPublicacao(origem, destino, { ...opcoesBase, recorteLote10: "completo" }), /nome_cientifico \d+: no destino difere do estado anterior registrado e do estado final/);
  });

  test("falha no meio da gravação (depois das alterações): nada fica, nem as linhas alteradas", async () => {
    await destino.exec("alter table protegido.taxon_sensivel add constraint teste_falha check (categoria <> 'EN')");
    const antes = await retrato(destino);
    const t2 = (await linha(destino, rarus)).j;
    await assert.rejects(publicarDados(origem, destino, { ...opcoesBase, recorteLote10: "completo" }), /teste_falha/);
    assert.deepEqual(await retrato(destino), antes);
    assert.deepEqual((await linha(destino, rarus)).j, t2);
  });

  test("marca nacional que a regra em vigor não deriva: interrompe sem gravar", async () => {
    await origem.exec(`insert into protegido.taxon_sensivel (especie_id, lista_id, categoria)
      select e.id, r.id, 'VU' from protegido.especie e, protegido.lista_referencia r join protegido.lote l on l.id = r.lote_id
      where e.nome = 'Sinteticus communis' and l.fonte_codigo = 'teste-sintetico-mma'`);
    const antes = await retrato(destino);
    await assert.rejects(publicarDados(origem, destino, { ...opcoesBase, recorteLote10: "completo" }), /marcas nacionais .* \(faltam 0, sobram 1\)/);
    assert.deepEqual(await retrato(destino), antes);
  });

  test("guarda de espaço: tamanho final acima do limite desfaz tudo", async () => {
    const antes = await retrato(destino);
    await assert.rejects(publicarDados(origem, destino, { ...opcoesBase, recorteLote10: "completo", limiteBytes: 1e6 }), /limite de 1 MB ultrapassado/);
    assert.deepEqual(await retrato(destino), antes);
  });

  test("resumo do plano: inserções, alterações e SHA-256 estáveis", async () => {
    const a = resumoDoPlano(await planejarPublicacao(origem, destino, { ...opcoesBase, recorteLote10: "ligados" }));
    const b = resumoDoPlano(await planejarPublicacao(origem, destino, { ...opcoesBase, recorteLote10: "ligados" }));
    assert.deepEqual(a, b);
    assert.ok(a.some((r) => r.tabela === "nome_cientifico (alteração pela atualização da referência)" && r.atualizar === 1));
    const c = resumoDoPlano(await planejarPublicacao(origem, destino, { ...opcoesBase, recorteLote10: "completo" }));
    assert.notDeepEqual(a, c, "o recorte muda o plano");
  });
});

describe("Etapa 4/P2: adaptador e guarda", () => {
  test("a guarda da publicação aceita só os dois comandos fixos de alteração", () => {
    const g = guardaDaFuncao("publicacao");
    for (const t of ["nome_cientifico", "especie"]) assert.doesNotThrow(() => g(sqlAtualizacao(t)));
    for (const s of ["update protegido.especie set nome = 'x'", "update protegido.nome_cientifico set especie_id = 1 where id = 2", "delete from protegido.taxon_sensivel"]) {
      assert.throws(() => g(s), /não previsto para publicação/, s);
    }
  });

  test("simular grava o recorte no texto revisado; executar usa o mesmo recorte; recorte diferente é recusado", async () => {
    const driver = (db) => ({
      remoto: false,
      begin: (modo, fn) => db.transaction(async (tx) => {
        if (modo === "read only") await tx.exec("set transaction read only");
        return fn({ unsafe: async (sql, p) => (p?.length ? (await tx.query(sql, p)).rows : ((await tx.exec(sql)).at(-1)?.rows ?? [])) });
      }),
      encerrar: async () => {},
    });
    const leitura = criarConexao("publicacao", driver(destino));
    const plano = await simularPublicacao(origem, leitura, { ...opcoesBase, recorteLote10: "ligados" });
    assert.match(plano.texto, /Recorte do lote de nomes do CTFB: lote \d+, ligados \(\d+ táxons\)/);
    assert.match(plano.texto, /nome_cientifico \(alteração pela atualização da referência\): alterar 1 de 1/);
    const escrita = criarConexao("publicacao", driver(destino), aprovadosDoPlano(plano));
    const adulterado = { ...plano, opcoes: { recorteLote10: "completo" } };
    await assert.rejects(executarPlano(adulterado, plano.token, escrita, { origem, opcoes: opcoesBase }), /o plano de publicação mudou desde a revisão/);
    const relatorio = await executarPlano(plano, plano.token, escrita, { origem, opcoes: opcoesBase });
    assert.equal(relatorio.find((r) => r.tabela === "nome_popular_recebido").inseridas, 3);
    assert.equal((await linha(destino, "select count(*)::int as n from protegido.nome_recebido where taxon_id = 'C2'")).n, 0);
  });
});
