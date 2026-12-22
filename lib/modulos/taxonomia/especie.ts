// Perfil de uma espécie: classificação, nomes (aceito, sinônimos, populares), distribuição e perfil da
// referência taxonômica, com a fonte e o aviso público da referência (Flora e Funga ou GBIF provisório).
import type { Consultar } from "../../banco/tipos.ts";
import { nomeDaCategoria } from "../../assistente/fontes-de-conservacao.ts";
import { lista, numero, textoOuNulo } from "../valores.ts";

// Categoria global da IUCN no perfil: só com PUBLICAR_CATEGORIA_IUCN=sim no servidor. A licença de redistribuição
// está pendente (docs/dados/AUDITORIA_LICENCAS.md) e a view publico.avaliacao_iucn (migração 20261201140000) não
// existe no Supabase; desligado, o perfil não a consulta e diz que a fonte não é publicada.
export const categoriaIucnPublicada = () => process.env.PUBLICAR_CATEGORIA_IUCN?.trim() === "sim";

// Views da migração 20261207120000 (classificação vigente, distribuição declarada, proteção, substituição). Onde a
// migração ainda não foi aplicada (hoje, o Supabase), o perfil não as consulta e os campos saem nulos ou vazios, sem
// inventar nada: a interface diz que a informação não está disponível. Conferido uma vez por função de consulta (no
// site, uma só; nos testes, cada banco tem a sua).
const viewsDaReferencia = new WeakMap<Consultar, Promise<boolean>>();
export function temViewsDaReferencia(consultar: Consultar) {
  let r = viewsDaReferencia.get(consultar);
  if (!r) {
    r = consultar("select to_regclass('publico.classificacao_vigente') is not null as existe").then((l) => Boolean(l[0]?.existe));
    r.catch(() => viewsDaReferencia.delete(consultar));
    viewsDaReferencia.set(consultar, r);
  }
  return r;
}

const NOME_DA_FONTE: Record<string, string> = {
  ctfb: "Catálogo Taxonômico da Fauna do Brasil (JBRJ)",
  "flora-funga-brasil": "Flora e Funga do Brasil (JBRJ)",
  "gbif-taxonomia": "GBIF Backbone Taxonomy",
};

