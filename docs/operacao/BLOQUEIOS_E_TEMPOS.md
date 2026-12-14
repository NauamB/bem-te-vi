# Bloqueios e limites de tempo das migrações 9–19 e da publicação (Fase 20.6; atualizado na Etapa 4/P4, 09/12/2026)

**Etapa 4 (09/12/2026): medição com o volume REAL.** O ensaio `scripts/banco/ensaio-etapa4.mjs` montou no mesmo PostgreSQL descartável um banco como o Supabase (migrações 1 a 8; 166.251 nomes científicos da Flora e Funga, 60.154 espécies, 37.959 ocorrências públicas) e aplicou 9 a 19 e a publicação pelo roteiro, com uma sessão do papel de leitura consultando a busca e os nomes populares a cada ~200 ms (corte de 8 s). Resultado: **nenhuma consulta falhou**; a maior espera da busca foi de ~5–6 s nas migrações 12, 14, 18 e 19 e na publicação; o grupo 15–17 levou 51 ms. Detalhes em `docs/infra/ETAPA4_PREPARACAO_LOCAL.md`, seções 3 e 6. As medições abaixo, com volume sintético maior (200 mil nomes), continuam valendo como limite conservador.

Medições **locais**, no PostgreSQL 17.11 descartável (`POSTGRES_DESCARTAVEL.md`), com volume **sintético** do tamanho do Supabase: 60.154 espécies, 200 mil nomes científicos e 18.232 nomes populares. O índice de busca resultante tem 673.400 linhas. O número real de nomes científicos (sinônimos) no Supabase **não foi medido**: os 200 mil são uma estimativa conservadora (**PENDENTE**, ver a seção 5). Nada foi executado no Supabase.

Testes: `tests/postgres/bloqueios-e-tempos.test.mjs` (sessões concorrentes; os valores do mapa abaixo são conferidos a cada execução).

## 1. O que cada migração trava

Lock forte = mantido pela transação da migração até o COMMIT. "Site espera" = views de `publico` que uma sessão do site (`bemtevi_site`) **não conseguiu ler** em 100 ms durante a transação (medido, não deduzido).

| # | Comandos que travam | Lock forte (até o COMMIT) | Site espera | Duração medida | Risco de esperar por transações abertas |
|---|---|---|---|---|---|
| 9 | `revoke usage on schema extensions` | nenhum de tabela | nada | 0–1 ms | nenhum |
| 10 | `create materialized view protegido.indice_busca` (lê nomes; compatível com leituras); no fim, `drop view publico.busca` + `create view` | AccessExclusive em `publico.busca` só nos últimos milissegundos | `busca` (ms) | 4,2–4,6 s | o `drop view` espera consultas da busca em andamento |
| 11 | `create table` com chaves estrangeiras | ShareRowExclusive em `nome_popular_recebido` (bloqueia só escrita) | nada | 8–14 ms | só escritas na tabela referida (o site não escreve) |
| **12** | **`drop view publico.busca_palavra`, `publico.busca`, `drop materialized view protegido.indice_busca` no INÍCIO**, reconstrução do índice, recriação das views; `drop/create view publico.nome_popular`; tabela nova com FK para `lote` | AccessExclusive em `busca`, `busca_palavra`, `nome_popular`, `indice_busca`; ShareRowExclusive em `lote` | **`busca`, `busca_palavra`, `nome_popular`** durante toda a migração | **8,4–19 s** (variou entre rodadas com a carga da máquina) | os `drop` esperam consultas em andamento |
| 13 | tabelas, gatilhos e FKs novos | ShareRowExclusive em `nome_popular_recebido` | nada | 12–22 ms | só escritas |
| **14** | igual à 12 (índice recriado com o nome efetivo) | igual à 12 | **`busca`, `busca_palavra`, `nome_popular`** | **8,6–13,3 s** | idem |
| 15+16+17 | `alter table protegido.fonte drop/add constraint` (15); tabela nova com FK para `lote` (16) | AccessExclusive em **`protegido.fonte`**; ShareRowExclusive em `lote` | **`especie`, `fonte`** | **10–11 ms** | o `ALTER` espera qualquer leitura em andamento de `fonte` (inclusive pelo perfil da espécie) |
| publicação | `refresh materialized view protegido.indice_busca` (via `reconstruir_indice_busca()`) | AccessExclusive em `indice_busca` | `busca`, `busca_palavra` | 8,7–9,8 s | o `REFRESH` espera consultas da busca em andamento |

`work_mem` e `maintenance_work_mem` não mudam a reconstrução do índice (4 MB → 256 MB: de 9,8 s para 9,3 s). O custo é CPU de `protegido.chave_busca` sobre 218 mil nomes, e não há parâmetro que o reduza sem alterar as migrações.

**Consequência para o site.** O site corta cada consulta em **8 s** (`lib/banco/leitura.ts`). Durante as migrações 12 e 14 e a reconstrução do índice na publicação, a janela (~9–10 s localmente, possivelmente maior no Supabase) **passa de 8 s**. Buscas e perfis que chegarem no começo da janela **falham** (erro 500 por tempo esgotado), não só esperam. As migrações 12 e 14 não podem ser reescritas: já estão aplicadas no banco local, e `local.mjs` recusa migração alterada. **A alternativa segura é aceitar uma janela de manutenção curta e conhecida**, fora do horário de uso, para os passos A (12 e 14) e C (publicação).

