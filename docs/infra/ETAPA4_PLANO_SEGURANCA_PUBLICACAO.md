# Etapa 4: plano de segurança para a atualização do Supabase

**Data:** 11/12/2026. **Natureza:** planejamento, com medições só locais e só leitura no remoto.
- **Nada foi escrito no Supabase:** nenhuma migração, DDL, escrita, alteração de permissão, papel, senha ou configuração. As consultas remotas desta etapa rodaram dentro de `BEGIN READ ONLY` (medida da consulta do índice, `EXPLAIN ANALYZE` de um SELECT, catálogo).
- Nenhum backup remoto foi feito, nenhum plano foi contratado, nenhuma senha ou variável foi alterada.
- Nada foi publicado; sem commit, push ou deploy; o Gemini não foi chamado. A migração 20 não foi criada.
- As medições locais usaram o PostgreSQL descartável (`docs/operacao/POSTGRES_DESCARTAVEL.md`) e uma **cópia** do banco local, apagadas no fim. O banco local persistente não foi alterado.

**Convenção:** [F] fato medido ou verificado nesta etapa; [D] documentação oficial do Supabase consultada nesta data; [H] estimativa; [R] recomendação.

**Documentos de base:** `ETAPA4_DIAGNOSTICO.md`, `ETAPA4_PREPARACAO_LOCAL.md`, `ETAPA4_PREVALIDACAO_REMOTA.md`, `docs/operacao/PLANO_OPERACIONAL.md`, `BLOQUEIOS_E_TEMPOS.md`, `BACKUP_E_RECUPERACAO.md`, `PRIVILEGIOS_E_CREDENCIAIS.md`.

**Atualização (11/12, mais tarde):** a publicação (R7) foi medida localmente em `ETAPA4_MEDICAO_PUBLICACAO.md`.
- A transação leva 9,0 s locais e envia 22,8 MB; no Supabase, a estimativa é de 42–87 s, conforme a rede.
- Isso confirma a recomendação de D2: `transaction_timeout` de 240 s só para a publicação.
- **Correção:** a latência desta rede é de ~45 ms por ida e volta (não ~170 ms). Os ~1,5 s de rede por transação estimados na seção 1.2 estão superestimados, e as estimativas das migrações ficam conservadoras.

**Atualização (11/12, controles locais):** D1, D2 e D11 foram **aplicados localmente** com autorização do responsável. D10 e D7 foram investigados. Detalhes em `ETAPA4_CONTROLES_LOCAIS.md`.
- **D1:** o critério de prontidão usa o fator 3,75: consulta ≤ 7 s, estimativa ≤ 40 s, estimativa × 2 < 60 s.
- **D2:** `transaction_timeout` de 240 s só na publicação.
- **D11:** padrões de backup no `.gitignore`.
- **Senha do `postgres`:** a senha atual **não** é a exposta em 02/12, comprovado por comparação local sem imprimir valores.
- **BitLocker:** o disco C: está **sem BitLocker**.

**Correção (11/12, ensaio de restauração):** o cenário B ("`pg_restore --clean --if-exists`") **não funciona**: falha por dependências criadas pelas migrações 9–19.
- O retorno correto, provado com dados sintéticos, é numa transação só: `drop schema … cascade` de `protegido`, `publico` e `supabase_migrations`, mais o dump convertido em SQL, mais `supabase/reversao/20261118180000.reverter.sql`.
- Detalhes em `ETAPA4_ENSAIO_RESTAURACAO.md`, seção 4.3.

As seções abaixo mantêm o texto original da revisão.

**Evidências desta etapa:**
- `docs/infra/TEMPOS_ETAPA4.json`: todas as medidas, local e remota (só tempos e contagens).
- `scripts/banco/medir-tempos-etapa4.mjs` (novo): roteiro da medição local.

---

## Resumo

| Bloqueio da pré-validação | Situação depois desta etapa |
|---|---|
| 1. Critério de tempo do índice reprovado (5,9 s × 6,5 × 2 = 76 s) | **Resolvido tecnicamente, pendente de decisão.** A razão real medida é **3,1**, não 6,5. Com ela e 20% de folga, a maior migração fica em **~20 s no Supabase** (×2 = 41 s < 60 s). As migrações cabem nos limites atuais **sem alterá-los**. O risco real passou a ser a **publicação** (R7), que pode chegar perto do limite de 90 s da transação. Ver seção 1 |
| 2. Sem backup | **Plano pronto, não executado.** Backup próprio + `pg_dump` 17.11 (já instalado, mesma versão do servidor, sem Docker), com conferência e restauração ensaiadas no PostgreSQL descartável. O Pro temporário fica como opção, não como requisito. Ver seção 2 |
| 3. Troca da senha não comprovada | **Procedimento e checklist prontos.** A senha do `postgres` só está no `.env.local` desta máquina; a Vercel usa outro papel (`bemtevi_site`). Ver seção 3 |

---

## 1. Tempos e limites de execução

### 1.1 Medição controlada

**Local [F]** (`medir-tempos-etapa4.mjs`, 11/12, 17:55–17:58 UTC):
- PostgreSQL 17.11 descartável; i7-12700 com 20 threads e 15,7 GB.
- Banco montado como o Supabase: migrações 1–8, lotes 1–5 aprovados; 37.959 ocorrências, 60.154 espécies, 168.445 nomes científicos, 18.232 nomes populares. **368.777 linhas no índice, exatamente como no remoto.**
- **Três rodadas independentes**, cada uma num banco novo copiado do mesmo modelo, com `vacuum analyze` antes. Cada migração numa transação própria (15+16+17 numa só), sem limite de tempo, para medir a duração real.

