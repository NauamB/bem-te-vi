// Fase 20.3: ferramenta de publicação dos dados do bloco C (scripts/banco/publicar-dados.mjs).
// ORIGEM e DESTINO são bancos PGlite EM MEMÓRIA com os mesmos dados sintéticos de base (mesmos identificadores); só a
// origem recebe licenças de lote, regra e tratamento de nome popular e uma lista nacional sintética. Nada aqui acessa
// o banco local persistente nem o Supabase.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { planejarPublicacao, publicarDados, TABELAS } from "../../scripts/banco/publicar-dados.mjs";
import { carregarListas } from "../../scripts/ingestao/mma-ameacadas.mjs";
import { criarBanco } from "./apoio.mjs";

const CSV = ["Nº;#;Família;Espécie ou Subespécie/Variedade;Categoria de Risco", "1; ;Sintéticaceae;Sinteticus florens;EN", "2;*;Sintéticaceae;Sinteticus inexistens;VU"].join("\r\n");
const bytes = Buffer.from(CSV, "latin1");
const sha = createHash("sha256").update(bytes).digest("hex");
const manifesto = {
  fonte: { codigo: "teste-sintetico-mma", nome: "[SINTÉTICO] Lista nacional de teste", url: "https://teste.invalid/mma", papel: "conservacao" },
  licenca: "CC-BY-4.0", licenca_evidencia: "[SINTÉTICO] teste", citacao: "[SINTÉTICO] citação", obtido_em: "2026-12-01T00:00:00Z",
  arquivos: [{
    nome: "[SINTÉTICO] flora", papel: "lista", grupo: "flora", url: "https://teste.invalid/mma/flora.csv", caminho_local: "flora.csv",
    tamanho_bytes: bytes.byteLength, sha256: sha, last_modified_servidor: "teste", colunas: { linha: 0, nova_inclusao: 1, familia: 2, nome: 3, categoria: 4 },
    ato_normativo: "[SINTÉTICO] Portaria nº 1/2026", ato_publicado_em: "2026-01-02",
  }],
};

let pasta;
let arquivoManifesto;
let origem;
let destino;
const opcoes = () => ({ manifestoMma: arquivoManifesto });
const contar = async (db, t) => Number((await db.query(`select count(*)::int as n from protegido.${t}`)).rows[0].n);
const comoLeitura = async (db, sql, p = []) => {
  await db.exec("begin read only; set local role bemtevi_leitura");
  try {
    return (await db.query(sql, p)).rows;
  } finally {
    await db.exec("rollback");
  }
};

// Base comum aos dois bancos (mesmos identificadores): uma espécie de flora com reino, para a lista se associar.
async function baseComum(db) {
  await db.exec(`
    insert into protegido.lote (fonte_codigo, descricao, versao_conector, situacao, concluido_em)
      values ('teste-sintetico-taxonomia', 'sintetico-taxonomia-fase20', 'teste', 'ok', now());
    insert into protegido.nome_recebido (lote_id, taxon_id, nome, rank, status)
      select id, 'F1', 'Sinteticus florens', 'especie', 'aceito' from protegido.lote where descricao = 'sintetico-taxonomia-fase20';
    insert into protegido.especie (nome, familia, genero, lote_id, taxon_id, reino)
      select 'Sinteticus florens', 'Sinteticaceae', 'Sinteticus', id, 'F1', 'Plantae' from protegido.lote where descricao = 'sintetico-taxonomia-fase20';
    insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, rank, status, especie_id, nome_canonico, nome_busca)
      select r.lote_id, r.id, r.taxon_id, r.nome, 'especie', 'aceito', e.id, r.nome, lower(r.nome)
      from protegido.nome_recebido r join protegido.especie e on e.nome = r.nome where r.taxon_id = 'F1';
    select protegido.reconstruir_indice_busca();`);
}

// Dados do bloco C na origem, como as ferramentas locais os gravam.
async function prepararOrigem(db) {
  await carregarListas(db, { manifesto, arquivos: { "flora.csv": bytes } });
  await db.exec(`
    insert into protegido.licenca_do_lote (lote_id, licenca, evidencia)
      select id, 'CC-BY-4.0', '[SINTÉTICO] eml.xml' from protegido.lote where descricao = 'sintetico-taxonomia';
    insert into protegido.regra_nome_popular (alvo, chave, motivo, evidencia, proposta_por)
      values ('chave', 'sintetico arvore de teste', 'outro', '[SINTÉTICO]', '[SINTÉTICO] revisor');
    insert into protegido.decisao_regra_nome_popular (regra_id, situacao, decidido_por, justificativa)
      select id, 'rejeitada', '[SINTÉTICO] revisor', '[SINTÉTICO]' from protegido.regra_nome_popular;
    insert into protegido.tratamento_nome_popular (nome_popular_id, tipos, justificativa, fonte_documental, proposta_por)
      select id, array['correcao_ortografica'], '[SINTÉTICO]', '[SINTÉTICO] obra', '[SINTÉTICO] revisor' from protegido.nome_popular_recebido order by id limit 1;
    insert into protegido.nome_popular_tratado (tratamento_id, ordem, nome) select id, 1, '[SINTÉTICO] árvore-tratada' from protegido.tratamento_nome_popular;
    insert into protegido.decisao_tratamento_nome_popular (tratamento_id, situacao, decidido_por, justificativa)
      select id, 'aprovada', '[SINTÉTICO] revisor', '[SINTÉTICO]' from protegido.tratamento_nome_popular;
    select protegido.reconstruir_indice_busca();`);
}

