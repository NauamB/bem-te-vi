# supabase/propostas

Migrações **propostas e não aplicadas**. Nenhuma ferramenta lê esta pasta: `scripts/banco/local.mjs` e `scripts/banco/remoto.mjs migrar` aplicam só `supabase/migrations/`. Uma proposta passa para `supabase/migrations/`, com o mesmo nome, por decisão humana registrada em `docs/operacao/PLANO_MIGRACOES.md`.

| Arquivo | Situação |
|---|---|
| `20261202120000_avaliacao_iucn_sem_leitura_publica.sql` | **Promovida** a migração 17 em 02/12/2026 (Fase 20.3), depois da decisão de que a IUCN não terá leitura pública. Aplicada sempre no grupo atômico 15 + 16 + 17 |
| `papeis-minimos.sql` e `papeis-minimos.reverter.sql` | **Proposta da Fase 20.6, não executada em nenhum banco remoto.** Não é migração: cria papéis, que valem para o cluster inteiro, e transfere a propriedade dos objetos. Só seria executada como passo próprio e autorizado, depois das migrações 9 a 19 (`docs/operacao/PLANO_OPERACIONAL.md`, etapa 6A; ampliada na Etapa 4 para os lotes 10 a 12 e a regra v1). Testada em `tests/postgres/papeis-minimos.test.mjs`; ver `docs/operacao/PRIVILEGIOS_E_CREDENCIAIS.md` |
| `20261207120000_referencia_fauna_ctfb.sql` e `.reverter.sql` | **Promovida a migração 19 (`20261207120000_referencia_fauna_e_divulgacao.sql`) na Etapa 2.2 (07/12/2026), com a ligação de nomes por fonte no lugar do critério de associação extra; os arquivos da proposta foram retirados desta pasta.** Histórico: CTFB como referência da fauna (recorte MT): correspondências, distribuição declarada e classificação vigente. Ensaiada numa cópia descartável do banco local por `scripts/banco/ensaio-referencia-fauna.mjs` (aprovado; reversão com retrato idêntico) e testada em `tests/banco/ctfb-referencia.test.mjs`. Relatório: `docs/dados/ENSAIO_ETAPA2_1.md` |
