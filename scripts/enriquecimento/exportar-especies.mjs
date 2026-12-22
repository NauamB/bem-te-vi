// Lista de espécies para o enriquecimento das fichas (scripts/enriquecimento/enriquecer.mjs), lida de uma CÓPIA do
// banco local (PGlite), em transação só de leitura. Não acessa o Supabase nem lê coordenadas ou localidades: só nomes,
// identificadores, contagens públicas e as chaves do GBIF atribuídas às ocorrências (taxonKey).
//
// Uso: node scripts/enriquecimento/exportar-especies.mjs <copia-do-banco> <pasta-de-trabalho>
//   grava <pasta>/especies.json com TODAS as espécies; recorte_prioritario marca as que têm registros públicos ou nome
//   popular (o enriquecimento começa por elas; --todas no enriquecedor processa a base inteira).
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";

const [banco, pasta] = process.argv.slice(2);
if (!banco || !pasta) throw new Error("uso: node scripts/enriquecimento/exportar-especies.mjs <copia-do-banco> <pasta-de-trabalho>");

const db = await PGlite.create({ dataDir: banco, extensions: { postgis } });
const ler = async (sql) => {
  await db.exec("begin read only");
  try { return (await db.query(sql)).rows; } finally { await db.exec("rollback"); }
};

try {
  // Contagens em UMA passagem pelas ocorrências públicas (a view publico.especie as recalcula por espécie, lento demais
  // no PGlite para a base inteira); mesma regra de sensibilidade e de referência da view.
  const comPopular = new Set((await ler("select distinct especie_id::int8 as id from publico.nome_popular")).map((l) => Number(l.id)));
  const todasAsEspecies = await ler(`
    with reg as (select especie_id, count(*)::int as n from publico.ocorrencia group by 1)
    select e.id::int8 as id, e.nome, e.taxon_id, e.reino, publico.grupo_do_reino(e.reino) as grupo, e.classe, e.familia, e.genero,
           l.fonte_codigo as referencia, exists (select 1 from protegido.taxon_sensivel ts where ts.especie_id = e.id) as sensivel,
           coalesce(reg.n, 0) as registros,
           case when l.fonte_codigo = 'ctfb' then e.taxon_id
                else (select c.taxon_id_fonte from protegido.correspondencia_taxonomica c
                      where c.especie_id = e.id and c.fonte_codigo = 'ctfb' and c.situacao = 'efetiva' limit 1) end as ctfb_taxon_id
    from protegido.especie e join protegido.lote l on l.id = e.lote_id left join reg on reg.especie_id = e.id order by e.id`);
  // Recorte prioritário: espécies com registros públicos ou nome popular (as que a pesquisa mais encontra).
  const noRecorte = (e) => e.registros > 0 || comPopular.has(Number(e.id));
  const especies = todasAsEspecies.filter(noRecorte);
  const chaves = await ler(`
    select n.especie_id::int8 as especie_id, r.taxon_key as chave, count(*)::int as ocorrencias
    from protegido.ocorrencia o join protegido.ocorrencia_recebida r on r.id = o.recebida_id
    join protegido.nome_cientifico n on n.id = o.nome_cientifico_id
    where r.taxon_key is not null and n.especie_id is not null group by 1, 2`);
  const sinonimos = await ler("select especie_id::int8 as especie_id, nome from publico.nome_cientifico where status = 'sinonimo' and especie_id is not null");
  const porId = (linhas, campo) => linhas.reduce((m, l) => (m.get(Number(l.especie_id)) ?? m.set(Number(l.especie_id), []).get(Number(l.especie_id))).push(campo(l)) && m, new Map());
  const chavesDe = porId(chaves, (l) => ({ chave: String(l.chave), ocorrencias: l.ocorrencias }));
  const sinonimosDe = porId(sinonimos, (l) => String(l.nome));
  // Contagens da base inteira, para o relatório de cobertura (perfil e distribuição da Flora e Funga já estão no banco).
  const ids = async (sql) => new Set((await ler(sql)).map((l) => Number(l.id)));
  const comPerfil = await ids("select distinct especie_id::int8 as id from publico.perfil where cardinality(formas_de_vida) > 0 or cardinality(habitats) > 0 or cardinality(vegetacao) > 0");
  const comDominios = await ids("select distinct especie_id::int8 as id from publico.distribuicao where cardinality(dominios) > 0");
  const comUf = await ids("select distinct especie_id::int8 as id from publico.distribuicao union select distinct especie_id::int8 from publico.distribuicao_declarada");
  const comVegetacao = await ids("select distinct especie_id::int8 as id from publico.perfil where cardinality(vegetacao) > 0");
  const comFormaOuSubstrato = await ids("select distinct especie_id::int8 as id from publico.perfil where cardinality(formas_de_vida) > 0 or cardinality(habitats) > 0");
  const comOrigemEndemismo = await ids("select distinct especie_id::int8 as id from publico.distribuicao where origem is not null or endemismo is not null");
  const lista = todasAsEspecies.map((e) => ({
    ...e, id: Number(e.id), recorte_prioritario: noRecorte(e), com_nome_popular: comPopular.has(Number(e.id)),
    // Indicadores para o relatório de cobertura (dados que o perfil já publica a partir do banco).
    tem: { forma_ou_substrato: comFormaOuSubstrato.has(Number(e.id)), origem_ou_endemismo: comOrigemEndemismo.has(Number(e.id)), vegetacao: comVegetacao.has(Number(e.id)), dominios: comDominios.has(Number(e.id)), uf: comUf.has(Number(e.id)) },
    chaves_ocorrencias: chavesDe.get(Number(e.id)) ?? [],
    sinonimos: (sinonimosDe.get(Number(e.id)) ?? []).slice(0, 200),
  }));
  const contar = (lista, conjunto) => lista.filter((e) => conjunto.has(Number(e.id))).length;
  const resumo = (lista) => ({
    especies: lista.length, flora: lista.filter((e) => e.grupo === "flora").length, fauna: lista.filter((e) => e.grupo === "fauna").length,
    outros: lista.filter((e) => !["flora", "fauna"].includes(e.grupo)).length, com_registros: lista.filter((e) => e.registros > 0).length,
    com_nome_popular: contar(lista, comPopular), com_perfil_flora: contar(lista, comPerfil), com_dominios: contar(lista, comDominios),
    com_distribuicao_por_uf: contar(lista, comUf), com_ctfb: lista.filter((e) => e.ctfb_taxon_id).length, sensiveis: lista.filter((e) => e.sensivel).length,
  });
  const base = resumo(todasAsEspecies), recorte = resumo(especies);
  await writeFile(join(pasta, "especies.json"), JSON.stringify({
    gerado_em: new Date().toISOString(),
    origem: "cópia local de dados/banco-local (todas as espécies; recorte_prioritario = com registros públicos ou nome popular; chaves do GBIF das ocorrências)",
    base, recorte,
    especies: lista,
  }));
  console.log(JSON.stringify({ base, recorte }, null, 1));
} finally {
  await db.close();
}
