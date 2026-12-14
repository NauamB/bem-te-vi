-- Bem-te-vi — Fase 16, parte 2: listas nacionais oficiais de espécies ameaçadas de extinção (MMA, 2026).
--
-- Origem: portal de dados abertos do MMA, conjunto "especies-ameacadas" (licença Creative Commons Atribuição), um
-- arquivo por lista vigente desde 2026 (manifesto: dados/referencias/mma-especies-ameacadas-2026.json):
--   Portaria GM/MMA nº 1.667/2026  peixes e invertebrados aquáticos        (fauna)
--   Portaria MMA nº 1.704/2026     demais fauna (altera a Portaria 444/2014) (fauna)
--   Portaria GM/MMA nº 1.783/2026  flora (altera a 443/2014 e revoga a Portaria MMA nº 148/2022)
--   Portaria GM/MMA nº 1.696/2026  funga (primeira lista oficial)
-- Carregadas por scripts/ingestao/mma-ameacadas.mjs, um lote por arquivo (histórico em protegido.lote).
--
-- protegido.avaliacao_nacional_recebida  dado original: cada linha do arquivo, como veio (nome, categoria, grupo,
--                                        marca de nova inclusão), mais a portaria e a data de publicação no DOU que
--                                        o dicionário de dados e o DOU atribuem ao arquivo.
-- publico.avaliacao_nacional             dado tratado: a linha associada a uma espécie do Bem-te-vi pelo nome
--                                        científico EXATO (sem autoria) na referência taxonômica do mesmo grupo
--                                        (fauna, flora, fungos). metodo_associacao diz se o nome é o aceito, um
--                                        sinônimo ou um táxon infraespecífico. Nome que corresponde a mais de uma
--                                        espécie (ambíguo) NÃO é associado. Nenhuma semelhança aproximada é usada.

create table protegido.avaliacao_nacional_recebida (
  id                  bigint generated always as identity primary key,
  lote_id             bigint not null references protegido.lote,
  linha               int not null check (linha >= 1),
  grupo_lista         text not null check (grupo_lista in ('fauna', 'flora', 'fungos')),
  grupo_taxonomico    text,
  classe              text,
  ordem               text,
  familia             text,
  nome_recebido       text not null check (length(btrim(nome_recebido)) > 0),
  nome_normalizado    text not null check (nome_normalizado = btrim(regexp_replace(nome_normalizado, '\s+', ' ', 'g'))),
  categoria           text not null check (categoria in ('EX', 'EW', 'RE', 'CR', 'CR (PE)', 'EN', 'VU')),
  nova_inclusao       boolean not null,
  ato_normativo       text not null check (length(btrim(ato_normativo)) > 0),
  ato_publicado_em    date not null,
  unique (lote_id, linha)
);
comment on table protegido.avaliacao_nacional_recebida is 'Dado original: linha de uma lista nacional oficial de espécies ameaçadas (MMA), como recebida, com a portaria e a data de publicação no DOU. nova_inclusao = marca "*" do arquivo (não constava na Portaria MMA nº 148/2022). Somente inserção.';
create index on protegido.avaliacao_nacional_recebida (nome_normalizado);
create trigger somente_insercao before update or delete on protegido.avaliacao_nacional_recebida for each row execute function protegido.impedir_alteracao();
alter table protegido.avaliacao_nacional_recebida enable row level security;
revoke all on protegido.avaliacao_nacional_recebida from public;

create view publico.avaliacao_nacional as
with candidatos as (
  select r.id as recebida_id, n.especie_id, n.status, n.rank, n.nome_canonico
  from protegido.avaliacao_nacional_recebida r
  join protegido.nome_cientifico n on n.nome_canonico = r.nome_normalizado and n.especie_id is not null
  join protegido.especie e on e.id = n.especie_id and publico.grupo_do_reino(e.reino) = r.grupo_lista
),
unicos as (
  select recebida_id, min(especie_id) as especie_id
  from candidatos group by recebida_id having count(distinct especie_id) = 1
)
select distinct on (u.especie_id, r.id)
  u.especie_id,
  'nacional'::text as escopo,
  r.categoria,
  protegido.nome_categoria_conservacao(r.categoria) as categoria_nome,
  true as avaliada,
  r.categoria in ('CR', 'CR (PE)', 'EN', 'VU') as ameacada,
  r.nome_recebido as taxon_avaliado,
  case when c.status <> 'aceito' then 'nome_exato_sinonimo'
       when c.rank = 'especie' then 'nome_exato_aceito'
       else 'nome_exato_infraespecifico' end as metodo_associacao,
  r.nova_inclusao,
  r.ato_normativo,
  r.ato_publicado_em,
  'Lista Nacional Oficial de Espécies Ameaçadas de Extinção (Ministério do Meio Ambiente e Mudança do Clima)'::text as fonte,
  l.versao_fonte,
  l.citacao,
  ll.licenca,
  l.obtido_em,
  l.id as lote_id,
  r.linha as linha_original,
  r.grupo_lista
from unicos u
join protegido.avaliacao_nacional_recebida r on r.id = u.recebida_id
join candidatos c on c.recebida_id = u.recebida_id and c.especie_id = u.especie_id
join protegido.lote l on l.id = r.lote_id
left join protegido.licenca_do_lote ll on ll.lote_id = r.lote_id
order by u.especie_id, r.id, (c.status = 'aceito') desc, (c.rank = 'especie') desc;
comment on view publico.avaliacao_nacional is 'Categoria NACIONAL oficial (listas do MMA de 2026) por espécie: a linha da lista associada pelo nome científico exato na referência do mesmo grupo, com o método (nome aceito, sinônimo ou táxon infraespecífico), a portaria, a data no DOU, a fonte, a licença e a linha original. Nomes ambíguos não são associados.';
grant select on publico.avaliacao_nacional to bemtevi_leitura;
