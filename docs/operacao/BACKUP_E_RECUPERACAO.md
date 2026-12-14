# Backup e recuperação antes da sincronização (Fase 20.4)

Ferramenta: `scripts/banco/backup.mjs` (`exportarBackup` e `restaurarBackup`).

Testes: `tests/banco/fase20-backup.test.mjs`. Também houve um ensaio no volume real, sobre uma **cópia** do banco local (seção 4).

**Nenhum backup remoto foi feito.**

## 1. O que o backup guarda

Tudo é lido num único snapshot (`repeatable read, read only`):

| Item | Como | Conferência |
|---|---|---|
| Todas as tabelas de `protegido` (dados originais, tratados, proveniência, licenças, revisões, ocorrências, listas do MMA, regras e tratamentos de nomes) | Um arquivo NDJSON por tabela, uma linha JSON por registro. Geometrias em EWKB hexadecimal (SRID preservado) | Contagem e MD5 do conteúdo no banco; SHA-256 do arquivo |
| Registro das migrações | Nome e SHA-256 do texto aplicado (local: `bemtevi_local.migracao`; Supabase: `supabase_migrations.schema_migrations`) | A restauração exige arquivos locais com o mesmo SHA-256 |
| Estrutura | `estrutura.json`: colunas, restrições, índices, views, funções, gatilhos, RLS e privilégios de `anon`, `authenticated` e `bemtevi_leitura` em `protegido` e `publico` | Comparada inteira depois da restauração |
| Contagens das views públicas | `manifesto.json` | Comparadas depois da restauração |

**Versões, licenças e proveniência** vão como dado das próprias tabelas: `fonte`, `lote` (DOI, versão, `filtros.sha256`), `arquivo_original` (SHA-256), `licenca_do_lote`, `conjunto_dados` e `revisao_conjunto`.

## 2. Procedimento (Supabase, quando autorizado)

1. Credencial da função **backup** em `SUPABASE_BACKUP_URL`:
   - dono do banco, porque só ele lê `protegido`;
   - a conexão é **só leitura**, e a guarda recusa qualquer comando que não seja leitura;
   - (Fase 20.6) cada transação usa `row_security = off`. Se o papel não ignorar o RLS, a leitura **falha** em vez de exportar tabelas vazias em silêncio (testado);
   - (Fase 20.6) com a proposta de papéis aplicada, a credencial passa a ser `bemtevi_backup` (`BYPASSRLS`, sem nenhum privilégio de escrita), testada de ponta a ponta (exportação e restauração idênticas) em `tests/postgres/papeis-minimos.test.mjs`.
2. Exportar com `exportarBackup(leitura, pasta, { registro: "supabase_migrations.schema_migrations" })`, em que `leitura = (fn) => criarConexao("backup", driverSupabase("backup")).leitura((tx) => fn((s, p) => tx.query(s, p).then((r) => r.rows)))`.
3. Guardar a pasta fora do repositório e registrar o SHA-256 do `manifesto.json`.
4. Restaurar num banco **isolado** (PGlite em pasta temporária) com `restaurarBackup(pasta, banco)`. A lista `problemas` precisa sair vazia.
5. Só então seguir para as migrações (ver `CHECKLIST_EXECUCAO_REMOTA.md`).

## 3. O que a restauração confere

- Formato do manifesto (`bem-te-vi/backup-logico@1`): outro formato é recusado (Fase 20.5).
- SHA-256 de `estrutura.json` contra o manifesto: estrutura alterada é recusada (Fase 20.5).
- Sessão em UTC, na exportação e na restauração: o MD5 usa `to_jsonb`, que escreve `timestamptz` no fuso da sessão, e o mesmo instante daria MD5 diferente em outro fuso (Fase 20.5). Fora de UTC, as duas recusam.
- SHA-256 de cada arquivo: um arquivo alterado é recusado.
- SHA-256 de cada migração: uma migração diferente é recusada.
- Contagem e MD5 de cada tabela.
- **Integridade de todas as chaves estrangeiras** (a carga é feita com os gatilhos suspensos, então a conferência é explícita).
- Estrutura idêntica.
- Contagens das views públicas.
- O índice de busca é refeito, porque é dado derivado.

## 4. Ensaio no volume real

