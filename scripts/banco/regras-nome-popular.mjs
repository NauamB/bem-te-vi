// Aplica ao banco LOCAL as regras de exclusão de nomes populares e as decisões humanas registradas em
// dados/referencias/regras-nome-popular.json, e refaz o índice de busca. Não se conecta a serviço externo.
//
// Uso: node scripts/banco/regras-nome-popular.mjs
//
// Idempotente: uma regra já gravada (mesmo alvo, chave/registro e data da proposta) não é gravada de novo; uma
// decisão já gravada (mesma regra, situação e data) também não. As tabelas são somente inserção: corrigir uma decisão
// é acrescentar outra (ex.: "revogada") no arquivo.
import { join } from "node:path";
import { lerManifesto, RAIZ } from "../ingestao/manifesto.mjs";
import { abrirBancoLocal } from "./local.mjs";

export const ARQUIVO_REGRAS = join(RAIZ, "dados", "referencias", "regras-nome-popular.json");

// Com { transacaoAberta: true }, grava na transação já aberta pelo chamador (os testes a desfazem no fim).
export async function aplicarRegras(db, { arquivo = ARQUIVO_REGRAS, transacaoAberta = false } = {}) {
  const { regras } = await lerManifesto(arquivo);
  const relatorio = [];
  const emTransacao = transacaoAberta ? (fn) => fn(db) : (fn) => db.transaction(fn);
  await emTransacao(async (tx) => {
    for (const r of regras) {
      if (r.alvo === "registro") {
        const existe = (await tx.query("select 1 from protegido.nome_popular_recebido where id = $1", [r.nome_popular_id])).rows.length;
        if (!existe) throw new Error(`regra ${r.codigo}: registro ${r.nome_popular_id} não existe neste banco`);
      }
      const chave = r.alvo === "chave" ? r.chave : null;
      const registro = r.alvo === "registro" ? r.nome_popular_id : null;
      let id = (
        await tx.query(
          `select id from protegido.regra_nome_popular
           where alvo = $1 and chave is not distinct from $2 and nome_popular_id is not distinct from $3 and proposta_em = $4`,
          [r.alvo, chave, registro, r.proposta_em],
        )
      ).rows[0]?.id;
      if (!id) {
        id = (
          await tx.query(
            `insert into protegido.regra_nome_popular (alvo, chave, nome_popular_id, motivo, evidencia, proposta_por, proposta_em)
             values ($1, $2, $3, $4, $5, $6, $7) returning id`,
            [r.alvo, chave, registro, r.motivo, r.evidencia, r.proposta_por, r.proposta_em],
          )
        ).rows[0].id;
        relatorio.push(`regra ${r.codigo}: gravada (id ${id})`);
      }
      for (const d of r.decisoes) {
        const gravada = (
          await tx.query("select 1 from protegido.decisao_regra_nome_popular where regra_id = $1 and situacao = $2 and decidido_em = $3", [id, d.situacao, d.decidido_em])
        ).rows.length;
        if (gravada) continue;
        await tx.query(
          "insert into protegido.decisao_regra_nome_popular (regra_id, situacao, decidido_por, decidido_em, justificativa) values ($1, $2, $3, $4, $5)",
          [id, d.situacao, d.decidido_por, d.decidido_em, d.justificativa],
        );
        relatorio.push(`regra ${r.codigo}: decisão "${d.situacao}" de ${d.decidido_em} gravada`);
      }
    }
    await tx.query("select protegido.reconstruir_indice_busca()");
  });
  return relatorio;
}

if (import.meta.main) {
  const db = await abrirBancoLocal();
  try {
    const relatorio = await aplicarRegras(db);
    console.log(relatorio.length ? relatorio.join("\n") : "nada novo: regras e decisões já gravadas");
    for (const r of (await db.query("select id, alvo, coalesce(chave, nome_popular_id::text) as alvo_valor, motivo from protegido.regra_nome_popular_vigente order by id")).rows) {
      console.log(`  em vigor: regra ${r.id} (${r.alvo} = ${r.alvo_valor}, ${r.motivo})`);
    }
  } finally {
    await db.close();
  }
}
