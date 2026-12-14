-- Bem-te-vi — PROPOSTA da Fase 20.6: papéis com privilégios mínimos. NÃO EXECUTADA em nenhum banco remoto.
--
-- Revisar com docs/operacao/PRIVILEGIOS_E_CREDENCIAIS.md. Testada só no PostgreSQL 17 local e descartável, com um
-- dono NÃO superusuário com os atributos esperados do `postgres` do Supabase (CREATEROLE, BYPASSRLS):
-- tests/postgres/papeis-minimos.test.mjs. Os atributos reais do Supabase estão PENDENTES de conferência (só leitura),
-- na lista do documento.
--
-- Executar como o DONO ATUAL dos schemas protegido e publico (no Supabase: postgres), numa única transação, DEPOIS das
-- migrações 9 a 19 (a pré-condição abaixo confere). Motivo: a 9 revoga de bemtevi_leitura um privilégio que o postgres
-- concedeu em `extensions`; executada por outro papel, a revogação não acontece (só um aviso). Também as tabelas que a
-- publicação usa só existem depois da 16 (MMA), da 18 (associação) e da 19 (referência da fauna e divulgação).
-- Etapa 4/P3 (09/12/2026): ampliada para os lotes 10 a 12, as tabelas da migração 19 e a regra v1 (publicar-dados.mjs).
--
-- O que muda:
--   1. bemtevi_dono (NOLOGIN) passa a ser o dono de todos os objetos de protegido e publico. Views continuam lendo as
--      tabelas como o dono (ignorando RLS, como hoje com postgres). Os privilégios concedidos continuam (ACL preservada).
--   2. Logins por operação, TODOS criados SEM LOGIN e SEM SENHA. A senha é definida fora do repositório só na janela
--      autorizada (`alter role … login password …`) e retirada depois (`alter role … nologin password null`).
--      - bemtevi_migracao e bemtevi_reversao: membros de bemtevi_dono SEM herança; cada transação faz
--        `set local role bemtevi_dono` (criarConexao(…, { papel: "bemtevi_dono" })). Os privilégios das duas são
--        EQUIVALENTES (alterar e remover exigem ser o dono); a separação é de credencial e de janela, não de poder.
--      - bemtevi_publicacao: inserção e leitura só nas tabelas do bloco C (políticas de RLS próprias), atualização das
--        sequências delas e MAINTAIN no índice de busca (PostgreSQL 17+). Nada de DELETE, DDL ou GRANT. UPDATE só
--        em nome_cientifico e especie, e só nas linhas registradas em protegido.atualizacao_referencia (RLS): é o
--        que a atualização da Flora e Funga (lote 12) exige; qualquer outra linha é recusada pelo PostgreSQL.
--      - bemtevi_backup: BYPASSRLS e SELECT em protegido, sem nenhum privilégio de escrita; padrão só leitura.
--      - bemtevi_validacao: só o registro de migrações e o catálogo; padrão só leitura.
--   3. Nada muda para bemtevi_leitura, bemtevi_site, anon e authenticated.
--
-- Ordem (PostgreSQL 16+): papéis e pertencimentos primeiro (exigem CREATEROLE de quem executa); depois a transferência
-- de propriedade; por fim, como bemtevi_dono (`set local role`), as concessões e políticas nos objetos, que só o dono
-- pode fazer (quem executa é membro SEM herança do dono).
--
-- Reversão: supabase/propostas/papeis-minimos.reverter.sql.

begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- 0. Pré-condições: quem executa é o dono atual; migrações 9 a 19 aplicadas; papéis ainda não existem.
do $$
begin
  if (select nspowner::regrole::text from pg_namespace where nspname = 'protegido') <> current_user
     or (select nspowner::regrole::text from pg_namespace where nspname = 'publico') <> current_user then
    raise exception 'execute como o dono atual de protegido e publico';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261207120000') then
    raise exception 'a proposta exige as migrações 9 a 19 aplicadas (falta 20261207120000)';
  end if;
  if exists (select 1 from pg_roles where rolname in ('bemtevi_dono', 'bemtevi_migracao', 'bemtevi_reversao', 'bemtevi_publicacao', 'bemtevi_backup', 'bemtevi_validacao')) then
    raise exception 'papéis da proposta já existem';
  end if;
  if current_setting('server_version_num')::int < 170000 then
    raise exception 'MAINTAIN e transaction_timeout exigem PostgreSQL 17 ou superior';
  end if;