// Classificação vigente, distribuição declarada (só UF, nunca ocorrência), motivo da proteção geográfica e
// substituição de nome (versão nova da referência), cada um com fonte e versão.
async function referenciaVigente(consultar: Consultar, id: number) {
  if (!(await temViewsDaReferencia(consultar))) return { classificacao_vigente: null, distribuicao_declarada: [], protecao: [], substituicao: null, nomes_anteriores: [] };
  // Nomes anteriormente aceitos: espécies (ids preservados) substituídas por ESTA numa versão nova da referência.
  // Só relação documentada (substituição registrada na atualização da referência); candidatas de correspondência nunca entram aqui.
  const anteriores = await consultar(
    `select s.especie_id::int8 as especie_id, e.nome, e.referencia_versao as aceito_ate, s.fonte, s.versao_fonte
     from publico.especie_substituida s join publico.especie e on e.id = s.especie_id where s.substituta_id = $1 order by e.nome`,
    [id],
  );
  const [c] = await consultar(
    `select nome, autoria, reino, filo, classe, ordem, familia, genero, referencia, referencia_versao, taxon_id, provisoria, familia_na_referencia_anterior
     from publico.classificacao_vigente where especie_id = $1`,
    [id],
  );
  const declarada = await consultar(
    "select uf, estabelecimento, natureza, fonte, versao_fonte, licenca from publico.distribuicao_declarada where especie_id = $1 order by uf",
    [id],
  );
  const protecao = await consultar(
    `select escopo, categoria_nacional, fonte, versao_fonte, ato_normativo, data_ato::text as data_ato, regra_versao, nivel_divulgacao
     from publico.protecao_especie where especie_id = $1 order by escopo desc, categoria_nacional`,
    [id],
  );
  const [s] = await consultar(
    `select s.substituta_id::int8 as substituta_id, e.nome as substituta_nome, s.fonte, s.versao_fonte
     from publico.especie_substituida s left join publico.especie e on e.id = s.substituta_id where s.especie_id = $1`,
    [id],
  );
  return {
    classificacao_vigente: c
      ? {
          nome: String(c.nome), autoria: textoOuNulo(c.autoria),
          classificacao: {
            reino: textoOuNulo(c.reino), filo: textoOuNulo(c.filo), classe: textoOuNulo(c.classe),
            ordem: textoOuNulo(c.ordem), familia: textoOuNulo(c.familia), genero: textoOuNulo(c.genero),
          },
          referencia: String(c.referencia), referencia_nome: NOME_DA_FONTE[String(c.referencia)] ?? String(c.referencia),
          referencia_versao: textoOuNulo(c.referencia_versao), taxon_id: textoOuNulo(c.taxon_id),
          provisoria: Boolean(c.provisoria), familia_na_referencia_anterior: textoOuNulo(c.familia_na_referencia_anterior),
        }
      : null,
    distribuicao_declarada: declarada.map((d) => ({
      uf: String(d.uf), estabelecimento: textoOuNulo(d.estabelecimento), natureza: "declarada" as const,
      fonte: String(d.fonte), fonte_nome: NOME_DA_FONTE[String(d.fonte)] ?? String(d.fonte), versao_fonte: textoOuNulo(d.versao_fonte), licenca: textoOuNulo(d.licenca),
    })),
    // A categoria global (IUCN) nunca vem aqui: só o escopo (a view não a expõe).
    protecao: protecao.map((p) => ({
      escopo: String(p.escopo) as "global" | "nacional", categoria_nacional: textoOuNulo(p.categoria_nacional), fonte: String(p.fonte),
      versao_fonte: textoOuNulo(p.versao_fonte), ato_normativo: textoOuNulo(p.ato_normativo), data_ato: textoOuNulo(p.data_ato),
      regra_versao: p.regra_versao === null ? null : numero(p.regra_versao), nivel_divulgacao: textoOuNulo(p.nivel_divulgacao),
    })),
    substituicao: s
      ? { substituta_id: numero(s.substituta_id), substituta_nome: textoOuNulo(s.substituta_nome), fonte: String(s.fonte), fonte_nome: NOME_DA_FONTE[String(s.fonte)] ?? String(s.fonte), versao_fonte: textoOuNulo(s.versao_fonte) }
      : null,
    nomes_anteriores: anteriores.map((a) => ({
      especie_id: numero(a.especie_id), nome: String(a.nome), aceito_ate: textoOuNulo(a.aceito_ate),
      fonte: String(a.fonte), fonte_nome: NOME_DA_FONTE[String(a.fonte)] ?? String(a.fonte), versao_fonte: textoOuNulo(a.versao_fonte),
    })),
  };
}

