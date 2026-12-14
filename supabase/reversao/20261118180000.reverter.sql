-- REVERSÃO de 20261118180000_leitura_sem_schema_extensions (Fase 20.3). NÃO é migração: nenhuma ferramenta aplica esta pasta automaticamente.
-- Desfaz só a estrutura criada pela migração; recusa-se a rodar se isso apagar dados. Testada em
-- tests/banco/fase20-reversao.test.mjs (estado anterior recuperado: estrutura idêntica, dados preservados).
-- Executar na ordem inversa (16 → 9), cada uma numa transação, junto com a remoção do registro da migração.

grant usage on schema extensions to bemtevi_leitura;
