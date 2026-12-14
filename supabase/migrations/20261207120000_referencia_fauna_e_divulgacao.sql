-- Bem-te-vi — Etapa 2.2 (07/12/2026): CTFB como referência da fauna, distribuição declarada, atualização de versão da
-- referência e regra formal de divulgação geográfica. Aplicada só no banco LOCAL; o Supabase não recebe esta migração
-- sem autorização (docs/operacao/PLANO_MIGRACOES.md). Reversão: supabase/reversao/20261207120000.reverter.sql.
-- Ensaiada como proposta na Etapa 2.1 (docs/dados/ENSAIO_ETAPA2_1.md).
--
-- 1. protegido.correspondencia_taxonomica (somente inserção): espécie (id imutável) ↔ táxon de outra fonte, EFETIVA só
--    por critério exato; CANDIDATA não tem efeito até decisão humana.
-- 2. protegido.distribuicao_declarada (somente inserção): UF declarada pela fonte, como recebida. Não é ocorrência.
-- 3. protegido.atualizacao_referencia e protegido.especie_substituida: registro de cada mudança feita ao atualizar a
--    versão de uma referência (antes e depois), para reverter; e espécie cujo nome aceito passou a sinônimo.
-- 4. protegido.regra_divulgacao (somente inserção): regra formal de divulgação geográfica por escopo (decisão humana).
-- 5. Nomes populares ligados pelo taxonID da MESMA FONTE, em qualquer lote dela (antes: só do mesmo lote). Permite
--    lotes sucessivos de uma referência (CTFB recorte MT; Flora e Funga v393.434) sem perder nomes. Os taxonIDs da
--    Flora e Funga não foram removidos nem reaproveitados entre v393.433 e v393.434 (scripts/auditoria/comparar-flora.mjs).
-- 6. Views novas: classificacao_vigente, distribuicao_declarada, protecao_especie, especie_substituida.

create table protegido.correspondencia_taxonomica (
  id               bigint generated always as identity primary key,
  especie_id       bigint not null references protegido.especie,
  fonte_codigo     text not null check (fonte_codigo in ('ctfb', 'col-xr', 'gbif-taxonomia')),
  versao_fonte     text not null check (length(btrim(versao_fonte)) > 0),
  taxon_id_fonte   text not null check (length(btrim(taxon_id_fonte)) > 0),
  nome_fonte       text not null check (length(btrim(nome_fonte)) > 0),
  situacao         text not null check (situacao in ('efetiva', 'candidata')),
  criterio         text not null check (criterio in (
                     'binomio_identico_aceito_unico', 'taxon_id_da_referencia',
                     'sinonimo_no_ctfb', 'sinonimo_no_ctfb_confirmado_col_xr', 'col_xr_aceito_unico_no_ctfb')),
  evidencia        jsonb not null,
  registrado_em    timestamptz not null default now(),
  unique (especie_id, fonte_codigo, taxon_id_fonte),
  check (situacao = 'candidata' or criterio in ('binomio_identico_aceito_unico', 'taxon_id_da_referencia'))
);
comment on table protegido.correspondencia_taxonomica is 'Dado derivado: correspondência entre uma espécie do Bem-te-vi (id imutável) e um táxon de outra fonte. Efetiva só por critério exato (binômio idêntico aceito único, ou espécie criada do próprio táxon); candidata não tem efeito até decisão humana. A evidência guarda nomes, autorias, famílias e, quando houver, a resposta do COL XR.';
create index on protegido.correspondencia_taxonomica (fonte_codigo, taxon_id_fonte);
create unique index correspondencia_efetiva_unica on protegido.correspondencia_taxonomica (especie_id, fonte_codigo) where situacao = 'efetiva';
create trigger somente_insercao before update or delete on protegido.correspondencia_taxonomica
  for each row execute function protegido.impedir_alteracao();
alter table protegido.correspondencia_taxonomica enable row level security;
revoke all on protegido.correspondencia_taxonomica from public;

create table protegido.distribuicao_declarada (
  id               bigint generated always as identity primary key,
  lote_id          bigint not null references protegido.lote,
  taxon_id         text not null,
  uf               text not null check (uf ~ '^BR-[A-Z]{2}$'),
  estabelecimento  text,
  unique (lote_id, taxon_id, uf, estabelecimento)
);
comment on table protegido.distribuicao_declarada is 'Dado original: UF declarada pela fonte (distribution.txt do CTFB) para um táxon, como recebida. É DECLARAÇÃO do catálogo, não registro: sem coordenada, data nem município, e nunca alimenta o mapa.';
create index on protegido.distribuicao_declarada (lote_id, taxon_id);
create trigger somente_insercao before update or delete on protegido.distribuicao_declarada
  for each row execute function protegido.impedir_alteracao();
