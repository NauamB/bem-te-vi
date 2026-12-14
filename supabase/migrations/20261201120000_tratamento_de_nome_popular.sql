-- Bem-te-vi — camada de nomes populares tratados, parte 1: estrutura (tratamentos, nomes tratados e decisões).
--
-- O registro original (protegido.nome_popular_recebido) nunca muda. Um TRATAMENTO é uma proposta ligada a um
-- registro original, com tipo(s), justificativa e fonte documental. Os nomes que resultam dele ficam em
-- protegido.nome_popular_tratado; a decisão humana fica em protegido.decisao_tratamento_nome_popular. Só um
-- tratamento cuja última decisão é "aprovada" vale (protegido.tratamento_nome_popular_vigente).
--
-- Tipos de tratamento:
--   separacao_de_citacao               o nome traz a citação de um espécime (coletor e número): vai para especime_testemunho;
--   separacao_de_anotacao_linguistica  o nome traz uma anotação de língua: vai para anotacao_linguistica;
--   correcao_ortografica               erro de grafia corrigido com base em fonte;
--   correcao_de_idioma                 o idioma informado pela fonte está errado para esse nome (idioma tratado);
--   correcao_de_regiao                 a região informada pela fonte está errada para esse nome (região tratada).
-- A divisão de nomes em lista não faz parte desta migração: por isso, um tratamento aprovado tem um único nome.
--
-- Regras garantidas por gatilho:
--   - nomes tratados só podem ser acrescentados antes da primeira decisão sobre o tratamento;
--   - cada campo tratado exige o tipo correspondente (ex.: especime_testemunho exige separacao_de_citacao);
--   - decisão sobre tratamento sem nome tratado é recusada;
--   - um registro original tem no máximo um tratamento em vigor: para trocar, revoga-se o anterior antes;
--   - "revogada" só vale para tratamento em vigor; decisões não podem ter data anterior à última já registrada.
-- Todas as tabelas são somente inserção. Esta migração não grava dados e não muda nenhuma view pública.

create table protegido.tratamento_nome_popular (
  id                bigint generated always as identity primary key,
  nome_popular_id   bigint not null references protegido.nome_popular_recebido,
  tipos             text[] not null check (
    cardinality(tipos) > 0
    and array_position(tipos, null) is null
    and tipos <@ array['separacao_de_citacao', 'separacao_de_anotacao_linguistica', 'correcao_ortografica',
                       'correcao_de_idioma', 'correcao_de_regiao']::text[]),
  justificativa     text not null check (length(btrim(justificativa)) > 0),
  fonte_documental  text not null check (length(btrim(fonte_documental)) > 0),
  referencia_url    text check (referencia_url is null or referencia_url ~ '^https?://\S+$'),
  proposta_por      text not null check (length(btrim(proposta_por)) > 0),
  proposta_em       timestamptz not null default now()
);
comment on table protegido.tratamento_nome_popular is 'Dado tratado: proposta de tratamento de um nome popular recebido (registro original obrigatório), com tipos, justificativa e fonte documental. Só vale com decisão "aprovada". Somente inserção.';
create index on protegido.tratamento_nome_popular (nome_popular_id);

create table protegido.nome_popular_tratado (
  tratamento_id         bigint not null references protegido.tratamento_nome_popular,
  ordem                 smallint not null check (ordem >= 1),
  nome                  text not null check (nome = btrim(nome) and protegido.chave_busca(nome) <> ''),
  idioma                text check (idioma is null or length(btrim(idioma)) > 0),
  regiao                text check (regiao is null or length(btrim(regiao)) > 0),
  especime_testemunho   text check (especime_testemunho is null or length(btrim(especime_testemunho)) > 0),
  anotacao_linguistica  text check (anotacao_linguistica is null or length(btrim(anotacao_linguistica)) > 0),
  primary key (tratamento_id, ordem)
);
comment on table protegido.nome_popular_tratado is 'Dado tratado: nome resultante de um tratamento. idioma e regiao nulos = os do registro original; especime_testemunho e anotacao_linguistica guardam o texto separado do nome original. Somente inserção.';
comment on column protegido.nome_popular_tratado.especime_testemunho is 'Espécime citado no nome original (coletor e número), como está na fonte.';
comment on column protegido.nome_popular_tratado.anotacao_linguistica is 'Anotação de língua que estava no nome original, como está na fonte.';

create table protegido.decisao_tratamento_nome_popular (
  id             bigint generated always as identity primary key,
  tratamento_id  bigint not null references protegido.tratamento_nome_popular,
  situacao       text not null check (situacao in ('aprovada', 'rejeitada', 'revogada')),
  decidido_por   text not null check (length(btrim(decidido_por)) > 0),
  decidido_em    timestamptz not null default now(),
  justificativa  text not null check (length(btrim(justificativa)) > 0)
);
comment on table protegido.decisao_tratamento_nome_popular is 'Decisão humana sobre um tratamento de nome popular (aprovada, rejeitada, revogada). A última decisão de cada tratamento é a que vale. Somente inserção.';
create index on protegido.decisao_tratamento_nome_popular (tratamento_id, decidido_em desc, id desc);

