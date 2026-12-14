-- Bem-te-vi — nomes populares de uma fonte associados à espécie pelo nome científico (Catálogo Taxonômico da Fauna
-- do Brasil, CTFB).
--
-- Até aqui, um nome popular recebido só chegava à espécie pelo taxonID da própria referência taxonômica
-- (protegido.nome_cientifico com o mesmo lote e taxon_id). A fauna tem como referência a classificação do GBIF, que
-- não traz nomes populares; o CTFB traz, mas com os taxonIDs dele. A ASSOCIAÇÃO POR NOME CIENTÍFICO liga um táxon de
-- outra fonte a uma espécie existente, registrando o critério e a evidência. Ela é feita pelo script de carga
-- (scripts/ingestao/ctfb.mjs), nunca por semelhança de texto:
--   binomio_identico_aceito_unico  o binômio da espécie é idêntico (sem autoria, que a referência da fauna não traz)
--                                  ao de um único táxon ACEITO de rank espécie da fonte, e nenhum outro táxon da fonte
--                                  (aceito ou sinônimo de outro aceito) tem o mesmo binômio.
--
-- Nada muda nos dados originais: os nomes continuam em protegido.nome_popular_recebido, com o taxonID da fonte.
-- Mudanças:
--   1. protegido.associacao_por_nome_cientifico (somente inserção) guarda cada associação, com nome e família dos dois
--      lados como evidência;
--   2. o índice de busca e publico.nome_popular passam a incluir os nomes populares associados por nome, com
--      metodo_associacao = 'binomio_identico_aceito_unico' (as colunas e a ordem de publico.nome_popular não mudam);
--   3. protegido.idioma_iso reconhece também os rótulos em inglês usados pelo CTFB (Portuguese, English, Spanish,
--      French, Dutch).
-- Toda carga de associações exige protegido.reconstruir_indice_busca() (o script de carga já chama).

create or replace function protegido.idioma_iso(idioma text) returns text
language sql immutable parallel safe
as $$
  select case upper(btrim(idioma))
    when 'PORTUGUES' then 'pt'
    when 'INGLES' then 'en'
    when 'ESPANHOL' then 'es'
    when 'FRANCES' then 'fr'
    when 'HOLANDES' then 'nl'
    when 'KAXINAWA' then 'cbs'
    when 'PORTUGUESE' then 'pt'
    when 'ENGLISH' then 'en'
    when 'SPANISH' then 'es'
    when 'FRENCH' then 'fr'
    when 'DUTCH' then 'nl'
  end
$$;
comment on function protegido.idioma_iso(text) is 'Código ISO 639 do idioma informado pela fonte (Flora e Funga: PORTUGUES, INGLES, ESPANHOL, FRANCES, HOLANDES, KAXINAWA = cbs, ISO 639-3; CTFB: Portuguese, English, Spanish, French, Dutch). Não mapeado: null.';

create table protegido.associacao_por_nome_cientifico (
  id                bigint generated always as identity primary key,
  lote_id           bigint not null references protegido.lote,
  taxon_id          text not null,
  especie_id        bigint not null references protegido.especie,
  criterio          text not null check (criterio in ('binomio_identico_aceito_unico')),
  nome_fonte        text not null check (length(btrim(nome_fonte)) > 0),
  binomio           text not null check (length(btrim(binomio)) > 0),
  familia_fonte     text,
  nome_especie      text not null check (length(btrim(nome_especie)) > 0),
  familia_especie   text,
  associado_em      timestamptz not null default now(),
  unique (lote_id, taxon_id),
  unique (lote_id, especie_id),
  check (binomio = nome_especie)
);
comment on table protegido.associacao_por_nome_cientifico is 'Dado derivado: associação de um táxon de outra fonte (lote + taxon_id) a uma espécie existente pelo nome científico, com o critério e a evidência (nome e família dos dois lados). Nunca por semelhança de texto. Somente inserção.';
comment on column protegido.associacao_por_nome_cientifico.nome_fonte is 'Nome científico do táxon como recebido da fonte (com autoria).';
comment on column protegido.associacao_por_nome_cientifico.binomio is 'Gênero e epíteto específico do táxon da fonte; igual ao nome da espécie (check).';
comment on column protegido.associacao_por_nome_cientifico.familia_fonte is 'Família segundo a fonte; pode divergir da família da espécie (reclassificação), o que não impede a associação.';
create index on protegido.associacao_por_nome_cientifico (especie_id);
create trigger somente_insercao before update or delete on protegido.associacao_por_nome_cientifico
  for each row execute function protegido.impedir_alteracao();
alter table protegido.associacao_por_nome_cientifico enable row level security;
revoke all on protegido.associacao_por_nome_cientifico from public;

drop view publico.nome_popular;
drop view publico.busca_palavra;
drop view publico.busca;
drop materialized view protegido.indice_busca;