| Medida | Rodadas (ms) | Mín.–máx. (ms) |
|---|---|---|
| Consulta de prontidão do índice (a mesma medida no remoto) | 1.846, 1.708, 1.709, 1.727, 1.707, 1.726, 1.754, 1.710, 1.731 | **1.707–1.846** |
| 9 `leitura_sem_schema_extensions` | 7, 4, 4 | 4–7 |
| 10 `indice_de_busca_por_palavras` | 2.481, 2.475, 2.495 | 2.475–2.495 |
| 11 `regras_de_nome_popular` | 10, 16, 10 | 10–16 |
| **12** `proveniencia_do_nome_popular` | 5.107, 5.087, 5.151 | 5.087–5.151 |
| 13 `tratamento_de_nome_popular` | 11, 15, 11 | 11–15 |
| **14** `nome_popular_efetivo` | 5.223, 5.198, 5.347 | 5.198–5.347 |
| 15+16+17 (grupo atômico) | 10, 10, 10 | 10 |
| **18** `nome_popular_associado_por_nome_cientifico` | 5.263, 5.220, 5.324 | 5.220–5.324 |
| **19** `referencia_fauna_e_divulgacao` | 5.151, 5.110, 5.167 | 5.110–5.167 |
| REFRESH do índice (`reconstruir_indice_busca`), depois da 19 | 5.137, 5.149, 5.084, 5.075, 5.161, 5.140 | 5.075–5.161 |
| **Total 9–19** | 23.263, 23.135, 23.519 | 23,1–23,5 s |

As três rodadas variaram menos de 3%: são condições controladas, ao contrário das medidas de 03/12 (razão 3,2–5,4), feitas com a máquina sob carga.

**Remoto [F]** (só leitura, papel `postgres`, pooler de sessão):

| Medida | Valor |
|---|---|
| Pré-validação (17:43 UTC) | 5.864 ms |
| Repetição: 5 execuções com 15 s de intervalo (17:56–17:57 UTC) | 6.501, 6.383, 6.135, 6.220, 6.301 ms (variação de 6%) |
| `EXPLAIN (ANALYZE, BUFFERS)`, tempo **no servidor** | 5.876 ms; 37.694 blocos do cache, **0 lidos do disco**; 5.874 blocos temporários gravados |
| Ida e volta da rede (`select 1` numa transação) | 159–180 ms |

Leitura [F/H]:
- O tempo remoto **não é cache frio**: tudo veio da memória.
- É **CPU compartilhada** do plano Free, mais gravação de arquivos temporários: `work_mem` = 2,1 MB, contra 4 MB no local.
- Cada medida do cliente soma ~4 idas e voltas (~0,6 s), além do tempo no servidor.

### 1.2 Fator de conversão e estimativas

- **Razão migração ÷ consulta, medida no mesmo banco [F]:** a maior é 5.347 ÷ 1.707 = **3,13** (migração 14). A constante usada no critério (`prontidao.mjs`, `RAZAO_MIGRACAO_12_14 = 6,5`) vinha de medidas sob carga.
- **Fator remoto ÷ local [F]:**
  - pior caso pelo cliente: 6.501 ÷ 1.707 = **3,81**;
  - só o servidor: 5.876 ÷ 1.731 = 3,39.
- **O plano usa 3,8** (pior caso) e soma **~1,5 s de rede por transação** [H]: preâmbulo, envio do arquivo, registro e COMMIT, a ~170 ms cada.

| Migração | Local máx. | **Supabase estimado** (× 3,8 + rede) [H] | Busca bloqueada? | Execução |
|---|---|---|---|---|
| 9 | 7 ms | ~1,5 s | não | em sequência |
| 10 | 2,5 s | **~11 s** | só nos últimos ms (`drop view publico.busca`) | **isolada** |
| 11 | 16 ms | ~1,5 s | não | em sequência |
| **12** | 5,2 s | **~21 s** | **sim, a transação inteira** (`busca`, `busca_palavra`, `nome_popular`) | **isolada** |
| 13 | 15 ms | ~1,5 s | não | em sequência |
| **14** | 5,3 s | **~22 s** | **sim** | **isolada** |
| 15+16+17 | 10 ms | ~2 s | não | grupo atômico, uma transação |
| **18** | 5,3 s | **~22 s** | **sim** | **isolada** |
| **19** | 5,2 s | **~21 s** | **sim** (inclui `nome_popular`) | **isolada** |
| **Total 9–19** | 23,5 s | **~104 s** (~1 min 45 s de execução) | ~86 s somados, em 4 episódios de ~21 s | — |
| REFRESH isolado (publicação) | 5,2 s | **~21 s** | **sim** | dentro da transação da publicação |

### 1.3 Limites efetivos [F]

