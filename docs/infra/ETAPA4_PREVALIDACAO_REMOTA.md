# Etapa 4: pré-validação remota (conectividade, identidade, privilégios e backup)

**Data:** 11/12/2026, 17:42–17:46 UTC. **Natureza:** só diagnóstico, só leitura.
- **Nada foi alterado no Supabase:** nenhuma migração, escrita, DDL, alteração de permissão, papel ou senha. Todas as consultas rodaram dentro de `BEGIN READ ONLY` (`transaction_read_only = on` conferido nas duas credenciais).
- Nenhum backup remoto foi feito e nenhum arquivo com dados reais foi criado no repositório. Nada foi restaurado.
- Nada foi publicado na Vercel; nada foi feito no Git (sem commit, sem push). O Gemini não foi chamado.
- Nenhuma senha, string de conexão ou chave foi impressa ou registrada.

**Rede:** conexão de internet diferente da rede institucional (a mesma máquina do diagnóstico de 04/12).

**Convenção:** [F] fato verificado nesta execução; [D] documentação oficial do Supabase consultada nesta data; [H] estimativa; [R] recomendação.

**Numeração.** Este relatório segue a divisão do pedido: R0 conectividade, R1 identidade e privilégios, R2 backup e recuperação. No plano do diagnóstico (`ETAPA4_DIAGNOSTICO.md`, seção 6), R0 é toda a pré-validação, R1 é o backup remoto e R2 é a conferência do backup. Os R1 e R2 daquele plano **não** foram executados.

---

## 0. Ferramentas e evidências

| Passo | Comando | O que faz |
|---|---|---|
| R0 | `node --use-system-ca scripts/auditoria/diagnostico-conexao.mjs` | DNS → TCP → SSLRequest → TLS validado pela raiz do Supabase (`prod-ca-2021.crt`, impressão digital conferida), **sem autenticar**; HTTPS do projeto |
| R1 | `node --use-system-ca scripts/auditoria/validacao-remota.mjs <saida.json>` | Ferramenta oficial da etapa 0 (`PLANO_OPERACIONAL.md`). Parte A: catálogo com o `postgres`, só leitura. Parte B: dados públicos e rotas com `bemtevi_site`. Parte C: P2–P6 e tempo da consulta do índice |
| R1 (complemento) | script temporário, fora do repositório | Só catálogo, dentro de `BEGIN READ ONLY`: sessão, TLS do servidor, tamanho exato, pertencimento de papéis, tabelas e funções de `protegido` |
| R2 | Documentação oficial do Supabase e `docs/operacao/BACKUP_E_RECUPERACAO.md` | Nenhuma operação remota |

- Saída da validação: `validacao-remota-20261211.json`, **fora do repositório** (pasta temporária da sessão), SHA-256 `395a93a6c6f7bfbb6798d4a9b08f88f7b39ed4c91fa1003ae2755699c613138c`. Ela traz contagens, nomes de espécies e tempos; não traz coordenadas nem credenciais.
- Duração total das consultas autenticadas: ~53 s (validação) + ~2 s (complemento).

---

## 1. Conectividade: DNS, TCP e TLS (R0)

### 1.1 Configuração usada (sem valores)

| Variável | Situação |
|---|---|
| `SUPABASE_DB_URL` | definida; papel `postgres`; pooler, **porta 5432** (modo sessão); com senha |
| `BANCO_LEITURA_URL` | definida; papel `bemtevi_site`; pooler, **porta 6543** (modo transação); com senha |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | definidas |
| `SUPABASE_MIGRACAO_URL`, `…_REVERSAO_URL`, `…_PUBLICACAO_URL`, `…_BACKUP_URL` | **ausentes** (esperado: só se preenchem numa janela autorizada) |
| Chave secreta do Supabase | ausente (correto: nunca no navegador) |
| `GEMINI_API_KEY` | ausente |
| `.env.local` | ignorado pelo Git (`.gitignore:39`), não rastreado |
| Certificado raiz | `prod-ca-2021.crt`, impressão digital SHA-256 igual à registrada em `scripts/banco/remoto.mjs` |

### 1.2 Resultado [F]

