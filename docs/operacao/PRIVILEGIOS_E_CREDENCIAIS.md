# Credenciais e privilégios das operações de banco (Fases 20.5 e 20.6; ampliado na Etapa 4/P3, 09/12/2026)

**Etapa 4/P3:** a publicação passou a cobrir os lotes 10 a 12, as tabelas da migração 19 e a regra v1 (`scripts/banco/publicar-dados.mjs`). A proposta de papéis foi ampliada para isso e **testada de novo** no PostgreSQL 17 descartável (`tests/postgres/papeis-minimos.test.mjs`, bloco "publicação dos lotes 10 a 12"). Resumo e recomendação para a decisão 2 em `docs/infra/ETAPA4_PREPARACAO_LOCAL.md`, seção 7. Nenhum papel foi criado ou alterado no Supabase.

Revisão **local**. Nenhum papel foi criado ou alterado no Supabase, e nada foi consultado remotamente. O estado das variáveis foi conferido no `.env.local` só por papel e por sim ou não, sem imprimir valores.

A proposta de papéis mínimos é `supabase/propostas/papeis-minimos.sql`, com a reversão em `papeis-minimos.reverter.sql`. Ela foi **testada** no PostgreSQL 17 local com um dono **não superusuário** que tem os atributos esperados do `postgres` do Supabase (`tests/postgres/papeis-minimos.test.mjs`, 8 de 8). Os atributos reais do Supabase estão **PENDENTES** de conferência só leitura (seção 5).

## 1. Três coisas diferentes

| Nível | O que é | Situação em 03/12/2026 |
|---|---|---|
| **Separação de variáveis** | Cada operação lê a sua variável (`FUNCOES` no adaptador) | Implementada no código. As quatro variáveis de escrita/backup **não estão definidas** no `.env.local` |
| **Separação de credenciais** | Usuários e senhas diferentes por operação | Só existe para o site: `BANCO_LEITURA_URL` usa `bemtevi_site`. Para as operações de dono, as quatro variáveis apontariam para o mesmo `postgres` |
| **Separação efetiva de privilégios** | O **banco** recusa o que a operação não precisa | Só existe para o site (`bemtevi_site` herda só `bemtevi_leitura`). Para migração, reversão, publicação e backup, só existiria **com a proposta aplicada** |

Sem a proposta, o que limita cada operação é **só o código** do adaptador: guardas, transação só leitura, trava e ausência de comando de execução. Isso protege contra erro, mas não contra quem tem a senha do `postgres` e usa outra ferramenta.

## 2. Matriz de privilégios por operação

As colunas "Hoje" descrevem o uso do `postgres`. A coluna "Com a proposta" descreve o papel dedicado, testado localmente.

### 2.1 Aplicação de migrações

| Item | Conteúdo |
|---|---|
| Papel | Hoje: `postgres`. Com a proposta: login `bemtevi_migracao` (`NOINHERIT`), que em cada transação faz `set local role bemtevi_dono` (`criarConexao("migracao", driver, aprovados, { papel: "bemtevi_dono" })`) |
| Permissões mínimas | Ser o dono dos objetos de `protegido` e `publico` (via `bemtevi_dono`); `CREATE` nesses schemas (do dono); `USAGE` em `extensions`; `SELECT` e `INSERT` em `supabase_migrations.schema_migrations` |
| Schemas e objetos | `protegido`, `publico` (todas as tabelas, views, view materializada, funções, gatilhos, políticas); `supabase_migrations.schema_migrations` |
| Permitido | Só os arquivos revisados (SHA-256 na guarda) e o registro da migração, em transação com os `LIMITES` |
| Proibido | Superusuário; criar papéis (nenhuma das migrações 9 a 19 cria); tocar `auth`, `storage` e demais schemas do Supabase; qualquer comando fora do plano revisado |
| Dependência de propriedade | `DROP VIEW`, `ALTER TABLE`, `GRANT`/`REVOKE` nos objetos exigem ser o dono. **A migração 9 revoga um privilégio em `extensions` concedido pelo `postgres`:** só o `postgres` consegue revogá-lo (executada por outro papel, só gera um aviso; demonstrado no teste). Por isso a proposta exige a 9 já aplicada |
| Riscos de usar `postgres` | Poder total: apagar tabelas, ler tudo, desligar RLS, alterar papéis (inclusive a senha de `bemtevi_site`), `BYPASSRLS`. Um erro ou uma guarda contornada teria alcance ilimitado. A mesma senha serve a todas as operações |

