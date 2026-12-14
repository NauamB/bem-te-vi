// Reversão ESTRUTURAL das migrações 9 em diante (Fase 20.3), a partir dos scripts de supabase/reversao/.
// Só para bancos LOCAIS (PGlite): não há caminho remoto aqui. Reverter no Supabase exige autorização e ferramenta própria.
//
// Regras:
//   - ordem inversa à da aplicação; um grupo atômico (GRUPOS_ATOMICOS) é revertido inteiro, numa só transação;
//   - cada lote numa transação, junto com a remoção do registro em bemtevi_local.migracao;
//   - nenhum dado é apagado: os scripts recusam-se a rodar quando a estrutura a remover contém dados.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { GRUPOS_ATOMICOS, listarMigracoes, RAIZ } from "./local.mjs";

const PASTA_REVERSAO = join(RAIZ, "supabase", "reversao");
const PRIMEIRA_REVERSIVEL = "20261118180000";

export async function scriptDeReversao(nome) {
  return readFile(join(PASTA_REVERSAO, `${nome.slice(0, 14)}.reverter.sql`), "utf8");
}

// Lotes de reversão para voltar ao estado logo depois da migração `alvo` (prefixo de 14 dígitos; ela fica).
export async function planejarReversao(aplicadas, alvo) {
  const todas = (await listarMigracoes()).filter((m) => aplicadas.has(m.nome));
  const indiceAlvo = todas.findIndex((m) => m.nome.startsWith(alvo));
  if (indiceAlvo < 0) throw new Error(`migração ${alvo} não está aplicada`);
  const reverter = todas.slice(indiceAlvo + 1).reverse();
  if (reverter.some((m) => m.nome < PRIMEIRA_REVERSIVEL)) throw new Error("só as migrações a partir de 20261118180000 têm script de reversão");
  const lotes = [];
  const usados = new Set();
  for (const m of reverter) {
    if (usados.has(m.nome)) continue;
    const grupo = GRUPOS_ATOMICOS.find((g) => g.some((p) => m.nome.startsWith(p)));
    const lote = grupo ? reverter.filter((x) => grupo.some((p) => x.nome.startsWith(p))) : [m];
    if (grupo && lote.length !== grupo.filter((p) => todas.some((x) => x.nome.startsWith(p))).length) {
      throw new Error(`grupo atômico ${grupo.join(" + ")} só pode ser revertido inteiro (o alvo está dentro dele)`);
    }
    lote.forEach((x) => usados.add(x.nome));
    lotes.push(lote);
  }
  return lotes;
}

export async function reverterAte(db, alvo) {
  const aplicadas = new Set((await db.query("select nome from bemtevi_local.migracao")).rows.map((r) => r.nome));
  const revertidas = [];
  for (const lote of await planejarReversao(aplicadas, alvo)) {
    await db.transaction(async (tx) => {
      for (const m of lote) {
        await tx.exec(await scriptDeReversao(m.nome));
        await tx.query("delete from bemtevi_local.migracao where nome = $1", [m.nome]);
      }
    });
    revertidas.push(...lote.map((m) => m.nome));
  }
  return revertidas;
}