| Credencial | Destino | DNS | TCP | SSLRequest | TLS | Certificado |
|---|---|---|---|---|---|---|
| `SUPABASE_DB_URL` | pooler `aws-1-sa-east-1`, 5432 | ok (3 IPv4), 89 ms | ok, 40 ms | `S`, 36 ms | **TLS 1.3**, 55 ms | emissor e raiz "Supabase Inc"; **validado pela raiz do Supabase** |
| `BANCO_LEITURA_URL` | mesmo pooler, 6543 | ok | ok, 36 ms | `S`, 34 ms | **TLS 1.3**, 47 ms | idem, **validado** |
| HTTPS do projeto (`/auth/v1/health`) | — | — | — | — | — | **401** em 0,8 s (projeto no ar; 401 é o esperado sem chave) |

- **O bloqueio de 04/12 não ocorre nesta rede:** nenhum `ECONNRESET` (5432), nenhuma ausência de resposta (6543), nenhum certificado de proxy ("SEMA").
- As conexões autenticadas usaram verificação completa (`rejectUnauthorized: true`, nome do servidor conferido). Nenhuma validação foi desligada nem contornada.
- `pg_stat_ssl` no servidor mostra `ssl = false` para a sessão: o TLS termina no pooler (Supavisor), e o trecho pooler → banco é interno ao Supabase. É o comportamento esperado do pooler, não uma falha do cliente [F; interpretação H].

**R0: APROVADO.**

---

## 2. Identidade e atributos (R1)

### 2.1 Credencial administrativa (`SUPABASE_DB_URL`) [F]

| Item | Valor |
|---|---|
| `current_user` / `session_user` | `postgres` / `postgres` |
| Banco | `postgres` |
| Modo da transação | `transaction_read_only = on` (o padrão da sessão é `off`; o só leitura vem de `BEGIN READ ONLY`, pedido pelo cliente) |
| Fuso da sessão | UTC |
| Atributos | `rolsuper = false`, `rolcreaterole = true`, `rolcreatedb = true`, `rolbypassrls = true` |
| Membro de | `anon`, `authenticated`, `authenticator`, `service_role`, `supabase_privileged_role`, `bemtevi_leitura`, `bemtevi_site`, `pg_read_all_data`, `pg_monitor`, `pg_signal_backend`, `pg_create_subscription` |
| Banco: `CREATE` / `TEMP` | sim / sim |
| Pooler | 3 transações seguidas no **mesmo processo** do servidor: modo de sessão confirmado na 5432 |
| `statement_timeout` padrão da sessão | 120 s; `lock_timeout`, `transaction_timeout` e `idle_in_transaction_session_timeout` = 0 (sem limite). O adaptador aplica os próprios `LIMITES` em cada transação |
| Conexões | `max_connections = 60`; 17 ativas no momento |

**Credencial exposta em 02/12:** a autenticação funciona com a senha atual do `.env.local`. O arquivo foi gravado pela última vez em 02/12/2026, às 20:09 UTC, **depois** da exposição (~19:26 UTC). Isso é compatível com a troca relatada, mas **não a comprova**: o PostgreSQL não mostra, a quem só lê, quando uma senha mudou (`pg_authid` não é legível). [R] Confirmar a troca no painel do Supabase (ou trocar de novo antes da janela) é decisão humana.

### 2.2 Papel do site (`BANCO_LEITURA_URL`) [F]

| Item | Valor |
|---|---|
| `current_user` / `session_user` | `bemtevi_site` / `bemtevi_site` |
| Modo | `transaction_read_only = on` |
| Atributos | login; não é superusuário; sem `CREATEROLE`, `CREATEDB` e `BYPASSRLS`; sem data de expiração |
| Membro de | só `bemtevi_leitura` |
| `SELECT` em `protegido.especie` | **negado** (42501, `permission denied for schema protegido`), como esperado |

---

## 3. Servidor e versão do PostgreSQL [F]