### 2.2 Reversão de migrações

| Item | Conteúdo |
|---|---|
| Papel | Hoje: `postgres`. Com a proposta: login `bemtevi_reversao` (`NOINHERIT`, `set local role bemtevi_dono`) |
| Permissões mínimas | As da migração, mais `DELETE` no registro de migrações |
| Permitido | Só os scripts de `supabase/reversao/` com o SHA-256 revisado e `delete` do registro |
| Proibido | Apagar dados: os scripts recusam remover estrutura com dados (testado: a reversão da 15 recusou com uma fonte de conservação gravada) |
| Dependência de propriedade | `DROP` exige ser o dono, como na migração |
| **Limitação** | **Migração e reversão têm privilégios EQUIVALENTES** (as duas precisam ser o dono). A separação entre elas é só de credencial e de janela de uso, não de poder |
| Riscos de usar `postgres` | Os da migração |

### 2.3 Publicação de dados (bloco C)

| Item | Conteúdo |
|---|---|
| Papel | Hoje: `postgres`. Com a proposta: login `bemtevi_publicacao` (não é dono) |
| Permissões mínimas (testadas) | **Etapa 4:** `SELECT` e `INSERT` nas 22 tabelas de `TABELAS` (inclusive `nome_recebido`, `nome_popular_recebido`, `especie`, `nome_cientifico`, as 5 tabelas da 19, `lista_referencia` e `taxon_sensivel`), com políticas de RLS que só aceitam lotes de taxonomia ou conservação, correspondência **efetiva** e marca de lista de conservação; `UPDATE` por coluna em `nome_cientifico` e `especie` com política que só alcança as linhas registradas em `atualizacao_referencia`; `SELECT` em `publico.avaliacao_nacional` (conferência das marcas). Da Fase 20.6: `USAGE` em `protegido` e `publico`; `SELECT` em `nome_popular_recebido` e em `tratamento_nome_popular_vigente`; `USAGE` e `UPDATE` nas sequências dessas tabelas (para o `setval`); `EXECUTE` em `chave_busca` e em `reconstruir_indice_busca`; `MAINTAIN` em `indice_busca` (PostgreSQL 17); `UPDATE (id)` em `nome_popular_recebido`. Políticas de RLS: leitura e inserção para este papel; `fonte`, `lote` e `arquivo_original` só de conservação; em `nome_popular_recebido`, política de UPDATE `with check (false)` |
| Por que cada item | `chave_busca`: é chamada pelas restrições CHECK de `regra_nome_popular.chave` e `nome_popular_tratado.nome`. `tratamento_nome_popular_vigente` e `UPDATE (id)`: o gatilho `conferir_decisao_tratamento` (SECURITY INVOKER) consulta a view e trava o nome original com `SELECT … FOR UPDATE`, que exige privilégio e política de UPDATE. `MAINTAIN`: o `REFRESH` do índice (que roda a consulta como o dono) |
| Permitido | Inserções no formato da ferramenta, leituras, `setval`, reconstrução do índice |
| Proibido (testado, recusado **pelo PostgreSQL**) | **Etapa 4:** alterar nome ou espécie não registrados na atualização, trocar o `id`, apagar, inserir correspondência candidata, fonte de ocorrências ou marca fora das listas de conservação. Da Fase 20.6: `UPDATE` (fora do previsto), `DELETE`, `TRUNCATE`; inserir espécie em lote que não é de taxonomia; ler `ocorrencia`, `ocorrencia_recebida` e `avaliacao_iucn`; `CREATE TABLE`; `GRANT`; `ALTER TABLE`; `DROP` do índice; fonte que não seja de conservação; qualquer alteração real em `nome_popular_recebido` (barrada pela política e pelo gatilho "somente inserção") |
| Dependência de propriedade | Nenhuma: não é dono. **Limitação testada:** se uma migração remover e recriar uma dessas tabelas, as concessões e políticas se perdem (as do backup não, porque usam privilégio padrão). Migração desse tipo precisa repeti-las |
| Riscos de usar `postgres` | A guarda do adaptador é a única barreira contra `UPDATE`, `DELETE` e DDL; com `postgres`, um erro na ferramenta poderia alterar ou apagar dados publicados |

### 2.4 Backup

