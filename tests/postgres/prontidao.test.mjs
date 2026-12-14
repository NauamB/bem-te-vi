// Revisão final de prontidão: scripts/auditoria/prontidao.mjs no PostgreSQL local e descartável, com volume SINTÉTICO
// do tamanho do Supabase, no estado de hoje do Supabase (1 a 8). Confere que a consulta embutida do índice conta
// exatamente as linhas que a migração 10 gera, e mede a razão entre as migrações 12/14 e essa consulta.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { listarMigracoes } from "../../scripts/banco/local.mjs";
import { RAZAO_MIGRACAO_12_14, verificarProntidao } from "../../scripts/auditoria/prontidao.mjs";
import { abrirCluster, conectar, gerarVolume, prepararComoSupabase, pular } from "./apoio.mjs";

describe("consultas de prontidão (só leitura) com volume do Supabase", { skip: pular }, () => {
  let cluster;
  let s;
  before(async () => {
    cluster = await abrirCluster();
    const { url } = await cluster.criarBanco("bemtevi_prontidao");
    s = conectar(url, { connection: { TimeZone: "UTC" } });
    await prepararComoSupabase(s, { ate: "20261118180000", sinteticos: true });
    await gerarVolume(s);
  });
  after(async () => {
    await s?.end();
    await cluster?.encerrar();
  });

  test("tudo numa transação só leitura; contagem idêntica ao índice real; razão 12/14 dentro da constante", async (t) => {
    const r = await s.begin("read only", (tx) => verificarProntidao(tx));
    assert.ok(r.p2_schemas.length === 4 && r.p3_donos.length > 0 && r.p4_registro.length === 1);
    assert.ok(r.contagens.nome_cientifico >= 200_000);
    // Aplica 9 a 14 e mede.
    const duracoes = {};
    for (const m of (await listarMigracoes()).filter((x) => x.nome >= "20261118180000" && x.nome < "20261201140000")) {
      const t0 = performance.now();
      await s.begin(async (tx) => {
        await tx.unsafe(m.sql);
        await tx`insert into supabase_migrations.schema_migrations (version, name, statements) values (${m.nome.slice(0, 14)}, ${m.nome.slice(15, -4)}, ${[m.sql]})`;
      });
      duracoes[m.nome.slice(0, 14)] = Math.round(performance.now() - t0);
      if (m.nome.startsWith("20261130120000")) {
        assert.equal((await s`select count(*)::int as n from protegido.indice_busca`)[0].n, r.indice.linhas, "consulta embutida = índice da migração 10");
      }
    }
    const pior = Math.max(duracoes["20261130140000"], duracoes["20261201130000"]);
    t.diagnostic(JSON.stringify({ consulta_ms: r.indice.ms, linhas: r.indice.linhas, duracoes, razao: +(pior / r.indice.ms).toFixed(2) }));
    assert.ok(pior / r.indice.ms <= RAZAO_MIGRACAO_12_14, `razão ${(pior / r.indice.ms).toFixed(2)} > ${RAZAO_MIGRACAO_12_14}`);
    // Critério (Etapa 4, D1): fator 3,75; consulta ≤ 7 s; estimativa ≤ 40 s; estimativa × 2 < 60 s.
    assert.equal(r.indice.estimativa_migracao_12_14_ms, Math.round(r.indice.ms * 3.75));
    assert.equal(r.indice.aprovado, r.indice.ms <= 7_000 && r.indice.estimativa_migracao_12_14_ms <= 40_000 && r.indice.estimativa_migracao_12_14_ms * 2 < 60_000);
  });
});
