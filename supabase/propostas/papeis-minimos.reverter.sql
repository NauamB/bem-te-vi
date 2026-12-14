-- Bem-te-vi — reversão da PROPOSTA papeis-minimos.sql (Fase 20.6). NÃO EXECUTADA em nenhum banco remoto.
--
-- Executar como o papel que aplicou a proposta (no Supabase: postgres), numa única transação. Devolve a propriedade
-- de TUDO o que é de bemtevi_dono a quem executa, retira privilégios e políticas dos papéis da proposta e os remove.
-- REASSIGN OWNED e DROP OWNED só tocam objetos destes papéis no banco atual; nada do Supabase é alterado.
-- Testada em tests/postgres/papeis-minimos.test.mjs (estrutura idêntica à de antes da proposta).

begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $$
begin
  if not pg_has_role(current_user, 'bemtevi_dono', 'SET') then
    raise exception 'execute como o papel que aplicou a proposta (membro de bemtevi_dono com SET)';
  end if;
end $$;

-- REASSIGN e DROP OWNED exigem ter os privilégios dos papéis (PostgreSQL 16+): quem executa os criou (ADMIN) e passa
-- a herdá-los só dentro desta transação, até removê-los.
grant bemtevi_dono, bemtevi_migracao, bemtevi_reversao, bemtevi_publicacao, bemtevi_backup, bemtevi_validacao to current_user with inherit true;
-- Schema da proposta (Etapa 4: função das políticas de alteração), com as políticas que dependem dela.
drop schema if exists bemtevi_operacao cascade;
reassign owned by bemtevi_dono to current_user;
-- Privilégios concedidos a estes papéis, políticas de RLS deles e privilégios padrão.
drop owned by bemtevi_migracao, bemtevi_reversao, bemtevi_publicacao, bemtevi_backup, bemtevi_validacao, bemtevi_dono;

drop role bemtevi_migracao;
drop role bemtevi_reversao;
drop role bemtevi_publicacao;
drop role bemtevi_backup;
drop role bemtevi_validacao;
drop role bemtevi_dono;

do $$
begin
  if exists (select 1 from pg_policies where schemaname = 'protegido') then
    raise exception 'restaram políticas de RLS em protegido';
  end if;
end $$;

commit;