end $$;

-- 1. Papéis (sem login, sem senha).
create role bemtevi_dono nologin;
create role bemtevi_migracao nologin noinherit;
create role bemtevi_reversao nologin noinherit;
create role bemtevi_publicacao nologin;
create role bemtevi_backup nologin bypassrls;
create role bemtevi_validacao nologin;
comment on role bemtevi_dono is 'Bem-te-vi: dono dos objetos de protegido e publico. Sem login; assumido por set role pelos logins de migração e reversão.';
comment on role bemtevi_migracao is 'Bem-te-vi: login de migração (set role bemtevi_dono). Login só na janela autorizada.';
comment on role bemtevi_reversao is 'Bem-te-vi: login de reversão (set role bemtevi_dono). Login só na janela autorizada.';
comment on role bemtevi_publicacao is 'Bem-te-vi: publicação do bloco C. Só insere e lê as tabelas do bloco C; refaz o índice de busca. Login só na janela autorizada.';
comment on role bemtevi_backup is 'Bem-te-vi: backup lógico. Só leitura (BYPASSRLS, sem escrita). Login só na janela autorizada.';
comment on role bemtevi_validacao is 'Bem-te-vi: validação de metadados. Só leitura. Login só na janela autorizada.';
alter role bemtevi_backup set default_transaction_read_only = on;
alter role bemtevi_validacao set default_transaction_read_only = on;

-- 2. Pertencimentos. Quem executa assume o dono (SET) só para transferir a propriedade e conceder; não o herda.
grant bemtevi_dono to current_user with inherit false, set true;
grant bemtevi_dono to bemtevi_migracao with inherit false, set true;
grant bemtevi_dono to bemtevi_reversao with inherit false, set true;
-- EXECUTE das funções chamadas dentro das views é conferido contra quem consulta (não contra o dono da view): o backup
-- herda os de bemtevi_leitura para contar as views públicas.
grant bemtevi_leitura to bemtevi_backup;

-- 3. Fora de protegido e publico (objetos de quem executa): PostGIS para as views do dono e para a saída das geometrias
-- no backup; registro de migrações.
grant usage on schema extensions to bemtevi_dono, bemtevi_backup;
grant usage on schema supabase_migrations to bemtevi_dono, bemtevi_backup, bemtevi_validacao;
grant select, insert, delete on supabase_migrations.schema_migrations to bemtevi_dono;
grant select on supabase_migrations.schema_migrations to bemtevi_backup, bemtevi_validacao;

-- 3a. Função das políticas de alteração da publicação (Etapa 4; ver 5a). Fora de protegido e publico, de quem executa;
-- a reversão da proposta remove o schema.
create schema bemtevi_operacao;
revoke all on schema bemtevi_operacao from public;
grant usage on schema bemtevi_operacao to bemtevi_publicacao, bemtevi_dono;
create function bemtevi_operacao.registrada_na_atualizacao(tabela text, linha bigint) returns boolean
  language sql stable
  as 'select exists (select 1 from protegido.atualizacao_referencia a
        where (tabela = ''nome_cientifico'' and a.nome_cientifico_id = linha)
           or (tabela = ''especie'' and jsonb_typeof(a.antes -> ''especie'') = ''object'' and (a.antes -> ''especie'' ->> ''id'')::bigint = linha))';
revoke all on function bemtevi_operacao.registrada_na_atualizacao(text, bigint) from public;
grant execute on function bemtevi_operacao.registrada_na_atualizacao(text, bigint) to bemtevi_publicacao;

-- 4. Transferência de propriedade de tudo o que está em protegido e publico. O novo dono precisa de CREATE no schema
-- para receber os objetos; os schemas mudam de dono por último (depois disso, quem executa já não os enxerga).
grant usage, create on schema protegido, publico to bemtevi_dono;
do $$
declare
  r record;
