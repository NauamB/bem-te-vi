// Propostas individuais de efetivação das correspondências candidatas (Etapa 2.2, fechamento, 07/12/2026). Só leitura
// do banco; grava os REGISTROS DE DECISÃO em branco (dados/referencias/decisoes-correspondencia.json), para aprovação
// caso a caso. Nada é efetivado aqui.
//
// Uso: node scripts/auditoria/propostas-correspondencia.mjs [--md arquivo]
//
// Entram só as candidatas "sinonimo_no_ctfb_confirmado_col_xr" com recomendação "efetivar após decisão registrada"
// (scripts/auditoria/candidatas.mjs). Para cada uma, o impacto é medido no banco: registros públicos e nomes da
// espécie (que NÃO mudam de espécie: o id é o mesmo), sinônimos e nomes populares do táxon do CTFB, presença do nome
// aceito do CTFB nas listas nacionais e na busca, e distribuição declarada em MT.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { recomendar } from "./candidatas.mjs";

export const ARQUIVO_DECISOES = "dados/referencias/decisoes-correspondencia.json";

if (import.meta.main) {
  const { abrirBancoLocal, RAIZ } = await import("../banco/local.mjs");
  const pasta = join(RAIZ, "dados", "originais", "ctfb");
  const arquivos = unzipSync(readFileSync(join(pasta, readdirSync(pasta).find((f) => f.endsWith(".zip")))), { filter: (f) => ["taxon.txt", "vernacularname.txt", "distribution.txt"].includes(f.name) });
  const linhas = (n) => strFromU8(arquivos[n]).split(/\r?\n/).slice(1).filter(Boolean).map((l) => l.split("\t"));
  const taxa = linhas("taxon.txt");
  const porId = new Map(taxa.map((c) => [c[0], c]));
  const sinonimosDe = new Map();
  for (const c of taxa) if (c[24] === "synonym" && c[2]) (sinonimosDe.get(c[2]) ?? sinonimosDe.set(c[2], []).get(c[2])).push(c);
  const vern = new Map();
  for (const c of linhas("vernacularname.txt")) (vern.get(c[0]) ?? vern.set(c[0], []).get(c[0])).push(c[1]);
  const mt = new Set(linhas("distribution.txt").filter((c) => c[1] === "BR-MT").map((c) => c[0]));

  const db = await abrirBancoLocal();
  let cand;
  try {
    await db.exec("begin read only");
    cand = (await db.query(
      `select c.id::int as correspondencia_id, e.id::int as especie_id, e.nome as nome_anterior, e.taxon_id as gbif_species_key, e.familia as familia_gbif,
              c.taxon_id_fonte as ctfb_taxon_id, c.nome_fonte as nome_destino, c.versao_fonte, c.evidencia,
              (select count(*)::int from publico.ocorrencia o where o.especie_id = e.id) as registros_publicos,
              (select count(*)::int from protegido.ocorrencia o join protegido.nome_cientifico n on n.id = o.nome_cientifico_id where n.especie_id = e.id) as registros_totais,
              (select count(*)::int from publico.nome_popular n where n.especie_id = e.id) as nomes_populares_atuais,
              (select string_agg(distinct a.categoria, ', ') from publico.avaliacao_nacional a where a.especie_id = e.id) as nacional_atual,
              (select string_agg(distinct r.categoria || ' (' || r.ato_normativo || ')', '; ') from protegido.avaliacao_nacional_recebida r where r.nome_normalizado = c.nome_fonte) as nacional_do_nome_destino,
              exists (select 1 from publico.busca b where b.chave = protegido.chave_busca(lower(c.nome_fonte))) as destino_ja_buscavel,
              exists (select 1 from protegido.especie x where x.nome = c.nome_fonte and x.reino = 'Animalia') as destino_ja_e_especie
       from protegido.correspondencia_taxonomica c join protegido.especie e on e.id = c.especie_id
       where c.situacao = 'candidata' and c.criterio = 'sinonimo_no_ctfb_confirmado_col_xr' order by e.nome`)).rows;
    await db.exec("rollback");
  } finally {
    await db.close();
  }
  const porAlvo = cand.reduce((m, c) => ((m[c.ctfb_taxon_id] = (m[c.ctfb_taxon_id] ?? 0) + 1), m), {});
  const propostas = [];
  for (const c of cand) {
    const destino = porId.get(c.ctfb_taxon_id);
    const sinonimos = sinonimosDe.get(c.ctfb_taxon_id) ?? [];
    const sinonimoRecebido = sinonimos.filter((s) => `${s[18]} ${s[20]}` === c.nome_anterior && !s[21]);
    const col = c.evidencia.col_xr ?? {};
    const caso = {
      nome_recebido: c.nome_anterior, nome_ctfb: c.nome_destino, col_aceito: col.col_aceito, sinonimos_ctfb_com_o_nome: taxa.filter((t) => t[22] === "species" && !t[21] && `${t[18]} ${t[20]}` === c.nome_anterior).length,
      familia_base: c.familia_gbif, familia_ctfb: destino?.[14] ?? null, familia_col: col.col_familia ?? null, ctfb_aceito_ja_e_especie_da_base: c.destino_ja_e_especie,
    };
    const r = recomendar(caso, porAlvo[c.ctfb_taxon_id]);
    if (r.recomendacao !== "efetivar após decisão registrada") continue;
    propostas.push({
      correspondencia_id: c.correspondencia_id,
      especie_id: c.especie_id,
      gbif_species_key: c.gbif_species_key,
      nome_anterior: c.nome_anterior,
      nome_destino: c.nome_destino,
      ctfb: { versao: c.versao_fonte, taxon_id: c.ctfb_taxon_id, nome: destino?.[4] ?? null, familia: destino?.[14] ?? null, sinonimo_taxon_ids: sinonimoRecebido.map((s) => s[0]), sinonimo_nomes: sinonimoRecebido.map((s) => s[4]) },
      col_xr: { id_do_nome: col.col_id ?? null, situacao: col.col_situacao ?? null, id_do_aceito: col.col_aceito_id ?? null, aceito: col.col_aceito ?? null, familia: col.col_familia ?? null, consulta: "API do GBIF /v2/species/match, checklistKey 7ddf754f-…, 07/12/2026" },
      tipo: r.tipo,
      evidencia: `CTFB ${c.versao_fonte}: o táxon ${sinonimoRecebido.map((s) => s[0]).join("/")} (${sinonimoRecebido.map((s) => s[4]).join("; ")}) é sinônimo de ${c.ctfb_taxon_id} (${destino?.[4]}). COL XR: ${col.col_id} (${col.col_situacao}) → ${col.col_aceito_id} (${col.col_aceito}). Família: GBIF ${c.familia_gbif}; CTFB ${destino?.[14]}; COL ${col.col_familia}. Nenhum outro táxon do CTFB com o nome recebido; nenhuma outra candidata para o mesmo aceito.`,
      justificativa_proposta: r.tipo === "correção de grafia (terminação do epíteto)"
        ? "Mesma espécie: o nome recebido do GBIF tem a terminação do epíteto que o CTFB e o COL XR corrigiram."
        : "Mesma espécie (mesmo epíteto) transferida de gênero; o CTFB e o COL XR, independentes, registram o nome recebido do GBIF como sinônimo do mesmo aceito.",
      impacto: {
        especie_e_id: `a espécie ${c.especie_id} continua a mesma (id, registros e nomes não mudam de espécie)`,
        classificacao_exibida: `passaria a ser a do CTFB: ${c.nome_destino}, família ${destino?.[14]}${destino?.[14] !== c.familia_gbif ? ` (hoje ${c.familia_gbif})` : ""}; deixa de ser "provisória"`,
        sinonimos: `o CTFB registra ${sinonimos.length} sinônimo(s) para o aceito (${sinonimos.map((s) => s[4]).join("; ")}); hoje nenhum deles entra na busca desta espécie`,
        busca: c.destino_ja_buscavel
          ? `o nome ${c.nome_destino} já é encontrado na busca`
          : `o nome ${c.nome_destino} NÃO passaria a ser encontrado só com a efetivação: exige registrar o nome aceito do CTFB como nome científico da espécie (regra a aprovar); o nome antigo continua sendo encontrado`,
        nomes_populares: `${c.nomes_populares_atuais} hoje; o CTFB tem ${(vern.get(c.ctfb_taxon_id) ?? []).length} para o aceito (${(vern.get(c.ctfb_taxon_id) ?? []).join("; ") || "nenhum"}), que só chegariam com a mesma regra`,
        ocorrencias: `${c.registros_publicos} registro(s) público(s) (${c.registros_totais} no total) continuam ligados à mesma espécie; nenhuma transferência`,
        distribuicao_declarada: mt.has(c.ctfb_taxon_id) ? "passaria a mostrar BR-MT declarada pelo CTFB" : "o CTFB não declara MT para o aceito: nada muda",
        lista_nacional: c.nacional_do_nome_destino ? `o nome de destino consta da lista nacional (${c.nacional_do_nome_destino}); só seria associado com a regra de nomes acima` : `nem o nome atual (${c.nacional_atual ?? "sem categoria"}) nem o de destino constam da lista nacional`,
      },
      decisao: { situacao: "aguardando_decisao", decidido_por: null, decidido_em: null, justificativa: null },
    });
  }
  const arquivo = {
    descricao: "Registros de decisão humana para efetivar correspondências candidatas CTFB (confirmadas pelo COL XR). Cada item só pode ser efetivado com decisao.situacao = 'aprovada', decidido_por, decidido_em e justificativa preenchidos. Itens rejeitados ou não decididos não têm efeito. Decisões já registradas não são reescritas: uma decisão nova revoga a anterior por um item novo.",
    gerado_em: new Date().toISOString(),
    total: propostas.length,
    propostas,
  };
  const destinoJson = join(RAIZ, ARQUIVO_DECISOES);
  if (existsSync(destinoJson)) {
    const atual = JSON.parse(readFileSync(destinoJson, "utf8"));
    if (atual.propostas.some((p) => p.decisao.situacao !== "aguardando_decisao")) throw new Error("há decisões registradas no arquivo: não será sobrescrito");
  }
  await writeFile(destinoJson, `${JSON.stringify(arquivo, null, 2)}\n`);
  console.log(`${propostas.length} propostas gravadas em ${ARQUIVO_DECISOES}`);
  const md = process.argv.includes("--md") ? process.argv[process.argv.indexOf("--md") + 1] : null;
  if (md) {
    const t = ["| # | Id interno · speciesKey GBIF | Nome anterior → destino | CTFB (aceito · sinônimo) | COL XR (nome → aceito) | Tipo | Registros públicos · nomes populares | Distribuição MT (CTFB) | Lista nacional do destino |", "|---|---|---|---|---|---|---|---|---|"];
    propostas.forEach((p, i) => t.push(`| ${i + 1} | ${p.especie_id} · ${p.gbif_species_key} | *${p.nome_anterior}* → *${p.nome_destino}* | ${p.ctfb.taxon_id} · ${p.ctfb.sinonimo_taxon_ids.join("/")} | ${p.col_xr.id_do_nome} → ${p.col_xr.id_do_aceito} | ${p.tipo} | ${p.impacto.ocorrencias.split(" ")[0]} · ${p.impacto.nomes_populares.split(" ")[0]} | ${p.impacto.distribuicao_declarada.startsWith("passaria") ? "sim" : "não"} | ${p.impacto.lista_nacional.startsWith("o nome de destino") ? p.impacto.lista_nacional.match(/\(([^)]*)\)/)[1] : "—"} |`));
    await writeFile(md, `${t.join("\n")}\n`);
  }
}