| Item | Conteúdo |
|---|---|
| Papel | Hoje: `postgres` (em transação só leitura). Com a proposta: `bemtevi_backup` (`BYPASSRLS`, `default_transaction_read_only = on`) |
| Permissões mínimas (testadas) | `USAGE` em `protegido`, `publico`, `extensions` (saída das geometrias) e `supabase_migrations`; `SELECT` em todas as tabelas e views de `protegido` e `publico`, inclusive futuras (privilégio padrão); `SELECT` no registro de migrações; membro de `bemtevi_leitura` (o `EXECUTE` das funções usadas dentro das views é conferido contra quem consulta) |
| Por que `BYPASSRLS` | Todas as tabelas de `protegido` têm RLS e nenhuma política. Sem `BYPASSRLS`, a leitura voltaria **vazia em silêncio**. O adaptador usa `row_security = off`, e aí um papel sem `BYPASSRLS` **falha** (testado) em vez de exportar vazio |
| Por que `SELECT` em todas as views de `publico` (inclusive `avaliacao_iucn`) | `information_schema.columns` só lista colunas legíveis. Sem isso, a estrutura exportada sai incompleta (testado). Não amplia nada: o backup já lê os dados brutos |
| Permitido | Leituras num único snapshot |
| Proibido (testado) | Qualquer escrita (sem privilégio; e `begin read write` também é recusado); DDL |
| Riscos de usar `postgres` | A única proteção contra escrita seria o modo só leitura pedido pelo cliente |

### 2.5 Validação somente leitura

| Item | Conteúdo |
|---|---|
| Papel | Dados públicos: `bemtevi_site` (já existe, inalterado). Metadados: hoje `postgres` (`validacao-remota.mjs`, parte A); com a proposta, `bemtevi_validacao` |
| Permissões mínimas | `USAGE` em `supabase_migrations`, `protegido` e `publico` (só para resolver nomes em `has_table_privilege`, sem `SELECT`); `SELECT` no registro de migrações; catálogo do sistema (público) |
| Proibido (testado) | Ler dados de `protegido` e de `publico`; escrever |
| Limitação | Sem `SELECT`, o `information_schema` esconde colunas: **a comparação completa da estrutura (`estrutura.mjs`) deve usar `bemtevi_backup`**, que é só leitura |
| Riscos de usar `postgres` | Uma credencial de poder total exposta numa rotina que só precisava ler |

### 2.6 Acesso público do site

| Item | Conteúdo |
|---|---|
| Papel | `bemtevi_site` (login), membro só de `bemtevi_leitura` |
| Permissões | `SELECT` nas views de `publico`, menos `avaliacao_iucn`; `EXECUTE` nas funções usadas pelas views; nada em `protegido`; sem `USAGE` em `extensions` (migração 9) |
| Proibido (testado) | `avaliacao_iucn` (`permission denied`); `protegido`; qualquer escrita |
| Dependência | As views rodam como o dono (hoje `postgres`; com a proposta, `bemtevi_dono`). A proposta não altera nenhum privilégio de `bemtevi_leitura`, `anon` ou `authenticated` (estrutura comparada: idêntica) |

## 3. Proposta de papéis (resumo)

| Papel | Login | Atributos | Herda | Observação |
|---|---|---|---|---|
| `bemtevi_dono` | não | — | — | Dono de todos os objetos de `protegido` e `publico` |
| `bemtevi_migracao`, `bemtevi_reversao` | só na janela | `NOINHERIT` | `bemtevi_dono` com `SET`, sem herança | Privilégios equivalentes entre si |
| `bemtevi_publicacao` | só na janela | — | — | Mínimo testado da seção 2.3 |
| `bemtevi_backup` | só na janela | `BYPASSRLS`; padrão só leitura | `bemtevi_leitura` | Sem nenhum privilégio de escrita |
| `bemtevi_validacao` | só na janela | padrão só leitura | — | Só metadados |
| `bemtevi_leitura`, `bemtevi_site` | site | — | — | Inalterados |

**Senhas:** todos os papéis são criados sem login e sem senha. A senha é definida fora do repositório só na janela autorizada (`alter role … login password …`) e retirada depois (`alter role … nologin password null`).

**Quando aplicar:** **depois** das migrações 9 a 19 (a proposta confere a 19), como passo próprio e com autorização própria (`PLANO_OPERACIONAL.md`, etapa 6A). A publicação do bloco C pode então usar `bemtevi_publicacao`. Antes disso, as migrações 9 a 19 usam o `postgres` com as guardas do adaptador.

## 4. Limitações reais (PostgreSQL 16+ e Supabase)

