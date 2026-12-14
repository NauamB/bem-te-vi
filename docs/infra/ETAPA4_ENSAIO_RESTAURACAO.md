# Etapa 4: procedimento de backup (D3) e ensaio de restauração e retorno (D5)

**Data:** 11/12/2026. **Natureza:** procedimento consolidado e ensaio **só local, só com dados sintéticos**.
- **Nenhuma conexão com o Supabase**, nenhum backup remoto, nenhuma cópia de dados reais.
- Nenhum banco com coordenadas precisas foi copiado.
- Os backups antigos em `Downloads` **não** foram acessados.
- Nenhum arquivo de backup no repositório: todos ficaram numa pasta temporária fora dele, apagada ao fim do ensaio.
- Nenhuma migração ou publicação no Supabase (as do ensaio rodaram só no PostgreSQL descartável); nenhuma credencial alterada; sem commit, push ou deploy. O banco local persistente não foi aberto.

**Convenção:** [F] verificado; [D] documentação oficial; [H] estimativa; [R] recomendação.

---

## 1. Resultado

| Objetivo | Resultado |
|---|---|
| **D3: procedimento de backup** | **Consolidado** (seção 2) e **ensaiado de ponta a ponta** com dados sintéticos: backup próprio + `pg_dump` 17.11, integridade, conferência cruzada e as 7 evidências V1–V7 **aprovadas** |
| **D5: restauração e retorno** | **Comprovados no PostgreSQL 17 descartável:** restauração em banco novo (N2) e **retorno ao estado anterior** a partir de uma cópia migrada (9–19) e publicada (N4) |
| **Achado 1** | **`pg_restore --clean` não serve para o retorno.** Falhou por dependências criadas pelas migrações 9–19. O procedimento correto foi definido e provado (seção 4.3) |
| **Achado 2** | O retorno precisa **reaplicar a reversão da migração 9**, porque o `USAGE` em `extensions` fica fora do dump |
| **Cifragem** | `gpg` AES-256 provado em ida e volta. **Bloqueio:** o disco está sem BitLocker; gerar ou conferir **cópias reais** fica suspenso até a decisão D7 (seção 5) |

Teste reproduzível: `tests/postgres/restauracao-etapa4.test.mjs`, **8 de 8 aprovados**. Na suíte completa do PostgreSQL: 54 de 54.

Evidências (só contagens, hashes e tempos; sem coordenadas): `docs/infra/ENSAIO_RESTAURACAO_ETAPA4.json`.

---

## 2. D3: procedimento de backup consolidado

### 2.1 Princípio

**Duas cópias independentes do mesmo estado, feitas por duas ferramentas diferentes e conferidas uma contra a outra.** Um arquivo gerado não é um backup validado: a validade vem das evidências V1–V7.

### 2.2 Passos (para a cópia real, só depois de D7 e D12)

| Passo | Comando | Onde fica |
|---|---|---|
| **B0** Pasta | Pasta fora do repositório, fora de sincronização e **cifrada** (D7) | — |
| **B1** Backup próprio | `node --use-system-ca scripts/banco/executar-etapa.mjs backup <pasta>/b1`, com `SUPABASE_BACKUP_URL` preenchida só na janela. Um snapshot `repeatable read, read only`, em UTC, com `row_security = off` (falha em vez de exportar vazio); **recusa pasta dentro do repositório** | `<pasta>/b1`: NDJSON por tabela, `manifesto.json`, `estrutura.json` |
| **B2** `pg_dump` 17.11 | Ver 2.3 | `<pasta>/b2/bemtevi.dump`, `<pasta>/b2/papeis.sql` |
| Registro | SHA-256 de `manifesto.json`, `bemtevi.dump` e `papeis.sql`, no relatório da janela | relatório |

### 2.3 Comandos do B2

Usar as ferramentas 17.11 de `%LOCALAPPDATA%\bemtevi-pg-teste\pgsql\bin`: a versão do `pg_dump` precisa ser igual ou maior que a do servidor (17.11).

