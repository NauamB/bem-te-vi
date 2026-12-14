// DADOS SINTÉTICOS — só para testes (Etapa 4/P2 e P3). Lotes no formato dos lotes 10 (nomes do CTFB, conector ctfb@1),
// 11 (CTFB recorte MT, ctfb-referencia@1) e 12 (atualização incremental da Flora e Funga, flora-funga-atualizacao@1),
// uma lista nacional sintética e a regra de divulgação v1, sobre os dados de tests/banco/fixtures/sinteticos.sql.
// Funciona com a interface do PGlite (exec, query, transaction) e com comoPGlite (tests/postgres/apoio.mjs).
// Nomes "Sinteticus *" e "[SINTÉTICO]"; o código de fonte "ctfb" é exigido pela restrição de
// protegido.correspondencia_taxonomica, e a fonte está marcada como sintética.
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { aplicarRegra } from "../../../scripts/banco/sensibilidade.mjs";
import { carregarListas } from "../../../scripts/ingestao/mma-ameacadas.mjs";

const CSV = ["Nº;#;Família;Espécie ou Subespécie/Variedade;Categoria de Risco", "1; ;Sintéticaceae;Sinteticus florens;EN"].join("\r\n");
const bytes = Buffer.from(CSV, "latin1");
export const manifesto = {
  fonte: { codigo: "teste-sintetico-mma", nome: "[SINTÉTICO] Lista nacional de teste", url: "https://teste.invalid/mma", papel: "conservacao" },
  licenca: "CC-BY-4.0", licenca_evidencia: "[SINTÉTICO] teste", citacao: "[SINTÉTICO] citação", obtido_em: "2026-12-01T00:00:00Z",
  arquivos: [{
    nome: "[SINTÉTICO] flora", papel: "lista", grupo: "flora", url: "https://teste.invalid/mma/flora.csv", caminho_local: "flora.csv",
    tamanho_bytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex"), last_modified_servidor: "teste",
    colunas: { linha: 0, nova_inclusao: 1, familia: 2, nome: 3, categoria: 4 }, ato_normativo: "[SINTÉTICO] Portaria nº 1/2026", ato_publicado_em: "2026-01-02",
  }],
};

// Grava o manifesto sintético na pasta e devolve o caminho (opção manifestoMma da publicação).
export async function gravarManifesto(pasta) {
  const caminho = join(pasta, "manifesto-mma-sintetico.json");
  await writeFile(caminho, JSON.stringify(manifesto));
  return caminho;
}

// Base comum à origem e ao destino (mesmos identificadores): flora para a lista do MMA e uma espécie de fauna.
// A fonte já publicada precisa ser idêntica nos dois lados (no Supabase ela chegou por cópia, com o mesmo carimbo).
export async function baseComum(db) {
  await db.exec(`
    update protegido.fonte set criado_em = '2026-11-16T00:00:00Z';
    insert into protegido.nome_recebido (lote_id, taxon_id, nome, rank, status)
      select id, 'F1', 'Sinteticus florens', 'especie', 'aceito' from protegido.lote where descricao = 'sintetico-taxonomia';
    insert into protegido.especie (nome, familia, genero, lote_id, taxon_id, reino)
      select 'Sinteticus florens', 'Sinteticaceae', 'Sinteticus', id, 'F1', 'Plantae' from protegido.lote where descricao = 'sintetico-taxonomia';
    insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, rank, status, especie_id, nome_canonico, nome_busca)
      select r.lote_id, r.id, r.taxon_id, r.nome, 'especie', 'aceito', e.id, r.nome, lower(r.nome)
      from protegido.nome_recebido r join protegido.especie e on e.nome = r.nome where r.taxon_id = 'F1';
    insert into protegido.especie (nome, familia, genero, lote_id, taxon_id, reino)
      select 'Sinteticus fauna', 'Sinteticidae', 'Sinteticus', id, 'A1', 'Animalia' from protegido.lote where descricao = 'sintetico-taxonomia';
    select protegido.reconstruir_indice_busca();`);
}