alter table protegido.distribuicao_declarada enable row level security;
revoke all on protegido.distribuicao_declarada from public;

create table protegido.atualizacao_referencia (
  id                 bigint generated always as identity primary key,
  lote_id            bigint not null references protegido.lote,
  tipo               text not null check (tipo in ('nome_alterado', 'aceito_passou_a_sinonimo', 'removido_na_fonte')),
  taxon_id           text not null,
  nome_cientifico_id bigint references protegido.nome_cientifico,
  antes              jsonb not null,
  depois             jsonb not null,
  registrado_em      timestamptz not null default now()
);
comment on table protegido.atualizacao_referencia is 'Dado derivado: registro de cada mudança aplicada a um nome científico existente ao atualizar a versão de uma referência (lote sucessor): estado antes e depois, para auditoria e reversão. Táxons removidos na fonte só são registrados, nunca apagados.';
create index on protegido.atualizacao_referencia (lote_id);
alter table protegido.atualizacao_referencia enable row level security;
revoke all on protegido.atualizacao_referencia from public;

create table protegido.especie_substituida (
  especie_id      bigint primary key references protegido.especie,
  substituta_id   bigint references protegido.especie,
  lote_id         bigint not null references protegido.lote,
  motivo          text not null check (motivo in ('aceito_passou_a_sinonimo')),
  registrado_em   timestamptz not null default now()
);
comment on table protegido.especie_substituida is 'Dado tratado: espécie (id preservado) cujo nome aceito passou a sinônimo numa versão nova da referência; substituta_id é a espécie do novo nome aceito.';
alter table protegido.especie_substituida enable row level security;
revoke all on protegido.especie_substituida from public;

create table protegido.regra_divulgacao (
  versao          integer not null check (versao > 0),
  escopo          text not null check (escopo in ('global', 'nacional', 'estadual')),
  categorias      text[] not null check (cardinality(categorias) > 0),
  nivel           text not null check (nivel in ('municipio')),
  justificativa   text not null check (length(btrim(justificativa)) > 0),
  decidido_por    text not null check (length(btrim(decidido_por)) > 0),
  decidido_em     timestamptz not null,
  primary key (versao, escopo)
);
comment on table protegido.regra_divulgacao is 'Decisão humana: regra de divulgação geográfica por escopo de avaliação (categorias que limitam a divulgação ao município). Separada da categoria, da fonte e da data da avaliação.';
create trigger somente_insercao before update or delete on protegido.regra_divulgacao
  for each row execute function protegido.impedir_alteracao();
alter table protegido.regra_divulgacao enable row level security;
revoke all on protegido.regra_divulgacao from public;

drop view publico.nome_popular;
drop view publico.busca_palavra;
drop view publico.busca;
drop materialized view protegido.indice_busca;

-- Mesma definição da migração 20261204120000; o nome popular chega pelo taxonID da MESMA FONTE, em qualquer lote dela.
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
    join protegido.lote lf on lf.id = ef.lote_id
    join protegido.lote ln on ln.fonte_codigo = lf.fonte_codigo
    join protegido.nome_cientifico n on n.lote_id = ln.id and n.taxon_id = ef.taxon_id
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
comment on materialized view protegido.indice_busca is 'Dado derivado e reconstruível (reconstruir_indice_busca): nomes científicos, sinônimos e nomes populares EFETIVOS ligados à espécie (pelo taxonID da referência, em qualquer lote da mesma fonte, ou por associação registrada em associacao_por_nome_cientifico; tratados quando há tratamento em vigor; sem os excluídos por regra em vigor), uma linha por palavra (posicao 0 = início do nome), com a chave a partir dela.';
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
  join protegido.lote lf on lf.id = ef.lote_id
  join protegido.lote ln on ln.fonte_codigo = lf.fonte_codigo
  join protegido.nome_cientifico n on n.lote_id = ln.id and n.taxon_id = ef.taxon_id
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

-- Classificação a mostrar: a do CTFB quando a espécie é do CTFB ou tem correspondência efetiva; senão a da referência.
create view publico.classificacao_vigente as
select e.id as especie_id,
       coalesce(r.genero || ' ' || r.especifico, e.nome) as nome,
       r.autoria,
       coalesce(r.reino, e.reino) as reino,
       coalesce(r.filo, e.filo) as filo,
       coalesce(r.classe, e.classe) as classe,
       coalesce(r.ordem, e.ordem) as ordem,
       coalesce(r.familia, e.familia) as familia,
       coalesce(r.genero, e.genero) as genero,
       case when r.id is not null then 'ctfb' else l.fonte_codigo end as referencia,
       case when r.id is not null then r.versao_fonte else l.versao_fonte end as referencia_versao,
       coalesce(r.taxon_id, e.taxon_id) as taxon_id,
       (r.id is null and l.fonte_codigo = 'gbif-taxonomia') as provisoria,
       case when r.id is not null and l.fonte_codigo <> 'ctfb' and e.familia is distinct from r.familia then e.familia end as familia_na_referencia_anterior
