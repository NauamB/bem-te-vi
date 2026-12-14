// Registra no banco LOCAL (dados/banco-local) a licença de lotes carregados antes da migração 20261130140000, a partir
// do manifesto versionado da fonte (dados/referencias/). Só registra quando fonte e versão do lote batem com o manifesto;
// lotes já registrados ficam como estão (protegido.licenca_do_lote é somente inserção). Não se conecta a serviço externo.
//
// Uso: node scripts/banco/licenca-de-lote.mjs
import { join } from "node:path";
import { lerManifesto, RAIZ } from "../ingestao/manifesto.mjs";
import { abrirBancoLocal } from "./local.mjs";

// Fontes com manifesto que declara licença e evidência.
const MANIFESTOS = { "flora-funga-brasil": join(RAIZ, "dados", "referencias", "flora-funga-brasil.json") };

const db = await abrirBancoLocal();
try {
  for (const [fonte, caminho] of Object.entries(MANIFESTOS)) {
    const m = await lerManifesto(caminho);
    const { rows } = await db.query(
      `select l.id, l.versao_fonte from protegido.lote l
       where l.fonte_codigo = $1 and not exists (select 1 from protegido.licenca_do_lote ll where ll.lote_id = l.id)`,
      [fonte],
    );
    for (const lote of rows) {
      if (lote.versao_fonte !== m.versao) {
        console.log(`lote ${lote.id} (${fonte} ${lote.versao_fonte}): manifesto é da versão ${m.versao}; não registrado`);
        continue;
      }
      await db.query("insert into protegido.licenca_do_lote (lote_id, licenca, evidencia) values ($1, $2, $3)", [lote.id, m.licenca, m.licenca_evidencia]);
      console.log(`lote ${lote.id} (${fonte} ${lote.versao_fonte}): ${m.licenca} registrada`);
    }
  }
  for (const r of (await db.query("select ll.lote_id, l.fonte_codigo, ll.licenca from protegido.licenca_do_lote ll join protegido.lote l on l.id = ll.lote_id order by 1")).rows) {
    console.log(`  lote ${r.lote_id}  ${r.fonte_codigo}  ${r.licenca}`);
  }
} finally {
  await db.close();
}
