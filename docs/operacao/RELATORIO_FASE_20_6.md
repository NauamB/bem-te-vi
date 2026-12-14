# Fase 20.6 — Privilégios, limites de tempo e preparação operacional (03/12/2026)

Fase **exclusivamente local**. Nenhum acesso ao Supabase nem a banco remoto, ao GitHub, à Vercel ou ao Gemini. Nenhum commit, push ou deploy. O banco local persistente não foi aberto. `EXECUCAO_REMOTA_LIBERADA` continua `false`.

## Entregas

- **Matriz de privilégios por operação** e limitações do PostgreSQL 16+ e do Supabase: `PRIVILEGIOS_E_CREDENCIAIS.md`.
- **Proposta de papéis** (`supabase/propostas/papeis-minimos.sql`) e a sua reversão, testadas com um dono não superusuário. Ainda faltam as conferências P1–P7 no Supabase.
- **Bloqueios e limites:** mapa medido das migrações 9–17 e da publicação; análise da migração 15; `LIMITES` no adaptador. Ver `BLOQUEIOS_E_TEMPOS.md`.
- **Sequência operacional:** `PLANO_OPERACIONAL.md`, etapas 0 a 9 mais a 6A opcional.

## Mudanças no código

- `scripts/banco/adaptador-remoto.mjs`:
  - `LIMITES` por função (`lock_timeout`, `statement_timeout`, `transaction_timeout`, `idle_in_transaction_session_timeout`);
  - a guarda aceita só esses valores exatos (antes aceitava `'0'`, que desliga o limite);
  - `row_security = off` no backup;
  - papel de execução opcional (`{ papel }`), só para migração e reversão.
- Nenhuma migração foi alterada.

## Testes

| Suíte | Aprovados | Falhas | Pulados | `todo` |
|---|---|---|---|---|
| `tests/postgres` (5 arquivos, PostgreSQL 17.11 real) | 38 | 0 | 0 | 0 |
| — `bloqueios-e-tempos.test.mjs` (novo) | 7 | 0 | 0 | 0 |
| — `papeis-minimos.test.mjs` (novo) | 8 | 0 | 0 | 0 |
| `npm run test:banco` | 477 de 480 | 0 | 0 | 3 (pré-existentes) |
| `tsc`, `lint` | sem erros | — | — | — |
| `test:e2e` (build + Playwright, variáveis de serviços externos vazias) | 155 | 0 | 0 | — |

## Achados

1. As migrações 12 e 14 e a reconstrução do índice na publicação deixam busca e nome popular indisponíveis por ~8–19 s (medido localmente, variável). Isso passa do corte de 8 s do site, então é preciso uma janela de manutenção. Não há como reduzir sem alterar migrações já registradas. `REFRESH CONCURRENTLY` seria uma migração nova, a decidir.
2. A migração 15 trava `protegido.fonte` por ~11 ms. Ela continua no grupo atômico, porque separá-la exporia a IUCN.
3. A migração 9 só é efetiva executada pelo `postgres`. Por isso a proposta de papéis vem **depois** das migrações 9–17.
4. Na proposta, o papel de publicação precisou de concessões além das tabelas do bloco C:
   - `EXECUTE` em `chave_busca`, por causa das restrições CHECK;
   - `SELECT` em `tratamento_nome_popular_vigente` e `UPDATE (id)` em `nome_popular_recebido`, por causa do gatilho com `FOR UPDATE`; toda alteração real continua barrada por política e gatilho.
5. `EXECUTE` de funções dentro de views é conferido contra o invocador. `information_schema` esconde colunas sem privilégio, então a comparação da estrutura precisa do papel de backup.
6. Objetos recriados por migração perdem as concessões feitas depois da criação.

## PENDENTE

- Conferências P1–P7 e medição só leitura no Supabase.
- Roteiro executável de `executarPlano` para a Fase 21, a escrever e revisar.
- Contagem real de nomes científicos.
- Confirmar a porta e o modo do pooler.
- Decidir: aplicar a etapa 6A; criar a migração de índice único para `REFRESH CONCURRENTLY`.