| Item | Remoto (11/12) | Último conhecido (02/12) |
|---|---|---|
| PostgreSQL | **17.11** (x86_64, gcc 15.2.0) | 17.11 |
| PostGIS | 3.3.7, schema `extensions` | 3.3.7 |
| Outras extensões instaladas | `pgcrypto` 1.3, `uuid-ossp` 1.1, `pg_stat_statements` 1.11, `supabase_vault` 0.3.1. `pg_trgm` e `unaccent` disponíveis, não instaladas | — |
| Tamanho do banco | **281.261.747 bytes** (`pg_size_pretty`: **268 MB**); `protegido` = 260,7 milhões de bytes | 268 MB |
| Buckets de armazenamento | nenhum | nenhum |
| Configuração do `authenticator` (Data API) | `session_preload_libraries=supautils, safeupdate`, `statement_timeout=8s`, `lock_timeout=8s` | — |

O tamanho não mudou e fica abaixo do limite de interrupção da etapa 0 (~300 MB).

---

## 4. Estado real das migrações [F]

Registro `supabase_migrations.schema_migrations` × arquivos de `supabase/migrations/` (SHA-256 do texto registrado):

| # | Versão | Remoto | SHA-256 |
|---|---|---|---|
| 1–8 | `20261116180000` … `20261118120000` | **aplicadas** | **iguais ao local** |
| 9 | `20261118180000_leitura_sem_schema_extensions` | ausente | — |
| 10 | `20261130120000_indice_de_busca_por_palavras` | ausente | — |
| 11 | `20261130130000_regras_de_nome_popular` | ausente | — |
| 12 | `20261130140000_proveniencia_do_nome_popular` | ausente | — |
| 13 | `20261201120000_tratamento_de_nome_popular` | ausente | — |
| 14 | `20261201130000_nome_popular_efetivo` | ausente | — |
| 15 | `20261201140000_categoria_iucn_publica` | ausente | — |
| 16 | `20261201150000_listas_nacionais_de_ameacadas` | ausente | — |
| 17 | `20261202120000_avaliacao_iucn_sem_leitura_publica` | ausente | — |
| 18 | `20261204120000_nome_popular_associado_por_nome_cientifico` | ausente | — |
| 19 | `20261207120000_referencia_fauna_e_divulgacao` | ausente | — |
| — | Migrações só no remoto | **nenhuma** | — |

O resultado é exatamente o esperado pela etapa 0: 1 a 8 aplicadas e idênticas, 9 a 19 ausentes.

### 4.1 Estruturas existentes [F]

- **`protegido`**: 19 tabelas, **todas com RLS**: `arquivo_original`, `conjunto_dados`, `distribuicao_recebida`, `especie`, `fonte`, `lista_referencia`, `lote`, `municipio`, `nome_cientifico`, `nome_popular_recebido`, `nome_recebido`, `ocorrencia`, `ocorrencia_municipio`, `ocorrencia_recebida`, `perfil_recebido`, `politica_protecao`, `revisao_conjunto`, `taxon_sensivel`, `uf`. A view `revisao_vigente` e a função `impedir_alteracao`.
- **`publico`**: 13 views (`busca`, `conjunto_dados`, `distribuicao`, `especie`, `fonte`, `lote`, `municipio`, `municipio_mapa`, `nome_cientifico`, `nome_popular`, `ocorrencia`, `ocorrencia_celula`, `perfil`) e a função `grupo_do_reino`.
- **Ausentes, e exigidas pelo código atual:** `publico.busca_palavra` (migração 10), `publico.avaliacao_nacional` (16). `publico.avaliacao_iucn` (15) também não existe, o que é o estado seguro.
- `publico.nome_popular` tem só `especie_id, nome, idioma, regiao_do_nome`: faltam as colunas das migrações 12 e 14 (`idioma_iso` etc.).

---

## 5. Comparação entre o remoto e o local

### 5.1 Dados públicos (papel do site) × último estado conhecido

| Dado | Remoto 11/12 [F] | Remoto 02/12 | Base do ensaio "como o Supabase" (09/12) |
|---|---|---|---|
| Ocorrências públicas | 37.959 | 37.959 | 37.959 |
| Sem espécie | 11.415 | 11.415 | — |
| Por licença | CC BY 36.158; CC0 1.801 | igual | — |
| Só por município | 252 | 252 | 252 |
| Por grupo | flora 27.495; fauna 10.464 | igual | — |
| Espécies | Flora e Funga 57.960; GBIF 2.194 (**60.154**) | igual | 60.154 |
| Conjuntos publicados | CC BY 102; CC0 17 (**119**) | igual | 119 |
| Fontes | 4 (`flora-funga-brasil`, `gbif`, `gbif-taxonomia`, `ibge-malha-municipal`) | 4 | — |
| Lotes | 1 a 5, mesmas versões e DOIs | igual | 1 a 5 |
| Nomes populares públicos | 18.232 | 18.232 | 18.232 |
| Municípios na malha | 142 | 142 | — |
| Amostra de 18 espécies | os 18 ids existem, inclusive os 4 sensíveis | igual | — |

