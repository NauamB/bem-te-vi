// Sincronização de revisões entre o banco local (origem) e o publicado (destino) — passo 0 da integração da Fase 11.5.
// Dois bancos PGlite DESCARTÁVEIS com dados SINTÉTICOS. Nenhuma conexão com o Supabase.
//
// Cenário: quatro conjuntos aprovados e publicados (SA, SB, SC, SD) e um pendente (SN). Depois, na origem:
//   SA suspenso (revisão automática pendente) · SB rejeitado (revisão humana) · SC aprovado por pessoa com licença CC BY-NC
//   e licença efetiva dos registros alterada · SD com um registro revogado (removido na fonte).
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { carregarDownload } from "../../scripts/ingestao/gbif.mjs";
import {
  destinoPglite, diagnosticarRevisoes, origemPglite, publicarLote, retratoDestino, sincronizarRevisoes,
} from "../../scripts/banco/publicar-ocorrencias.mjs";
import { comoPapel, criarBanco, erroDe } from "./apoio.mjs";
import { BY, BYNC, dwcaSintetico } from "./dwca-sintetico.mjs";

const CHAVE = "0000000-000000000000700";
const reg = (g, d, lat, lon) => [g, d, "Plantae", "Sinteticus communis", "", "Sinteticus communis", lat, lon, "2020", BY, {}];
const REGISTROS = [
  reg("A1", "SA", "0.45", "0.15"), reg("A2", "SA", "0.55", "0.25"),
  reg("B1", "SB", "0.45", "0.35"), reg("B2", "SB", "0.55", "0.45"),
  reg("C1", "SC", "0.45", "0.55"), reg("C2", "SC", "0.55", "0.65"),
  reg("D1", "SD", "0.45", "0.75"), reg("D2", "SD", "0.55", "0.85"),
  ["N1", "SN", "Plantae", "Sinteticus communis", "", "Sinteticus communis", "0.65", "0.25", "2020", BYNC, {}],
];
const LICENCAS = { SA: BY, SB: BY, SC: BY, SD: BY, SN: BYNC };

const revisar = (db, chave, tipo, licenca, decisao) =>
  db.query(
    `insert into protegido.revisao_conjunto (conjunto_id, revisor, tipo, licenca_confirmada, condicoes_de_uso, atribuicao_exigida, decisao, justificativa)
     select id, '[SINTÉTICO] revisor', $2, $3, '[SINTÉTICO] condições', '[SINTÉTICO] crédito', $4, '[SINTÉTICO] teste de sincronização'
     from protegido.conjunto_dados where chave_externa = $1`,
    [chave, tipo, licenca, decisao],
  );
const publicos = async (db) =>
  Object.fromEntries((await comoPapel(db, "bemtevi_leitura",
    `select c.chave_externa as chave, count(o.id)::int as n from publico.conjunto_dados c
     left join publico.ocorrencia_celula o on o.conjunto_id = c.id group by 1`)).rows.map((r) => [r.chave, r.n]));
const vigente = async (db, chave) =>
  (await db.query(`select rv.decisao, rv.tipo, rv.licenca_confirmada from protegido.revisao_vigente rv join protegido.conjunto_dados c on c.id = rv.conjunto_id where c.chave_externa = $1`, [chave])).rows[0];

