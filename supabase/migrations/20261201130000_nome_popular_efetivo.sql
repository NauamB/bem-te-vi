-- Bem-te-vi — camada de nomes populares tratados, parte 2: nome efetivo na camada pública e no índice de busca.
--
-- NOME EFETIVO de um registro original: o nome tratado, se houver tratamento em vigor (migração 20261201120000);
-- senão, o próprio original. Ordem de precedência: regra de exclusão em vigor > tratamento em vigor > original.
--   - exclusão por REGISTRO tira o original e o nome tratado dele;
--   - exclusão por CHAVE compara com a chave do nome efetivo (um tratamento não "ressuscita" um nome excluído,
--     e um original excluído por chave pode voltar tratado com outra grafia);
--   - a remoção de repetições por espécie (distinct on espécie + nome) acontece depois do tratamento.
--
-- publico.nome_popular: as 13 colunas anteriores, na mesma ordem. nome, idioma, regiao_do_nome e idioma_iso passam a
-- ser os valores EFETIVOS; nome_recebido continua sendo o original como veio da fonte. Colunas novas, no fim:
--   natureza               'original' ou 'tratado';
--   idioma_recebido, regiao_recebida  idioma e região como vieram da fonte;
--   tipos_tratamento, especime_testemunho, anotacao_linguistica, justificativa_tratamento, fonte_tratamento,
--   referencia_tratamento, tratamento_decidido_em  o tratamento em vigor (nulos para nome original).
--
-- O índice de busca usa só o nome efetivo: o texto separado do nome (espécime, anotação) não é buscável.
-- Toda decisão sobre tratamento exige protegido.reconstruir_indice_busca() (o script de aplicação já chama).

create view protegido.nome_popular_efetivo as
select p.id as nome_popular_id, p.lote_id, p.taxon_id,
       coalesce(nt.nome, p.nome) as nome,
       case when nt.nome is null then protegido.chave_busca(p.nome_busca) else protegido.chave_busca(nt.nome) end as chave,
       coalesce(nt.idioma, p.idioma) as idioma,
       coalesce(nt.regiao, p.localidade) as regiao,
       case when t.id is null then 'original' else 'tratado' end as natureza,
       p.nome as nome_recebido, p.idioma as idioma_recebido, p.localidade as regiao_recebida,
       t.id as tratamento_id, t.tipos as tipos_tratamento, nt.especime_testemunho, nt.anotacao_linguistica,
       t.justificativa as justificativa_tratamento, t.fonte_documental as fonte_tratamento,
       t.referencia_url as referencia_tratamento, t.decidido_em as tratamento_decidido_em
from protegido.nome_popular_recebido p
left join protegido.tratamento_nome_popular_vigente t on t.nome_popular_id = p.id
left join protegido.nome_popular_tratado nt on nt.tratamento_id = t.id
where not exists (select 1 from protegido.regra_nome_popular_vigente r
                  where r.alvo = 'registro' and r.nome_popular_id = p.id);
comment on view protegido.nome_popular_efetivo is 'Nome efetivo de cada nome popular recebido (o tratado, se houver tratamento em vigor; senão o original), com o original e o tratamento ao lado. Sem os registros excluídos por regra de registro; a exclusão por chave é aplicada por quem consulta, sobre a chave efetiva.';
revoke all on protegido.nome_popular_efetivo from public;

drop view publico.busca_palavra;
drop view publico.busca;
drop materialized view protegido.indice_busca;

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
  ) todos
  where chave <> ''
)
select n.especie_id, n.tipo, n.texto, n.chave, p.i - 1 as posicao, array_to_string(palavras[p.i:], ' ') as sufixo
from nomes n
cross join lateral string_to_array(n.chave, ' ') as palavras
cross join lateral generate_series(1, cardinality(palavras)) as p(i);
comment on materialized view protegido.indice_busca is 'Dado derivado e reconstruível (reconstruir_indice_busca): nomes científicos, sinônimos e nomes populares EFETIVOS ligados à espécie (tratados quando há tratamento em vigor; sem os excluídos por regra em vigor), uma linha por palavra (posicao 0 = início do nome), com a chave a partir dela.';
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

drop view publico.nome_popular;
create view publico.nome_popular as
select distinct on (e.id, lower(ef.nome))
  e.id as especie_id, ef.nome, ef.idioma, ef.regiao as regiao_do_nome,
  protegido.idioma_iso(ef.idioma) as idioma_iso,
  ef.nome_recebido,
  l.id as lote_id, l.fonte_codigo, l.versao_fonte, l.citacao, ll.licenca,
  ef.taxon_id as taxon_id_fonte,
  case when n.status = 'sinonimo' then 'taxon_id_sinonimo'
       when n.rank = 'especie' then 'taxon_id_aceito'
       else 'taxon_id_infraespecifico' end as metodo_associacao,
  ef.natureza, ef.idioma_recebido, ef.regiao_recebida,
  ef.tipos_tratamento, ef.especime_testemunho, ef.anotacao_linguistica, ef.justificativa_tratamento,
  ef.fonte_tratamento, ef.referencia_tratamento, ef.tratamento_decidido_em
from protegido.nome_popular_efetivo ef
join protegido.nome_cientifico n on n.lote_id = ef.lote_id and n.taxon_id = ef.taxon_id
join protegido.especie e on e.id = n.especie_id
join protegido.lote l on l.id = ef.lote_id
left join protegido.licenca_do_lote ll on ll.lote_id = ef.lote_id
where not exists (select 1 from protegido.regra_nome_popular_vigente r where r.alvo = 'chave' and r.chave = ef.chave)
order by e.id, lower(ef.nome), ef.idioma nulls last, ef.nome_popular_id;
comment on view publico.nome_popular is 'Nomes populares das espécies (nome efetivo: tratado quando há tratamento aprovado em vigor, senão o recebido), com o nome recebido da fonte, a natureza (original ou tratado), o tratamento em vigor e a proveniência (fonte, versão, licença, citação, lote, idioma ISO, taxonID de origem e método de associação). Sem os nomes excluídos por regra em vigor.';
grant select on publico.nome_popular to bemtevi_leitura;