**O remoto não mudou desde 02/12** e continua idêntico à base usada no ensaio P4.

### 5.2 Remoto × banco local persistente

O banco local **não foi aberto nesta execução**. Os números locais vêm de `ETAPA4_DIAGNOSTICO.md` (07/12) e `ETAPA4_PREPARACAO_LOCAL.md` (09/12).

| Item | Remoto [F] | Local (documentado) | Diferença |
|---|---|---|---|
| Migrações | 8 | 19 | 9 a 19 |
| Tabelas em `protegido` | 19 | 32 (backup do ensaio depois de 1–19) | 13 tabelas das migrações 11 a 19 |
| Lotes | 1 a 5 | 1 a 12 | 6 a 12 (MMA, CTFB, recorte MT, Flora v393.434) |
| Espécies | 60.154 | 70.210 | +10.056 (lotes 11 e 12) |
| Nomes populares públicos | 18.232 | 21.526 | regras, tratamentos e CTFB |
| Marcas em `taxon_sensivel` | ~108 linhas (estimativa do catálogo) | 3.970 | marcas nacionais da regra v1 |
| Ocorrências só por município | 252 | 420 | as 168 da regra v1 (53 espécies) |

### 5.3 Rotas da API atual contra o remoto (funções de `lib/api/v1.ts`, papel do site, 3 repetições) [F]

| Rota | Status | Tempo (ms) |
|---|---|---|
| `/api/v1/especies?q=…` (tabebuia, cactus, pequi, Haasica) | **500** (`publico.busca_palavra` não existe) | 197–271 |
| `/api/v1/especies/5096` | **500** (`idioma_iso` não existe) | 534–595 |
| `/api/v1/distribuicao/municipios` | 200 | 932–1.045 |
| `/api/v1/distribuicao/celulas` | 200 | 1.183–1.450 |
| `/api/v1/distribuicao/municipios?especie=5096` | 200 | 747–814 |
| `/api/v1/ocorrencias?especie=5096` | 200 | 679–846 |
| `/api/v1/territorio/municipios` | 200 | 814–1.496 |
| `/api/v1/fontes` | 200 | 652–655 |

A auditoria de consistência da amostra não pôde rodar (começa pelo perfil, que dá 500), como em 02/12. Isso confirma o que `COMPATIBILIDADE_API.json` prevê para o estado 1–8.

---

## 6. Situação dos privilégios

### 6.1 Site e papéis públicos [F]

| Verificação | Resultado | Esperado |
|---|---|---|
| `bemtevi_leitura`: escrita em algum objeto | nenhuma | nenhuma |
| `bemtevi_leitura`: `SELECT` em `protegido` | nenhum | nenhum |
| `bemtevi_leitura`: `SELECT` em `publico` | 13 de 13 views | todas |
| `CREATE` em `protegido`, `publico` ou `extensions` (leitura, site, anon, authenticated) | nenhum | nenhum |
| `anon` e `authenticated`: `SELECT` em `protegido`/`publico` | 0 objetos | 0 |
| `USAGE` em `extensions` (`bemtevi_leitura`, `bemtevi_site`, `anon`, `authenticated`) | sim | sim, enquanto a migração 9 não for aplicada |
| RLS em `protegido` | 19 de 19 tabelas | todas |

### 6.2 Conferências P1–P7 da proposta de papéis mínimos (`PRIVILEGIOS_E_CREDENCIAIS.md`, seção 5) [F]

