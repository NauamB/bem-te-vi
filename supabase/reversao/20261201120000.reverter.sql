-- REVERSÃO de 20261201120000_tratamento_de_nome_popular (Fase 20.3). NÃO é migração: nenhuma ferramenta aplica esta pasta automaticamente.
-- Desfaz só a estrutura criada pela migração; recusa-se a rodar se isso apagar dados. Testada em
-- tests/banco/fase20-reversao.test.mjs (estado anterior recuperado: estrutura idêntica, dados preservados).
-- Executar na ordem inversa (16 → 9), cada uma numa transação, junto com a remoção do registro da migração.

do $$
begin
  if exists (select 1 from protegido.tratamento_nome_popular) then
    raise exception 'reversão recusada: protegido.tratamento_nome_popular tem dados (exporte e decida antes; a reversão nunca apaga dados)';
  end if;
  if exists (select 1 from protegido.nome_popular_tratado) then
    raise exception 'reversão recusada: protegido.nome_popular_tratado tem dados (exporte e decida antes; a reversão nunca apaga dados)';
  end if;
  if exists (select 1 from protegido.decisao_tratamento_nome_popular) then
    raise exception 'reversão recusada: protegido.decisao_tratamento_nome_popular tem dados (exporte e decida antes; a reversão nunca apaga dados)';
  end if;
end;
$$;

drop view protegido.tratamento_nome_popular_vigente;
drop table protegido.decisao_tratamento_nome_popular;
drop table protegido.nome_popular_tratado;
drop table protegido.tratamento_nome_popular;
drop function protegido.conferir_decisao_tratamento();
drop function protegido.conferir_nome_popular_tratado();