from protegido.especie e
join protegido.lote l on l.id = e.lote_id
left join lateral (
  select nr.id, nr.taxon_id, nr.genero, nr.especifico, nr.autoria, nr.reino, nr.filo, nr.classe, nr.ordem, nr.familia, lr.versao_fonte
  from protegido.nome_recebido nr join protegido.lote lr on lr.id = nr.lote_id and lr.fonte_codigo = 'ctfb'
  where nr.taxon_id = case when l.fonte_codigo = 'ctfb' then e.taxon_id
                           else (select c.taxon_id_fonte from protegido.correspondencia_taxonomica c
                                 where c.especie_id = e.id and c.fonte_codigo = 'ctfb' and c.situacao = 'efetiva') end
  order by (nr.lote_id = e.lote_id) desc, nr.lote_id desc
  limit 1
) r on true;
comment on view publico.classificacao_vigente is 'Classificação a mostrar por espécie: a do CTFB quando a espécie é do CTFB ou tem correspondência efetiva (critério exato); senão a da própria referência. provisoria = classificação do GBIF sem correspondência no CTFB. Os ids não mudam.';
grant select on publico.classificacao_vigente to bemtevi_leitura;

create view publico.distribuicao_declarada as
select coalesce(e.id, c.especie_id) as especie_id, d.uf, d.estabelecimento, 'declarada'::text as natureza,
       l.fonte_codigo as fonte, l.versao_fonte, ll.licenca, d.lote_id, d.taxon_id as taxon_id_fonte
from protegido.distribuicao_declarada d
join protegido.lote l on l.id = d.lote_id
left join protegido.licenca_do_lote ll on ll.lote_id = d.lote_id
left join protegido.especie e on e.lote_id = d.lote_id and e.taxon_id = d.taxon_id
left join protegido.correspondencia_taxonomica c
  on e.id is null and c.fonte_codigo = l.fonte_codigo and c.taxon_id_fonte = d.taxon_id and c.situacao = 'efetiva'
where coalesce(e.id, c.especie_id) is not null;
comment on view publico.distribuicao_declarada is 'UF declarada pela fonte taxonômica para a espécie (natureza: declarada). Não é ocorrência: não entra em publico.ocorrencia, nas contagens nem no mapa.';
grant select on publico.distribuicao_declarada to bemtevi_leitura;

-- Proteção geográfica por espécie, com os elementos separados: escopo, categoria, fonte e versão, ato e data, regra.
-- A categoria GLOBAL (IUCN) não é exposta, só o escopo: a redistribuição dos dados da IUCN não está autorizada.
create view publico.protecao_especie as
select ts.especie_id,
       case when f.papel = 'conservacao' then 'nacional' else 'global' end as escopo,
       case when f.papel = 'conservacao' then ts.categoria end as categoria_nacional,
       case when f.papel = 'conservacao' then f.nome else 'Lista Vermelha da IUCN (categoria informada pelo GBIF; não publicada)' end as fonte,
       case when f.papel = 'conservacao' then l.versao_fonte end as versao_fonte,
       lr.ato_normativo,
       lr.publicada_em as data_ato,
       rd.versao as regra_versao,
       rd.nivel as nivel_divulgacao
from protegido.taxon_sensivel ts
join protegido.lista_referencia lr on lr.id = ts.lista_id
join protegido.lote l on l.id = lr.lote_id
join protegido.fonte f on f.codigo = l.fonte_codigo
left join lateral (
  select r.versao, r.nivel from protegido.regra_divulgacao r
  where r.escopo = case when f.papel = 'conservacao' then 'nacional' else 'global' end
  order by r.versao desc limit 1
) rd on true;
comment on view publico.protecao_especie is 'Por que a divulgação geográfica da espécie é limitada: escopo da avaliação, categoria nacional (a global da IUCN não é publicada), fonte e versão, ato normativo e data de publicação do ato (a data da avaliação em si não vem nas fontes), e a regra de divulgação vigente.';
grant select on publico.protecao_especie to bemtevi_leitura;

create view publico.especie_substituida as
select s.especie_id, s.substituta_id, s.motivo, l.fonte_codigo as fonte, l.versao_fonte, s.registrado_em
from protegido.especie_substituida s join protegido.lote l on l.id = s.lote_id;
comment on view publico.especie_substituida is 'Espécie cujo nome aceito passou a sinônimo numa versão nova da referência; o id continua valendo e aponta para a espécie substituta.';
grant select on publico.especie_substituida to bemtevi_leitura;