begin
  for r in
    select c.oid::regclass as nome, c.relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('protegido', 'publico') and c.relkind in ('r', 'p', 'v', 'm', 'f')
  loop
    execute format('alter %s %s owner to bemtevi_dono',
      case r.relkind when 'v' then 'view' when 'm' then 'materialized view' when 'f' then 'foreign table' else 'table' end, r.nome);
  end loop;
  -- Sequências avulsas (as de identidade acompanham a tabela).
  for r in
    select c.oid::regclass as nome from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('protegido', 'publico') and c.relkind = 'S'
      and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype in ('a', 'i'))
  loop
    execute format('alter sequence %s owner to bemtevi_dono', r.nome);
  end loop;
  for r in
    select p.oid::regprocedure as nome, p.prokind from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('protegido', 'publico')
  loop
    execute format('alter %s %s owner to bemtevi_dono', case r.prokind when 'p' then 'procedure' when 'a' then 'aggregate' else 'function' end, r.nome);
  end loop;
  -- Tipos avulsos (os tipos de linha acompanham a tabela).
  for r in
    select t.oid::regtype as nome from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname in ('protegido', 'publico') and t.typtype in ('e', 'd', 'r')
  loop
    execute format('alter type %s owner to bemtevi_dono', r.nome);
  end loop;
  alter schema protegido owner to bemtevi_dono;
  alter schema publico owner to bemtevi_dono;
end $$;

-- 5. Concessões e políticas nos objetos: só o dono pode fazê-las.
set local role bemtevi_dono;

-- 5a. Publicação do bloco C (scripts/banco/publicar-dados.mjs, TABELAS).
grant usage on schema protegido, publico to bemtevi_publicacao;
grant select, insert on protegido.fonte, protegido.lote, protegido.arquivo_original, protegido.licenca_do_lote,
  protegido.avaliacao_nacional_recebida, protegido.regra_nome_popular, protegido.decisao_regra_nome_popular,
  protegido.tratamento_nome_popular, protegido.nome_popular_tratado, protegido.decisao_tratamento_nome_popular,
  -- Etapa 4: lotes de referência (10 a 12), tabelas da migração 19 e regra v1.
  protegido.nome_recebido, protegido.nome_popular_recebido, protegido.especie, protegido.nome_cientifico,
  protegido.associacao_por_nome_cientifico, protegido.correspondencia_taxonomica, protegido.distribuicao_declarada,
  protegido.atualizacao_referencia, protegido.especie_substituida, protegido.regra_divulgacao, protegido.lista_referencia,
  protegido.taxon_sensivel to bemtevi_publicacao;
-- Linhas alteradas pela atualização da referência (comandos fixos de publicar-dados.mjs: todas as colunas menos o id).
grant update (lote_id, recebido_id, taxon_id, nome, autoria, rank, status, nome_aceito_id, especie_id, nome_canonico, nome_busca)
  on protegido.nome_cientifico to bemtevi_publicacao;
grant update (nome, familia, genero, lote_id, taxon_id, reino, filo, classe, ordem) on protegido.especie to bemtevi_publicacao;
-- Conferência das marcas nacionais pela regra em vigor (lê a view da lista nacional com os privilégios de quem publica).
grant select on publico.avaliacao_nacional to bemtevi_publicacao;
grant maintain on protegido.indice_busca to bemtevi_publicacao;
grant execute on function protegido.reconstruir_indice_busca() to bemtevi_publicacao;
-- Restrições CHECK de regra_nome_popular.chave e nome_popular_tratado.nome chamam chave_busca.
grant execute on function protegido.chave_busca(text) to bemtevi_publicacao;
-- O gatilho conferir_decisao_tratamento (SECURITY INVOKER) trava o nome original com SELECT … FOR UPDATE, que exige
-- privilégio de UPDATE e política de UPDATE. Mínimo possível: UPDATE só em `id` (identidade GENERATED ALWAYS) e política
-- com WITH CHECK (false): a linha pode ser travada, mas TODA alteração real é recusada pelo RLS.
grant update (id) on protegido.nome_popular_recebido to bemtevi_publicacao;
-- O mesmo gatilho consulta a view de tratamentos em vigor (com os privilégios de quem insere).
grant select on protegido.tratamento_nome_popular_vigente to bemtevi_publicacao;
create policy publicacao_trava on protegido.nome_popular_recebido for update to bemtevi_publicacao using (true) with check (false);
do $$
declare
  r record;
