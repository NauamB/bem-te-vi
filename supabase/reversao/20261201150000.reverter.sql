-- REVERSÃO de 20261201150000_listas_nacionais_de_ameacadas (Fase 20.3). NÃO é migração: nenhuma ferramenta aplica esta pasta automaticamente.
-- Desfaz só a estrutura criada pela migração; recusa-se a rodar se isso apagar dados. Testada em
-- tests/banco/fase20-reversao.test.mjs (estado anterior recuperado: estrutura idêntica, dados preservados).
-- Executar na ordem inversa (16 → 9), cada uma numa transação, junto com a remoção do registro da migração.

do $$
begin
  if exists (select 1 from protegido.avaliacao_nacional_recebida) then
    raise exception 'reversão recusada: protegido.avaliacao_nacional_recebida tem dados (exporte e decida antes; a reversão nunca apaga dados)';
  end if;
end;
$$;

drop view publico.avaliacao_nacional;
drop table protegido.avaliacao_nacional_recebida;