// Lotes novos só na origem, como os carregadores os gravam.
export async function lotesNovos(db) {
  await carregarListas(db, { manifesto, arquivos: { "flora.csv": bytes } });
  await db.exec(`
    insert into protegido.fonte (codigo, nome, papel, url) values ('ctfb', '[SINTÉTICO] Catálogo de teste', 'taxonomia', 'https://teste.invalid/ctfb');
    insert into protegido.lote (fonte_codigo, descricao, versao_fonte, versao_conector, situacao, concluido_em) values
      ('ctfb', 'sintetico-ctfb-nomes', 'v-teste', 'ctfb@1', 'ok', now()),
      ('ctfb', 'sintetico-ctfb-referencia', 'v-teste', 'ctfb-referencia@1', 'ok', now()),
      ('teste-sintetico-taxonomia', 'sintetico-flora-atualizacao', 'v-teste-2', 'flora-funga-atualizacao@1', 'ok', now());
    insert into protegido.licenca_do_lote (lote_id, licenca, evidencia)
      select id, 'CC-BY-4.0', '[SINTÉTICO] teste' from protegido.lote where descricao like 'sintetico-ctfb-%' or descricao = 'sintetico-flora-atualizacao';

    -- lote de nomes (como o 10): C1 = espécie de fauna existente (associação); C2 sem ligação; nome de C3 (táxon do lote 11).
    insert into protegido.nome_recebido (lote_id, taxon_id, nome, rank, status, reino, familia, genero, especifico)
      select l.id, v.t, v.n, 'species', 'accepted', 'Animalia', 'Sinteticidae', 'Sinteticus', v.e from protegido.lote l,
        (values ('C1', 'Sinteticus fauna', 'fauna'), ('C2', 'Sinteticus ignotus', 'ignotus')) v(t, n, e) where l.descricao = 'sintetico-ctfb-nomes';
    insert into protegido.nome_popular_recebido (lote_id, taxon_id, nome, idioma, nome_busca)
      select l.id, v.t, v.n, 'PORTUGUES', lower(v.n) from protegido.lote l,
        (values ('C1', '[SINTÉTICO] bicho-um'), ('C2', '[SINTÉTICO] bicho-dois'), ('C3', '[SINTÉTICO] bicho-tres')) v(t, n) where l.descricao = 'sintetico-ctfb-nomes';
    insert into protegido.associacao_por_nome_cientifico (lote_id, taxon_id, especie_id, criterio, nome_fonte, binomio, familia_fonte, nome_especie, familia_especie)
      select l.id, 'C1', e.id, 'binomio_identico_aceito_unico', 'Sinteticus fauna', 'Sinteticus fauna', 'Sinteticidae', e.nome, e.familia
      from protegido.lote l, protegido.especie e where l.descricao = 'sintetico-ctfb-nomes' and e.nome = 'Sinteticus fauna';

    -- lote de referência (como o 11): espécie nova C3, correspondências (efetivas e uma candidata) e distribuição declarada.
    insert into protegido.nome_recebido (lote_id, taxon_id, nome, rank, status, reino, familia, genero, especifico)
      select id, 'C3', 'Sinteticus novus', 'species', 'accepted', 'Animalia', 'Sinteticidae', 'Sinteticus', 'novus' from protegido.lote where descricao = 'sintetico-ctfb-referencia';
    insert into protegido.especie (nome, familia, genero, lote_id, taxon_id, reino)
      select 'Sinteticus novus', 'Sinteticidae', 'Sinteticus', id, 'C3', 'Animalia' from protegido.lote where descricao = 'sintetico-ctfb-referencia';
    insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, rank, status, especie_id, nome_canonico, nome_busca)
      select r.lote_id, r.id, r.taxon_id, r.nome, 'especie', 'aceito', e.id, r.nome, lower(r.nome)
      from protegido.nome_recebido r join protegido.especie e on e.lote_id = r.lote_id and e.taxon_id = r.taxon_id where r.taxon_id = 'C3';
    insert into protegido.correspondencia_taxonomica (especie_id, fonte_codigo, versao_fonte, taxon_id_fonte, nome_fonte, situacao, criterio, evidencia)
      select e.id, 'ctfb', 'v-teste', v.t, v.n, v.s, v.c, '{"teste": "[SINTÉTICO]"}'::jsonb from protegido.especie e join (values
        ('Sinteticus novus', 'C3', 'Sinteticus novus', 'efetiva', 'taxon_id_da_referencia'),
        ('Sinteticus fauna', 'C1', 'Sinteticus fauna', 'efetiva', 'binomio_identico_aceito_unico'),
        ('Sinteticus communis', 'C2', 'Sinteticus ignotus', 'candidata', 'sinonimo_no_ctfb')) v(e, t, n, s, c) on v.e = e.nome;
    insert into protegido.distribuicao_declarada (lote_id, taxon_id, uf)
      select id, 'C3', 'BR-MT' from protegido.lote where descricao = 'sintetico-ctfb-referencia';

    -- atualização incremental (como o 12): espécie nova, nome popular novo e o nome de T2 alterado, com o registro.
    insert into protegido.nome_recebido (lote_id, taxon_id, nome, rank, status)
      select id, 'F3', 'Sinteticus additus', 'especie', 'aceito' from protegido.lote where descricao = 'sintetico-flora-atualizacao';
    insert into protegido.especie (nome, familia, genero, lote_id, taxon_id, reino)
      select 'Sinteticus additus', 'Sinteticaceae', 'Sinteticus', id, 'F3', 'Plantae' from protegido.lote where descricao = 'sintetico-flora-atualizacao';
    insert into protegido.nome_cientifico (lote_id, recebido_id, taxon_id, nome, rank, status, especie_id, nome_canonico, nome_busca)
      select r.lote_id, r.id, r.taxon_id, r.nome, 'especie', 'aceito', e.id, r.nome, lower(r.nome)
      from protegido.nome_recebido r join protegido.especie e on e.lote_id = r.lote_id and e.taxon_id = r.taxon_id where r.taxon_id = 'F3';
    insert into protegido.nome_popular_recebido (lote_id, taxon_id, nome, idioma, nome_busca)
      select id, 'F3', '[SINTÉTICO] erva-nova', 'PORTUGUES', '[sintetico] erva-nova' from protegido.lote where descricao = 'sintetico-flora-atualizacao';
    create temp table antes_t2 as select c.id, to_jsonb(c) as nc, (select to_jsonb(e) from protegido.especie e where e.id = c.especie_id) as especie
      from protegido.nome_cientifico c where c.taxon_id = 'T2';
    update protegido.nome_cientifico set nome = 'Sinteticus rarissimus', nome_canonico = 'Sinteticus rarissimus', nome_busca = 'sinteticus rarissimus' where taxon_id = 'T2';
    update protegido.especie set nome = 'Sinteticus rarissimus' where id = (select especie_id from protegido.nome_cientifico where taxon_id = 'T2');
    insert into protegido.atualizacao_referencia (lote_id, tipo, taxon_id, nome_cientifico_id, antes, depois)
      select l.id, 'nome_alterado', 'T2', a.id, jsonb_build_object('nc', a.nc, 'especie', a.especie),
             jsonb_build_object('nc', to_jsonb(c), 'especie', (select to_jsonb(e) from protegido.especie e where e.id = c.especie_id))
      from antes_t2 a join protegido.nome_cientifico c on c.id = a.id, protegido.lote l where l.descricao = 'sintetico-flora-atualizacao';
    insert into protegido.especie_substituida (especie_id, substituta_id, lote_id, motivo)
      select (select id from protegido.especie where nome = 'Sinteticus communis'), (select id from protegido.especie where nome = 'Sinteticus additus'), id, 'aceito_passou_a_sinonimo'
      from protegido.lote where descricao = 'sintetico-flora-atualizacao';
    drop table antes_t2;`);
  await aplicarRegra(db, { decididoEm: "2026-12-07T00:00:00Z" });
  await db.exec("select protegido.reconstruir_indice_busca()");
}
