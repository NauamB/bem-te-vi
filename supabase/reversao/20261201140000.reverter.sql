-- REVERSÃO de 20261201140000_categoria_iucn_publica (Fase 20.3). NÃO é migração: nenhuma ferramenta aplica esta pasta automaticamente.
-- Desfaz só a estrutura criada pela migração; recusa-se a rodar se isso apagar dados. Testada em
-- tests/banco/fase20-reversao.test.mjs (estado anterior recuperado: estrutura idêntica, dados preservados).
-- Executar na ordem inversa (16 → 9), cada uma numa transação, junto com a remoção do registro da migração.

do $$
begin
  if exists (select 1 from protegido.fonte where papel = 'conservacao') then
    raise exception 'reversão recusada: há fonte com papel conservacao (restaurar a restrição anterior exigiria apagar dados)';
  end if;
end;
$$;

drop view publico.avaliacao_iucn;
drop function protegido.nome_categoria_conservacao(text);
alter table protegido.fonte drop constraint fonte_papel_check;
alter table protegido.fonte add constraint fonte_papel_check check (papel in ('taxonomia', 'ocorrencias', 'territorio', 'protecao'));