| Camada | Limite | Origem |
|---|---|---|
| **Adaptador, escrita** (migração, reversão, publicação) | `lock_timeout` 3 s; `statement_timeout` **60 s**; `transaction_timeout` **90 s**; `idle_in_transaction_session_timeout` 5 s | `SET LOCAL` em toda transação (`adaptador-remoto.mjs:49`). Sobrepõe-se ao padrão da sessão. A guarda só aceita esses valores exatos |
| Adaptador, backup | 3 s / 5 min / 30 min / 60 s | idem |
| Adaptador, validação | 3 s / 5 min / 10 min / 60 s | idem |
| PostgreSQL, sessão do `postgres` pelo pooler | `statement_timeout` 120 s (visto em 11/12; não vem de `pg_db_role_setting`, provavelmente do pooler [H]); `lock_timeout`, `transaction_timeout`, `idle_in_transaction` = 0 | catálogo |
| PostgreSQL, por papel | `bemtevi_site`: 8 s, só leitura; `authenticator`: 8 s e lock 8 s; `anon`: 3 s; `authenticated`: 8 s | `pg_db_role_setting` |
| Site (API) | consulta cortada em **8 s** (papel e código) | `lib/banco/leitura.ts` |
| PostgreSQL 17 | `statement_timeout` vale **por instrução** mesmo com várias instruções numa só mensagem (protocolo simples), como os arquivos de migração | documentação do PostgreSQL 13+ |
| Cliente (postgres.js) | sem limite de consulta; `connect_timeout` 20 s | `remoto.mjs`, adaptador |
| Recursos do Supabase Free | CPU compartilhada; `shared_buffers` 224 MB; `work_mem` 2,1 MB; `maintenance_work_mem` 32 MB; 1 trabalhador paralelo; `max_connections` 60 (17 em uso) | catálogo; [D] "Shared CPU • 500 MB RAM" |

### 1.4 Margens de segurança

| Operação | Estimativa [H] | Limite | Margem | Critério do plano (estimativa × 2 < limite) |
|---|---|---|---|---|
| Maior instrução de migração (construção do índice na 12/14/18/19) | ≤ 20,3 s | 60 s (instrução) | **2,9×** | 40,6 s < 60 s: **aprovado** |
| Maior transação de migração (14) | ~22 s | 90 s (transação) | **4,1×** | 44 s < 90 s: aprovado |
| Pelo critério antigo (razão 6,5) | 38 s | 60 s | 1,6× | 76 s: reprovado |
| Pelo critério com a razão medida + 20% (3,75) | 5,9 s × 3,75 = 22 s | 60 s | 2,7× | 44 s < 60 s: **aprovado** |
| **Publicação (R7), transação inteira** | inserções ~27 s (7 s locais × 3,8) + REFRESH ~21 s + envio de ~79 mil linhas em JSON (16 blocos; volume e velocidade de envio **não medidos**: 10–30 s) = **~55–80 s** | 90 s (transação) | **1,1–1,6×** | **reprovado**: é o ponto de maior risco |

### 1.5 Estratégia para reduzir cancelamento e indisponibilidade

1. **Não aumentar limites no escuro, nem mudar limites no Supabase.** Os limites do adaptador são do cliente e por transação; para as migrações, eles bastam com a razão medida.
2. **Migrações pesadas (10, 12, 14, 18, 19) cada uma numa transação**, como já faz o roteiro. Os passos leves (9, 11, 13, grupo 15–17) vão na mesma janela, em sequência.
3. **Antes de cada migração pesada**, uma conferência só leitura de `pg_stat_activity`: nenhuma consulta com mais de 5 s em `publico`. O `lock_timeout` de 3 s cancela a migração (e a desfaz, sem dano) se o `DROP VIEW` tiver de esperar o site; nesse caso, **até 2 novas tentativas**, depois parar.
4. **Janela fora do horário de uso.** Hoje a busca e o perfil **já respondem 500** no Supabase (faltam migrações); os ~21 s de bloqueio por migração não pioram o que o público já vê. O que importa é terminar R3–R5 **na mesma janela**, porque só com 1–17 o código atual funciona.
5. **Publicação (R7):** antes dela, **medir localmente o volume do JSON** enviado pelo recorte "ligados" (é só a simulação, sem acesso remoto) e a velocidade de envio desta rede. Duas saídas (decisão D2):
   - **[R] subir só o `transaction_timeout` da função `publicacao` para 240 s**, mantendo `statement_timeout` em 60 s e `lock_timeout` em 3 s. As inserções não bloqueiam a leitura; só o REFRESH final bloqueia, ~21 s de qualquer forma. A mudança é no código do adaptador (cliente), com teste, e **não** é um limite remoto;
   - ou dividir a publicação por lote, em várias transações. Exige mudar a ferramenta e refazer os testes, e cria estados intermediários publicados. **Não recomendado.**
6. **Opções sem migração 20 que reduziriam o tempo** (só se D1 não for aceita):
   - `set local work_mem` maior dentro da transação da migração (o Supabase tem 2,1 MB e o índice grava arquivos temporários). Exige ensaio local com 2 MB × 64 MB e mudança na guarda; ganho não medido;
   - passar temporariamente ao Pro/Micro (1 GB de RAM; CPU ainda compartilhada), seção 2.4. Ganho não medido.
7. **Não criar a migração 20** (índice único, REFRESH CONCURRENTLY): mantida a decisão da janela operacional.

---

## 2. Backup e restauração

### 2.1 Ferramentas avaliadas

