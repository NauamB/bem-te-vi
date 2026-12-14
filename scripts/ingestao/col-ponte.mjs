// Ponte de nomes pelo Catalogue of Life XR (Etapa 2.1, 07/12/2026). Só consulta: para cada espécie da fauna SEM
// correspondência no CTFB, pergunta à API de correspondência do GBIF (/v2/species/match, checklistKey do COL XR) qual é o
// nome aceito. As respostas são guardadas como EVIDÊNCIA datada em dados/referencias/col-xr-ponte.json; o carregador
// (scripts/ingestao/ctfb-referencia.mjs) as usa só para propor correspondências CANDIDATAS, nunca efetivas.
//
// Uso: node --use-system-ca scripts/ingestao/col-ponte.mjs consultar
//
// Limitação registrada: a API do GBIF usa a cópia do COL XR que o GBIF mantém; em 07/12/2026 o registro do conjunto no
// GBIF indicava a versão 2026-08-26 XR, enquanto o ChecklistBank já publicava a 2026-11-20 XR. A versão exata usada
// em cada resposta não vem na resposta.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { RAIZ } from "./manifesto.mjs";

export const ARQUIVO_PONTE = join(RAIZ, "dados", "referencias", "col-xr-ponte.json");
export const CHECKLIST_COL = "7ddf754f-d193-4cc9-b351-99906754a03b";
const ENDPOINT = "https://api.gbif.org/v2/species/match";

// Resposta da API → só o que serve de evidência (sem a classificação inteira).
export function resumirResposta(nome, r) {
  if (!r?.usage) return { nome, correspondencia: "nenhuma" };
  const familia = r.classification?.find((c) => c.rank === "FAMILY")?.name ?? null;
  const aceito = r.acceptedUsage ?? (r.usage.status === "ACCEPTED" || r.usage.status === "PROVISIONALLY_ACCEPTED" ? r.usage : null);
  return {
    nome,
    correspondencia: r.usage.canonicalName === nome ? "exata" : "aproximada",
    col_id: r.usage.key,
    col_nome: r.usage.name,
    col_situacao: r.usage.status,
    col_aceito_id: aceito?.key ?? null,
    col_aceito: aceito?.canonicalName ?? null,
    col_aceito_autoria: aceito?.authorship ?? null,
    col_familia: familia,
  };
}

async function consultar(nome) {
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    try {
      const r = await fetch(`${ENDPOINT}?checklistKey=${CHECKLIST_COL}&kingdom=Animalia&scientificName=${encodeURIComponent(nome)}`);
      if (r.ok) return resumirResposta(nome, await r.json());
    } catch {
      // nova tentativa
    }
    await new Promise((ok) => setTimeout(ok, 1000 * (tentativa + 1)));
  }
  return { nome, correspondencia: "falha_na_consulta" };
}

if (import.meta.main && process.argv[2] === "consultar") {
  const { abrirBancoLocal } = await import("../banco/local.mjs");
  const db = await abrirBancoLocal();
  let nomes;
  try {
    await db.exec("begin read only");
    nomes = (
      await db.query(`select e.nome from protegido.especie e join protegido.lote l on l.id = e.lote_id
                      where l.fonte_codigo = 'gbif-taxonomia'
                        and not exists (select 1 from protegido.associacao_por_nome_cientifico a where a.especie_id = e.id)
                      group by e.nome order by e.nome`)
    ).rows.map((r) => r.nome);
    await db.exec("rollback");
  } finally {
    await db.close();
  }
  const respostas = [];
  for (let i = 0; i < nomes.length; i += 4) respostas.push(...(await Promise.all(nomes.slice(i, i + 4).map(consultar))));
  const arquivo = {
    descricao: "Respostas do COL XR (via API do GBIF) para as espécies da fauna sem correspondência no CTFB. Evidência para correspondências candidatas; não é referência.",
    endpoint: ENDPOINT,
    checklist_key: CHECKLIST_COL,
    versao_no_registro_do_gbif: "2026-08-26 XR (DOI 10.48580/dgyy9), conforme api.gbif.org/v1/dataset/7ddf754f-… em 07/12/2026",
    versao_vigente_no_checklistbank: "2026-11-20 XR (DOI 10.48580/dgzzc)",
    licenca: "CC BY (COL XR, ChecklistBank)",
    consultado_em: new Date().toISOString(),
    respostas,
  };
  await writeFile(ARQUIVO_PONTE, `${JSON.stringify(arquivo, null, 2)}\n`);
  const conta = respostas.reduce((m, r) => ((m[r.correspondencia] = (m[r.correspondencia] ?? 0) + 1), m), {});
  console.log(`${respostas.length} nomes consultados`, conta);
}