-- Mesma definição da migração 20261201130000, com a terceira origem de nomes populares (associação por nome).
create materialized view protegido.indice_busca as
with nomes as (
  select distinct especie_id, tipo, texto, chave from (
    select n.especie_id, case when n.status = 'aceito' then 'cientifico' else 'sinonimo' end as tipo,
           n.nome_canonico as texto, protegido.chave_busca(n.nome_busca) as chave
    from protegido.nome_cientifico n
    where n.especie_id is not null and n.nome_busca is not null
    union all
    select n.especie_id, 'popular', ef.nome, ef.chave
    from protegido.nome_popular_efetivo ef
    join protegido.nome_cientifico n on n.lote_id = ef.lote_id and n.taxon_id = ef.taxon_id
    where n.especie_id is not null
      and not exists (select 1 from protegido.regra_nome_popular_vigente r where r.alvo = 'chave' and r.chave = ef.chave)
    union all
    select a.especie_id, 'popular', ef.nome, ef.chave
    from protegido.nome_popular_efetivo ef
    join protegido.associacao_por_nome_cientifico a on a.lote_id = ef.lote_id and a.taxon_id = ef.taxon_id
    where not exists (select 1 from protegido.regra_nome_popular_vigente r where r.alvo = 'chave' and r.chave = ef.chave)
  ) todos
  where chave <> ''
)
select n.especie_id, n.tipo, n.texto, n.chave, p.i - 1 as posicao, array_to_string(palavras[p.i:], ' ') as sufixo
from nomes n
cross join lateral string_to_array(n.chave, ' ') as palavras
cross join lateral generate_series(1, cardinality(palavras)) as p(i);
comment on materialized view protegido.indice_busca is 'Dado derivado e reconstruível (reconstruir_indice_busca): nomes científicos, sinônimos e nomes populares EFETIVOS ligados à espécie (pelo taxonID da referência ou por associação registrada em associacao_por_nome_cientifico; tratados quando há tratamento em vigor; sem os excluídos por regra em vigor), uma linha por palavra (posicao 0 = início do nome), com a chave a partir dela.';
create index on protegido.indice_busca (sufixo text_pattern_ops);
create index on protegido.indice_busca (especie_id);
revoke all on protegido.indice_busca from public;

create view publico.busca as
select b.especie_id, b.chave, b.texto, b.tipo
from protegido.indice_busca b
where b.posicao = 0;
comment on view publico.busca is 'Nomes científicos, sinônimos e populares (efetivos) ligados à espécie, com a chave de busca normalizada (hífen e espaço equivalentes).';
grant select on publico.busca to bemtevi_leitura;

create view publico.busca_palavra as
select b.especie_id, b.chave, b.texto, b.tipo, b.posicao, b.sufixo
from protegido.indice_busca b;
comment on view publico.busca_palavra is 'Índice por palavra de publico.busca: a chave a partir de cada palavra (posicao 0 = início do nome), para busca por início de palavra.';
grant select on publico.busca_palavra to bemtevi_leitura;

create view publico.nome_popular as
select distinct on (x.especie_id, lower(x.nome))
  x.especie_id, x.nome, x.idioma, x.regiao_do_nome, x.idioma_iso, x.nome_recebido, x.lote_id, x.fonte_codigo,
  x.versao_fonte, x.citacao, x.licenca, x.taxon_id_fonte, x.metodo_associacao, x.natureza, x.idioma_recebido,
  x.regiao_recebida, x.tipos_tratamento, x.especime_testemunho, x.anotacao_linguistica, x.justificativa_tratamento,
  x.fonte_tratamento, x.referencia_tratamento, x.tratamento_decidido_em
from (
  select e.id as especie_id, ef.nome, ef.idioma, ef.regiao as regiao_do_nome,
         protegido.idioma_iso(ef.idioma) as idioma_iso,
         ef.nome_recebido,
         l.id as lote_id, l.fonte_codigo, l.versao_fonte, l.citacao, ll.licenca,
         ef.taxon_id as taxon_id_fonte,
         case when n.status = 'sinonimo' then 'taxon_id_sinonimo'
              when n.rank = 'especie' then 'taxon_id_aceito'
              else 'taxon_id_infraespecifico' end as metodo_associacao,
         ef.natureza, ef.idioma_recebido, ef.regiao_recebida,
         ef.tipos_tratamento, ef.especime_testemunho, ef.anotacao_linguistica, ef.justificativa_tratamento,
         ef.fonte_tratamento, ef.referencia_tratamento, ef.tratamento_decidido_em, ef.nome_popular_id, ef.chave
  from protegido.nome_popular_efetivo ef
  join protegido.nome_cientifico n on n.lote_id = ef.lote_id and n.taxon_id = ef.taxon_id
  join protegido.especie e on e.id = n.especie_id
  join protegido.lote l on l.id = ef.lote_id
  left join protegido.licenca_do_lote ll on ll.lote_id = ef.lote_id
  union all
  select a.especie_id, ef.nome, ef.idioma, ef.regiao,
         protegido.idioma_iso(ef.idioma),
         ef.nome_recebido,
         l.id, l.fonte_codigo, l.versao_fonte, l.citacao, ll.licenca,
         ef.taxon_id,
         a.criterio,
         ef.natureza, ef.idioma_recebido, ef.regiao_recebida,
         ef.tipos_tratamento, ef.especime_testemunho, ef.anotacao_linguistica, ef.justificativa_tratamento,
         ef.fonte_tratamento, ef.referencia_tratamento, ef.tratamento_decidido_em, ef.nome_popular_id, ef.chave
  from protegido.nome_popular_efetivo ef
  join protegido.associacao_por_nome_cientifico a on a.lote_id = ef.lote_id and a.taxon_id = ef.taxon_id
  join protegido.lote l on l.id = ef.lote_id
  left join protegido.licenca_do_lote ll on ll.lote_id = ef.lote_id
) x
where not exists (select 1 from protegido.regra_nome_popular_vigente r where r.alvo = 'chave' and r.chave = x.chave)
order by x.especie_id, lower(x.nome), x.idioma nulls last, x.nome_popular_id;
comment on view publico.nome_popular is 'Nomes populares das espécies (nome efetivo: tratado quando há tratamento aprovado em vigor, senão o recebido), com o nome recebido da fonte, a natureza (original ou tratado), o tratamento em vigor e a proveniência (fonte, versão, licença, citação, lote, idioma ISO, taxonID de origem e método de associação: taxonID da referência ou binomio_identico_aceito_unico, registrado em protegido.associacao_por_nome_cientifico). Sem os nomes excluídos por regra em vigor.';
grant select on publico.nome_popular to bemtevi_leitura;