O ensaio foi feito sobre uma **cópia** de `dados/banco-local` na pasta temporária da sessão, em 02/12/2026. O banco local persistente não foi aberto. A cópia e o backup do ensaio foram apagados no fim, porque contêm coordenadas precisas.

| Execução | Resultado |
|---|---|
| 1ª | Falhou na exportação: o banco local não tem os papéis `anon` e `authenticated`, e a consulta de privilégios de `estrutura.mjs` exigia esses papéis. **Corrigido:** só os papéis existentes são consultados, e a restauração só recria os papéis que existiam na origem |
| 2ª | 26 tabelas e 877.149 linhas exportadas em 258 s, restauradas em 43 s, com as 35 chaves estrangeiras íntegras. **Uma divergência:** em `ocorrencia`, contagem igual e MD5 diferente. Causa: `incerteza_m` é `numeric` sem escala fixa, e as 494 ocorrências com valor perderam a escala textual (1002.0 virou 1002) ao passar pelo JSON do JavaScript. `numeric` longo ou `bigint` acima de 2^53 perderiam até precisão. **Corrigido:** `numeric` e `bigint` são exportados como texto, com teste de regressão (`1002.0` e `12345678901234567.125`) |
| 3ª | 26 tabelas e 877.149 linhas exportadas em 275 s, restauradas em 44 s. **Problemas: nenhum.** Contagem e MD5 iguais em todas as tabelas; as 35 chaves estrangeiras íntegras; estrutura e contagens das views públicas idênticas |

### 4.1. PostgreSQL real local (Fase 20.5, 03/12/2026)

`tests/postgres/backup-real.test.mjs`, só com dados **sintéticos**, no PostgreSQL 17.11 descartável (`POSTGRES_DESCARTAVEL.md`): exportação pelo adaptador (função `backup`, driver postgres.js real, snapshot só leitura, UTC) de um banco com as 17 migrações registradas em `supabase_migrations.schema_migrations`; restauração em outro banco novo. **7 de 7 aprovados:** contagens, MD5, SHA-256, registro de migrações (SHA-256 igual aos arquivos), estrutura, chaves estrangeiras, views públicas, `numeric` com escala e acima de 2^53, geometrias idênticas em EWKB e SRID, sequências ajustadas; ida e volta com MD5 iguais; recusa de arquivo de dados, estrutura, migração, migração desconhecida e formato alterados; MD5 adulterado no manifesto apontado como problema; recusa fora de UTC. A pasta temporária foi apagada.

A ferramenta de publicação do bloco C também passa pelo JSON do JavaScript, mas as suas tabelas só têm `bigint` de identificadores e tamanhos de arquivo (muito abaixo de 2^53). Além disso, ela confere o MD5 dentro do banco, nos dois lados, e abortaria antes do commit se algo fosse deformado.

## 5. O que os scripts de reversão NÃO recuperam (e o backup cobre ou não)

| Situação | Reversão | Backup |
|---|---|---|
| Dados das tabelas criadas pelas migrações 11, 12, 13 e 16, depois da carga do bloco C | **Recusa-se** a remover a estrutura (os dados não são apagados). Não volta ao estado anterior | Cobre: os dados estão no NDJSON |
| Fonte com papel `conservacao` (listas do MMA) | **Recusa-se** a reverter a 15 | Cobre |
| Leitura pública da IUCN | **Nunca** é devolvida (decisão da Fase 20.3) | A estrutura registra o privilégio |
| Conteúdo de `protegido.indice_busca` | Recriado | Não exportado (derivado); refeito na restauração |
| Valores das sequências | Não muda | Ajustados ao maior identificador restaurado, não ao valor exato do Supabase |
| Papéis do cluster (`bemtevi_site` e a sua senha), membros de papéis | Não mexe | **Não cobre** (fora do banco) |
| Configurações do projeto Supabase (Data API, schemas expostos, `authenticator`), `auth`, `storage`, extensões, schema `extensions` | Não mexe | **Não cobre** (a estrutura só abrange `protegido` e `publico`) |
| Comentários de objetos | Recriados pelos scripts | Não comparados |
| Restauração **no próprio Supabase** | — | **Procedimento definido e ensaiado só no PostgreSQL descartável, com dados sintéticos** (Etapa 4, seção 8): `pg_dump` 17.11 + remoção dos três schemas + restauração + reversão da 9, numa transação. `pg_restore --clean` **não** serve (falha com dependências das migrações 9–19). A ferramenta própria continua restaurando só em banco isolado. Executar no Supabase exige autorização própria |
| Backups do próprio Supabase (plano Free) | — | **Não existem:** o plano Free não tem backup automático (documentação do Supabase, consultada em 11/12/2026) |