| # | Resultado | Esperado | Situação |
|---|---|---|---|
| P1 | `postgres`: `rolsuper = false`, `rolcreaterole = true`, `rolbypassrls = true` | `false, true, true` | **confere** |
| P2 | `postgres` dono de `protegido`, `publico`, `supabase_migrations` e `extensions`; `USAGE` com opção de concessão em `extensions` = `true` | idem | **confere**. ACL de `extensions` também inclui `service_role` e `dashboard_user` (do Supabase) |
| P3 | 91 relações e 2 funções em `protegido`/`publico`, **todas** do `postgres` | só `postgres` | **confere** |
| P4 | `supabase_migrations.schema_migrations`: dono `postgres`, ACL padrão | dono `postgres` | **confere** |
| P5 | 6 gatilhos de evento, todos de `supabase_admin` e ativos: `issue_graphql_placeholder` (sql_drop), `issue_pg_cron_access`, `issue_pg_graphql_access`, `issue_pg_net_access`, `pgrst_ddl_watch` (ddl_command_end), `pgrst_drop_watch` (sql_drop) | conhecer antes de transferir a propriedade | **registrado**. Não estavam no PostgreSQL descartável dos testes da proposta. São os gatilhos padrão do Supabase (extensões e recarga do esquema da Data API) [H]; não impedem as migrações 1 a 8, aplicadas antes com eles |
| P6 | `createrole_self_grant` = vazio (padrão) | qualquer valor | **confere** |
| P7 | Login de papel próprio pelo pooler | aceito | **não verificável** só lendo: exigiria criar um papel com login, o que é proibido nesta execução |

**Comparação com a proposta:** os atributos e donos reais batem com o que a proposta supõe e com o dono não superusuário usado no teste (`tests/postgres/papeis-minimos.test.mjs`). Do lado do catálogo, nada impede a etapa 6A. Ficam pendentes o P7 e o efeito dos gatilhos de evento numa transferência de propriedade. Nenhum papel `bemtevi_*` além de `bemtevi_leitura` e `bemtevi_site` existe no remoto.

### 6.3 Prontidão para as migrações: tempo do índice de busca [F] — **critério reprovado**

A parte C mede, só lendo, a consulta que a migração 10 transforma em `protegido.indice_busca` (corpo de `chave_busca` embutido; `scripts/auditoria/prontidao.mjs`).

| Item | Valor |
|---|---|
| Linhas que o índice teria | 368.777 |
| `nome_cientifico` (total / no índice) | 168.445 / 147.244 |
| `nome_popular_recebido` | 19.017 |
| **Tempo da consulta no Supabase** | **5.864 ms** |
| Estimativa das migrações 12 e 14 (× 6,5) | **38.116 ms** |
| Critério (`VALIDACAO_REMOTA_FINAL.md:37`, `BLOQUEIOS_E_TEMPOS.md:68`) | estimativa × 2 < 60.000 ms → **76.232 ms: REPROVADO** |

Leitura:
- O documento manda **interromper e rever os limites** nesse caso, sem aumentá-los no escuro. A consulta precisaria levar menos de ~4,6 s; levou 5,9 s.
- O `statement_timeout` do adaptador para escrita é **60 s** e o `transaction_timeout` é **90 s** (`adaptador-remoto.mjs:49`). Pela estimativa, as migrações 12, 14, 18 e 19 e o REFRESH da publicação correm risco real de serem **canceladas** pelo próprio limite (o que desfaz a transação, sem dano), ou de bloquear a busca por ~20–40 s.
- A razão 6,5 é conservadora: localmente, a consulta levou 2,7–3,5 s e as migrações 12 e 14, 8,4–19 s. Pelo pior caso medido (5,4×), a estimativa remota seria ~32 s [H]. Não há como saber sem executar.
- Hoje a busca e o perfil já respondem 500 no remoto. Então o efeito de uma busca bloqueada durante a janela é menor do que o previsto, mas o risco de cancelamento por tempo continua.

---

## 7. Backup e recuperação (R2)

### 7.1 Mecanismos disponíveis

