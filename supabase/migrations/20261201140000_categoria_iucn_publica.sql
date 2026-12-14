-- Bem-te-vi — Fase 16, parte 1: categoria da Lista Vermelha da IUCN (avaliação GLOBAL) na camada pública.
--
-- Origem (conferida em 01/12/2026): protegido.ocorrencia_recebida.iucn_red_list_category, o campo iucnRedListCategory
-- dos downloads do GBIF (lotes de ocorrências). O GBIF atribui a categoria ao táxon com que pareou o registro, a partir
-- da checklist "The IUCN Red List of Threatened Species" publicada no GBIF (DOI 10.15468/0qnb58, CC BY 4.0; versão
-- 2026-1 consultada em 01/12/2026). É a avaliação GLOBAL; não é nacional nem regional. O registro NÃO traz o ano nem
-- o identificador da avaliação, nem a versão da checklist usada: esses campos ficam nulos, nunca deduzidos.
--
-- publico.avaliacao_iucn: uma linha por espécie e categoria encontrada nos registros PUBLICADOS (conjuntos aprovados,
-- não removidos na fonte), com a contagem de registros. Uma espécie pode ter mais de uma categoria (por exemplo, LC
-- num registro pareado ao nome aceito e NE noutro pareado a um sinônimo): a view mostra todas, com
-- concordancia = 'divergente', e não escolhe uma. "Avaliada" (categoria diferente de NE) não é "ameaçada" (CR, EN,
-- VU). Nenhum dado é gravado por esta migração.
--
-- Também: nome em português de cada categoria (protegido.nome_categoria_conservacao) e o papel 'conservacao' das
-- fontes (listas oficiais de espécies ameaçadas, migração seguinte).

create function protegido.nome_categoria_conservacao(codigo text) returns text
language sql immutable parallel safe
as $$
  select case upper(btrim(codigo))
    when 'EX' then 'Extinta'
    when 'EW' then 'Extinta na Natureza'
    when 'RE' then 'Regionalmente Extinta'
    when 'CR (PE)' then 'Criticamente em Perigo (Possivelmente Extinta)'
    when 'CR' then 'Criticamente em Perigo'
    when 'EN' then 'Em Perigo'
    when 'VU' then 'Vulnerável'
    when 'NT' then 'Quase Ameaçada'
    when 'LC' then 'Menos Preocupante'
    when 'DD' then 'Dados Insuficientes'
    when 'NE' then 'Não Avaliada'
  end
$$;
comment on function protegido.nome_categoria_conservacao(text) is 'Nome em português da categoria de risco de extinção (IUCN e listas oficiais brasileiras; CR (PE) conforme o dicionário de dados do MMA). Código desconhecido: null.';
revoke all on function protegido.nome_categoria_conservacao(text) from public;
grant execute on function protegido.nome_categoria_conservacao(text) to bemtevi_leitura;

alter table protegido.fonte drop constraint fonte_papel_check;
alter table protegido.fonte add constraint fonte_papel_check check (papel in ('taxonomia', 'ocorrencias', 'territorio', 'protecao', 'conservacao'));

create view publico.avaliacao_iucn as
with registros as (
  select n.especie_id, upper(btrim(rec.iucn_red_list_category)) as categoria, o.lote_id
  from protegido.ocorrencia o
  join protegido.ocorrencia_recebida rec on rec.id = o.recebida_id
  join protegido.revisao_vigente rv on rv.conjunto_id = o.conjunto_id and rv.decisao = 'aprovado'
  join protegido.nome_cientifico n on n.id = o.nome_cientifico_id
  where n.especie_id is not null and not o.removido_na_fonte and coalesce(btrim(rec.iucn_red_list_category), '') <> ''
),
por_categoria as (
  select especie_id, categoria, count(*) as registros, array_agg(distinct lote_id order by lote_id) as lotes
  from registros group by especie_id, categoria
)
select
  c.especie_id,
  'global'::text as escopo,
  c.categoria,
  protegido.nome_categoria_conservacao(c.categoria) as categoria_nome,
  c.categoria <> 'NE' as avaliada,
  c.categoria in ('CR', 'EN', 'VU') as ameacada,
  c.registros::int as registros,
  (sum(c.registros) over (partition by c.especie_id))::int as registros_com_categoria,
  case when count(*) over (partition by c.especie_id) > 1 then 'divergente' else 'unica' end as concordancia,
  'The IUCN Red List of Threatened Species (avaliação global), categoria atribuída pelo GBIF aos registros de ocorrência'::text as fonte,
  '10.15468/0qnb58'::text as doi_fonte,
  'CC-BY-4.0'::text as licenca,
  (select array_agg(l.doi order by l.id) from protegido.lote l where l.id = any (c.lotes)) as downloads_gbif,
  (select max(l.obtido_em) from protegido.lote l where l.id = any (c.lotes)) as obtido_em,
  null::text as identificador_avaliacao,
  null::int as ano_avaliacao,
  null::text as versao_lista,
  'categoria do registro GBIF; espécie pela conciliação do nome científico do registro'::text as metodo_associacao
from por_categoria c;
comment on view publico.avaliacao_iucn is 'Categoria GLOBAL da Lista Vermelha da IUCN por espécie, como o GBIF a atribuiu aos registros publicados (conjuntos aprovados). Uma linha por categoria encontrada, com a contagem; concordancia = divergente quando há mais de uma. Ano, identificador da avaliação e versão da lista não são informados pelo registro (nulos). NE = não avaliada; ameaçada = CR, EN ou VU.';
grant select on publico.avaliacao_iucn to bemtevi_leitura;