do $$
declare t text;
begin
  foreach t in array array['tratamento_nome_popular', 'nome_popular_tratado', 'decisao_tratamento_nome_popular'] loop
    execute format('create trigger somente_insercao before update or delete on protegido.%I for each row execute function protegido.impedir_alteracao()', t);
    execute format('alter table protegido.%I enable row level security', t);
    execute format('revoke all on protegido.%I from public', t);
  end loop;
end;
$$;

-- Tratamentos em vigor: a última decisão é "aprovada". Traz quem aprovou e quando.
create view protegido.tratamento_nome_popular_vigente as
select t.*, d.decidido_por, d.decidido_em
from protegido.tratamento_nome_popular t
cross join lateral (
  select dd.situacao, dd.decidido_por, dd.decidido_em
  from protegido.decisao_tratamento_nome_popular dd
  where dd.tratamento_id = t.id
  order by dd.decidido_em desc, dd.id desc limit 1
) d
where d.situacao = 'aprovada';
comment on view protegido.tratamento_nome_popular_vigente is 'Tratamentos de nome popular cuja última decisão humana é "aprovada", com o responsável e a data dessa decisão. No máximo um por registro original.';
revoke all on protegido.tratamento_nome_popular_vigente from public;

-- Nome tratado: só antes da primeira decisão, e cada campo tratado exige o tipo correspondente.
create function protegido.conferir_nome_popular_tratado() returns trigger
language plpgsql
as $$
declare
  v_tipos text[];
begin
  select tipos into v_tipos from protegido.tratamento_nome_popular where id = new.tratamento_id;
  if exists (select 1 from protegido.decisao_tratamento_nome_popular where tratamento_id = new.tratamento_id) then
    raise exception 'tratamento % já tem decisão: nomes tratados não podem mais ser acrescentados (proponha outro tratamento)', new.tratamento_id;
  end if;
  if new.especime_testemunho is not null and not 'separacao_de_citacao' = any (v_tipos) then
    raise exception 'especime_testemunho exige o tipo separacao_de_citacao (tratamento %)', new.tratamento_id;
  end if;
  if new.anotacao_linguistica is not null and not 'separacao_de_anotacao_linguistica' = any (v_tipos) then
    raise exception 'anotacao_linguistica exige o tipo separacao_de_anotacao_linguistica (tratamento %)', new.tratamento_id;
  end if;
  if new.idioma is not null and not 'correcao_de_idioma' = any (v_tipos) then
    raise exception 'idioma tratado exige o tipo correcao_de_idioma (tratamento %)', new.tratamento_id;
  end if;
  if new.regiao is not null and not 'correcao_de_regiao' = any (v_tipos) then
    raise exception 'região tratada exige o tipo correcao_de_regiao (tratamento %)', new.tratamento_id;
  end if;
  return new;
end;
$$;
revoke all on function protegido.conferir_nome_popular_tratado() from public;
create trigger conferir_nome_popular_tratado before insert on protegido.nome_popular_tratado
  for each row execute function protegido.conferir_nome_popular_tratado();

-- Decisão: exige nome tratado; no máximo um tratamento em vigor por registro original; datas em ordem.
create function protegido.conferir_decisao_tratamento() returns trigger
language plpgsql
as $$
declare
  v_original  bigint;
  v_nomes     int;
  v_ultima    record;
begin
  select nome_popular_id into v_original from protegido.tratamento_nome_popular where id = new.tratamento_id;
  -- Serializa as decisões sobre o mesmo registro original.
  perform 1 from protegido.nome_popular_recebido where id = v_original for update;
  select count(*) into v_nomes from protegido.nome_popular_tratado where tratamento_id = new.tratamento_id;
  if v_nomes = 0 then
    raise exception 'tratamento % não tem nome tratado: não pode ser decidido', new.tratamento_id;
  end if;
  select situacao, decidido_em into v_ultima from protegido.decisao_tratamento_nome_popular
  where tratamento_id = new.tratamento_id order by decidido_em desc, id desc limit 1;
  if found and new.decidido_em < v_ultima.decidido_em then
    raise exception 'decisão com data (%) anterior à última decisão do tratamento % (%)', new.decidido_em, new.tratamento_id, v_ultima.decidido_em;
  end if;
  if new.situacao = 'revogada' and (not found or v_ultima.situacao <> 'aprovada') then
    raise exception 'só um tratamento em vigor pode ser revogado (tratamento %)', new.tratamento_id;
  end if;
  if new.situacao = 'aprovada' then
    if v_nomes > 1 then
      raise exception 'tratamento % tem % nomes: a divisão de nomes em lista ainda não é admitida', new.tratamento_id, v_nomes;
    end if;
    if exists (select 1 from protegido.tratamento_nome_popular_vigente v
               where v.nome_popular_id = v_original and v.id <> new.tratamento_id) then
      raise exception 'o registro original % já tem outro tratamento em vigor: revogue-o antes', v_original;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function protegido.conferir_decisao_tratamento() from public;
create trigger conferir_decisao_tratamento before insert on protegido.decisao_tratamento_nome_popular
  for each row execute function protegido.conferir_decisao_tratamento();
