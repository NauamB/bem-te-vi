-- Bem-te-vi — Fase 12.1.2: chave de busca normalizada e índice por início de palavra.
--
-- Problemas corrigidos (comprovados na linha de base da Fase 12.1.1):
--   - "ipe roxo" não encontrava "ipê-roxo": hífen e espaço não eram equivalentes;
--   - "roxo" não encontrava "ipê-roxo": a busca só comparava o início do nome inteiro.
--
-- Chave de busca (protegido.chave_busca): minúsculas, sem acentos, e hífens de qualquer tipo, sublinhado, barra,
-- ponto e espaços viram um espaço só. A mesma regra existe em JavaScript (chaveBusca, scripts/ingestao/texto.mjs),
-- usada pela API para normalizar o termo; um teste confere que as duas produzem a mesma chave.
--
-- Índice DERIVADO e reconstruível (materialized view; nenhum dado é escrito por esta migração):
--   protegido.indice_busca  para cada nome (científico, sinônimo ou popular) ligado a uma espécie, uma linha por
--                           palavra, com a chave a partir dela: "pau d arco roxo", "d arco roxo", "arco roxo",
--                           "roxo". posicao 0 é o início do nome.
-- Uma busca por prefixo em `sufixo` encontra o início de qualquer palavra, inclusive termos com várias palavras.
-- protegido.reconstruir_indice_busca() refaz o índice (refresh); os carregadores a chamam ao fim de cada carga.
--
-- publico.busca mantém as mesmas colunas (especie_id, chave, texto, tipo); chave passa a ser a chave nova.
-- publico.busca_palavra expõe o índice por palavra para a API.

create function protegido.chave_busca(texto text) returns text
language sql immutable strict parallel safe
as $$
  select btrim(regexp_replace(
    regexp_replace(
      translate(lower(texto),
        'ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝàáâãäåçèéêëìíîïñòóôõöùúûüýÿĀāĂăĄąĆćĈĉĊċČčĎďĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĨĩĪīĬĭĮįİĴĵĶķĹĺĻļĽľŃńŅņŇňŌōŎŏŐőŔŕŖŗŘřŚśŜŝŞşŠšŢţŤťŨũŪūŬŭŮůŰűŲųŴŵŶŷŸŹźŻżŽžƠơƯưǍǎǏǐǑǒǓǔǕǖǗǘǙǚǛǜǞǟǠǡǢǣǦǧǨǩǪǫǬǭǮǯǰǴǵǸǹǺǻǼǽǾǿȀȁȂȃȄȅȆȇȈȉȊȋȌȍȎȏȐȑȒȓȔȕȖȗȘșȚțȞȟȦȧȨȩȪȫȬȭȮȯȰȱȲȳ',
        'aaaaaaceeeeiiiinooooouuuuyaaaaaaceeeeiiiinooooouuuuyyaaaaaaccccccccddeeeeeeeeeegggggggghhiiiiiiiiijjkkllllllnnnnnnoooooorrrrrrssssssssttttuuuuuuuuuuuuwwyyyzzzzzzoouuaaiioouuuuuuuuuuaaaaææggkkooooʒʒjggnnaaææøøaaaaeeeeiiiioooorrrruuuusstthhaaeeooooooooyy'),
      '[̀-ͯ]', '', 'g'),
    '[\s   -     　﻿‐-―−_/.-]+', ' ', 'g'), ' ')
$$;
comment on function protegido.chave_busca(text) is 'Chave de busca: minúsculas, sem acentos; hífens, sublinhado, barra, ponto e espaços viram um espaço. Equivale a chaveBusca (scripts/ingestao/texto.mjs).';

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

create function protegido.reconstruir_indice_busca() returns void
language sql
as $$ refresh materialized view protegido.indice_busca $$;
comment on function protegido.reconstruir_indice_busca() is 'Refaz o índice de busca a partir de nome_cientifico e nome_popular_recebido. Chamada ao fim de cada carga.';

revoke all on function protegido.chave_busca(text) from public;
revoke all on function protegido.reconstruir_indice_busca() from public;

drop view publico.busca;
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