- **O `postgres` continua com todos os poderes.** É membro de `bemtevi_dono` com `SET` (precisa ser, para transferir a propriedade) e mantém `CREATEROLE` e `BYPASSRLS`. A proposta só reduz o risco se a senha do `postgres` sair do uso diário (guardada e trocada). O Supabase não permite retirar esses atributos do `postgres`.
- **Depois da proposta, o próprio `postgres` não enxerga `protegido` nem `publico`** sem `set role bemtevi_dono` (testado). O editor de tabelas do painel do Supabase e a CLI (`supabase db push`) usam o `postgres`. A CLI **não deve** ser usada para migrar: criaria objetos com o dono errado.
- **PostgreSQL 16+:**
  - quem cria um papel recebe `ADMIN` sem herança;
  - transferir a propriedade exige poder assumir o novo dono (`SET`) e que ele tenha `CREATE` no schema;
  - depois da transferência, conceder e criar políticas exige **ser** o dono (por isso `set local role bemtevi_dono` na proposta);
  - `REASSIGN OWNED` e `DROP OWNED` exigem herdar os papéis (por isso a reversão concede a si mesma com herança, dentro da transação).
- **`BYPASSRLS`** só pode ser dado por quem o tem. Depende de o `postgres` do Supabase ter `BYPASSRLS` (**PENDENTE**).
- **`MAINTAIN` e `transaction_timeout`** exigem PostgreSQL 17. O Supabase está na 17.11 (Fase 19).
- **`EXECUTE` em funções chamadas por views** é conferido contra quem consulta. Todo papel que lê as views precisa do `EXECUTE` nessas funções.
- **Objetos recriados por migração perdem as concessões e políticas** feitas depois da criação.
- **Exportação e restauração:**
  - exportar exige ler tudo (`BYPASSRLS` ou ser o dono);
  - a restauração da ferramenta usa `session_replication_role = replica`, que exige superusuário, e só é feita em banco **isolado**;
  - restaurar **no Supabase** não está implementado e exigiria outro procedimento, com autorização própria;
  - a existência e a retenção dos backups do próprio Supabase (plano Free) **não foram verificadas**.
- **Transações e pooler:** as migrações rodam em transações explícitas, com `SET LOCAL`. O modo de transação do Supavisor (6543) aceitaria isso, mas o recomendado para escrita é a porta 5432, em modo de sessão (**PENDENTE** confirmar).

## 5. Conferências PENDENTES no Supabase (só leitura, com autorização)

Todas são consultas ao catálogo, sem nenhuma alteração.

| # | Consulta | Esperado para a proposta funcionar |
|---|---|---|
| P1 | `select rolsuper, rolcreaterole, rolbypassrls from pg_roles where rolname = 'postgres'` | `false, true, true` |
| P2 | `select nspowner::regrole, nspacl from pg_namespace where nspname in ('extensions', 'supabase_migrations', 'protegido', 'publico')` | `postgres` dono de `protegido`, `publico` e `supabase_migrations`; `postgres` com `USAGE` e opção de concessão em `extensions` |
| P3 | `select distinct relowner::regrole from pg_class where relnamespace in ('protegido'::regnamespace, 'publico'::regnamespace)` e o mesmo em `pg_proc` | Só `postgres` |
| P4 | `select relowner::regrole, relacl from pg_class where oid = 'supabase_migrations.schema_migrations'::regclass` | Dono `postgres` |
| P5 | `select evtname, evtevent, evtowner::regrole from pg_event_trigger` | Conhecer os gatilhos de DDL do Supabase antes de transferir a propriedade |
| P6 | `show createrole_self_grant` | Qualquer valor (a proposta concede explicitamente) |
| P7 | Login de papel próprio pelo pooler (`papel.ref_do_projeto`) | Aceito pelo Supavisor |

## 6. Situação das senhas (Etapa 4, 11/12/2026)

Verificação local, sem imprimir valores (`docs/infra/ETAPA4_CONTROLES_LOCAIS.md`, seção 4):
- **`postgres`:** a string exposta numa saída de ferramenta em 02/12 é deste projeto e deste usuário, mas a senha dela **difere** da atual do `.env.local`. A troca depois da exposição está confirmada. A senha atual não aparece em nenhum histórico de sessão, no histórico do Git, nos arquivos do projeto nem no build.
- **`bemtevi_site`:** usada só no servidor (`lib/banco/leitura.ts`, com `server-only`) e nos scripts de auditoria, por `BANCO_LEITURA_URL` (`.env.local` e variável de servidor na Vercel). Nunca exposta: não aparece em nenhum dos lugares acima nem no build. Recomendação (D10): **não trocar agora**.