**Possibilidade de reduzir a janela da publicação (PENDENTE, decisão 3 da Etapa 4):** `refresh materialized view concurrently` não bloqueia leituras, mas exige um índice único em `protegido.indice_busca`. Isso exigiria uma **migração nova** (o número 18 já é do CTFB; a 20 não foi criada, por decisão), com prova de unicidade das linhas. **Ensaiado só no banco descartável (09/12):** 0 linhas repetidas em (especie_id, tipo, texto, chave, posicao); índice criado em ~0,4 s; REFRESH CONCURRENTLY mais lento que o comum e com mais espaço transitório. Números e recomendação em `docs/infra/ETAPA4_PREPARACAO_LOCAL.md`, seção 6. **Não resolve as migrações 12, 14, 18 e 19**, que removem e recriam a view materializada.

## 2. Migração 15 (análise específica)

- **Comando que bloqueia:** `alter table protegido.fonte drop constraint fonte_papel_check` e `add constraint …` (linhas 39–40). Os dois exigem **AccessExclusive** em `protegido.fonte`, mantido até o fim da transação do grupo. Nenhum outro comando do grupo trava algo que o site lê: a 16 trava `lote` em ShareRowExclusive (por causa da FK), que não conflita com leitura.
- **Sessões e consultas afetadas:** toda leitura que passe por `protegido.fonte`, ou seja, `publico.fonte` e `publico.especie` (perfil, listagem de espécies). Medido: `busca`, `busca_palavra`, `ocorrencia` e o registro de migrações seguem legíveis durante o grupo.
- **Duração:** o grupo inteiro leva 10–11 ms com o volume do Supabase. A janela real é `espera pelo lock` + 11 ms. A espera é limitada pelo `lock_timeout` (3 s).
- **Alternativas avaliadas:**

| Alternativa | Avaliação |
|---|---|
| Tirar a 15 do grupo atômico | **Inaceitável.** A 15 sozinha confirma `publico.avaliacao_iucn` com leitura para `bemtevi_leitura`; a IUCN ficaria pública entre o COMMIT da 15 e o da 17 |
| Trocar a restrição numa migração anterior, fora do grupo | Não reduz nada: a 15 (arquivo fixo) refaz `drop/add constraint` de qualquer forma e trava `fonte` igual |
| `ADD CONSTRAINT … NOT VALID` + `VALIDATE` | Exigiria reescrever a 15 (proibido; SHA-256 registrado). E `ADD CHECK` trava AccessExclusive mesmo com `NOT VALID` |
| Reordenar os comandos dentro da 15 | Proibido (arquivo fixo). Com 11 ms de duração total, não haveria ganho mensurável |
| **Manter o grupo como está, com `lock_timeout` de 3 s** | **Escolhida.** Janela medida de ~11 ms; espera pelo lock limitada a 3 s, com desistência e ROLLBACK integral (testado); as consultas do site que chegam nesse meio-tempo esperam no máximo ~3 s e respondem (testado) |

- **O grupo continua atômico.** O teste de duas sessões (`atomicidade-15-17.test.mjs`) e o de bloqueios confirmam: falha, `lock_timeout`, `statement_timeout`, encerramento por ociosidade ou por `transaction_timeout` desfazem o grupo inteiro, e nada fica registrado.

## 3. Estratégia de limites (`LIMITES` em `scripts/banco/adaptador-remoto.mjs`)

Toda transação do adaptador começa com `set local` destes valores. A guarda aceita **só** esses valores exatos: antes, um `statement_timeout = '0'` (que desliga o limite) passaria.

| Limite | Migração e reversão | Publicação | Backup | Validação |
|---|---|---|---|---|
| `lock_timeout` | **3 s** | **3 s** | 3 s | 3 s |
| `statement_timeout` | **60 s** | **60 s** | 5 min | 5 min |
| `transaction_timeout` (PostgreSQL 17) | **90 s** | **240 s** (Etapa 4, D2, 11/12/2026) | 30 min | 10 min |
| `idle_in_transaction_session_timeout` | **5 s** | **5 s** | 60 s | 60 s |

O backup ainda usa `row_security = off`: sem `BYPASSRLS`, a leitura **falha** em vez de exportar tabelas vazias em silêncio (testado).

**Justificativas:**
- **`lock_timeout` 3 s.**
  - As consultas do site no Supabase levaram de 0,27 a 1,9 s de ponta a ponta (Fase 19, com rede e Vercel). A parte do banco é menor, então em condições normais os locks que a migração espera são liberados em menos de 3 s.
  - Enquanto a migração espera o lock, as consultas novas do site entram na fila atrás dela. Elas esperam no máximo 3 s mais a própria execução (menos de 2 s), o que fica abaixo do corte de 8 s do site. Testado: a consulta na fila esperou ~3 s e respondeu.
  - Se o lock não vier em 3 s, a transação é desfeita e pode ser repetida. Testado: mesmo plano, mesmo SHA-256, concluído depois de liberado o lock.
