-- REVERSÃO de 20261202120000_avaliacao_iucn_sem_leitura_publica (Fase 20.3). NÃO é migração.
-- Deliberadamente NÃO devolve a leitura de publico.avaliacao_iucn a bemtevi_leitura: isso publicaria a categoria da
-- IUCN, cuja licença está pendente. Por isso esta migração só pode ser revertida JUNTO com a 16 e a 15 (grupo atômico,
-- na mesma transação), e a reversão da 15 remove a view. Isolada, esta reversão não muda nada.
select 1;
