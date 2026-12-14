-- REVERSÃO de 20261130140000_proveniencia_do_nome_popular (Fase 20.3). NÃO é migração: nenhuma ferramenta aplica esta pasta automaticamente.
-- Desfaz só a estrutura criada pela migração; recusa-se a rodar se isso apagar dados. Testada em
-- tests/banco/fase20-reversao.test.mjs (estado anterior recuperado: estrutura idêntica, dados preservados).
-- Executar na ordem inversa (16 → 9), cada uma numa transação, junto com a remoção do registro da migração.

do $$
begin
  if exists (select 1 from protegido.licenca_do_lote) then
    raise exception 'reversão recusada: protegido.licenca_do_lote tem dados (exporte e decida antes; a reversão nunca apaga dados)';
  end if;
end;
$$;

drop view publico.nome_popular;
drop view publico.busca_palavra;
drop view publico.busca;
drop materialized view protegido.indice_busca;
drop table protegido.licenca_do_lote;
drop function protegido.idioma_iso(text);
revoke execute on function protegido.chave_busca(text) from bemtevi_leitura;

-- Estado da migração 20261130120000 (linhas 34–56 e 67–78, copiadas sem alteração):
create materialized view protegido.indice_busca as
with nomes as (
  select distinct especie_id, tipo, texto, chave from (
    select n.especie_id, case when n.status = 'aceito' then 'cientifico' else 'sinonimo' end as tipo,
           n.nome_canonico as texto, protegido.chave_busca(n.nome_busca) as chave
    from protegido.nome_cientifico n
    where n.especie_id is not null and n.nome_busca is not null
    union all
    select n.especie_id, 'popular', p.nome, protegido.chave_busca(p.nome_busca)
    from protegido.nome_popular_recebido p
    join protegido.nome_cientifico n on n.lote_id = p.lote_id and n.taxon_id = p.taxon_id
    where n.especie_id is not null
  ) todos
  where chave <> ''
)
select n.especie_id, n.tipo, n.texto, n.chave, p.i - 1 as posicao, array_to_string(palavras[p.i:], ' ') as sufixo
from nomes n
cross join lateral string_to_array(n.chave, ' ') as palavras
cross join lateral generate_series(1, cardinality(palavras)) as p(i);
comment on materialized view protegido.indice_busca is 'Dado derivado e reconstruível (reconstruir_indice_busca): nomes científicos, sinônimos e populares ligados à espécie, uma linha por palavra (posicao 0 = início do nome), com a chave a partir dela.';
create index on protegido.indice_busca (sufixo text_pattern_ops);
create index on protegido.indice_busca (especie_id);
revoke all on protegido.indice_busca from public;

create view publico.busca as
select b.especie_id, b.chave, b.texto, b.tipo
from protegido.indice_busca b
where b.posicao = 0;
comment on view publico.busca is 'Nomes científicos, sinônimos e populares ligados à espécie, com a chave de busca normalizada (hífen e espaço equivalentes).';
grant select on publico.busca to bemtevi_leitura;

create view publico.busca_palavra as
select b.especie_id, b.chave, b.texto, b.tipo, b.posicao, b.sufixo
from protegido.indice_busca b;
comment on view publico.busca_palavra is 'Índice por palavra de publico.busca: a chave a partir de cada palavra (posicao 0 = início do nome), para busca por início de palavra.';
grant select on publico.busca_palavra to bemtevi_leitura;

-- publico.nome_popular da migração 20261116200000 (linhas 145–153, copiadas sem alteração):
create view publico.nome_popular as
select distinct on (e.id, lower(p.nome))
  e.id as especie_id, p.nome, p.idioma, p.localidade as regiao_do_nome
from protegido.nome_popular_recebido p
join protegido.nome_cientifico n on n.lote_id = p.lote_id and n.taxon_id = p.taxon_id
join protegido.especie e on e.id = n.especie_id
order by e.id, lower(p.nome), p.idioma nulls last;
comment on view publico.nome_popular is 'Nomes populares das espécies, como informados pela referência taxonômica.';
grant select on publico.nome_popular to bemtevi_leitura;
