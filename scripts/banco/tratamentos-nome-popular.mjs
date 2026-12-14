// Aplica ao banco LOCAL os tratamentos de nomes populares e as decisões humanas registrados em
// dados/referencias/tratamentos-nome-popular.json, e refaz o índice de busca. Não se conecta a serviço externo.
//
// Uso: node scripts/banco/tratamentos-nome-popular.mjs
//
// Antes de gravar, cada registro original é localizado pela fonte, versão, taxonID e pelo nome, idioma e região
// EXATOS do arquivo; se a fonte mudou (registro ausente, repetido ou com outro id), nada é gravado.
// Idempotente: um tratamento já gravado (mesmo registro original e data da proposta) não é gravado de novo, mas é
// conferido com o arquivo; uma decisão já gravada (mesmo tratamento, situação e data) também não. As tabelas são
// somente inserção: reverter é acrescentar uma decisão "revogada" no arquivo e rodar de novo.
import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { lerManifesto, RAIZ } from "../ingestao/manifesto.mjs";
import { abrirBancoLocal } from "./local.mjs";

export const ARQUIVO_TRATAMENTOS = join(RAIZ, "dados", "referencias", "tratamentos-nome-popular.json");

const CAMPOS_NOME = ["nome", "idioma", "regiao", "especime_testemunho", "anotacao_linguistica"];
const nomeDoArquivo = (n, ordem) => ({ ordem, ...Object.fromEntries(CAMPOS_NOME.map((c) => [c, n[c] ?? null])) });

// Registro original do tratamento, conferido campo a campo. Com conferirId: false (amostra de testes, cujos ids
// diferem dos do banco local), basta a correspondência pelos demais campos.
async function localizarOriginal(tx, codigo, o, conferirId) {
  const { rows } = await tx.query(
    `select p.id from protegido.nome_popular_recebido p join protegido.lote l on l.id = p.lote_id
     where l.fonte_codigo = $1 and l.versao_fonte = $2 and p.taxon_id = $3 and p.nome = $4
       and p.idioma is not distinct from $5 and p.localidade is not distinct from $6`,
    [o.fonte_codigo, o.versao_fonte, o.taxon_id, o.nome, o.idioma ?? null, o.localidade ?? null],
  );
  if (rows.length !== 1) throw new Error(`tratamento ${codigo}: o registro original "${o.nome}" (taxonID ${o.taxon_id}) foi encontrado ${rows.length} vezes; esperado 1`);
  const id = Number(rows[0].id);
  if (conferirId && id !== o.nome_popular_id) throw new Error(`tratamento ${codigo}: o registro original tem id ${id} neste banco; o arquivo diz ${o.nome_popular_id}`);
  return id;
}

// Com { transacaoAberta: true }, grava na transação já aberta pelo chamador (os testes a desfazem no fim).
export async function aplicarTratamentos(db, { arquivo = ARQUIVO_TRATAMENTOS, transacaoAberta = false, conferirId = true } = {}) {
  const { tratamentos } = await lerManifesto(arquivo);
  const relatorio = [];
  const emTransacao = transacaoAberta ? (fn) => fn(db) : (fn) => db.transaction(fn);
  await emTransacao(async (tx) => {
    for (const t of tratamentos) {
      const original = await localizarOriginal(tx, t.codigo, t.original, conferirId);
      const nomes = t.nomes.map((n, i) => nomeDoArquivo(n, i + 1));
      let id = (await tx.query("select id from protegido.tratamento_nome_popular where nome_popular_id = $1 and proposta_em = $2", [original, t.proposta_em])).rows[0]?.id;
      if (id) {
        const gravado = (await tx.query("select tipos, justificativa, fonte_documental, referencia_url from protegido.tratamento_nome_popular where id = $1", [id])).rows[0];
        const nomesGravados = (await tx.query(`select ordem, ${CAMPOS_NOME.join(", ")} from protegido.nome_popular_tratado where tratamento_id = $1 order by ordem`, [id])).rows;
        const esperado = { tipos: t.tipos, justificativa: t.justificativa, fonte_documental: t.fonte_documental, referencia_url: t.referencia_url ?? null, nomes };
        if (!isDeepStrictEqual({ ...gravado, nomes: nomesGravados }, esperado)) {
          throw new Error(`tratamento ${t.codigo}: já gravado (id ${id}) com conteúdo diferente do arquivo; para mudar, revogue-o e proponha outro`);
        }
      } else {
        id = (
          await tx.query(
            `insert into protegido.tratamento_nome_popular (nome_popular_id, tipos, justificativa, fonte_documental, referencia_url, proposta_por, proposta_em)
             values ($1, $2, $3, $4, $5, $6, $7) returning id`,
            [original, t.tipos, t.justificativa, t.fonte_documental, t.referencia_url ?? null, t.proposta_por, t.proposta_em],
          )
        ).rows[0].id;
        for (const n of nomes) {
          await tx.query(
            `insert into protegido.nome_popular_tratado (tratamento_id, ordem, ${CAMPOS_NOME.join(", ")}) values ($1, $2, $3, $4, $5, $6, $7)`,
            [id, n.ordem, ...CAMPOS_NOME.map((c) => n[c])],
          );
        }
        relatorio.push(`tratamento ${t.codigo}: gravado (id ${id}, registro original ${original})`);
      }
      for (const d of t.decisoes) {
        const gravada = (
          await tx.query("select 1 from protegido.decisao_tratamento_nome_popular where tratamento_id = $1 and situacao = $2 and decidido_em = $3", [id, d.situacao, d.decidido_em])
        ).rows.length;
        if (gravada) continue;
        await tx.query(
          "insert into protegido.decisao_tratamento_nome_popular (tratamento_id, situacao, decidido_por, decidido_em, justificativa) values ($1, $2, $3, $4, $5)",
          [id, d.situacao, d.decidido_por, d.decidido_em, d.justificativa],
        );
        relatorio.push(`tratamento ${t.codigo}: decisão "${d.situacao}" de ${d.decidido_em} gravada`);
      }
    }
    await tx.query("select protegido.reconstruir_indice_busca()");
  });
  return relatorio;
}

if (import.meta.main) {
  const db = await abrirBancoLocal();
  try {
    const relatorio = await aplicarTratamentos(db);
    console.log(relatorio.length ? relatorio.join("\n") : "nada novo: tratamentos e decisões já gravados");
    const { rows } = await db.query(
      `select v.id, v.nome_popular_id, p.nome as original, nt.nome as tratado, v.tipos, v.decidido_em
       from protegido.tratamento_nome_popular_vigente v
       join protegido.nome_popular_recebido p on p.id = v.nome_popular_id
       join protegido.nome_popular_tratado nt on nt.tratamento_id = v.id order by v.nome_popular_id`,
    );
    for (const r of rows) console.log(`  em vigor: tratamento ${r.id} (registro ${r.nome_popular_id}) "${r.original}" → "${r.tratado}" [${r.tipos.join(", ")}]`);
  } finally {
    await db.close();
  }
}
