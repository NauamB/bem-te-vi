// Conector dos nomes populares da fauna: Catálogo Taxonômico da Fauna do Brasil (CTFB, DwC-A do IPT do JBRJ).
//
//   node scripts/ingestao/ctfb.mjs baixar    baixa o DwC-A e confere o SHA-256 com o manifesto
//   node scripts/ingestao/ctfb.mjs carregar  carrega os nomes populares e as associações no banco local (dados/banco-local)
//
// O CTFB não é a referência taxonômica da fauna (que é a classificação do GBIF, lote gbif-taxonomia): ele só fornece
// nomes populares. Cada nome popular é guardado como recebido (protegido.nome_popular_recebido), com o taxonID do
// CTFB; o táxon de origem também (protegido.nome_recebido). A ligação com a espécie existente é a ASSOCIAÇÃO POR NOME
// CIENTÍFICO (migração 20261204120000), com um único critério, nunca por semelhança de texto:
//   binomio_identico_aceito_unico  o binômio da espécie é idêntico ao de um táxon ACEITO de rank espécie do CTFB, e
//                                  todos os táxons do CTFB com esse binômio (aceitos ou sinônimos) levam a esse mesmo
//                                  táxon aceito. A autoria não entra: a referência da fauna não a traz.
// Nomes de uma lista num só campo ("Dorme-dorme, Lobó, Traíra, Trairitinga") NÃO são divididos: dividir é um
// tratamento, que exige decisão humana (migração 20261201120000). A busca por início de palavra já os encontra.
import { join } from "node:path";
import { copiar } from "../banco/copiar.mjs";
import { abrirDwca } from "./dwca.mjs";
import { baixarArquivos, lerArquivo, lerManifesto, RAIZ } from "./manifesto.mjs";
import { normalizarBusca } from "./texto.mjs";

export const MANIFESTO = join(RAIZ, "dados", "referencias", "ctfb.json");
export const CODIGO_FONTE = "ctfb";
export const CRITERIO = "binomio_identico_aceito_unico";
const VERSAO_CONECTOR = "ctfb@1";

export async function baixar(opcoes) {
  return baixarArquivos(await lerManifesto(MANIFESTO), opcoes);
}

export async function lerCtfb() {
  const manifesto = await baixar();
  return { manifesto, ...lerPacoteCtfb(await lerArquivo(manifesto.arquivos[0])) };
}

// Binômio de um táxon de rank espécie (sem infraespecífico); null nos demais.
const binomioDe = (t) => (t.taxonRank === "species" && t.genus && t.specificEpithet && !t.infraspecificEpithet ? `${t.genus} ${t.specificEpithet}` : null);

// Lê o pacote (o DwC-A completo ou um recorte dele, como a amostra dos testes). Valida a estrutura antes de gravar.
export function lerPacoteCtfb(zip) {
  const dwca = abrirDwca(zip);
  if (dwca.nucleo.tipo !== "Taxon") throw new Error(`núcleo ${dwca.nucleo.tipo} (esperado Taxon)`);
  const eml = new TextDecoder().decode(dwca.arquivo("eml.xml") ?? new Uint8Array());
  if (!/creativecommons\.org\/licenses\/by\/4\.0/.test(eml)) throw new Error("eml.xml não declara CC BY 4.0: rever licença antes de carregar");
  const vern = dwca.extensao("VernacularName");
  if (!vern) throw new Error("o pacote não tem a extensão VernacularName");

  const taxa = new Map();
  for (const t of dwca.linhas(dwca.nucleo)) {
    if (!t.taxonID || !t.scientificName) throw new Error(`linha sem taxonID ou scientificName: ${JSON.stringify(t).slice(0, 200)}`);
    if (t.id !== t.taxonID) throw new Error(`id ${t.id} difere do taxonID ${t.taxonID}`);
    if (taxa.has(t.taxonID)) throw new Error(`taxonID repetido: ${t.taxonID}`);
    taxa.set(t.taxonID, { ...t, binomio: binomioDe(t) });
  }

  const populares = [];
  for (const v of dwca.linhas(vern)) {
    if (!v.id) throw new Error(`nome popular sem id do táxon: ${JSON.stringify(v).slice(0, 200)}`);
    if (v.vernacularName?.trim()) populares.push({ taxonID: v.id, nome: v.vernacularName.trim(), idioma: v.language, localidade: v.locality });
  }
  return { taxa, populares };
}

