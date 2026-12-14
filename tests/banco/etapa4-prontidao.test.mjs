// Etapa 4, decisão D1: critério de prontidão do índice (scripts/auditoria/prontidao.mjs, avaliarIndice). Sem banco.
// Fator 3,75 (razão medida 3,13 em condições controladas + 20%; docs/infra/TEMPOS_ETAPA4.json); consulta ≤ 7 s;
// estimativa de cada migração ≤ 40 s; estimativa × 2 < 60 s.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  avaliarIndice, LIMITE_CONSULTA_MS, LIMITE_INSTRUCAO_MS, LIMITE_MIGRACAO_MS, RAZAO_CRITERIO_12_14, RAZAO_MIGRACAO_12_14,
} from "../../scripts/auditoria/prontidao.mjs";

describe("critério de prontidão do índice (D1)", () => {
  test("constantes: fator 3,75 no critério; 6,5 continua só como teto da razão local do teste; limites 7 s, 40 s e 60 s", () => {
    assert.equal(RAZAO_CRITERIO_12_14, 3.75);
    assert.equal(RAZAO_MIGRACAO_12_14, 6.5);
    assert.equal(LIMITE_CONSULTA_MS, 7_000);
    assert.equal(LIMITE_MIGRACAO_MS, 40_000);
    assert.equal(LIMITE_INSTRUCAO_MS, 60_000);
  });

  test("medidas reais do Supabase em 11/12 (5.864 e 6.135–6.501 ms): aprovadas pelo critério novo", () => {
    for (const ms of [5_864, 6_135, 6_220, 6_301, 6_383, 6_501]) {
      const r = avaliarIndice(ms);
      assert.equal(r.estimativa_migracao_12_14_ms, Math.round(ms * 3.75));
      assert.ok(r.aprovado, `${ms} ms`);
      assert.deepEqual(r.condicoes, { consulta_ate_7s: true, migracao_ate_40s: true, estimativa_x2_abaixo_de_60s: true });
    }
    // Com o fator antigo (6,5), 5.864 ms reprovaria: 38.116 × 2 = 76.232 ≥ 60.000.
    assert.ok(Math.round(5_864 * 6.5) * 2 >= 60_000);
  });

  test("fronteiras: 7.000 ms aprova; 7.001 ms reprova pela consulta; acima de 8 s reprova também pela estimativa × 2", () => {
    assert.equal(avaliarIndice(7_000).aprovado, true);
    const r = avaliarIndice(7_001);
    assert.equal(r.aprovado, false);
    assert.deepEqual(r.condicoes, { consulta_ate_7s: false, migracao_ate_40s: true, estimativa_x2_abaixo_de_60s: true });
    const lento = avaliarIndice(8_000);
    assert.equal(lento.condicoes.estimativa_x2_abaixo_de_60s, false);
    const muito = avaliarIndice(11_000);
    assert.deepEqual(muito.condicoes, { consulta_ate_7s: false, migracao_ate_40s: false, estimativa_x2_abaixo_de_60s: false });
    assert.equal(muito.aprovado, false);
  });
});