| Ferramenta | O que é | Situação nesta máquina |
|---|---|---|
| **Backup próprio** (`executar-etapa.mjs backup`, `backup.mjs`) | NDJSON por tabela de `protegido`, registro de migrações, estrutura, contagens, manifesto com SHA-256, num snapshot só leitura | Pronto; ensaiado no PostgreSQL descartável; nunca executado no remoto |
| **`pg_dump` / `pg_restore` / `pg_dumpall` 17.11** | Ferramentas oficiais do PostgreSQL | **Instaladas** em `%LOCALAPPDATA%\bemtevi-pg-teste\pgsql\bin` [F]. **Mesma versão do servidor (17.11)**: o `pg_dump` precisa ser da mesma versão maior ou mais nova |
| **`supabase db dump`** (CLI) | "Runs `pg_dump` in a container with additional flags to exclude Supabase managed schemas. The ignored schemas include auth, storage, and those created by extensions." [D]. Opções: `--role-only`, `--data-only`, `--use-copy`, `-s/--schema`, `-x/--exclude`, `-f`, `--dry-run`, `--remote`. "The default dump does not contain any data or custom roles." | **CLI e Docker não instalados** [F] |

**Avaliação do `supabase db dump` [R]:**
- É um `pg_dump` em contêiner com uma lista de exclusões.
- Para este projeto, o `pg_dump` 17.11 direto faz o mesmo, com controle explícito dos schemas e sem instalar Docker nem CLI. Também sai em formato **custom**, que o `pg_restore` lista e restaura por objeto.
- A CLI só traz vantagem se a recuperação escolhida for **restaurar num projeto Supabase novo** pelo procedimento oficial (seção 2.3, cenário C).
- O `--dry-run` mostra o comando `pg_dump` que a CLI usaria e pode servir para conferir as exclusões, se a CLI for instalada.

### 2.2 O que precisa estar na cópia

| Componente | Backup próprio | `pg_dump` (schemas `protegido`, `publico`, `supabase_migrations`) | Observação |
|---|---|---|---|
| Dados de `protegido` (19 tabelas hoje) | sim (NDJSON, MD5 por tabela) | sim (COPY) | `pg_dump` exige ignorar o RLS: o `postgres` tem `BYPASSRLS` (P1) [F] |
| Registro de migrações | sim | sim | — |
| Tabelas, colunas, restrições, índices, sequências | estrutura comparável (`estrutura.json`) | sim, DDL completo | — |
| Views de `publico` e `protegido.revisao_vigente` | definição comparada | sim | — |
| Funções (`impedir_alteracao`, `grupo_do_reino`) e gatilhos | comparados | sim | — |
| **Políticas de RLS e `ENABLE ROW LEVEL SECURITY`** | comparadas | sim | — |
| **Concessões** (`GRANT` a `bemtevi_leitura` etc.) | comparadas (`anon`, `authenticated`, `bemtevi_leitura`) | sim (ACL) | O destino precisa ter os papéis |
| Comentários | não comparados | sim | — |
| Extensões | — | só se o schema `extensions` entrar; preferível **não** incluir e criar a extensão no destino | PostGIS no schema `extensions` |
| Papéis do cluster (`bemtevi_leitura`, `bemtevi_site`, membros) | não | `pg_dumpall --roles-only --no-role-passwords` | Senhas **nunca** saem (nem no backup do Supabase [D]) |
| Configuração por papel (`bemtevi_site`: 8 s, só leitura, `search_path`) | não | não (ficaria no `pg_dumpall`, que precisa de privilégio) | Registrar à parte, por consulta ao catálogo (já registrado na seção 1.3) |
| `auth`, `storage`, `realtime`, `vault`, configuração do projeto e da Data API | não | não (fora dos schemas escolhidos) | Projeto sem usuários e sem buckets [F]; nada a perder hoje |
| Índice de busca (`indice_busca`) | derivado, refeito | definição sim; conteúdo refeito no `REFRESH` | Só existe depois da migração 10 |

### 2.3 Compatibilidade de versões

- **PostgreSQL 17.11 → 17.11:** `pg_dump` da mesma versão do servidor; restauração num PostgreSQL 17 qualquer [F].
- **PostGIS 3.3.7 (Supabase) → 3.6.2 (descartável):**
  - o `pg_dump` não copia os objetos da extensão, só `CREATE EXTENSION`;
  - geometrias vão em formato binário e são legíveis por versões mais novas;
  - restaurar numa versão **mais nova** é o caminho suportado [H, confirmar no ensaio B4];
  - no sentido inverso (de volta ao Supabase), a cópia vem do próprio Supabase: mesma versão.
- **Papéis do Supabase:**
  - o dump de `protegido`/`publico` só cita `postgres`, `bemtevi_leitura`, `anon` e `authenticated` (as ACLs de `extensions` com `service_role` e `dashboard_user` ficam de fora);
  - no descartável, criar esses papéis antes, sem login.
- **Fuso:** exportar e conferir em UTC (exigência do backup próprio).

### 2.4 Procedimento (a executar só com autorização; nada foi feito)

**Preparação, sem acesso remoto:**
- **B0.** Escolher a pasta de destino **fora do repositório e fora de pastas sincronizadas** (OneDrive etc.). O backup tem **coordenadas precisas de espécies sensíveis**: é dado protegido. Definir a retenção (sugestão: até a conclusão do R8, mais 30 dias) e o descarte (apagar a pasta e anotar o SHA-256 do que foi apagado).

**Backup, logo antes da janela (R1):**
- **B1. Backup próprio:** `executar-etapa.mjs backup <pasta>`, com `SUPABASE_BACKUP_URL` preenchida só na janela.
  - Esperado pelo ensaio: ~65 s, 19 tabelas, ~591 mil linhas, 8 migrações.
  - Registrar o SHA-256 do `manifesto.json`.