## 6. Etapa 4 (09/12/2026): ensaio com volume real no PostgreSQL descartável

Roteiro `scripts/banco/ensaio-etapa4.mjs`, sobre um banco montado como o Supabase (migrações 1 a 8; lotes 1 e 2 no estado anterior à atualização da Flora e Funga; ocorrências dos 119 conjuntos aprovados pelo próprio publicador). Os backups do ensaio contêm coordenadas precisas e foram apagados no fim. Duas execuções completas, 0 falhas.

| Operação | Ferramenta | Resultado |
|---|---|---|
| Backup do estado 1–8 | `executar-etapa backup` (driver real, snapshot só leitura) | 19 tabelas, 590.990 linhas, 8 migrações; 62–67 s; nenhuma consulta do site atrasada |
| Conferência do backup | `executar-etapa conferir-backup` (PGlite isolado) | `problemas` vazio; 28 chaves estrangeiras íntegras; 23–26 s |
| Reversão estrutural 14 → 8 | `executar-etapa simular/executar reversao` | 6 transações em ~8 s; **estrutura final idêntica** à do estado 1–8 (`estrutura.mjs`); reaplicação de 9 a 14 em seguida |
| Backup depois da publicação | `executar-etapa backup` | 32 tabelas, 670.034 linhas, 19 migrações; 77–79 s |
| **Restauração completa num PostgreSQL novo** | `restaurarBackup` sobre o driver real | `problemas` vazio: contagem e MD5 de todas as tabelas, 44 chaves estrangeiras, estrutura e contagens das views públicas; 30 s |
| Reversão dos dados publicados | `reverterRegra`, `reverterAtualizacao(12)`, `reverterReferencia(11)` sobre o driver real | Regra v1 e 3.827 marcas retiradas; 19 linhas restauradas e o lote 12 retirado; lote 11 e 11.900 correspondências retirados. Ocorrências só por município voltaram a 252. **Continuam no destino** (não há função de reversão: tabelas somente inserção): lotes 6 a 10, avaliações do MMA, licenças, regras e tratamentos, nomes e associações do lote 10 |

**Consequência para a recuperação no Supabase:**
- antes da etapa 7, a reversão estrutural (até a 8) é suficiente e foi ensaiada;
- depois da etapa 7, as funções de reversão de dados existem e funcionam com o PostgreSQL real, mas usam `delete` e desligam o gatilho "somente inserção" dentro da transação: **a guarda do adaptador as recusa**, e no Supabase exigiriam procedimento próprio e autorização. O retorno completo ao estado anterior só é possível a partir do backup da etapa 1, com uma restauração no Supabase que **continua não implementada**.

## 7. Guarda das cópias (Etapa 4, 11/12/2026)

Procedimento completo (B0–B8) e critérios de validação (V1–V7) e de restauração comprovada (N1–N4): `docs/infra/ETAPA4_REVISAO_DECISOES.md`. Controles locais: `docs/infra/ETAPA4_CONTROLES_LOCAIS.md`.

- **Os backups contêm coordenadas precisas de espécies sensíveis.** Ficam fora do repositório e de qualquer pasta sincronizada, nunca no GitHub, em nuvem, e-mail ou chat.
- **Git (D11):** o `.gitignore` recusa `*.dump`, `*.backup`, `*.ndjson`, `*.ndjson.gz`, `papeis.sql`, `.pgpass`, `pgpass.conf` e as pastas `bem-te-vi-backups*/`, `backup-*/` e `supabase-*/`.
  - Isso só barra um caminho errado; a pasta certa continua sendo **fora** do repositório.
  - `git add -f` ainda forçaria a inclusão: nunca usar com esses arquivos.
