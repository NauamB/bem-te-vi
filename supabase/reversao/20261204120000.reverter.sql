-- REVERSÃO de 20261204120000_nome_popular_associado_por_nome_cientifico. NÃO é migração: nenhuma ferramenta aplica esta pasta automaticamente.
-- Desfaz só a estrutura criada pela migração; recusa-se a rodar se isso apagar dados. Testada em
-- tests/banco/fase20-reversao.test.mjs (estado anterior recuperado: estrutura idêntica, dados preservados).
-- Executar na ordem inversa (18 → 9), cada uma numa transação, junto com a remoção do registro da migração.

do $$
begin
  if exists (select 1 from protegido.associacao_por_nome_cientifico) then
    raise exception 'reversão recusada: protegido.associacao_por_nome_cientifico tem dados (exporte e decida antes; a reversão nunca apaga dados)';
  end if;
end;
$$;

drop view publico.nome_popular;
drop view publico.busca_palavra;
drop view publico.busca;
drop materialized view protegido.indice_busca;
drop table protegido.associacao_por_nome_cientifico;

-- Estado da migração 20261130140000 (linhas 29–41; create function trocado por create or replace):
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
  end
$$;
comment on function protegido.idioma_iso(text) is 'Código ISO 639 do idioma informado pela fonte (Flora e Funga: PORTUGUES, INGLES, ESPANHOL, FRANCES, HOLANDES, KAXINAWA = cbs, ISO 639-3). Não mapeado: null.';

-- Estado da migração 20261201130000 (linhas 43–79 e 82–103, copiadas sem alteração):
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
