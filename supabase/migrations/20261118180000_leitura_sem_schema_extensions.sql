-- Bem-te-vi — Fase 11.5: o papel de leitura do site deixa de ter USAGE no schema `extensions`.
--
-- Motivo: no Supabase, `extensions` guarda também a view `pg_stat_statements`, com estatísticas das consultas de
-- todos os papéis. Com USAGE no schema, o papel de login do site (bemtevi_site, membro de bemtevi_leitura) as lia.
-- O site não precisa de nada desse schema.
--
-- As views de `publico` continuam funcionando sem esse USAGE: os nomes do PostGIS usados nelas foram resolvidos na
-- criação das views, e o EXECUTE das funções do PostGIS é concedido a PUBLIC pela própria extensão. A API não chama
-- o PostGIS diretamente (a célula e o GeoJSON já saem prontos das views da migração 8).
--
-- Só retira permissão; nenhuma concessão nova.

revoke usage on schema extensions from bemtevi_leitura;