- **Cifragem (D7):** o disco C: está **sem BitLocker** (11/12). Solução definida em `docs/infra/ETAPA4_D7_CIFRAGEM.md`:
  - **BitLocker no disco inteiro** antes de qualquer cópia real; é a única opção que cobre também o PostgreSQL descartável, o `%TEMP%` e o `pagefile.sys`;
  - **`gpg` AES-256** para a guarda;
  - **descarte pela destruição da chave**: em SSD, sobrescrever não garante apagamento.
  - Requisitos do responsável (autorização da administração da máquina, chave de recuperação, frase-senha) na seção 3 daquele documento.
- **Um backup só é considerado válido com as evidências V1–V7**, nunca apenas porque o arquivo foi gerado.

## 8. Procedimento consolidado e ensaio de restauração (Etapa 4, D3 e D5, 11/12/2026)

Detalhes, comandos e evidências: `docs/infra/ETAPA4_ENSAIO_RESTAURACAO.md`. Teste reproduzível: `tests/postgres/restauracao-etapa4.test.mjs` (só dados sintéticos). Evidências: `docs/infra/ENSAIO_RESTAURACAO_ETAPA4.json`.

**Backup (D3):** duas cópias independentes do mesmo estado:
- o backup próprio (`executar-etapa.mjs backup`: NDJSON, manifesto com contagem, MD5 e SHA-256);
- o `pg_dump` 17.11 em formato custom de `protegido`, `publico` e `supabase_migrations`, mais `pg_dumpall --roles-only --no-role-passwords`.

Com TLS `verify-full`; a senha só no ambiente do processo.

**Validação (V1–V7), ensaiada com sucesso:**

| # | Evidência | Ensaio sintético |
|---|---|---|
| V1 | SHA-256 de cada arquivo = manifesto | 19 de 19 |
| V2 | Restauração isolada do backup próprio sem problemas | `problemas` vazio, 28 FKs |
| V3 | `pg_restore --exit-on-error --single-transaction` num banco novo | concluído |
| V4 | Contagem e MD5 de cada tabela da cópia do `pg_dump` = manifesto do backup próprio (mesma ferramenta e mesma expressão) | 19 de 19 iguais; registro de migrações igual |
| V5 | Estrutura igual (colunas, restrições, índices, views, funções, gatilhos, RLS, privilégios); sequências iguais | igual |
| V6 | Contagens das 13 views públicas pelo papel do site | iguais |
| V7 | Rotas da API pelo papel do site | mesmo padrão (1–8: busca e perfil 500; demais 200) |

**Retorno ao estado anterior (D5, N4), ensaiado com sucesso numa cópia migrada (9–19) e publicada:**
- **`pg_restore --clean --if-exists --single-transaction` não serve.** Ele só remove o que está no dump, e os objetos das migrações 9–19 dependem dos que seriam removidos. Falhou com `cannot drop constraint nome_popular_recebido_pkey … because other objects depend on it`; a transação foi desfeita e a cópia ficou intacta.
- **Procedimento correto**, numa transação só (`psql --single-transaction -v ON_ERROR_STOP=1`):
  1. `drop schema … cascade` de `protegido`, `publico` e `supabase_migrations`;
  2. o dump convertido em SQL por `pg_restore --file`;
  3. `supabase/reversao/20261118180000.reverter.sql` (devolve o `USAGE` de `bemtevi_leitura` em `extensions`, que fica fora do dump e que a migração 9 revoga).
- **Resultado:** tabelas (MD5), registro de migrações (8), estrutura, sequências, privilégio em `extensions`, contagens públicas e rotas **idênticos** ao estado do backup.

**Cifragem:** `gpg` 2.4.9 (Git Bash) com AES-256 simétrico, testado em ida e volta (SHA-256 igual, nenhum texto aberto no arquivo cifrado). **Bloqueio:** o disco C: está sem BitLocker. Gerar ou conferir cópias **reais** fica suspenso até a decisão D7, porque as conferências B3–B7 exigem a cópia aberta durante o uso. O critério de fechamento do D7 (BitLocker ativo em 100%, com chave e frase-senha sob custódia) e o procedimento operacional (pasta de trabalho, guarda em `.tar.gpg`, limpeza B8, retenção e descarte) estão em `docs/infra/ETAPA4_D7_CIFRAGEM.md`.