describe("sincronização de revisões", () => {
  let origem;
  let destino;
  const O = () => origemPglite(origem);
  const D = () => destinoPglite(destino);

  before(async () => {
    origem = await criarBanco({ sinteticos: true });
    destino = await criarBanco({ sinteticos: true });
    await carregarDownload(origem, {
      zip: dwcaSintetico(REGISTROS, LICENCAS),
      download: { chave: CHAVE, doi: "10.15468/dl.sinc", citacao: "[SINTÉTICO]", link: "https://teste.invalid/sinc.zip", tamanho_bytes: 1,
        sha256: "f".repeat(64), solicitado_em: "2026-11-18T00:00:00Z", baixado_em: "2026-11-18T01:00:00Z" },
      loteDef: { descricao: "[SINTÉTICO] sincronização", predicado: {} },
      fonteFlora: "teste-sintetico-taxonomia",
      ufCodigo: "99",
    });
    await publicarLote(O(), D(), CHAVE);
  });
  after(async () => {
    await origem?.close();
    await destino?.close();
  });

  test("logo após a publicação: sincronizado, nada a fazer", async () => {
    const r = await sincronizarRevisoes(O(), D());
    assert.deepEqual([r.sincronizado, r.mudancas], [true, 0]);
    const p = await publicos(destino);
    assert.deepEqual([p.SA, p.SB, p.SC, p.SD, p.SN], [2, 2, 2, 2, undefined], "SN (pendente) nunca foi publicado");
  });

  describe("depois de suspensão, rejeição, mudança de licença e revogação na origem", () => {
    before(async () => {
      await revisar(origem, "SA", "automatica", null, "pendente");
      await revisar(origem, "SB", "humana", "CC-BY-4.0", "rejeitado");
      await revisar(origem, "SC", "humana", "CC-BY-NC-4.0", "aprovado");
      await origem.query("update protegido.ocorrencia set licenca_efetiva = 'CC-BY-NC-4.0' where id_externo in ('C1', 'C2')");
      await origem.query("update protegido.ocorrencia set removido_na_fonte = true where id_externo = 'D2'");
    });

    test("diagnóstico aponta as três revisões e as três ocorrências alteradas", async () => {
      const d = await diagnosticarRevisoes(O(), D());
      assert.deepEqual([d.sincronizado, d.revisoesFaltantes.length, d.ocorrenciasAlteradas.length, d.inconsistencias], [false, 3, 3, []]);
    });

    test("ensaio: relata o antes e o depois e não grava nada", async () => {
      const antes = await retratoDestino(D());
      const r = await sincronizarRevisoes(O(), D(), { ensaio: true });
      assert.deepEqual([r.ensaio, r.destino_inalterado, r.revisoes_copiadas, r.ocorrencias_atualizadas], [true, true, 3, 3]);
      assert.deepEqual(r.conjuntos_alterados.map((c) => c.chave).sort(), ["SA", "SB", "SC", "SD"]);
      assert.equal(await retratoDestino(D()), antes);
      const p = await publicos(destino);
      assert.deepEqual([p.SA, p.SB, p.SD], [2, 2, 2], "nada mudou na camada pública");
    });

    test("falha no meio da transação: nada é gravado", async () => {
      const antes = await retratoDestino(D());
      const erro = await erroDe(() => sincronizarRevisoes(O(), D(), { aoAplicar: async () => { throw new Error("queda simulada"); } }));
      assert.match(erro, /queda simulada/);
      assert.equal(await retratoDestino(D()), antes);
    });

    test("sincronização real: suspensos e rejeitados somem da camada pública; licença e revogação aplicadas", async () => {
      const r = await sincronizarRevisoes(O(), D());
      assert.deepEqual([r.sincronizado, r.revisoes_copiadas, r.ocorrencias_atualizadas], [true, 3, 3]);
      assert.deepEqual(r.ocorrencias_por_campo, { licenca_efetiva: 2, removido_na_fonte: 1, generalizada_na_fonte: 0 });
      const sa = r.conjuntos_alterados.find((c) => c.chave === "SA");
      assert.deepEqual([sa.antes.decisao, sa.antes.registros_publicos, sa.depois.decisao, sa.depois.registros_publicos], ["aprovado", 2, "pendente", 0]);
      const p = await publicos(destino);
      assert.deepEqual([p.SA, p.SB, p.SC, p.SD], [undefined, undefined, 2, 1], "SA e SB fora de publico.conjunto_dados; SD perdeu o revogado");
      const sc = (await comoPapel(destino, "bemtevi_leitura", "select distinct licenca_efetiva from publico.ocorrencia_celula where conjunto like '%SC'")).rows;
      assert.deepEqual(sc, [{ licenca_efetiva: "CC-BY-NC-4.0" }]);
      for (const chave of ["SA", "SB", "SC", "SD"]) assert.deepEqual(await vigente(destino, chave), await vigente(origem, chave), chave);
      assert.equal((await diagnosticarRevisoes(O(), D())).sincronizado, true);
    });

    test("idempotente: repetir não grava nada", async () => {
      const antes = await retratoDestino(D());
      const r = await sincronizarRevisoes(O(), D());
      assert.deepEqual([r.sincronizado, r.mudancas], [true, 0]);
      assert.equal(await retratoDestino(D()), antes);
    });

    test("nova aprovação humana do conjunto suspenso devolve os registros à camada pública", async () => {
      await revisar(origem, "SA", "humana", "CC-BY-4.0", "aprovado");
      const r = await sincronizarRevisoes(O(), D());
      assert.equal(r.revisoes_copiadas, 1);
      assert.equal((await publicos(destino)).SA, 2);
    });

    test("revisões copiadas preservam id, revisor, data e justificativa (auditoria)", async () => {
      const campos = "id, conjunto_id, revisor, revisado_em::text, tipo, licenca_confirmada, decisao, justificativa";
      const q = (db) => db.query(`select ${campos} from protegido.revisao_conjunto order by id`).then((x) => x.rows);
      const ids = (await q(destino)).map((r) => r.id);
      assert.ok(ids.length >= 10, "revisões dos conjuntos sintéticos e do download");
      const daOrigem = (await q(origem)).filter((r) => ids.includes(r.id));
      assert.deepEqual(await q(destino), daOrigem);
    });

    test("divergência no destino (revisão que não existe na origem): interrompe sem gravar", async () => {
      await revisar(destino, "SD", "humana", "CC-BY-4.0", "rejeitado");
      const antes = await retratoDestino(D());
      assert.match(await erroDe(() => sincronizarRevisoes(O(), D())), /destino inconsistente com a origem/);
      assert.equal(await retratoDestino(D()), antes);
      assert.match(await erroDe(() => publicarLote(O(), D(), CHAVE)), /revisões fora de sincronia/);
    });
  });
});