- **B2. `pg_dump` 17.11 em formato custom:**
  ```
  pg_dump --format=custom --schema=protegido --schema=publico --schema=supabase_migrations --file=<pasta>/bemtevi.dump
  pg_dumpall --roles-only --no-role-passwords --file=<pasta>/papeis.sql
  ```
  - Conexão pelas variáveis `PGHOST`, `PGPORT=5432`, `PGUSER`, `PGDATABASE` e `PGSSLMODE=verify-full` com `PGSSLROOTCERT=prod-ca-2021.crt`.
  - **A senha vai em `PGPASSFILE` ou `PGPASSWORD`, nunca na linha de comando nem impressa.**
  - O `pg_dump` pega locks de leitura (não bloqueia o site) e roda num snapshot.
  - Registrar o SHA-256 dos arquivos.
  - Se o `pg_dumpall` for recusado por privilégio, registrar a limitação: os papéis estão descritos na seção 1.3 e em `supabase/migrations`.

**Conferência, só local (R2):**
- **B3. Backup próprio:** `executar-etapa.mjs conferir-backup <pasta>` (PGlite isolado). `problemas` precisa sair vazio.
- **B4. Restauração completa no PostgreSQL descartável:**
  1. banco novo;
  2. papéis `anon`, `authenticated`, `bemtevi_leitura` e `bemtevi_site`, sem login;
  3. `create schema extensions; create extension postgis with schema extensions`;
  4. `pg_restore --exit-on-error --single-transaction --dbname=<descartável> bemtevi.dump`.
- **B5. Conferências da cópia restaurada:**
  - contagem e MD5 de cada tabela de `protegido` **iguais aos do manifesto do B1**. Os dois saíram de snapshots diferentes, mas sem escrita no meio: são iguais, e uma diferença é motivo para parar;
  - estrutura (`estrutura.mjs`) igual à do backup próprio;
  - as views com o papel de leitura dão as contagens da seção 5.1 da pré-validação;
  - as rotas da API com o papel do site dão o mesmo padrão do remoto (busca e perfil 500; demais 200).
- **B6. Ensaio sobre a cópia real (P3 com dados reais) [R]:** aplicar 9–19, publicar com o recorte "ligados", reconciliar e medir tempo e tamanho a cada passo, como `ensaio-etapa4.mjs`. É o único ensaio feito sobre o estado **exato** do remoto.
- **B7. Ensaio do retorno (cenário B abaixo):** sobre a cópia do B6 já migrada e publicada, restaurar `protegido`/`publico` a partir do `bemtevi.dump` e conferir de novo contra o manifesto do B1.
- **B8.** Apagar os bancos descartáveis. Manter a pasta do backup pela retenção definida no B0.

**Cenários de recuperação no Supabase:**

| Quando falha | Caminho | Situação |
|---|---|---|
| Durante uma transação (erro, tempo, lock) | Desfeita automaticamente | Testado |
| Depois de migrações confirmadas, antes do R7 | Reversão estrutural (scripts de `supabase/reversao/`, até a 8) | Ensaiada (estrutura idêntica) |
| **A.** Depois do R7, falha em parte dos dados | Funções de reversão de dados (lotes 11, 12, regra v1) | Funcionam no PostgreSQL real, mas usam `delete` e **a guarda do adaptador as recusa**; exigiriam procedimento próprio |
| **B.** Depois do R7, retorno completo | `pg_restore --clean --if-exists` só de `protegido`/`publico`/`supabase_migrations` no **mesmo** projeto, numa janela | **Não ensaiado**: depende do B7. Destrutivo; autorização própria |
| **C.** Perda do projeto | Projeto Supabase novo pelo procedimento oficial (`psql --single-transaction … SET session_replication_role = replica …` [D]); senha nova para `bemtevi_site`; trocar `BANCO_LEITURA_URL` na Vercel | Documentado pelo Supabase; não ensaiado |
| **D.** Com o Pro | Restaurar o backup diário pelo painel ("The project is inaccessible during this process" [D]) | Só se D3 escolher o Pro **e** existir um backup diário tirado depois da contratação e antes da janela |

### 2.5 Alternativa: Supabase Pro temporário

| Item | Informação [D] |
|---|---|
| Preço | "Pro - from $25/month"; inclui US$ 10/mês de créditos de computação, que cobrem uma instância Micro |
| Backup | "Daily backups stored for 7 days"; restauração pelo painel, com o projeto inacessível durante o processo |
| PITR | Complemento: "$100 per month per 7 days retention"; RPO de ~2 min |
| Computação | Pro começa no Micro (CPU compartilhada, 1 GB de RAM; o Free tem 500 MB). Trocar o tamanho causa indisponibilidade ("not auto-upgraded because of the downtime incurred"), de duração não informada |
| Cobrança proporcional na troca de plano, regras de volta ao Free | **Não informadas** nas páginas lidas: conferir no painel de cobrança antes de decidir |
| O que o backup do Supabase não leva | Senhas de papéis próprios ("you will need to reset their passwords after the restoration") e objetos do Storage |

### 2.6 Comparação

