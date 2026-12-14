-- Bem-te-vi — Pacote 2 (antigas Fases 12.1.3 e 12.1.4), parte 1: regras de exclusão de nomes populares.
--
-- Uma regra é uma PROPOSTA de exclusão pública de um nome popular; só passa a valer depois de uma decisão humana
-- registrada como "aprovada". Nenhum dado original é alterado nem apagado: a regra só tira o nome das views públicas
-- (publico.nome_popular) e do índice de busca (protegido.indice_busca, refeito por reconstruir_indice_busca()).
--
-- Alvos:
--   chave     todos os registros cuja chave de busca é igual (ex.: "desconhecido", em qualquer espécie);
--   registro  um único registro de protegido.nome_popular_recebido (ex.: nome com citação de material embutida).
--
-- As duas tabelas são somente inserção: mudar de ideia é registrar outra decisão (rejeitada, revogada); a última
-- decisão de cada regra é a que vale. Esta migração não cadastra nenhuma regra nem decisão.

create table protegido.regra_nome_popular (
  id               bigint generated always as identity primary key,
  alvo             text not null check (alvo in ('chave', 'registro')),
  chave            text check (chave is null or chave = protegido.chave_busca(chave)),
  nome_popular_id  bigint references protegido.nome_popular_recebido,
  motivo           text not null check (motivo in ('marcador_sem_nome', 'citacao_de_material', 'erro_de_digitacao', 'anotacao_no_nome', 'outro')),
  evidencia        text not null check (length(trim(evidencia)) > 0),
  proposta_por     text not null check (length(trim(proposta_por)) > 0),
  proposta_em      timestamptz not null default now(),
  check ((alvo = 'chave' and chave is not null and nome_popular_id is null)
      or (alvo = 'registro' and nome_popular_id is not null and chave is null))
);
comment on table protegido.regra_nome_popular is 'Decisão humana: proposta de exclusão pública de nome popular (por chave de busca ou por registro), com motivo e evidência. Só vale com decisão "aprovada". Somente inserção.';
create index on protegido.regra_nome_popular (nome_popular_id);
create index on protegido.regra_nome_popular (chave);

create table protegido.decisao_regra_nome_popular (
  id             bigint generated always as identity primary key,
  regra_id       bigint not null references protegido.regra_nome_popular,
  situacao       text not null check (situacao in ('aprovada', 'rejeitada', 'revogada')),
  decidido_por   text not null check (length(trim(decidido_por)) > 0),
  decidido_em    timestamptz not null default now(),
  justificativa  text not null check (length(trim(justificativa)) > 0)
);
comment on table protegido.decisao_regra_nome_popular is 'Decisão humana sobre uma regra de exclusão de nome popular (aprovada, rejeitada, revogada). A última decisão de cada regra é a que vale. Somente inserção.';
create index on protegido.decisao_regra_nome_popular (regra_id, decidido_em desc, id desc);

do $$
declare t text;
begin
  foreach t in array array['regra_nome_popular', 'decisao_regra_nome_popular'] loop
    execute format('create trigger somente_insercao before update or delete on protegido.%I for each row execute function protegido.impedir_alteracao()', t);
    execute format('alter table protegido.%I enable row level security', t);
    execute format('revoke all on protegido.%I from public', t);
  end loop;
end;
$$;

-- Regras em vigor: a última decisão é "aprovada".
create view protegido.regra_nome_popular_vigente as
select r.*
from protegido.regra_nome_popular r
where (select d.situacao from protegido.decisao_regra_nome_popular d
       where d.regra_id = r.id order by d.decidido_em desc, d.id desc limit 1) = 'aprovada';
comment on view protegido.regra_nome_popular_vigente is 'Regras de exclusão de nome popular cuja última decisão humana é "aprovada".';
revoke all on protegido.regra_nome_popular_vigente from public;
-- O filtro das views públicas (migração seguinte) consulta esta view diretamente: dentro de uma view, as tabelas são
-- lidas com os privilégios do dono, mas uma função seria executada com os do papel que consulta.