begin
  -- setval das sequências de identidade das tabelas publicadas.
  for r in
    select pg_get_serial_sequence(format('protegido.%I', c.relname), a.attname) as seq
    from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'protegido' and a.attidentity <> '' and c.relname in ('fonte', 'lote', 'arquivo_original', 'licenca_do_lote',
      'avaliacao_nacional_recebida', 'regra_nome_popular', 'decisao_regra_nome_popular', 'tratamento_nome_popular',
      'nome_popular_tratado', 'decisao_tratamento_nome_popular', 'nome_recebido', 'nome_popular_recebido', 'especie', 'nome_cientifico',
      'associacao_por_nome_cientifico', 'correspondencia_taxonomica', 'distribuicao_declarada', 'atualizacao_referencia', 'lista_referencia')
  loop
    execute format('grant usage, update on sequence %s to bemtevi_publicacao', r.seq);
  end loop;
  -- RLS: leitura e inserção só para este papel, tabela a tabela.
  for r in select unnest(array['licenca_do_lote', 'avaliacao_nacional_recebida', 'regra_nome_popular', 'decisao_regra_nome_popular',
      'tratamento_nome_popular', 'nome_popular_tratado', 'decisao_tratamento_nome_popular', 'nome_popular_recebido', 'fonte', 'lote', 'arquivo_original',
      'nome_recebido', 'especie', 'nome_cientifico', 'associacao_por_nome_cientifico', 'correspondencia_taxonomica', 'distribuicao_declarada',
      'atualizacao_referencia', 'especie_substituida', 'regra_divulgacao', 'lista_referencia', 'taxon_sensivel']) as t
  loop
    execute format('create policy publicacao_le on protegido.%I for select to bemtevi_publicacao using (true)', r.t);
  end loop;
  for r in select unnest(array['licenca_do_lote', 'avaliacao_nacional_recebida', 'regra_nome_popular', 'decisao_regra_nome_popular',
      'tratamento_nome_popular', 'nome_popular_tratado', 'decisao_tratamento_nome_popular', 'associacao_por_nome_cientifico',
      'distribuicao_declarada', 'atualizacao_referencia', 'especie_substituida', 'regra_divulgacao']) as t
  loop
    execute format('create policy publicacao_insere on protegido.%I for insert to bemtevi_publicacao with check (true)', r.t);
  end loop;
end $$;
-- Fontes, lotes e arquivos novos só de conservação (listas oficiais) ou de taxonomia (CTFB, Flora e Funga): a
-- publicação não cria fonte de ocorrências, de território nem de proteção.
create policy publicacao_insere on protegido.fonte for insert to bemtevi_publicacao with check (papel in ('conservacao', 'taxonomia'));
create policy publicacao_insere on protegido.lote for insert to bemtevi_publicacao
  with check (fonte_codigo in (select codigo from protegido.fonte where papel in ('conservacao', 'taxonomia')));
create policy publicacao_insere on protegido.arquivo_original for insert to bemtevi_publicacao
  with check (lote_id in (select l.id from protegido.lote l join protegido.fonte f on f.codigo = l.fonte_codigo where f.papel in ('conservacao', 'taxonomia')));
-- Taxonomia só em lotes de taxonomia (nunca nos lotes de ocorrências do GBIF).
create policy publicacao_insere on protegido.nome_recebido for insert to bemtevi_publicacao
  with check (lote_id in (select l.id from protegido.lote l join protegido.fonte f on f.codigo = l.fonte_codigo where f.papel = 'taxonomia'));
create policy publicacao_insere on protegido.nome_popular_recebido for insert to bemtevi_publicacao
  with check (lote_id in (select l.id from protegido.lote l join protegido.fonte f on f.codigo = l.fonte_codigo where f.papel = 'taxonomia'));
create policy publicacao_insere on protegido.especie for insert to bemtevi_publicacao
  with check (lote_id in (select l.id from protegido.lote l join protegido.fonte f on f.codigo = l.fonte_codigo where f.papel = 'taxonomia'));