- **`statement_timeout` 60 s.**
  - A maior instrução medida é a construção do índice (9,8 s local), e a velocidade do Supabase é desconhecida.
  - 60 s é cerca de 6× a medida local. Acima disso a busca ficaria fora do ar por mais de um minuto, e é preferível desistir e reavaliar.
  - Por isso a pré-validação mede, **só lendo**, a consulta equivalente no Supabase (seção 5). Critério (Etapa 4, D1): consulta ≤ 7 s; estimativa da migração (consulta × 3,75) ≤ 40 s; estimativa × 2 < 60 s. Senão, a execução é interrompida e os limites são revistos. Os limites **não** são aumentados no escuro.
  - Testado: a migração 12 cortada no meio do índice foi desfeita, e a busca anterior continuou respondendo.
- **`transaction_timeout` 90 s** (migração e reversão). Limita a transação inteira: as esperas de lock (cada uma de até 3 s) mais as instruções (até 60 s). Encerra a sessão, o que desfaz tudo. Testado.
- **`transaction_timeout` 240 s na publicação** (Etapa 4, decisão D2, 11/12/2026).
  - A publicação é uma transação só: ~22,8 MB enviados, 156 idas e voltas e o REFRESH do índice. Levou 9 s localmente; a estimativa no Supabase é de 42–87 s, conforme a rede (`docs/infra/ETAPA4_MEDICAO_PUBLICACAO.md`).
  - Com 90 s, a folga de 2× só existia com envio ≥ 50 Mbit/s; com 240 s, ela é ≥ 2,2× em todos os cenários medidos.
  - Instrução (60 s), lock (3 s) e ociosidade (5 s) não mudam. As inserções não bloqueiam a leitura do site; o REFRESH (~24 s estimados no Supabase) é o único bloqueio da busca, com qualquer limite.
  - Testado: `tests/banco/fase20-adaptador.test.mjs` (preâmbulo e guarda por função) e `tests/postgres/bloqueios-e-tempos.test.mjs` (valores efetivos no PostgreSQL 17).
- **`idle_in_transaction_session_timeout` 5 s.**
  - O adaptador manda as instruções uma atrás da outra; os intervalos são a ida e volta pela rede, bem abaixo de 1 s.
  - Um cliente parado (processo travado, rede caída) segurando lock forte em `fonte` ou nas views da busca é encerrado em 5 s, antes do corte de 8 s do site. Testado: a sessão foi encerrada, o grupo desfeito e o site respondeu.
- **Backup e validação:** só leem (AccessShare) e não bloqueiam o site. O `lock_timeout` de 3 s evita que fiquem na fila atrás de uma migração. Os tempos longos acompanham o volume: a exportação completa do banco local levou 258 s (Fase 20.4).

**Repetição depois de um limite estourado:**
- No grupo 15–17, o mesmo plano revisado pode ser reexecutado, porque o estado do banco não mudou.
- Nas migrações 9–14 (uma transação cada), as anteriores ficam aplicadas. O adaptador recusa o plano antigo ("o estado do banco mudou"), e é preciso simular e revisar de novo.

## 4. Testes concorrentes (`tests/postgres/bloqueios-e-tempos.test.mjs`)

| Teste | Resultado |
|---|---|
| Limites chegam ao servidor | aprovado |
| `lock_timeout`: site segurando `fonte`, grupo desiste em ~3 s, estrutura idêntica, nada registrado; repetido depois, conclui; IUCN fechada; nacional legível | aprovado |
| Fila: consulta do site que chega durante a espera responde em ≤ ~3 s (abaixo dos 8 s) | aprovado |
| Ociosidade: cliente parado com AccessExclusive em `fonte` é encerrado em ~5 s; grupo desfeito; site responde | aprovado |
| `transaction_timeout`: transação longa encerrada e desfeita | aprovado |
| `statement_timeout`: migração 12 cortada no meio do índice; ROLLBACK; busca anterior intacta | aprovado |
| Mapa de bloqueios de 9 a 17 e da reconstrução, com volume (seção 1) | aprovado |

## 5. Pendências (só leitura, numa janela autorizada)

1. Contar `protegido.nome_cientifico` e `protegido.nome_popular_recebido` no Supabase. O tamanho do índice depende disso.
2. Medir no Supabase, só lendo, o tempo de `select count(*) from (<consulta da view materializada da migração 10>) x`. Ela só usa tabelas que já existem (migrações 1 a 8). Critério (Etapa 4, D1): consulta ≤ 7 s, consulta × 3,75 ≤ 40 s e (consulta × 3,75) × 2 < 60 s. **Medida em 11/12/2026:** 5,9–6,5 s, aprovada pelo critério novo (`docs/infra/ETAPA4_PREVALIDACAO_REMOTA.md`, `docs/infra/TEMPOS_ETAPA4.json`).
3. Confirmar que a conexão de escrita usa o modo de sessão do pooler (porta 5432) ou a conexão direta, e não o modo de transação (6543).
