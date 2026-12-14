-- Bem-te-vi — Pacote 2 (antigas Fases 12.1.3 e 12.1.4), parte 2: proveniência dos nomes populares.
--
-- Cada nome popular público passa a trazer, além de nome, idioma e região:
--   nome_recebido      o nome exatamente como veio da fonte (hoje igual a `nome`: nenhum tratamento é aplicado);
--   idioma_iso         código ISO 639 derivado do idioma informado pela fonte (idioma_iso(); null se não mapeado);
--   lote_id, fonte_codigo, versao_fonte, citacao   o lote de ingestão e a fonte (publico.lote e publico.fonte);
--   licenca            a licença registrada para o lote (protegido.licenca_do_lote; null se ainda não registrada);
--   taxon_id_fonte     o identificador do táxon na fonte (o registro de origem é o par lote + taxon_id_fonte);
--   metodo_associacao  como o nome chegou à espécie: pelo taxonID de um nome aceito de rank espécie, de um nome
--                      infraespecífico aceito ou de um sinônimo (sempre dentro do mesmo lote da fonte).
-- Nomes com regra de exclusão em vigor (migração 20261130130000) saem de publico.nome_popular e do índice de busca.
--
-- Funções puras chamadas pelas views públicas (chave_busca, idioma_iso) recebem EXECUTE para bemtevi_leitura: numa
-- view, funções rodam com os privilégios de quem consulta. O papel continua sem acesso ao schema protegido.

create table protegido.licenca_do_lote (
  lote_id        bigint primary key references protegido.lote,
  licenca        text not null check (licenca in ('CC0-1.0', 'CC-BY-4.0', 'CC-BY-NC-4.0', 'outra')),
  evidencia      text not null check (length(trim(evidencia)) > 0),
  registrado_em  timestamptz not null default now()
);
comment on table protegido.licenca_do_lote is 'Proveniência: licença declarada pela fonte para o lote, com a evidência (ex.: eml.xml do pacote). Registrada pelo carregador ou por scripts/banco/licenca-de-lote.mjs a partir do manifesto. Somente inserção.';
create trigger somente_insercao before update or delete on protegido.licenca_do_lote for each row execute function protegido.impedir_alteracao();
alter table protegido.licenca_do_lote enable row level security;
revoke all on protegido.licenca_do_lote from public;

-- Idioma informado pela fonte → código ISO 639 (639-1 quando existe; 639-3 para línguas indígenas).
-- Só os valores efetivamente encontrados nas fontes carregadas; qualquer outro devolve null (o original fica em `idioma`).
create function protegido.idioma_iso(idioma text) returns text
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
revoke all on function protegido.idioma_iso(text) from public;
grant execute on function protegido.idioma_iso(text) to bemtevi_leitura;
grant execute on function protegido.chave_busca(text) to bemtevi_leitura;

-- Índice de busca: mesma definição da migração 20261130120000, sem os nomes populares excluídos por regra em vigor.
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
    select n.especie_id, 'popular', p.nome, protegido.chave_busca(p.nome_busca)
    from protegido.nome_popular_recebido p
    join protegido.nome_cientifico n on n.lote_id = p.lote_id and n.taxon_id = p.taxon_id
    where n.especie_id is not null
      and not exists (select 1 from protegido.regra_nome_popular_vigente r
                      where (r.alvo = 'chave' and r.chave = protegido.chave_busca(p.nome_busca))
                         or (r.alvo = 'registro' and r.nome_popular_id = p.id))
  ) todos
  where chave <> ''
)
select n.especie_id, n.tipo, n.texto, n.chave, p.i - 1 as posicao, array_to_string(palavras[p.i:], ' ') as sufixo
from nomes n
cross join lateral string_to_array(n.chave, ' ') as palavras
cross join lateral generate_series(1, cardinality(palavras)) as p(i);
comment on materialized view protegido.indice_busca is 'Dado derivado e reconstruível (reconstruir_indice_busca): nomes científicos, sinônimos e populares ligados à espécie (sem os nomes populares excluídos por regra em vigor), uma linha por palavra (posicao 0 = início do nome), com a chave a partir dela.';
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

-- Nomes populares com proveniência. As quatro primeiras colunas são as de antes, na mesma ordem.
drop view publico.nome_popular;
create view publico.nome_popular as
select distinct on (e.id, lower(p.nome))
  e.id as especie_id, p.nome, p.idioma, p.localidade as regiao_do_nome,
  protegido.idioma_iso(p.idioma) as idioma_iso,
  p.nome as nome_recebido,
  l.id as lote_id, l.fonte_codigo, l.versao_fonte, l.citacao, ll.licenca,
  p.taxon_id as taxon_id_fonte,
  case when n.status = 'sinonimo' then 'taxon_id_sinonimo'
       when n.rank = 'especie' then 'taxon_id_aceito'
       else 'taxon_id_infraespecifico' end as metodo_associacao
from protegido.nome_popular_recebido p
join protegido.nome_cientifico n on n.lote_id = p.lote_id and n.taxon_id = p.taxon_id
join protegido.especie e on e.id = n.especie_id
join protegido.lote l on l.id = p.lote_id
left join protegido.licenca_do_lote ll on ll.lote_id = p.lote_id
where not exists (select 1 from protegido.regra_nome_popular_vigente r
                  where (r.alvo = 'chave' and r.chave = protegido.chave_busca(p.nome_busca))
                     or (r.alvo = 'registro' and r.nome_popular_id = p.id))
order by e.id, lower(p.nome), p.idioma nulls last, p.id;
comment on view publico.nome_popular is 'Nomes populares das espécies, como informados pela referência taxonômica, com proveniência (fonte, versão, licença, citação, lote, idioma ISO, taxonID de origem e método de associação). Sem os nomes excluídos por regra em vigor.';
grant select on publico.nome_popular to bemtevi_leitura;