before(async () => {
  pasta = await mkdtemp(join(tmpdir(), "bemtevi-publicacao-"));
  arquivoManifesto = join(pasta, "manifesto.json");
  await writeFile(arquivoManifesto, JSON.stringify(manifesto));
});
after(() => rm(pasta, { recursive: true, force: true }));
beforeEach(async () => {
  await origem?.close();
  await destino?.close();
  origem = await criarBanco({ sinteticos: true });
  destino = await criarBanco({ sinteticos: true });
  await baseComum(origem);
  await baseComum(destino);
  await prepararOrigem(origem);
});

describe("publicação do bloco C (banco isolado)", () => {
  test("publica licenças, regra, tratamento e lista nacional; contagens e MD5 conferem; IUCN continua sem leitura", async () => {
    const conjuntosAntes = await contar(destino, "conjunto_dados");
    const relatorio = await publicarDados(origem, destino, opcoes());
    const porTabela = Object.fromEntries(relatorio.map((r) => [r.tabela, r]));
    assert.equal(porTabela.fonte.inseridas, 1);
    assert.equal(porTabela.lote.inseridas, 1);
    assert.equal(porTabela.arquivo_original.inseridas, 1);
    assert.equal(porTabela.licenca_do_lote.inseridas, 2);
    assert.equal(porTabela.avaliacao_nacional_recebida.inseridas, 2);
    assert.equal(porTabela.regra_nome_popular.inseridas, 1);
    assert.equal(porTabela.nome_popular_tratado.inseridas, 1);
    for (const r of relatorio) assert.equal(r.depois, r.antes + r.inseridas, r.tabela);
    // Mesmo resultado público que a origem: nomes efetivos, lista nacional e busca.
    for (const sql of ["select especie_id, nome, natureza, licenca from publico.nome_popular order by 1, 2", "select especie_id, categoria, taxon_avaliado, licenca from publico.avaliacao_nacional order by 1", "select count(*)::int as n from publico.busca_palavra"]) {
      assert.deepEqual(await comoLeitura(destino, sql), await comoLeitura(origem, sql), sql);
    }
    assert.ok((await comoLeitura(destino, "select 1 from publico.nome_popular where natureza = 'tratado'")).length === 1);
    // Nada de ocorrências, conjuntos ou IUCN.
    assert.equal(await contar(destino, "conjunto_dados"), conjuntosAntes);
    assert.equal((await destino.query("select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as l")).rows[0].l, false);
    // Sequências ajustadas: uma nova regra local no destino não colide com o id publicado.
    await destino.exec("insert into protegido.regra_nome_popular (alvo, chave, motivo, evidencia, proposta_por) values ('chave', 'outra', 'outro', 'x', 'x')");
  });

  test("perfil no destino: lista nacional passa a carregada e a categoria aparece, com fonte e licença", async () => {
    const v1 = await import("../../lib/api/v1.ts");
    const id = Number((await destino.query("select id from protegido.especie where nome = 'Sinteticus florens'")).rows[0].id);
    const consultar = (sql, p) => comoLeitura(destino, sql, p);
    const antes = (await (await v1.rotaEspecie(String(id), new URLSearchParams(), consultar)).json()).dados.especie.conservacao;
    assert.deepEqual([antes.fontes_carregadas.nacional, antes.nacional.length], [false, 0]);
    await publicarDados(origem, destino, opcoes());
    const depois = (await (await v1.rotaEspecie(String(id), new URLSearchParams(), consultar)).json()).dados.especie.conservacao;
    assert.equal(depois.fontes_carregadas.nacional, true);
    assert.deepEqual(depois.nacional.map((n) => [n.categoria, n.ato_normativo, n.licenca]), [["EN", "[SINTÉTICO] Portaria nº 1/2026", "CC-BY-4.0"]]);
    assert.deepEqual(depois.global, [], "IUCN não publicada");
  });

  test("idempotente: a segunda publicação não insere nada e o conteúdo não muda", async () => {
    const primeira = await publicarDados(origem, destino, opcoes());
    const segunda = await publicarDados(origem, destino, opcoes());
    assert.ok(segunda.every((r) => r.inseridas === 0));
    assert.deepEqual(segunda.map((r) => [r.tabela, r.depois, r.md5]), primeira.map((r) => [r.tabela, r.depois, r.md5]));
  });

  test("linha já existente com conteúdo diferente: interrompe sem gravar (nunca sobrescreve)", async () => {
    const idRegra = Number((await origem.query("select id from protegido.regra_nome_popular")).rows[0].id);
    await destino.exec(`insert into protegido.regra_nome_popular (id, alvo, chave, motivo, evidencia, proposta_por) overriding system value
      values (${idRegra}, 'chave', 'outra chave', 'outro', 'diferente', 'x')`);
    const lotes = await contar(destino, "lote");
    await assert.rejects(publicarDados(origem, destino, opcoes()), /regra_nome_popular .* conteúdo diferente/);
    assert.equal(await contar(destino, "lote"), lotes);
  });

  test("licença CC BY-NC (ou não publicável) num lote: interrompe; nenhuma inclusão automática", async () => {
    await origem.exec(`insert into protegido.licenca_do_lote (lote_id, licenca, evidencia)
      select id, 'CC-BY-NC-4.0', '[SINTÉTICO]' from protegido.lote where descricao = 'sintetico-ocorrencias'`);
    await assert.rejects(planejarPublicacao(origem, destino, opcoes()), /licença CC-BY-NC-4.0 não é publicável automaticamente/);
    assert.equal(await contar(destino, "licenca_do_lote"), 0);
  });

  test("destino com a IUCN legível pelo papel de leitura: interrompe antes de qualquer gravação", async () => {
    await destino.exec("grant select on publico.avaliacao_iucn to bemtevi_leitura");
    await assert.rejects(planejarPublicacao(origem, destino, opcoes()), /avaliacao_iucn legível/);
  });

  test("SHA-256 do lote do MMA diferente do manifesto: interrompe", async () => {
    const outro = join(pasta, "manifesto-outro.json");
    await writeFile(outro, JSON.stringify({ ...manifesto, arquivos: [{ ...manifesto.arquivos[0], sha256: "0".repeat(64) }] }));
    await assert.rejects(planejarPublicacao(origem, destino, { manifestoMma: outro }), /não está no manifesto do MMA/);
  });

  test("referência ausente no destino (nome popular do tratamento): interrompe com o identificador", async () => {
    await origem.exec(`
      insert into protegido.nome_popular_recebido (lote_id, taxon_id, nome, idioma, nome_busca)
        select lote_id, taxon_id, '[SINTÉTICO] só na origem', 'PORTUGUES', '[sintetico] so na origem' from protegido.nome_popular_recebido order by id limit 1;
      insert into protegido.tratamento_nome_popular (nome_popular_id, tipos, justificativa, fonte_documental, proposta_por)
        select max(id), array['correcao_ortografica'], 'x', 'x', 'x' from protegido.nome_popular_recebido;`);
    const ausente = Number((await origem.query("select max(id) as id from protegido.nome_popular_recebido")).rows[0].id);
    await assert.rejects(planejarPublicacao(origem, destino, opcoes()), new RegExp(`nomes populares recebidos ausentes no destino: ${ausente}`));
  });

  test("falha no meio da gravação desfaz tudo (uma transação)", async () => {
    // Restrição só no destino: a gravação das linhas da lista falha depois de fonte, lote, arquivo e licenças.
    await destino.exec("alter table protegido.avaliacao_nacional_recebida add constraint teste_falha check (nome_recebido <> 'Sinteticus inexistens')");
    const antes = Object.fromEntries(await Promise.all(TABELAS.map(async (t) => [t.tabela, await contar(destino, t.tabela)])));
    await assert.rejects(publicarDados(origem, destino, opcoes()), /teste_falha/);
    const depois = Object.fromEntries(await Promise.all(TABELAS.map(async (t) => [t.tabela, await contar(destino, t.tabela)])));
    assert.deepEqual(depois, antes);
  });

  test("integração: depois da publicação, a auditoria do percurso público não tem falhas em nenhuma espécie", async () => {
    await publicarDados(origem, destino, opcoes());
    const { auditar } = await import("../../scripts/auditoria/consistencia.mjs");
    const ids = (await destino.query("select id::int8 as id from protegido.especie order by id")).rows.map((r) => Number(r.id));
    const resultado = await auditar((sql, p) => comoLeitura(destino, sql, p), ids);
    const falhas = resultado.filter((r) => !r.ok);
    assert.deepEqual(falhas, [], falhas.map((f) => `[${f.especie}] ${f.verificacao} ${f.detalhe}`).join("\n"));
    assert.ok(resultado.some((r) => r.verificacao.startsWith("sensível:")), "a espécie sensível foi auditada");
  });

  test("lista de tabelas: nada da IUCN, de ocorrências nem de revisão de conjuntos", () => {
    for (const t of TABELAS) assert.doesNotMatch(t.tabela, /iucn|ocorrencia|conjunto|revisao/);
  });
});