| Mecanismo | Situação |
|---|---|
| **Backups automáticos do Supabase (plano Free)** [D] | **Não incluídos.** Tabela de preços: "Automatic backups — Not included" no Free. Página de backups: "We automatically back up all Pro, Team, and Enterprise Plan projects on a daily basis." Pro: 7 dias; Team: 14; Enterprise: até 30. PITR só como complemento pago do Pro em diante |
| Plano do projeto | Free segundo os documentos do projeto; **não verificável pelo banco** (o painel não foi acessado) |
| Recomendação do Supabase para o Free [D] | "regularly export their data using the Supabase CLI `db dump` command and maintain off-site backups" (`supabase db dump` em três arquivos: papéis, estrutura, dados) |
| **Backup próprio do projeto** (`scripts/banco/backup.mjs`, `executar-etapa.mjs backup`) | Pronto: NDJSON por tabela de `protegido`, registro de migrações, estrutura, contagens, manifesto com SHA-256, num snapshot `repeatable read, read only`. Ensaiado no PostgreSQL descartável (590.990 linhas no estado 1–8). **Nunca executado no remoto** |
| Conferência do backup (`executar-etapa.mjs conferir-backup`) | Pronta: restauração num PGlite isolado com MD5, FKs, estrutura e views. Ensaiada localmente |

### 7.2 Limitações da restauração

| Limitação | Fonte |
|---|---|
| **Restaurar no próprio Supabase não está implementado.** A ferramenta só restaura em banco isolado; usa `session_replication_role = replica`, que exige superusuário, e o `postgres` do Supabase não é (P1) | `BACKUP_E_RECUPERACAO.md:75`; [F] P1 |
| O backup próprio cobre só `protegido` e `publico`. Não cobre papéis do cluster (`bemtevi_site` e a sua senha), `auth`, `storage`, configurações do projeto e da Data API | `BACKUP_E_RECUPERACAO.md:72-73` |
| O procedimento oficial do Supabase para restaurar um dump é **manual, num projeto novo** (`psql --single-transaction … --command 'SET session_replication_role = replica' …`). Não leva configurações de Auth, chaves de API, ajustes do banco e extensões, nem objetos do Storage; papéis com login precisam de senha nova [D] | Guia "Back up database using the CLI" |
| Restaurar backup diário pelo painel (planos pagos) deixa o projeto **inacessível** durante o processo; PITR **substitui** o estado atual [D] | Página de backups |
| As reversões de dados (`reverterRegra`, `reverterAtualizacao`, `reverterReferencia`) usam `delete` e são recusadas pela guarda do adaptador | `ETAPA4_PREPARACAO_LOCAL.md`, seção 4 |
| Antes da etapa 7 (publicação), a reversão estrutural 19 → 9 basta e foi ensaiada. Depois dela, só um backup restaurável traz de volta o estado anterior | idem |

### 7.3 O que seria necessário para comprovar a recuperação antes de qualquer migração

Tudo isso exige autorização própria; nada foi feito.

1. **Backup lógico próprio** (etapa 1 do plano): `executar-etapa.mjs backup` com `SUPABASE_BACKUP_URL` preenchida só na janela, guardado **fora do repositório** (contém coordenadas precisas), com o SHA-256 do `manifesto.json` registrado. Pelo ensaio, ~65 s e ~19 tabelas / ~590 mil linhas.
2. **Conferência** (etapa 2): `executar-etapa.mjs conferir-backup` num PGlite isolado; `problemas` precisa sair vazio. Contagens iguais às deste relatório (seção 5.1).
3. **Cópia independente pelo método oficial** [R]: `supabase db dump` (papéis, estrutura e dados), também fora do repositório. É ela que cobre o que o backup próprio não cobre (papéis, `auth`, `storage`). Exige a CLI do Supabase e o Docker; nenhum dos dois foi conferido nesta máquina.
4. **Ensaio de restauração completa** [R]: restaurar o dump oficial ou o backup próprio num PostgreSQL **descartável** (Fase 20.5) e rodar a validação (contagens, MD5, rotas 200 nas mesmas condições). Como o projeto não tem backup automático, este é o único teste de que a recuperação funciona.
5. **Decidir o caminho de retorno** para o caso de falha depois da etapa 7: (a) reversão estrutural + reversões de dados com procedimento próprio; (b) restauração num projeto Supabase novo pelo procedimento oficial, com troca das variáveis na Vercel; ou (c) passar ao plano Pro antes da janela para ter backup diário ou PITR. Nenhuma dessas opções está aprovada.
6. Registrar o tamanho do banco e as contagens imediatamente antes da janela, porque o backup só vale para o estado em que foi tirado.