```powershell
# Conexão só por variáveis do libpq; a senha NUNCA na linha de comando nem impressa (PGPASSWORD só no ambiente do
# processo, ou um PGPASSFILE fora do repositório, apagado ao fim).
$env:PGHOST="<pooler>"; $env:PGPORT="5432"; $env:PGUSER="<usuário do backup>"; $env:PGDATABASE="postgres"
$env:PGSSLMODE="verify-full"; $env:PGSSLROOTCERT="<caminho>\prod-ca-2021.crt"; $env:PGTZ="UTC"
pg_dump --format=custom --schema=protegido --schema=publico --schema=supabase_migrations --file=<pasta>\b2\bemtevi.dump
pg_dumpall --roles-only --no-role-passwords --file=<pasta>\b2\papeis.sql
pg_restore --list <pasta>\b2\bemtevi.dump   # o arquivo é legível e completo
```

- Caminho **absoluto** dentro da pasta do B0. O `pg_dump` não tem a guarda de pasta do roteiro; o `.gitignore` (D11) é a segunda barreira.
- No Supabase, o `pg_dumpall --roles-only` pode ser recusado por privilégio: registrar a limitação. Os papéis do projeto estão nas migrações.

### 2.4 Evidências V1–V7 (registro obrigatório)

| # | Evidência | Como | Critério |
|---|---|---|---|
| V1 | Arquivos íntegros | SHA-256 de cada arquivo do B1 = manifesto | Todos iguais |
| V2 | Backup próprio restaurável | `executar-etapa.mjs conferir-backup <pasta>/b1` (PGlite isolado) | `problemas` vazio |
| V3 | `pg_dump` restaurável | `pg_restore --exit-on-error --single-transaction` num banco novo do PostgreSQL descartável (pré-requisitos em 4.1) | Concluído |
| V4 | As duas cópias concordam | Manifesto da cópia restaurada (`exportarBackup`, mesma expressão de MD5) = manifesto do B1, tabela por tabela, e registro de migrações igual | Tudo igual |
| V5 | Estrutura completa | `estrutura.mjs` da cópia = `estrutura.json` do B1 (colunas, restrições, índices, views, funções, gatilhos, RLS, privilégios); sequências iguais | Igual |
| V6 | Dados públicos | Contagem de cada view de `publico` pelo papel do site = a do R0 do mesmo dia | Iguais |
| V7 | Aplicação | Rotas da API pelo papel do site sobre a cópia | Mesmo padrão do remoto |

**Qualquer divergência reprova o R2:** o backup é descartado e o R1 é repetido.

---

## 3. Ensaio: ambiente e dados

| Item | Valor |
|---|---|
| Servidor | PostgreSQL 17.11 + PostGIS 3.6.2 descartável, `127.0.0.1:54329`, TLS `verify-full` pela CA local |
| Ferramentas | `pg_dump`, `pg_dumpall`, `pg_restore`, `psql` 17.11 (do mesmo pacote); `gpg` 2.4.9 (Git para Windows) |
| Origem "como o Supabase" (S) | Migrações 1–8 registradas em `supabase_migrations.schema_migrations`; papéis `anon`, `authenticated`, `bemtevi_leitura`, `bemtevi_site` |
| Dados | **Sintéticos:** `tests/banco/fixtures/sinteticos.sql` e `etapa4-lotes.mjs`. Nomes "Sinteticus *", UF "99", municípios "99000xx", URLs `.invalid`, geometrias perto de (0°, 0°), no oceano. 19 tabelas, 68 linhas, 3 tabelas com geometria (`uf`, `municipio`, `ocorrencia`) |
| Pasta | `%TEMP%\bemtevi-restauracao-e4-*` (fora do repositório), **apagada** ao fim (conferido: 0 restantes) |
| Caminho | As ferramentas reais do projeto: `executar-etapa.mjs` (backup, conferência, migração), o adaptador (publicação), `exportarBackup` e `estrutura.mjs` |

---