| Alternativa | Custo | Vantagens | Limitações |
|---|---|---|---|
| **1. Backup próprio + `pg_dump` 17.11, restauração ensaiada (recomendada)** | US$ 0; ~2 min de leitura remota; ~1 h de trabalho local | Ferramentas já instaladas e na versão certa; conferência por MD5 contra duas cópias independentes; permite o ensaio real (B6) e o do retorno (B7); nada muda no projeto | Restaurar **no** Supabase (cenário B) ainda precisa de ensaio e autorização; não cobre `auth`/`storage` (hoje vazios); a cópia é dado sensível sob nossa guarda |
| 2. `supabase db dump` (CLI oficial) | US$ 0; instalar CLI e Docker Desktop | Procedimento oficial para restaurar num projeto novo (cenário C) | Mais instalação nesta máquina; mesmo conteúdo do `pg_dump`; a documentação não detalha o que entra (RLS, concessões, views materializadas) |
| 3. Pro temporário (1 mês) | ~US$ 25, mais computação acima dos créditos se houver; proporcionalidade não confirmada | Backup gerido pelo Supabase, restauração do projeto inteiro pelo painel; 1 GB de RAM | Backup só **diário** (não sob demanda); restaurar **substitui** o banco com o projeto fora do ar; senha de `bemtevi_site` a refazer; trocar o tamanho causa indisponibilidade; **não substitui** a conferência própria |
| 4. Pro + PITR | ~US$ 125/mês | Retorno a qualquer minuto | Custo desproporcional para uma janela |

[R] **Alternativa 1**, executada nas etapas R1 e R2. O Pro (3) só se o usuário quiser um retorno gerido pelo Supabase além do próprio. Não é necessário para a segurança técnica do plano.

---

## 3. Procedimento para a credencial administrativa

### 3.1 Onde cada credencial é usada [F]

| Credencial | Onde está | Quem usa |
|---|---|---|
| Senha do `postgres` | `.env.local` desta máquina, em `SUPABASE_DB_URL` | `scripts/banco/remoto.mjs`, `scripts/auditoria/validacao-remota.mjs`, `diagnostico-conexao.mjs`, `publicar-ocorrencias.mjs` |
| | Futuras `SUPABASE_MIGRACAO_URL`, `…_REVERSAO_URL`, `…_PUBLICACAO_URL`, `…_BACKUP_URL` (vazias; só na janela) | `adaptador-remoto.mjs`, `executar-etapa.mjs` |
| | Serviços geridos pelo Supabase (Data API, pooler) | Atualizados pelo próprio Supabase [D] |
| | **Não** está na Vercel (`.env.example`: "nunca na Vercel") | conferir só pelo nome das variáveis no painel |
| | Valor antigo exposto em 02/12 numa saída de ferramenta, no histórico de uma sessão anterior do Claude Code (`~/.claude/projects/…`) | Fica sem valor depois da troca; apagar esse histórico é opcional |
| Senha do `bemtevi_site` | `.env.local` (`BANCO_LEITURA_URL`) e **Vercel** (`BANCO_LEITURA_URL`, variável de servidor) | `lib/banco/leitura.ts`, `scripts/auditoria/consulta-remota.mjs` |
| | **Não** foi exposta; a troca do `postgres` **não** a afeta | — |
| Chave publicável | `.env.local` e Vercel (`NEXT_PUBLIC_…`) | pública por natureza |
| Chave secreta, Gemini | ausentes do `.env.local` [F] | — |

### 3.2 Como trocar a senha do `postgres` [D]

- Painel do projeto → **Database Settings → "Database access → Password access"** (ou "Reset database password" no diálogo **Connect**).
- O Supabase informa:
  - "Changing the password does not result in any downtime. All connected services, such as PostgREST, the dedicated pooler, and other Supabase managed services, are automatically updated…";
  - "A reset breaks existing connections that use the old password".
- O site não é afetado, porque usa `bemtevi_site`.

### 3.3 Checklist (executado pelo usuário; nada foi feito)

1. [ ] Nenhuma operação remota em andamento (nenhuma janela aberta, nenhum script conectado).
2. [ ] Gerar a senha nova num gerenciador de senhas: **longa, só letras e números**, para não exigir codificação na URL de conexão. Não colar no chat nem no terminal.
3. [ ] Trocar no painel (3.2).
4. [ ] Editar o `.env.local` **num editor**, só o trecho da senha em `SUPABASE_DB_URL`. Não usar comando que imprima o arquivo.
5. [ ] Conferir: `node --use-system-ca scripts/auditoria/diagnostico-conexao.mjs --consulta`. As duas conexões devem autenticar com `somente_leitura: on`; a ferramenta não imprime a senha.
6. [ ] Na Vercel, conferir **só pelos nomes** que não existe nenhuma variável com a credencial do `postgres`. `BANCO_LEITURA_URL` não muda.
7. [ ] Conferir que nenhum arquivo versionável tem URL com senha: `git grep -nE "postgres(ql)?://[^ ]*:[^ @]+@"` deve sair vazio. Conferir também que não sobrou nenhum `.env.local.txt` ou cópia antiga.
8. [ ] Registrar **data e hora da troca** (sem o valor) no relatório da janela. É isso que substitui a "troca não comprovada".
9. [ ] Na janela, preencher as variáveis por função com a mesma senha nova e **esvaziá-las ao fim** (ou trocar a senha de novo depois da janela, se a etapa 6A for adotada).
10. [ ] (Opcional) Trocar também a senha do `bemtevi_site`. É uma escrita no banco (`alter role`) e exige autorização, atualização da Vercel e novo deploy. **Não recomendado agora**: não houve exposição.

---

## 4. Estratégia de execução das migrações

1. **Pré-condições:**
   - senha trocada (3.3);
   - R1 e R2 aprovados (backup e restauração conferidos);
   - B6 feito (ensaio sobre a cópia real);
   - decisões D1 e D2 registradas;
   - testes locais verdes no mesmo estado do código.