**R2: INCONCLUSIVO.** Os mecanismos foram identificados e as ferramentas existem e foram ensaiadas localmente, mas **não há backup do Supabase**: o plano Free não tem backup automático e o backup próprio nunca foi executado no remoto. Nenhuma recuperação está comprovada. Pela regra do plano, as migrações não podem começar sem as etapas 1 e 2.

---

## 8. Bloqueios encontrados

| # | Bloqueio | Tipo | Impede |
|---|---|---|---|
| 1 | Tempo do índice no Supabase: 5,9 s → estimativa × 2 = 76 s ≥ 60 s. **Critério de interrupção da etapa 0** | Prontidão (tempo) | Migrações 12, 14, 18, 19 e publicação nos limites atuais |
| 2 | Nenhum backup do Supabase existe (Free sem backup automático; backup próprio nunca executado) | Recuperação | Qualquer migração |
| 3 | Restauração no próprio Supabase não implementada; caminho de retorno depois da publicação não decidido | Recuperação | Etapa 7 |
| 4 | Troca da senha do `postgres` depois da exposição de 02/12 não pode ser comprovada por leitura | Segurança | Recomenda-se resolver antes de qualquer janela |
| 5 | P7 (login de papel próprio pelo pooler) não verificável sem criar papel; gatilhos de evento do Supabase não estavam no teste da proposta | Privilégios | Só a etapa 6A (decisão 2) |
| 6 | Código atual × remoto: busca e perfil dão 500 (esperado; mínimo funcional 1–17) | Compatibilidade | Deploy de qualquer versão antes da etapa 5 |

O bloqueio de rede de 04/12 **não existe nesta rede** (seção 1).

---

## 9. Próxima ação recomendada

1. **Não seguir para migrações.** O critério de tempo (bloqueio 1) reprovou e não há backup (bloqueio 2).
2. **Rever os limites com base na medida remota, ainda localmente** [R]:
   - repetir só a medida da parte C (só leitura, ~6 s) em outro horário, umas 3 vezes, para saber se 5,9 s é estável ou foi carga momentânea do plano Free;
   - no PostgreSQL descartável, medir a razão real entre a consulta e as migrações 12/14 com a mesma relação de tempos;
   - decidir, como decisão registrada, se os limites de escrita do adaptador sobem (por exemplo, `statement_timeout` 120 s e `transaction_timeout` 180 s) ou se a janela aceita o risco de cancelamento, que desfaz a transação sem dano. Isso muda `adaptador-remoto.mjs` e os documentos de bloqueios, e merece decisão própria.
3. **Confirmar a senha do `postgres`** no painel (ou trocá-la de novo e atualizar só o `.env.local`).
4. **Decidir o caminho de recuperação** (seção 7.3, item 5), inclusive se vale passar ao plano Pro durante a janela.
5. Depois disso, pedir autorização para as **etapas 1 e 2** (backup próprio + conferência) e, se aprovada, a cópia pelo `supabase db dump`. Só com a recuperação comprovada pedir a janela das migrações.

---

## 10. Resultado

| Passo | Resultado | Motivo |
|---|---|---|
| **R0** Conectividade | **APROVADO** | DNS, TCP, SSLRequest e TLS 1.3 validados pela raiz do Supabase nas portas 5432 e 6543; sem interceptação; autenticação das duas credenciais |
| **R1** Identidade e privilégios | **APROVADO, com ressalvas** | Identidade, versão, atributos, privilégios, migrações (1–8 iguais, 9–19 ausentes) e estruturas conferidos; idênticos ao esperado e a 02/12; P1–P6 conferem com a proposta. Ressalvas: P7 não verificável; troca de senha não comprovável; **o critério de prontidão do índice reprovou** (seção 6.3), o que impede a etapa seguinte nos limites atuais |
| **R2** Backup e recuperação | **INCONCLUSIVO** | Mecanismos identificados, mas não existe backup do Supabase e nenhuma recuperação foi comprovada |

**Esta execução foi exclusivamente diagnóstica. Nenhuma migração, publicação, escrita ou alteração de permissão foi feita no Supabase.**