export async function perfilEspecie(consultar: Consultar, id: number, { categoriaIucn = categoriaIucnPublicada() } = {}) {
  const [especie] = await consultar(
    `select id::int8 as id, nome, taxon_id, reino, grupo, filo, classe, ordem, familia, genero, referencia, referencia_nome, referencia_nota,
            referencia_versao, sensivel, ocorrencias::int as ocorrencias_publicas, municipios::int as municipios_com_registro
     from publico.especie where id = $1`,
    [id],
  );
  if (!especie) return null;
  const nomes = await consultar(
    `select nome, autoria, rank, status from publico.nome_cientifico where especie_id = $1
     order by case status when 'aceito' then 0 when 'sinonimo' then 1 else 2 end, nome limit 500`,
    [id],
  );
  const populares = await consultar(
    `select nome, idioma, regiao_do_nome, idioma_iso, nome_recebido, lote_id::int8 as lote_id, fonte_codigo, versao_fonte, licenca, citacao,
            taxon_id_fonte, metodo_associacao, natureza, idioma_recebido, regiao_recebida, tipos_tratamento, especime_testemunho,
            anotacao_linguistica, justificativa_tratamento, fonte_tratamento, referencia_tratamento, tratamento_decidido_em::text as tratamento_decidido_em
     from publico.nome_popular where especie_id = $1 order by nome limit 500`,
    [id],
  );
  const distribuicao = await consultar("select location_id, origem, endemismo, dominios from publico.distribuicao where especie_id = $1 order by location_id", [id]);
  // Conservação: avaliação global (IUCN, como o GBIF a atribuiu aos registros publicados) e nacional (listas oficiais
  // do MMA), cada uma com a sua fonte. Nenhuma é deduzida da outra.
  const global = categoriaIucn
    ? await consultar(
        `select categoria, categoria_nome, avaliada, ameacada, registros, registros_com_categoria, concordancia, fonte, doi_fonte, licenca,
                downloads_gbif, obtido_em::text as obtido_em, identificador_avaliacao, ano_avaliacao, versao_lista, metodo_associacao
         from publico.avaliacao_iucn where especie_id = $1 order by registros desc, categoria`,
        [id],
      )
    : [];
  const nacional = await consultar(
    `select categoria, categoria_nome, ameacada, taxon_avaliado, metodo_associacao, nova_inclusao, ato_normativo, ato_publicado_em::text as ato_publicado_em,
            fonte, versao_fonte, licenca, obtido_em::text as obtido_em, linha_original, grupo_lista
     from publico.avaliacao_nacional where especie_id = $1 order by categoria, taxon_avaliado`,
    [id],
  );
  // Lista nacional carregada = existe lote de fonte com papel 'conservacao' (listas oficiais; a categoria IUCN não é
  // registrada como fonte). Sem ele, "não consta" seria uma afirmação falsa: a view da migração 16 pode existir antes
  // da carga das listas (Fase 20.2).
  const [listasNacionais] = await consultar(
    "select exists (select 1 from publico.lote l join publico.fonte f on f.codigo = l.fonte_codigo where f.papel = 'conservacao') as carregadas",
  );
  const perfil = await consultar("select formas_de_vida, habitats, vegetacao from publico.perfil where especie_id = $1", [id]);
  const [referencia] = await consultar(
    `select f.codigo, f.nome, f.url, f.termos_de_uso, f.nota_publica, l.doi, l.citacao
     from publico.fonte f left join publico.lote l on l.fonte_codigo = f.codigo and l.versao_fonte = $2
     where f.codigo = $1 limit 1`,
    [especie.referencia, especie.referencia_versao],
  );
  const vigente = await referenciaVigente(consultar, id);
  return {
    especie: {
      ...vigente,
      id: numero(especie.id), nome: String(especie.nome), taxon_id: textoOuNulo(especie.taxon_id), grupo: String(especie.grupo),
      classificacao: {
        reino: textoOuNulo(especie.reino), filo: textoOuNulo(especie.filo), classe: textoOuNulo(especie.classe),
        ordem: textoOuNulo(especie.ordem), familia: textoOuNulo(especie.familia), genero: textoOuNulo(especie.genero),
      },
      // Espécie sensível: todas as suas ocorrências públicas aparecem só por município.
      sensivel: Boolean(especie.sensivel),
      ocorrencias_publicas: numero(especie.ocorrencias_publicas),
      municipios_com_registro: numero(especie.municipios_com_registro),
      nomes_cientificos: nomes.map((n) => ({ nome: String(n.nome), autoria: textoOuNulo(n.autoria), rank: textoOuNulo(n.rank), status: String(n.status) })),
      // Cada nome popular com a proveniência: o registro de origem é o lote + taxon_id_fonte. Nome tratado (natureza
      // "tratado"): nome, idioma e região são os efetivos; o original fica em nome_recebido e no bloco tratamento.
      nomes_populares: populares.map((p) => ({
        nome: String(p.nome), idioma: textoOuNulo(p.idioma), regiao_do_nome: textoOuNulo(p.regiao_do_nome),
        idioma_iso: textoOuNulo(p.idioma_iso), nome_recebido: String(p.nome_recebido),
        natureza: String(p.natureza) as "original" | "tratado",
        tratamento:
          p.natureza === "tratado"
            ? {
                tipos: lista(p.tipos_tratamento), especime_testemunho: textoOuNulo(p.especime_testemunho),
                anotacao_linguistica: textoOuNulo(p.anotacao_linguistica), idioma_recebido: textoOuNulo(p.idioma_recebido),
                regiao_recebida: textoOuNulo(p.regiao_recebida), justificativa: String(p.justificativa_tratamento),
                fonte_documental: String(p.fonte_tratamento), referencia_url: textoOuNulo(p.referencia_tratamento),
                decidido_em: String(p.tratamento_decidido_em),
              }
            : null,
        proveniencia: {
          lote: numero(p.lote_id), fonte: String(p.fonte_codigo), versao: textoOuNulo(p.versao_fonte), licenca: textoOuNulo(p.licenca),
          citacao: textoOuNulo(p.citacao), taxon_id_fonte: String(p.taxon_id_fonte), metodo_associacao: String(p.metodo_associacao),
        },
      })),
      distribuicao: distribuicao.map((d) => ({
        local: String(d.location_id), origem: textoOuNulo(d.origem), endemismo: textoOuNulo(d.endemismo), dominios: lista(d.dominios),
      })),
      perfil: perfil[0]
        ? { formas_de_vida: lista(perfil[0].formas_de_vida), habitats: lista(perfil[0].habitats), vegetacao: lista(perfil[0].vegetacao) }
        : null,
      conservacao: {
        // Quais tipos de fonte existem no Bem-te-vi: lista vazia com fonte carregada = espécie não consta; sem fonte = não há como saber.
        fontes_carregadas: { global: categoriaIucn, nacional: Boolean(listasNacionais?.carregadas), estadual: false, ameacas: false },
        global: global.map((g) => ({
          categoria: String(g.categoria), categoria_nome: nomeDaCategoria(String(g.categoria), textoOuNulo(g.categoria_nome)), avaliada: Boolean(g.avaliada), ameacada: Boolean(g.ameacada),
          registros: numero(g.registros), registros_com_categoria: numero(g.registros_com_categoria), concordancia: String(g.concordancia) as "unica" | "divergente",
          fonte: String(g.fonte), doi_fonte: textoOuNulo(g.doi_fonte), licenca: textoOuNulo(g.licenca), downloads_gbif: lista(g.downloads_gbif),
          obtido_em: textoOuNulo(g.obtido_em), identificador_avaliacao: textoOuNulo(g.identificador_avaliacao),
          ano_avaliacao: g.ano_avaliacao === null ? null : numero(g.ano_avaliacao), versao_lista: textoOuNulo(g.versao_lista), metodo_associacao: String(g.metodo_associacao),
        })),
        nacional: nacional.map((n) => ({
          categoria: String(n.categoria), categoria_nome: nomeDaCategoria(String(n.categoria), textoOuNulo(n.categoria_nome)), ameacada: Boolean(n.ameacada), taxon_avaliado: String(n.taxon_avaliado),
          metodo_associacao: String(n.metodo_associacao), nova_inclusao: Boolean(n.nova_inclusao), ato_normativo: String(n.ato_normativo),
          ato_publicado_em: String(n.ato_publicado_em), fonte: String(n.fonte), versao_fonte: textoOuNulo(n.versao_fonte), licenca: textoOuNulo(n.licenca),
          obtido_em: textoOuNulo(n.obtido_em), linha_original: numero(n.linha_original), grupo_lista: String(n.grupo_lista),
        })),
      },
    },
    referencia: {
      codigo: String(especie.referencia), nome: textoOuNulo(especie.referencia_nome), versao: textoOuNulo(especie.referencia_versao),
      nota: textoOuNulo(especie.referencia_nota), url: textoOuNulo(referencia?.url), termos_de_uso: textoOuNulo(referencia?.termos_de_uso),
      doi: textoOuNulo(referencia?.doi), citacao: textoOuNulo(referencia?.citacao),
    },
  };
}