2. **Uma janela, fora do horário de uso**, com R3, R4 e R5 seguidos: ~1 min 45 s de execução estimada, mais conferências só leitura entre as etapas (~15–20 min no total). R6 e R7 podem ir na mesma janela ou numa segunda, **antes** de qualquer deploy.
3. **Ordem e agrupamento:** 9 → 10 → 11 → 12 → 13 → 14 (R3; cada uma numa transação), grupo 15+16+17 numa transação (R4), 18 → 19 (R5; cada uma numa transação). Sempre pelo `executar-etapa.mjs` (simulação, revisão do texto, SHA-256 do plano, execução).
4. **Isoladas e monitoradas:** 10, 12, 14, 18 e 19. Antes de cada uma, conferir `pg_stat_activity` (seção 1.5, item 3). Depois de cada uma, conferir que o registro tem a migração com SHA-256 igual.
5. **Trava de código:** `EXECUCAO_REMOTA_LIBERADA = true` só durante a janela e por decisão registrada; voltar a `false` ao fim.
6. **Sem migração 20; candidatas fora do escopo; IUCN continua sem leitura pública.**

---

## 5. Critérios de aprovação e interrupção

### 5.1 Gerais (valem em toda etapa remota)

| Interromper imediatamente se | Ação |
|---|---|
| Falha de TLS ou certificado não validado pela raiz do Supabase | Parar; não desligar a validação |
| Qualquer erro numa transação (inclusive tempo ou lock esgotados, depois de 2 novas tentativas por lock) | A transação já foi desfeita; parar e registrar |
| SHA-256 de migração, plano ou arquivo diferente do revisado | Parar |
| Contagem ou MD5 diferente do esperado | Parar; avaliar a reversão |
| `bemtevi_leitura`, `bemtevi_site`, `anon` ou `authenticated` com privilégio novo além do previsto | Parar; reverter a etapa |
| `publico.avaliacao_iucn` legível pelo site em qualquer momento | Parar; reverter o grupo |
| Tamanho do banco > 450 MB (guarda) ou > 300 MB antes do R3 | Parar |
| Rota que dava 200 passa a dar 500 depois do fim de R4 | Parar; avaliar a reversão |
| Qualquer saída com credencial impressa | Parar; trocar a senha |

### 5.2 Tempo

| Medida | Aprovado | Interromper |
|---|---|---|
| Consulta de prontidão do índice no R0 (no dia da janela) | ≤ 7,0 s (maior medida de 11/12, 6,5 s, + 8%) | > 7,0 s (a estimativa × 2 passaria de ~52 s) ou > 8 s em qualquer repetição |
| Cada migração pesada (10, 12, 14, 18, 19) | ≤ 30 s | > 40 s (o próximo passo arriscaria o limite de 60 s; parar e medir de novo) |
| Total de R3–R5 | ≤ 3 min | > 5 min |
| Publicação (R7) | dentro do `transaction_timeout` decidido em D2, com folga ≥ 1,5× | estimativa medida localmente × 1,5 acima do limite: não iniciar |

---

## 6. Sequência revisada R0–R9

Numeração do plano do diagnóstico. Cada etapa remota tem autorização própria.

| Etapa | O quê | Credencial | Aprovação | Interrupção | Se falhar |
|---|---|---|---|---|---|
| **Pré** | Troca da senha do `postgres` (3.3); decisões D1–D9 registradas; testes locais verdes | — | checklist 3.3 completo | — | — |
| **R0** Pré-validação (no dia da janela) | `diagnostico-conexao.mjs --consulta`; `validacao-remota.mjs`; repetir 3× a consulta do índice | `postgres` só leitura; `bemtevi_site` | TLS validado; 1–8 com SHA igual e 9–19 ausentes; contagens da pré-validação de 11/12 (37.959; 60.154; 18.232; 119 conjuntos; lotes 1–5); tamanho ≤ 300 MB; índice ≤ 7,0 s; P1–P6 iguais | qualquer diferença | nada foi alterado |
| **R1** Backup | B1 (próprio) + B2 (`pg_dump`, papéis sem senha), fora do repositório | `SUPABASE_BACKUP_URL` (`postgres`, só leitura) | manifesto com 19 tabelas e contagens iguais às do R0; SHA-256 registrados | erro de RLS, fuso ou tempo; contagens diferentes | repetir; nada foi alterado |
| **R2** Conferência e ensaio | B3, B4, B5 (obrigatórios); B6 e B7 (recomendados) no descartável | — (local) | `problemas` vazio; MD5 do `pg_dump` restaurado = manifesto do B1; rotas com o mesmo padrão; B6 sem falhas, com tempos dentro de 1.4 | qualquer divergência | corrigir e repetir R1 |
| **R3** Migrações 9–14 | 6 transações; 10, 12 e 14 monitoradas (seção 4) | `SUPABASE_MIGRACAO_URL` | 14 registradas com SHA igual; busca 200; perfil 500 (esperado); privilégios só os previstos | 5.1 e 5.2 | reversão estrutural até a 8 (ensaiada) |
| **R4** Grupo 15+16+17 | 1 transação | idem | 17 registradas; `avaliacao_iucn` **não** legível pelo site; `avaliacao_nacional` legível; perfil 200 | IUCN legível; qualquer erro | reverter o grupo inteiro |
| **R5** Migrações 18 e 19 | 2 transações monitoradas | idem | 19 registradas; as 8 rotas 200; tamanho ≤ ~330 MB | 5.1 e 5.2 | reverter 19 e 18 |
| **R6** Permissões | Conferência de privilégios; **6A** (papéis mínimos) só se P7 for confirmado: criar os papéis da proposta, dar login temporário a um deles e testar a entrada pelo pooler (`papel.ref`); se recusada, aplicar `papeis-minimos.reverter.sql` e seguir com o `postgres` | `postgres` (6A cria papéis: autorização própria) | estrutura de `publico` e privilégios do site idênticos aos de antes; login pelo pooler aceito | P7 recusado; qualquer privilégio novo do site | reverter a proposta (testado) |
| **R7** Publicação, recorte **"ligados"** | Simulação → revisão → execução: lotes 6–12, regras, tratamentos, **regra v1 preservada** (168 ocorrências passam a município), marcas nacionais; **candidatas não publicadas**; IUCN não publicada; REFRESH no fim | `SUPABASE_PUBLICACAO_URL` (ou `bemtevi_publicacao` com a 6A) | reconciliação `completa = true`; as 7 views iguais à origem (21.526 nomes; 3.970 proteções; 3.833 avaliações nacionais; 11.207 declarações); só por município 252 → 420; pico ≤ 450 MB; idempotência (0 a inserir) | 5.1; tempo previsto acima do limite (5.2) | transação desfeita; se já confirmada: cenários A/B (seção 2.4) |
| **R8** Validação funcional | `validacao-remota.mjs` completo; busca "onça-pintada" → *Panthera onca*; perfil com os campos da Etapa 3; proteção (0 células para protegidas); auditoria da amostra sem falhas | `bemtevi_site` + `postgres` só leitura | tudo 200; auditoria sem falhas; IUCN não legível | qualquer falha | decidir entre corrigir e voltar (cenário B) |
| **R8b** Backup depois | Repetir B1/B2 do estado novo e conferir (B3) | backup | `problemas` vazio | — | — |
| **R9** Push e deploy | Commit e push autorizados; deploy na Vercel; conferir as rotas de produção por HTTP | — | rotas 200 em produção | qualquer 500 | reverter o deploy na Vercel (o banco 1–19 é compatível com o código atual) |