create policy publicacao_insere on protegido.nome_cientifico for insert to bemtevi_publicacao
  with check (lote_id in (select l.id from protegido.lote l join protegido.fonte f on f.codigo = l.fonte_codigo where f.papel = 'taxonomia'));
-- Correspondências: só efetivas (as candidatas nunca são publicadas).
create policy publicacao_insere on protegido.correspondencia_taxonomica for insert to bemtevi_publicacao with check (situacao = 'efetiva');
-- Listas e marcas de espécie sensível: só das listas de conservação (as da IUCN vêm com as ocorrências, por outra ferramenta).
create policy publicacao_insere on protegido.lista_referencia for insert to bemtevi_publicacao
  with check (lote_id in (select l.id from protegido.lote l join protegido.fonte f on f.codigo = l.fonte_codigo where f.papel = 'conservacao'));
create policy publicacao_insere on protegido.taxon_sensivel for insert to bemtevi_publicacao
  with check (lista_id in (select r.id from protegido.lista_referencia r join protegido.lote l on l.id = r.lote_id join protegido.fonte f on f.codigo = l.fonte_codigo where f.papel = 'conservacao'));
-- Alteração só das linhas registradas na atualização da referência (antes e depois em atualizacao_referencia).
-- A condição fica numa função SQL com corpo em TEXTO, num schema da proposta: uma subconsulta direta na política
-- registraria dependência de atualizacao_referencia e BLOQUEARIA a reversão da migração 19 (achado no teste da Etapa 4).
-- A função roda com os privilégios de quem altera (SELECT em atualizacao_referencia, concedido acima).
create policy publicacao_altera on protegido.nome_cientifico for update to bemtevi_publicacao
  using (bemtevi_operacao.registrada_na_atualizacao('nome_cientifico', id)) with check (bemtevi_operacao.registrada_na_atualizacao('nome_cientifico', id));
create policy publicacao_altera on protegido.especie for update to bemtevi_publicacao
  using (bemtevi_operacao.registrada_na_atualizacao('especie', id)) with check (bemtevi_operacao.registrada_na_atualizacao('especie', id));

-- 5b. Backup: lê tudo de protegido (BYPASSRLS; o adaptador usa row_security = off, que FALHA se RLS filtrar) e nada
-- escreve (nenhum privilégio de escrita; padrão só leitura como defesa adicional). Tabelas futuras incluídas.
-- SELECT também em todas as views de publico, inclusive avaliacao_iucn: information_schema.columns só mostra colunas
-- legíveis, e sem isso a estrutura exportada sairia incompleta. Não amplia nada: o backup já lê os dados brutos.
grant usage on schema protegido, publico to bemtevi_backup;
grant select on all tables in schema protegido, publico to bemtevi_backup;
alter default privileges in schema protegido grant select on tables to bemtevi_backup;
alter default privileges in schema publico grant select on tables to bemtevi_backup;

-- 5c. Validação: USAGE nos schemas só para resolver nomes ao conferir privilégios (has_table_privilege); sem SELECT.
grant usage on schema protegido, publico to bemtevi_validacao;

-- ATENÇÃO: concessões e políticas de 5a valem para os objetos que existem agora. Migração que remover e recriar uma
-- dessas tabelas (ou o índice de busca) precisa repeti-las; o backup não depende disso (privilégio padrão acima).

-- 6. Conferência antes do COMMIT, ainda como o dono (depois do reset role, quem executa não enxerga mais protegido nem
-- publico: só por `set role bemtevi_dono`): nenhum objeto do projeto fora de bemtevi_dono; IUCN sem leitura pública.
do $$
begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname in ('protegido', 'publico') and c.relowner <> 'bemtevi_dono'::regrole)
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname in ('protegido', 'publico') and p.proowner <> 'bemtevi_dono'::regrole) then
    raise exception 'há objetos do projeto fora de bemtevi_dono';
  end if;
  if has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') then
    raise exception 'publico.avaliacao_iucn legível por bemtevi_leitura';
  end if;
end $$;

reset role;
commit;