## 4. Resultados do ensaio [F]

### 4.1 Backup, integridade e conferência cruzada (B1–B5)

| Passo | Resultado | Tempo |
|---|---|---|
| B1 backup próprio | 19 tabelas, 68 linhas, 8 migrações; SHA-256 do manifesto `d894e47d…b0f241`; **V1:** 19 de 19 arquivos íntegros | 0,3 s |
| B2 `pg_dump` | `pg_dump (PostgreSQL) 17.11` contra servidor 17.11 / PostGIS 3.6.2; TLS `verify-full`; 109.021 B (SHA-256 `81beb0c0…9fcc7c`). Índice: 3 schemas, 20 tabelas e 20 cargas de dados, 14 views, 2 funções, 7 gatilhos, 30 restrições e 28 FKs, 16 índices, 13 sequências com valores, **19 ROW SECURITY**, 16 ACL, 37 comentários. `papeis.sql` **sem nenhuma senha** | 0,4 s |
| B3 (**V2**) | Restauração isolada do backup próprio: `problemas` vazio, 28 FKs conferidas | 9,6 s |
| B4 (**V3**) | Banco novo com `create schema extensions; create extension postgis with schema extensions; grant usage on schema extensions to bemtevi_leitura;` e depois `pg_restore --exit-on-error --single-transaction`: **concluído** | 0,2 s |
| B5 (**V4**) | Manifesto da cópia = manifesto do B1 em **19 de 19 tabelas** (contagem e MD5, geometrias incluídas); registro de migrações igual | — |
| B5 (**V5**) | Estrutura da cópia = `estrutura.json` do B1 e = origem (`comparar` vazio); **sequências iguais** | — |
| B5 (**V6**) | Contagens das 13 views públicas pelo papel do site iguais às da origem | — |
| B5 (**V7**) | Rotas pelo papel do site iguais às da origem: busca 500, perfil 500 (esperado com 1–8), municípios, células, ocorrências, malha e fontes 200 | — |

**Pré-requisitos do banco de destino** (fora do dump; o ensaio mostrou que são necessários):
- schema `extensions` com PostGIS;
- `USAGE` de `bemtevi_leitura` em `extensions` (concedido pelas migrações 1–8);
- papéis `anon`, `authenticated`, `bemtevi_leitura` e `bemtevi_site`. Num cluster descartável novo, criá-los sem login. **Não** executar o `papeis.sql` do Supabase, que traz os papéis internos dele.

### 4.2 Ensaio sobre a cópia (B6)

| Item | Resultado |
|---|---|
| Migrações 9–19 sobre a cópia restaurada, pelo roteiro (`simular` → SHA-256 de `revisao.sql` → `executar`) | 19 registradas; 0,2 s |
| Publicação sintética pelo adaptador (recorte "ligados", lotes no formato de 6 a 12, regra v1) | 32 linhas; 0,3 s |
| Estado depois | 155 objetos em `protegido`/`publico` (eram 91); `busca_palavra` e `indice_busca` presentes; `USAGE` em `extensions` revogado (migração 9); IUCN não legível |
| Rotas | As 7 em 200 |

### 4.3 Retorno ao estado anterior (B7)

**B7a: `pg_restore --clean --if-exists --exit-on-error --single-transaction` sobre a cópia migrada e publicada.**
- Resultado: **falhou**, com `ERROR: cannot drop constraint nome_popular_recebido_pkey on table protegido.nome_popular_recebido because other objects depend on it`.
- A transação foi desfeita: a cópia continuou com 19 migrações e os objetos novos.
- **Conclusão:** o `--clean` só remove os objetos que estão no dump. As tabelas, views e funções criadas pelas migrações 9–19 dependem deles e não constam do dump. **Este caminho não serve como retorno.**

**B7b: procedimento correto (N4), numa transação só:**