Ao fim: `EXECUCAO_REMOTA_LIBERADA = false`; variáveis por função esvaziadas; senha do `postgres` trocada de novo, se a 6A for adotada; backups guardados pela retenção do B0.

---

## 7. Decisões que dependem do usuário

| # | Decisão | Recomendação |
|---|---|---|
| D1 | Trocar a constante do critério de prontidão (`prontidao.mjs`, 6,5) pela razão **medida** com folga (3,75), e o critério do R0 por "índice ≤ 7,0 s" | **Aceitar.** Mudança de código e documentos, local, com teste; a próxima pré-validação sai aprovada sem mexer em limites |
| D2 | Limite de tempo da **publicação** (R7) | Medir localmente o volume do JSON e a velocidade de envio; se a estimativa passar de 60 s, **subir só o `transaction_timeout` da função `publicacao` para 240 s** (código do adaptador, com teste). Não dividir a publicação |
| D3 | Caminho de backup | **Alternativa 1** (backup próprio + `pg_dump` 17.11). Pro só se quiser retorno gerido pelo Supabase (~US$ 25/mês) |
| D4 | Instalar a CLI do Supabase e o Docker | **Não** por agora; só se o cenário C virar o plano de retorno |
| D5 | Caminho de retorno depois do R7 | Ensaiar o cenário B (B7) antes da janela; até lá, a regra é "não confirmar a publicação sem o B7 aprovado" |
| D6 | Executar o B6 (ensaio sobre a cópia real do remoto) | **Sim**: é o único ensaio sobre o estado exato do Supabase |
| D7 | Local e retenção dos backups (contêm coordenadas precisas) | Pasta local fora do repositório e de sincronização; até R8 + 30 dias; descarte registrado |
| D8 | Data e horário da janela; aviso público? | Fora do horário de uso; aviso dispensável (a busca e o perfil já estão indisponíveis hoje) |
| D9 | Etapa 6A: aprovada condicionalmente | P1–P6 confirmados em 11/12. Os gatilhos de evento do Supabase (2 disparam em todo DDL, `pgrst_ddl_watch` e `pgrst_drop_watch`; 4 só em `CREATE/DROP EXTENSION`) não são SECURITY DEFINER e têm EXECUTE público [F]; devem funcionar com `bemtevi_dono` [H]. **P7 só pode ser testado no próprio R6** (exige criar papel) |
| D10 | Trocar a senha do `bemtevi_site` | Não agora (não houve exposição) |
| — | Mantidas, sem nova decisão | Recorte "ligados"; regra v1 preservada; candidatas pendentes; sem migração 20; IUCN sem publicação; Gemini não chamado |

---

## 8. Limitações desta etapa

- **Estimativas remotas:** vêm de uma razão medida localmente e de um fator de velocidade. O CPU compartilhado do Free pode variar em outro horário. Por isso o R0 repete a medida no dia e o critério do 5.2 interrompe acima de 7,0 s.
- **Publicação:** o volume enviado pela rede e a velocidade de envio não foram medidos.
- **`pg_dump` contra o Supabase:** não foi executado (é backup remoto, não autorizado). O que entra e a restauração no PostGIS 3.6.2 estão inferidos da documentação e precisam ser confirmados no B4.
- **Documentação do Supabase:** não informa a cobrança proporcional na troca de plano, a duração da troca de computação nem o atraso de propagação da senha nova.
- **Ensaio local:** o PostgreSQL descartável não tem pooler, gatilhos de evento nem os schemas do Supabase.
