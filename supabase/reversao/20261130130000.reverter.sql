-- REVERSÃO de 20261130130000_regras_de_nome_popular (Fase 20.3). NÃO é migração: nenhuma ferramenta aplica esta pasta automaticamente.
-- Desfaz só a estrutura criada pela migração; recusa-se a rodar se isso apagar dados. Testada em
-- tests/banco/fase20-reversao.test.mjs (estado anterior recuperado: estrutura idêntica, dados preservados).
-- Executar na ordem inversa (16 → 9), cada uma numa transação, junto com a remoção do registro da migração.

do $$
begin
  if exists (select 1 from protegido.regra_nome_popular) then
    raise exception 'reversão recusada: protegido.regra_nome_popular tem dados (exporte e decida antes; a reversão nunca apaga dados)';
  end if;
  if exists (select 1 from protegido.decisao_regra_nome_popular) then
    raise exception 'reversão recusada: protegido.decisao_regra_nome_popular tem dados (exporte e decida antes; a reversão nunca apaga dados)';
  end if;
end;
$$;

drop view protegido.regra_nome_popular_vigente;
drop table protegido.decisao_regra_nome_popular;
drop table protegido.regra_nome_popular;