```powershell
# 1. o dump vira SQL, sem conexão
pg_restore --file=<pasta>\b7\restauracao.sql <pasta>\b2\bemtevi.dump
# 2. pre.sql:
#    drop schema if exists protegido cascade;
#    drop schema if exists publico cascade;
#    drop schema if exists supabase_migrations cascade;
# 3. tudo numa transação; qualquer erro desfaz tudo
psql -X -q --single-transaction -v ON_ERROR_STOP=1 -f pre.sql -f <pasta>\b7\restauracao.sql -f supabase\reversao\20261118180000.reverter.sql
```

| Conferência depois do retorno | Resultado |
|---|---|
| Contagem e MD5 das 19 tabelas = manifesto do B1 | **iguais** |
| Registro de migrações | **8** (igual ao B1) |
| Estrutura = `estrutura.json` do B1 | **igual** |
| Sequências | **iguais** às da origem |
| Objetos em `protegido`/`publico` | **91** (igual à origem); `busca_palavra` e `indice_busca` ausentes |
| `USAGE` de `bemtevi_leitura` em `extensions` | **devolvido** pela reversão da 9 (SHA-256 do script `0084c188…fcc2`) |
| IUCN legível pelo site | não |
| Contagens das views públicas e rotas | **iguais** às da origem |
| Tempo | 0,3 s (volume sintético) |

### 4.4 Compatibilidade

| Aspecto | Resultado |
|---|---|
| PostgreSQL | `pg_dump`/`pg_restore` 17.11 contra servidor 17.11: compatível [F]. No Supabase, a mesma versão (17.11) [F, pré-validação] |
| PostGIS | Geometrias restauradas idênticas: MD5 de `uf`, `municipio` e `ocorrencia` igual [F]. O ensaio usou **3.6.2 dos dois lados**. O Supabase usa **3.3.7**: o dump guarda tipos como `extensions.geometry` e os dados em formato binário, legível por versões novas [H]. **A restauração 3.3.7 → 3.6.2 só será provada no B4 com a cópia real** |
| TLS | `verify-full` pela CA do cluster descartável [F]. No Supabase, `PGSSLROOTCERT=prod-ca-2021.crt` |
| Papéis | Dump com ACL para `bemtevi_leitura`, `anon`, `authenticated`: restaurado com os papéis criados antes [F] |

### 4.5 Considerações para executar o retorno **no Supabase** [H]

Não ensaiado no Supabase; depende de autorização própria (A9).
- O `postgres` do Supabase não é superusuário (P1). O procedimento B7b **não** usa nada que exija superusuário:
  - nem `session_replication_role`, nem `--disable-triggers`;
  - o `pg_dump` cria os gatilhos e as FKs **depois** das cargas de dados;
  - o `postgres` é dono dos schemas e tem `BYPASSRLS`.
- `drop schema … cascade` tira as views do ar durante a transação: **o site responde erro enquanto ela durar**. Com o volume real (~590 mil linhas), o tempo precisa ser medido no B6 com a cópia real. Pela restauração de 09/12 (30 s locais para 670 mil linhas) × 3,8, estimam-se alguns minutos.
- O script gerado pelo `pg_dump` desliga os limites de tempo da própria sessão (`SET statement_timeout = 0` etc.); o pooler de sessão (5432) é o caminho.
- Os gatilhos de evento do Supabase (`pgrst_ddl_watch`, `pgrst_drop_watch`) disparam no DDL e só avisam a Data API.

---

## 5. Cifragem e o bloqueio da cópia real

| Item | Resultado |
|---|---|
| `gpg` 2.4.9, AES-256 simétrico, frase aleatória de 64 caracteres num arquivo temporário (apagado), `homedir` isolado (agente encerrado ao fim) | Cifrado: 31.084 B; **nenhum texto aberto** no arquivo cifrado; decifrado com **SHA-256 igual** ao original; `pg_restore --list` lê o decifrado [F] |
| BitLocker do disco C: | **Desligado** (`ETAPA4_CONTROLES_LOCAIS.md`, seção 5). **Não se presume ativo** |

**Fechamento (11/12):** solução e procedimento em `ETAPA4_D7_CIFRAGEM.md`: BitLocker no disco inteiro + `gpg` para a guarda.