export async function carregarCtfb(db, dados) {
  const { manifesto, taxa, populares } = dados;
  return db.transaction(async (tx) => {
    await tx.exec("set local search_path = protegido, extensions, public");

    // Recorte do núcleo: táxons citados por nomes populares e os de rank espécie de Animalia com o binômio de uma
    // espécie da fauna existente (todos, aceitos e sinônimos: são a evidência de que a associação é única).
    const fauna = new Set((await tx.query("select nome from protegido.especie where reino = 'Animalia'")).rows.map((r) => r.nome));
    if (!fauna.size) throw new Error("não há espécies de fauna no banco: carregue antes a classificação do GBIF");
    const citados = new Set(populares.map((p) => p.taxonID));
    const recorte = [...taxa.values()].filter((t) => citados.has(t.taxonID) || (t.kingdom === "Animalia" && t.binomio && fauna.has(t.binomio)));

    await tx.query(
      `insert into protegido.fonte (codigo, nome, papel, url, termos_de_uso) values ($1, $2, 'taxonomia', $3, $4)
       on conflict (codigo) do nothing`,
      [CODIGO_FONTE, manifesto.fonte.nome, manifesto.fonte.url, `${manifesto.licenca}. ${manifesto.licenca_evidencia}`],
    );
    const lote = (
      await tx.query(
        `insert into protegido.lote (fonte_codigo, descricao, filtros, doi, citacao, versao_fonte, versao_conector, obtido_em)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [CODIGO_FONTE, manifesto.descricao, JSON.stringify(manifesto.recorte), manifesto.doi, manifesto.citacao, manifesto.versao, VERSAO_CONECTOR, manifesto.obtido_em],
      )
    ).rows[0].id;
    await tx.query("insert into protegido.licenca_do_lote (lote_id, licenca, evidencia) values ($1, $2, $3)", [lote, manifesto.licenca, manifesto.licenca_evidencia]);
    for (const a of manifesto.arquivos) {
      await tx.query("insert into protegido.arquivo_original (lote_id, caminho, tipo, tamanho_bytes, sha256) values ($1, $2, 'application/zip', $3, $4)", [lote, a.url, a.tamanho_bytes, a.sha256]);
    }

    // 1. Originais, como recebidos.
    await copiar(tx, "protegido.nome_recebido",
      ["lote_id", "taxon_id", "nome", "autoria", "rank", "status", "accepted_name_usage_id", "parent_name_usage_id", "reino", "filo", "classe", "ordem", "familia", "genero", "especifico", "infraespecifico", "status_nomenclatural"],
      recorte.map((t) => [lote, t.taxonID, t.scientificName, t.scientificNameAuthorship, t.taxonRank, t.taxonomicStatus, t.acceptedNameUsageID, t.parentNameUsageID, t.kingdom, t.phylum, t.class, t.order, t.family, t.genus, t.specificEpithet, t.infraspecificEpithet, t.nomenclaturalStatus]));
    await copiar(tx, "protegido.nome_popular_recebido", ["lote_id", "taxon_id", "nome", "idioma", "localidade", "nome_busca"],
      populares.map((p) => [lote, p.taxonID, p.nome, p.idioma, p.localidade, normalizarBusca(p.nome)]));

    // 2. Associação por nome científico (derivada), com a evidência dos dois lados. Um binômio só é associado se
    //    todos os táxons do CTFB com ele levam ao mesmo táxon aceito, que também tem esse binômio; e se há uma só
    //    espécie de fauna com esse nome.
    await tx.query(
      `with cand as (
         select n.taxon_id, n.nome, n.status, n.familia, n.genero || ' ' || n.especifico as binomio,
                case when n.status = 'accepted' then n.taxon_id
                     else coalesce(n.accepted_name_usage_id, 'sem-alvo:' || n.taxon_id) end as alvo
         from protegido.nome_recebido n
         where n.lote_id = $1 and n.rank = 'species' and n.reino = 'Animalia'
           and n.genero is not null and n.especifico is not null and n.infraespecifico is null
       ),
       unico as (
         select binomio, min(alvo) as alvo from cand group by binomio having count(distinct alvo) = 1
       ),
       especie as (
         select nome, min(id) as id, min(familia) as familia from protegido.especie where reino = 'Animalia' group by nome having count(*) = 1
       )
       insert into protegido.associacao_por_nome_cientifico (lote_id, taxon_id, especie_id, criterio, nome_fonte, binomio, familia_fonte, nome_especie, familia_especie)
       select $1, c.taxon_id, e.id, $2, c.nome, c.binomio, c.familia, e.nome, e.familia
       from unico u
       join cand c on c.binomio = u.binomio and c.taxon_id = u.alvo and c.status = 'accepted'
       join especie e on e.nome = u.binomio`,
      [lote, CRITERIO],
    );

    // 3. Índice de busca (derivado): refeito com os nomes associados.
    await tx.query("select protegido.reconstruir_indice_busca()");

    // 4. Conferências e relatório.
    const c = (
      await tx.query(
        `with fauna as (select id, nome from protegido.especie where reino = 'Animalia'),
              cand as (select genero || ' ' || especifico as binomio, status from protegido.nome_recebido
                       where lote_id = $1 and rank = 'species' and reino = 'Animalia' and infraespecifico is null),
              assoc as (select * from protegido.associacao_por_nome_cientifico where lote_id = $1)
         select (select count(*)::int from protegido.nome_recebido where lote_id = $1) as taxa_recebidos,
                (select count(*)::int from protegido.nome_popular_recebido where lote_id = $1) as nomes_populares_recebidos,
                (select count(*)::int from protegido.nome_popular_recebido p where p.lote_id = $1
                   and not exists (select 1 from protegido.nome_recebido n where n.lote_id = $1 and n.taxon_id = p.taxon_id)) as nomes_sem_taxon_no_nucleo,
                (select count(*)::int from fauna) as especies_fauna,
                (select count(*)::int from assoc) as especies_associadas,
                (select count(*)::int from assoc where familia_fonte is distinct from familia_especie) as associadas_com_familia_divergente,
                (select count(*)::int from fauna f where not exists (select 1 from assoc a where a.especie_id = f.id)
                   and exists (select 1 from cand where cand.binomio = f.nome and cand.status = 'accepted')) as nao_associadas_ambiguas,
                (select count(*)::int from fauna f where not exists (select 1 from cand where cand.binomio = f.nome and cand.status = 'accepted')
                   and exists (select 1 from cand where cand.binomio = f.nome)) as nao_associadas_so_sinonimo,
                (select count(*)::int from fauna f where not exists (select 1 from cand where cand.binomio = f.nome)) as nao_associadas_ausentes_do_ctfb,
                (select count(distinct a.especie_id)::int from assoc a join protegido.nome_popular_recebido p on p.lote_id = a.lote_id and p.taxon_id = a.taxon_id) as especies_com_nome_popular,
                (select count(*)::int from assoc a join protegido.nome_popular_recebido p on p.lote_id = a.lote_id and p.taxon_id = a.taxon_id) as nomes_populares_associados,
                (select count(*)::int from assoc a join protegido.nome_popular_recebido p on p.lote_id = a.lote_id and p.taxon_id = a.taxon_id
                   where protegido.idioma_iso(p.idioma) = 'pt') as nomes_populares_associados_pt,
                (select count(*)::int from assoc a join protegido.nome_popular_recebido p on p.lote_id = a.lote_id and p.taxon_id = a.taxon_id
                   where p.nome ~ '[,;]') as nomes_associados_em_lista,
                (select count(*)::int from publico.nome_popular n join assoc a on a.especie_id = n.especie_id where n.lote_id = $1) as nomes_publicos_apos_remover_repeticoes`,
        [lote],
      )
    ).rows[0];
    const erros = [];
    if (c.taxa_recebidos !== recorte.length) erros.push(`táxons recebidos ${c.taxa_recebidos} ≠ recorte ${recorte.length}`);
    if (c.nomes_populares_recebidos !== populares.length) erros.push(`nomes populares ${c.nomes_populares_recebidos} ≠ lidos ${populares.length}`);
    if (c.especies_associadas + c.nao_associadas_ambiguas + c.nao_associadas_so_sinonimo + c.nao_associadas_ausentes_do_ctfb !== c.especies_fauna) {
      erros.push("as espécies de fauna não somam associadas + ambíguas + só sinônimo + ausentes");
    }
    if (erros.length) throw new Error(`carga do CTFB não conferiu:\n  ${erros.join("\n  ")}`);

    await tx.query(
      `update protegido.lote set situacao = 'ok', concluido_em = now(), recebidos = $2, aceitos = $3, rejeitados = 0, relatorio = $4 where id = $1`,
      [lote, c.nomes_populares_recebidos, c.nomes_populares_recebidos, JSON.stringify({ validacao: { ...c, criterio: CRITERIO } })],
    );
    return { lote, criterio: CRITERIO, ...c };
  });
}

if (import.meta.main) {
  const comando = process.argv[2];
  if (comando === "baixar") {
    const m = await baixar({ forcar: process.argv.includes("--forcar") });
    for (const a of m.arquivos) console.log(`ok  ${a.nome}  ${a.tamanho_bytes} B  sha256 ${a.sha256}`);
  } else if (comando === "carregar") {
    const { abrirBancoLocal } = await import("../banco/local.mjs");
    const db = await abrirBancoLocal();
    const ja = await db.query("select count(*)::int as n from protegido.lote where fonte_codigo = $1 and situacao = 'ok'", [CODIGO_FONTE]);
    if (ja.rows[0].n > 0) console.log("o CTFB já está carregado no banco local; nada a fazer.");
    else console.log(JSON.stringify(await carregarCtfb(db, await lerCtfb()), null, 2));
    await db.close();
  } else {
    console.error("uso: node scripts/ingestao/ctfb.mjs baixar [--forcar] | carregar");
    process.exit(2);
  }
}
