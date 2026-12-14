-- REVERSÃO de 20261207120000_referencia_fauna_e_divulgacao. NÃO é migração: nenhuma ferramenta aplica esta pasta automaticamente.
-- Desfaz só a estrutura criada pela migração; recusa-se a rodar se isso apagar dados. Os dados do lote do CTFB (recorte
-- MT) e da sensibilidade nacional saem antes, pelos próprios scripts (reverterReferencia em
-- scripts/ingestao/ctfb-referencia.mjs; scripts/banco/sensibilidade.mjs reverter). Testada em
-- tests/banco/fase20-reversao.test.mjs (estado da 18 recuperado: estrutura idêntica, dados preservados).

do $$
begin
  if exists (select 1 from protegido.correspondencia_taxonomica) or exists (select 1 from protegido.distribuicao_declarada)
     or exists (select 1 from protegido.atualizacao_referencia) or exists (select 1 from protegido.especie_substituida)
     or exists (select 1 from protegido.regra_divulgacao) then
    raise exception 'reversão recusada: as tabelas da migração 20261207120000 têm dados (remova-os pelos scripts antes; a reversão nunca apaga dados)';
  end if;
end;
$$;

drop view publico.especie_substituida;
drop view publico.protecao_especie;
drop view publico.distribuicao_declarada;
drop view publico.classificacao_vigente;
drop table protegido.regra_divulgacao;
drop table protegido.especie_substituida;
drop table protegido.atualizacao_referencia;
drop table protegido.distribuicao_declarada;
drop table protegido.correspondencia_taxonomica;

-- Estado da migração 20261204120000 (a partir da linha 68, copiado sem alteração):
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