**Bloqueio documentado:**
- O `gpg` protege a cópia **em repouso**. Mas a conferência (B3–B5), o ensaio (B6) e o retorno (B7) exigem a cópia **aberta**: arquivos NDJSON, o diretório de dados do cluster descartável e as cópias temporárias do PGlite.
- Sem disco cifrado (BitLocker), ou pelo menos EFS nessas pastas, os dados reais ficariam abertos num disco sem cifragem.
- **Gerar, conferir ou restaurar cópias reais fica suspenso até a decisão D7.** O ensaio desta etapa usou só dados sintéticos, que dispensam cifragem.

---

## 6. Critérios de aprovação para a cópia real (R1 e R2)

| Nível | Exigência | Situação |
|---|---|---|
| N1 | V1 e V2 | Ensaiado com dados sintéticos |
| N2 | V3–V7 | Ensaiado com dados sintéticos |
| N3 | B6 com a cópia real: migrações 9–19 e publicação "ligados", com tempos e tamanhos medidos | Ensaiado só com dados sintéticos; **com a cópia real, depende de D7, D12 e D6** |
| N4 | B7b com a cópia real: retorno idêntico ao B1 e tempo medido | Ensaiado só com dados sintéticos; **com a cópia real, depende das mesmas decisões** |

**Regra:** N1, N2 e N4 com a cópia real aprovados antes do R3; N3 antes do R7.

---

## 7. Testes

| Verificação | Resultado |
|---|---|
| `tests/postgres/restauracao-etapa4.test.mjs` (novo) | **8 de 8:** B1, B2, B3, B4+B5, B6, B7a, B7b e a cifragem `gpg` |
| Suíte `tests/postgres` completa (10 arquivos, um de cada vez) | **54 de 54 aprovados**, 0 falhas, 0 pulados (eram 46; +8 do ensaio) |
| ESLint e TypeScript (`tsc --noEmit`) | Sem erros |

---

## 8. Arquivos

| Arquivo | Situação |
|---|---|
| `tests/postgres/restauracao-etapa4.test.mjs` | Novo: o ensaio reproduzível |
| `docs/infra/ETAPA4_ENSAIO_RESTAURACAO.md` | Novo: este relatório |
| `docs/infra/ENSAIO_RESTAURACAO_ETAPA4.json` | Novo: evidências do ensaio (dados sintéticos; só contagens, hashes e tempos) |
| `docs/operacao/BACKUP_E_RECUPERACAO.md` | Atualizado: seção 5 (restauração no Supabase; plano Free sem backup) e nova seção 8 |
| `docs/infra/ETAPA4_PLANO_SEGURANCA_PUBLICACAO.md`, `docs/infra/ETAPA4_REVISAO_DECISOES.md` | Nota de correção do cenário B (o texto original foi mantido) |

Nenhum script, migração ou credencial foi alterado.

---

## 9. Pendências para aprovação humana

| # | Decisão | Recomendação |
|---|---|---|
| 1 | **D7 — cifragem** (BitLocker no disco, ou EFS nas pastas de trabalho + `gpg` para a guarda) | **Pré-requisito de tudo que envolve a cópia real.** Preferência: BitLocker |
| 2 | **D3 — aprovar o procedimento da seção 2** (backup próprio + `pg_dump` 17.11, com V1–V7) | Aprovar |
| 3 | **D5 — aprovar o retorno da seção 4.3** (remover os 3 schemas + restaurar + reversão da 9, numa transação), em lugar do `pg_restore --clean` previsto no plano | Aprovar |
| 4 | **D12 — autorizar a cópia real (R1)**, depois de D7 | Só com D7 cumprido |
| 5 | **D6 — autorizar o B6 e o B7b com a cópia real** no PostgreSQL descartável, medindo o tempo do retorno com o volume real | Aprovar depois de D12 |
| 6 | A9 — executar o retorno no Supabase, se um dia for necessário | Decisão no momento |
