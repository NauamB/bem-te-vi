# Etapa 4: revisão das decisões de segurança e recuperação

**Data:** 11/12/2026. **Natureza:** só leitura e análise local.
- **Nenhuma conexão com o Supabase**, nenhum backup remoto, nenhuma migração ou publicação.
- Nenhuma credencial alterada. O adaptador e o publicador **não** foram alterados. Nenhuma migração 20. Sem commit, push ou deploy.
- As únicas verificações feitas nesta revisão foram locais e só de leitura: catálogo do Git, pastas do Windows e registro de pastas do usuário (seção 4.2).

**Convenção:** [F] verificado; [D] documentação oficial do Supabase (consultada em 11/12); [H] estimativa; [R] recomendação.

**Atualização (11/12, controles locais):** com autorização do responsável, D1, D2 e D11 foram aplicados localmente; D10 e D7 foram investigados. O resultado está em `ETAPA4_CONTROLES_LOCAIS.md`.
- **A1 (troca da senha do `postgres`) muda de situação:** a senha atual **difere** da exposta em 02/12 (comparação local; nada impresso).
- **D7 ganha um fato:** o disco C: está **sem BitLocker**.

**Correção (11/12, ensaio de restauração, `ETAPA4_ENSAIO_RESTAURACAO.md`):** D3 e D5 foram ensaiados com dados sintéticos (8 de 8).
- O `pg_restore --clean --if-exists` previsto para o cenário B e para o B7 **falha** e foi substituído: remover os três schemas, restaurar o dump em SQL e reaplicar a reversão da 9, numa transação.
- A cópia real continua bloqueada até D7 (cifragem).

**D7 (11/12, `ETAPA4_D7_CIFRAGEM.md`):** a recomendação é o **BitLocker no disco inteiro** (TPM 2.0 pronto; a máquina pertence a um domínio corporativo, então a ativação depende da administração dela), com `gpg` AES-256 para a guarda e descarte pela destruição da chave. O D7 fecha com os requisitos R-1 a R-4 registrados e o BitLocker confirmado em 100%.

O texto abaixo é o da revisão original.

**Documentos lidos:**
- `docs/infra/ETAPA4_PLANO_SEGURANCA_PUBLICACAO.md` (lido na íntegra nesta revisão, 384 linhas)
- `docs/infra/ETAPA4_DIAGNOSTICO.md` e `docs/infra/ETAPA4_PREPARACAO_LOCAL.md` (inalterados desde 09/12; lidos na íntegra nesta sessão)
- `docs/infra/ETAPA4_PREVALIDACAO_REMOTA.md`, `docs/infra/ETAPA4_MEDICAO_PUBLICACAO.md`, `docs/infra/TEMPOS_ETAPA4.json`, `docs/infra/MEDICAO_PUBLICACAO_ETAPA4.json` (produzidos nesta sessão)
- Também conferidos:
  - `scripts/banco/adaptador-remoto.mjs` (linhas 40–62: `LIMITES`, `preambulo`, guarda);
  - `scripts/banco/executar-etapa.mjs` (`foraDoRepositorio`);
  - `scripts/auditoria/prontidao.mjs`;
  - `tests/postgres/prontidao.test.mjs`, `tests/postgres/bloqueios-e-tempos.test.mjs` e `tests/postgres/adaptador-real.test.mjs`;
  - `docs/operacao/BLOQUEIOS_E_TEMPOS.md`, `PLANO_OPERACIONAL.md` e `CHECKLIST_EXECUCAO_REMOTA.md`.

**Estrutura:**
- Parte 1: reprodução integral do plano.
- Parte 2: revisão de D1–D10, com duas decisões novas.
- Parte 3: como funcionam backup, verificação, restauração, ensaio e retorno.
- Parte 4: segurança.
- Parte 5: proposta do D2.
- Parte 6: tabela de aprovações humanas.

---

## Parte 1 — Reprodução integral

O texto abaixo foi **extraído literalmente** de `ETAPA4_PLANO_SEGURANCA_PUBLICACAO.md`; só o nível dos títulos foi rebaixado para caber neste documento. As referências internas ("seção 1.4", "2.4", "5.2"…) são as do plano. Os comentários e as correções desta revisão estão nas partes 2 a 5, **não** no texto reproduzido.

### 1.1 Seção 7 do plano: decisões D1 a D10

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

### 1.2 Seção 2.4 do plano: procedimentos B0 a B8 e cenários de recuperação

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

### 1.3 Seção 6 do plano: sequência R0 a R9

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

### 1.4 Seção 5 do plano: critérios de aprovação e interrupção

#### 5.1 Gerais (valem em toda etapa remota)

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

#### 5.2 Tempo

| Medida | Aprovado | Interromper |
|---|---|---|
| Consulta de prontidão do índice no R0 (no dia da janela) | ≤ 7,0 s (maior medida de 11/12, 6,5 s, + 8%) | > 7,0 s (a estimativa × 2 passaria de ~52 s) ou > 8 s em qualquer repetição |
| Cada migração pesada (10, 12, 14, 18, 19) | ≤ 30 s | > 40 s (o próximo passo arriscaria o limite de 60 s; parar e medir de novo) |
| Total de R3–R5 | ≤ 3 min | > 5 min |
| Publicação (R7) | dentro do `transaction_timeout` decidido em D2, com folga ≥ 1,5× | estimativa medida localmente × 1,5 acima do limite: não iniciar |

Os critérios de **recuperação** estão na coluna "Se falhar" da sequência (1.3) e na tabela "Cenários de recuperação no Supabase" (1.2).

---

## Parte 2 — Revisão técnica das decisões

Ordem: recomendação; justificativa técnica; risco; consequência de aprovar ou rejeitar; autorização. Duas decisões novas (D11 e D12) surgiram nesta revisão.

### D1 — Critério de prontidão do índice (constante 6,5 → 3,75; R0 com "índice ≤ 7,0 s")

| Item | Conteúdo |
|---|---|
| Recomendação | **Aprovar, com um ajuste:** criar uma constante própria para o critério (`RAZAO_CRITERIO_12_14 = 3,75`) e manter a 6,5 só como teto do teste local (`tests/postgres/prontidao.test.mjs:44`, que compara a razão medida **na máquina local** com a constante) |
| Justificativa | Três rodadas controladas, com variação abaixo de 3%: maior razão migração ÷ consulta = **3,13** (`TEMPOS_ETAPA4.json`). 3,75 = +20%. Com a consulta remota de 5,9–6,5 s, a maior migração fica em ~20–24 s, contra 60 s por instrução. O valor 6,5 vinha de medidas de 03/12 com a máquina sob carga (3,2–5,4) |
| Risco | (a) A construção do índice no Supabase pode escalar pior que a consulta: o `maintenance_work_mem` lá é de 32 MB, e a construção grava arquivos temporários. (b) Se a constante única fosse reduzida, o teste local poderia falhar sem motivo com a máquina carregada (já se mediu 5,4). **Mitigação:** critérios por migração (5.2: parar se uma migração passar de 40 s) e `statement_timeout` de 60 s, que desfaz a transação sozinho |
| Se aprovar | O R0 passa a ser aprovável com a medida atual (6,5 s × 3,75 × 2 = 49 s < 60 s) sem mexer em nenhum limite |
| Se rejeitar | O R0 continua reprovado (76 s), e a janela não pode começar. Restariam alternativas piores: subir o `statement_timeout` das migrações, aumentar o `work_mem` (sem ensaio) ou contratar o Pro para ganhar CPU (ganho não medido) |
| Autorização | **Sim**: mudança de critério e de código (`prontidao.mjs`, teste, documentos), só local, com teste no PostgreSQL descartável. Não é operação remota |

### D2 — Limite de tempo da publicação

| Item | Conteúdo |
|---|---|
| Recomendação | **Aprovar 240 s só para o `transaction_timeout` da função `publicacao`**, mantendo instrução 60 s, bloqueio 3 s e ociosidade 5 s. Detalhes e proposta de código na **Parte 5** |
| Justificativa | Medido (`ETAPA4_MEDICAO_PUBLICACAO.md`): 22,84 MB enviados, 156 idas e voltas, 9,0 s locais. Estimativa no Supabase de 42–87 s. Com 90 s, a folga de 2× só existe com envio ≥ 50 Mbit/s; com 240 s, ≥ 2,2× em todos os cenários de F = 3,8 |
| Risco | Uma transação presa duraria até 4 min. Mitigação: ociosidade de 5 s e instrução de 60 s continuam; as inserções não bloqueiam a leitura do site; o único bloqueio da busca, o REFRESH (~24 s), é igual com qualquer limite |
| Se aprovar | Uma linha de código e dois testes (Parte 5); o R7 passa a ter folga independente da rede do dia |
| Se rejeitar | O R7 só pode começar com uma estimativa ≤ 60 s no dia (5.2): exige envio de ~20 Mbit/s ou mais a 45 ms. Em rede mais lenta, a publicação seria adiada, ou estouraria e seria desfeita, perdendo a janela |
| Autorização | **Sim**: mudança no adaptador (código de escrita remota), com teste e registro da decisão |

### D3 — Caminho de backup

| Item | Conteúdo |
|---|---|
| Recomendação | **Alternativa 1:** backup próprio (B1) + `pg_dump` 17.11 (B2), as duas cópias conferidas uma contra a outra (B5). Pro só se o responsável quiser, além disso, um retorno gerido pelo Supabase |
| Justificativa | O plano Free **não tem backup automático** [D]. As duas ferramentas já existem na versão certa (17.11) e não exigem Docker. A conferência cruzada por MD5 entre duas ferramentas independentes detecta exportação incompleta, que um único arquivo gerado não detectaria |
| Risco | As cópias ficam **sob nossa guarda** e contêm coordenadas precisas (Parte 4). Restaurar **no** Supabase não está provado (só no descartável) |
| Se aprovar | R1 e R2 podem ser autorizados depois de D7, D11 e D12 |
| Se rejeitar (Pro) | ~US$ 25/mês; backup só diário (é preciso esperar um, tirado depois da contratação); restaurar tira o projeto do ar e substitui o banco inteiro; a troca de computação (Nano → Micro) causa indisponibilidade de duração não informada; a senha do `bemtevi_site` precisaria ser refeita depois de restaurar. **Não substitui** a conferência própria |
| Autorização | **Sim**: a escolha do caminho e, depois, cada execução (R1 é leitura remota com cópia de dados reais) |

### D4 — CLI do Supabase e Docker

| Item | Conteúdo |
|---|---|
| Recomendação | **Não instalar agora** |
| Justificativa | O `supabase db dump` é um `pg_dump` em contêiner com exclusões [D]; o `pg_dump` 17.11 direto cobre o mesmo, com os schemas explícitos. A CLI só é útil no cenário C (restaurar num projeto novo pelo procedimento oficial) |
| Risco | Rejeitar a instalação deixa o cenário C sem ferramenta pronta; o `psql` 17.11 está instalado e executa o mesmo comando de restauração da documentação |
| Se aprovar a instalação | Software novo nesta máquina (Docker Desktop exige virtualização e, possivelmente, permissão da TI); nenhum ganho de segurança |
| Autorização | Só se o responsável quiser o cenário C como plano de retorno principal |

### D5 — Caminho de retorno depois da publicação

| Item | Conteúdo |
|---|---|
| Recomendação | **Retorno pelo cenário B** (`pg_restore --clean` só de `protegido`, `publico` e `supabase_migrations`, a partir do `bemtevi.dump` do B2), **ensaiado no B7** antes da janela. Regra: **o R7 não começa sem o B7 aprovado** |
| Justificativa | Antes do R7, a reversão estrutural basta (ensaiada). Depois do R7, as funções de reversão de dados usam `delete` e são recusadas pela guarda (por desenho); o Supabase Free não tem backup automático. Sem B7, não existe retorno comprovado depois da publicação |
| Risco | O cenário B é **destrutivo** em produção: apaga e recria os dois schemas. Se o próprio `pg_restore` falhar no meio sem `--single-transaction`, o banco fica parcial. **Exigir `--single-transaction`** (tudo ou nada). Também exige `postgres` (dono) e uma janela com o site em erro durante a restauração |
| Se aprovar | Fica definido um retorno testado. A decisão de **usá-lo** em produção continua sendo uma autorização própria, no momento |
| Se rejeitar | Depois do R7, só restaria corrigir para a frente ou reconstruir o projeto (cenário C). Não recomendado |
| Autorização | **Sim**, duas vezes: aprovar o caminho agora e autorizar a execução, se um dia for necessária |

### D6 — Ensaio sobre a cópia real (B6)

| Item | Conteúdo |
|---|---|
| Recomendação | **Executar**, no PostgreSQL descartável, a partir do `bemtevi.dump` restaurado no B4 |
| Justificativa | Todos os ensaios até agora usaram um banco **montado a partir do local** que reproduz as contagens do remoto, mas não é o remoto. O B6 é o único teste das migrações 9–19 e da publicação "ligados" sobre o estado **exato** do Supabase: detecta divergências que a reconciliação recusaria no dia (por exemplo, `criado_em` de uma fonte) |
| Risco | Dados reais sensíveis no disco local, dentro do cluster descartável (Parte 4, F5); o ensaio precisa de limpeza comprovada (B8) |
| Se aprovar | Os critérios de tempo e espaço do R3–R7 passam a ter base real |
| Se rejeitar | A primeira execução sobre o estado real seria a produção |
| Autorização | **Sim**: uso local de cópia real (depende do D12) |

### D7 — Local, proteção e retenção dos backups

| Item | Conteúdo |
|---|---|
| Recomendação | Pasta **local**, fora do repositório e de qualquer sincronização (ex.: `%USERPROFILE%\bem-te-vi-backups\supabase-AAAAMMDD`), em disco **cifrado** (BitLocker confirmado pelo responsável) **ou** num arquivo cifrado (AES-256) com senha no gerenciador de senhas. Retenção até o R8 aprovado + 30 dias; descarte com registro (data, SHA-256 do que foi apagado) |
| Justificativa | O backup tem coordenadas precisas de espécies sensíveis e ocorrências que o site só publica generalizadas. [F] OneDrive configurado nesta máquina, mas `Downloads`, `Documentos` e `Área de trabalho` **não** são sincronizados; estado do BitLocker **não verificável** sem elevação |
| Risco | Vazamento de localização de espécies ameaçadas; cópia levada por sincronização, backup corporativo, e-mail ou chat |
| Se aprovar | Requisito cumprido para autorizar o R1 |
| Se rejeitar | **O R1 não pode ser autorizado** (exigência desta tarefa) |
| Autorização | **Sim**: o responsável define o local, confirma a cifragem e assume a guarda |

### D8 — Janela e aviso público

| Item | Conteúdo |
|---|---|
| Recomendação | Uma janela fora do horário de uso para R3–R5 (~2 min de execução; ~20 min com as conferências), e o R7 na mesma janela ou numa segunda, **antes** de qualquer deploy. Aviso público dispensável: a busca e o perfil já respondem 500 hoje |
| Justificativa | Entre o fim do R3 e o fim do R4, o código atual quebra o perfil; terminar R3–R5 juntos minimiza o tempo em estado intermediário |
| Risco | Janela interrompida no meio (rede, energia): cada transação é atômica, e a reversão estrutural até a 8 está ensaiada |
| Se rejeitar a janela única | Mais tempo com o perfil quebrado entre etapas |
| Autorização | **Sim**: data, hora e quem acompanha |

### D9 — Etapa 6A (papéis mínimos), aprovada condicionalmente

| Item | Conteúdo |
|---|---|
| Recomendação | **Manter a aprovação condicional, mas tirar a 6A da janela principal:** publicar no R7 com o `postgres` e a guarda do adaptador, e aplicar a 6A numa janela própria **depois do R8**, seguida da troca da senha do `postgres` |
| Justificativa | P1–P6 conferem [F]. Os gatilhos de evento do Supabase não são SECURITY DEFINER e têm EXECUTE público [F]; devem funcionar com `bemtevi_dono` [H]. Mas o P7 (login de papel próprio pelo pooler) **só pode ser testado criando papéis em produção**. Juntar isso à janela de migração e publicação concentra riscos sem necessidade: a guarda do adaptador já limita a publicação a inserções e aos dois `UPDATE` fixos |
| Risco | Durante a janela, a separação de privilégios é **só de código** (já é assim hoje) |
| Se aprovar como proposto no plano (6A no R6) | Mais um ponto de falha no meio da janela, com reversão da proposta ensaiada |
| Se rejeitar a 6A | O `postgres` continua sendo a credencial de todas as operações; trocar a senha depois de cada janela |
| Autorização | **Sim**: criação de papéis remotos (autorização própria, na janela da 6A) |

### D10 — Trocar a senha do `bemtevi_site`

| Item | Conteúdo |
|---|---|
| Recomendação | **Não agora** |
| Justificativa | Não houve exposição dessa senha. Trocá-la é uma escrita no banco (`alter role`), exige atualizar a Vercel e fazer novo deploy: mexe na produção sem ganho de segurança |
| Risco | Nenhum novo |
| Se aprovar | Operação remota extra, com o site fora do ar até o deploy com a senha nova |
| Autorização | Só se o responsável quiser |

### D11 (nova) — Proteção do repositório contra arquivos de backup

| Item | Conteúdo |
|---|---|
| Recomendação | **Acrescentar ao `.gitignore`**: `*.dump`, `*.ndjson`, `papeis.sql`, `.pgpass`, e as pastas `bem-te-vi-backups*/`, `backup-*/` e `supabase-*/`. Conferir com `git status` antes de qualquer commit |
| Justificativa | [F] Hoje o `.gitignore` **não** ignora nenhum desses nomes (testado com `git check-ignore` em `x.dump`, `papeis.sql`, `backup/manifesto.json`, `bemtevi-backup/tabela.ndjson`, `dados/x.ndjson`). O remoto é o GitHub. O `executar-etapa.mjs` recusa pastas dentro do repositório (`foraDoRepositorio`), **mas o `pg_dump` (B2) não tem essa guarda**: um caminho relativo errado gravaria o dump dentro do projeto |
| Risco | Baixo. [F] Os padrões propostos **não** atingem nenhum arquivo existente. Padrões genéricos foram evitados: `manifesto.json` atingiria `tests/banco/fixtures/*/manifesto.json`, e `backup*` atingiria `scripts/banco/backup.mjs` |
| Se rejeitar | A proteção contra um commit acidental de dados sensíveis depende só da atenção humana |
| Autorização | **Sim**: mudança no repositório (sem commit até autorização) |

### D12 (nova) — Autorização da cópia real do Supabase

| Item | Conteúdo |
|---|---|
| Recomendação | Autorizar o R1 **somente** depois de: senha do `postgres` trocada (checklist 3.3); D7 definido e cifragem confirmada; D11 aplicado; D3 aprovado |
| Justificativa | Exigência desta tarefa: a cópia real só depois de definido o armazenamento seguro e obtida a autorização |
| Autorização | **Sim**: autorização expressa, por escrito, com data |

---

## Parte 3 — Como funcionam backup, verificação, restauração, ensaio e retorno (B0–B8)

### 3.1 Fluxo

| Momento | Passos | O que produz | Onde |
|---|---|---|---|
| Preparação | **B0** | Pasta segura definida; retenção e descarte | local (D7) |
| Cópia (R1) | **B1** backup próprio; **B2** `pg_dump` custom + papéis sem senha | Duas cópias independentes do mesmo estado, com SHA-256 | só leitura no Supabase → pasta do B0 |
| Verificação (R2) | **B3** conferência do backup próprio (PGlite isolado); **B5** conferência cruzada | Lista `problemas` vazia; MD5 iguais | local |
| Restauração (R2) | **B4** `pg_restore` no PostgreSQL 17 descartável | Banco igual ao Supabase de antes da janela | local |
| Ensaio em cópia | **B6** migrações 9–19 + publicação "ligados" sobre a cópia restaurada | Tempos, tamanhos e reconciliação sobre o estado real | local |
| Retorno | **B7** restaurar o `bemtevi.dump` **sobre** a cópia já migrada e publicada; conferir contra o B1 | Prova de que o cenário B volta ao estado de antes | local |
| Limpeza | **B8** apagar os bancos do ensaio; manter as cópias pela retenção | Registro da limpeza | local |

### 3.2 Backup (B1, B2)

- **B1** usa `executar-etapa.mjs backup`:
  - um snapshot `repeatable read, read only`, em UTC, com `row_security = off` (se o papel não ignorar o RLS, **falha** em vez de exportar vazio);
  - grava um NDJSON por tabela de `protegido`, o registro de migrações, a estrutura e o `manifesto.json` (contagem, MD5 no banco, SHA-256 de cada arquivo);
  - **recusa pasta dentro do repositório**.
- **B2** usa o `pg_dump` 17.11 (mesma versão do servidor) em formato custom, com `protegido`, `publico` e `supabase_migrations`, mais `pg_dumpall --roles-only --no-role-passwords`.
  - A senha vai por `PGPASSFILE` (fora do repositório, apagado depois) e nunca na linha de comando.
  - O `pg_dump` **não** tem guarda de pasta: usar caminho absoluto na pasta do B0 e conferir com `git status` (D11).
- Os dois rodam **sem escrita** no Supabase e com locks só de leitura: não bloqueiam o site.

### 3.3 Verificação de integridade: o que conta como "validado"

**Um arquivo gerado não é um backup validado.** O backup só conta como validado com **todas** as evidências abaixo, registradas no relatório da janela:

| # | Evidência | Passo |
|---|---|---|
| V1 | SHA-256 de cada arquivo igual ao do manifesto (arquivo íntegro e completo) | B3 |
| V2 | Restauração do backup próprio num PGlite isolado com `problemas` vazio: contagem e MD5 de cada tabela, todas as chaves estrangeiras, estrutura, contagens das views, SHA-256 das migrações | B3 |
| V3 | `pg_restore --exit-on-error --single-transaction` concluído num PostgreSQL 17 novo | B4 |
| V4 | Contagem e MD5 de cada tabela de `protegido` na cópia do `pg_dump` **iguais** aos do manifesto do B1 (duas ferramentas, mesmo estado) | B5 |
| V5 | Estrutura (`estrutura.mjs`) da cópia do `pg_dump` igual à do backup próprio | B5 |
| V6 | Contagens públicas iguais às do R0 do mesmo dia (37.959 ocorrências; 60.154 espécies; 18.232 nomes; 119 conjuntos; lotes 1–5) | B5 |
| V7 | Rotas da API sobre a cópia com o papel do site: mesmo padrão do remoto | B5 |

Qualquer divergência: o backup **não** é aceito, o R2 é reprovado e o R1 é repetido.

### 3.4 Restauração comprovada

| Nível | O que prova | Passo |
|---|---|---|
| N1 | O backup próprio reconstrói os dados com integridade | B3 (V1–V2) |
| N2 | O `pg_dump` reconstrói o banco inteiro (estrutura, RLS, concessões, views, funções) | B4–B5 (V3–V7) |
| N3 | A cópia restaurada aceita as migrações 9–19 e a publicação, com os mesmos resultados esperados | B6 |
| N4 | **O retorno funciona:** sobre a cópia migrada e publicada, o `pg_restore --clean --single-transaction` volta ao estado do B1 (MD5 iguais ao manifesto) | B7 |

**Exigência:** N1, N2 e N4 aprovados antes do R3; N3 antes do R7. A restauração **no próprio Supabase** só fica comprovada no descartável. Executá-la em produção (cenário B) é sempre uma autorização própria.

### 3.5 Retorno ao estado anterior, por momento

| Momento da falha | Retorno | Comprovação |
|---|---|---|
| Dentro de qualquer transação | Automático (desfeita) | Testado (`bloqueios-e-tempos.test.mjs`) |
| Depois de R3/R4/R5, antes do R7 | Reversão estrutural até a 8 (`supabase/reversao/`) | Ensaiada (estrutura idêntica) |
| Depois do R7 | Cenário B (D5): `pg_restore --clean --if-exists --single-transaction` dos três schemas a partir do B2 | Só depois do B7 (N4) |
| Perda do projeto | Cenário C: projeto novo, procedimento oficial [D] | Não ensaiado (D4) |

### 3.6 Ajustes de segurança propostos para B0–B8

Não alteram o plano sem aprovação; dependem de D7 e D11.

- **B0:** acrescentar a confirmação da cifragem do disco ou de arquivo cifrado, e um registro de custódia (quem, onde, até quando).
- **B2:** caminho absoluto na pasta do B0; `PGPASSFILE` fora do repositório, apagado ao fim; `git status` limpo depois.
- **B4–B7:** a cópia real fica no diretório de dados do cluster descartável (`%LOCALAPPDATA%\bemtevi-pg-teste\dados`). Nenhum comando pode imprimir linhas: só contagens, MD5 e tempos.
- **B8:**
  - `drop database … with (force)` de todos os bancos do ensaio, seguido de `CHECKPOINT`;
  - conferir que não restou nenhum banco `bemtevi_*`;
  - apagar as cópias em `%TEMP%` (`bemtevi-*`);
  - de preferência, **recriar o cluster descartável** (apagar a pasta `dados` e rodar `initdb`), porque os arquivos de WAL podem conter páginas com os dados por algum tempo.

---

## Parte 4 — Segurança

### 4.1 Exigências e controles

| Exigência | Controle no plano | Situação |
|---|---|---|
| Os backups contêm coordenadas precisas de espécies sensíveis | B0/D7: pasta local cifrada, fora do repositório e de sincronização; nenhum comando imprime linhas; retenção e descarte registrados | Depende de D7 (cifragem a confirmar) |
| Nenhum backup no GitHub nem em armazenamento público | `foraDoRepositorio` no B1; **D11** (`.gitignore`) para o B2; `git status` limpo antes de qualquer commit; nada em nuvem, e-mail ou chat | **Lacuna encontrada:** o `.gitignore` não cobre hoje (D11) |
| A senha administrativa exposta precisa ser substituída | Checklist 3.3 do plano, **antes de qualquer etapa remota** (inclusive o R0 do dia da janela) | **Pendente** (ação do responsável) |
| Cópia real só depois de armazenamento seguro e autorização | **D12**: R1 condicionado a senha trocada + D7 + D11 + D3 | Pendente |
| Não presumir backup validado só porque o arquivo existe | Critérios V1–V7 (Parte 3.3): só vale com todas as evidências | Definido |
| A restauração precisa ser comprovada | Níveis N1–N4 (Parte 3.4); N1, N2 e N4 antes do R3; N3 antes do R7 | Definido |

### 4.2 Constatações locais desta revisão [F]

| # | Constatação | Consequência |
|---|---|---|
| F1 | `.gitignore` não ignora `*.dump`, `*.ndjson`, `papeis.sql` nem pastas de backup (teste com `git check-ignore`); o `origin` é `github.com/NauamB/bem-te-vi` | D11 |
| F2 | OneDrive configurado (`%OneDrive%` = `C:\Users\…\OneDrive`), mas `Downloads`, `Documentos` e `Área de trabalho` apontam para pastas locais (registro de pastas do usuário) | Pastas fora do OneDrive servem; nunca usar `C:\Users\…\OneDrive\…` |
| F3 | Estado do BitLocker **não verificável** sem elevação ("Acesso negado") | O responsável confirma (`manage-bde -status C:` como administrador) ou usa arquivo cifrado (D7) |
| F4 | `executar-etapa.mjs` recusa pastas dentro do repositório; o `pg_dump` (B2) não | Caminho absoluto + D11 + `git status` |
| F5 | Depois de B4–B7, a cópia real fica no diretório de dados do cluster descartável, inclusive em WAL | B8 reforçado: apagar bancos, `CHECKPOINT`, e de preferência recriar o cluster |
| F6 | Já existe `%USERPROFILE%\Downloads\bem-te-vi-backups` com cópias do **banco local** (07/12), que também têm coordenadas precisas | Incluir no registro de custódia e na política de descarte (D7) |
| F7 | O valor antigo da senha está no histórico de uma sessão anterior do Claude Code (`~/.claude/projects/…`), em texto | Fica sem valor depois da troca; apagar esse histórico é opcional |

### 4.3 Regras de manuseio durante R1–R2 e B4–B8

1. Nenhum comando imprime linhas de dados nem strings de conexão: só contagens, MD5, SHA-256, tempos e tamanhos (como fazem as ferramentas atuais).
2. Nada de backup em e-mail, chat (inclusive com o assistente), nuvem, pendrive não cifrado ou pasta compartilhada.
3. Arquivos de evidência que entram no repositório (`docs/infra/*.json`) passam pela mesma conferência desta sessão: nenhuma coordenada, nenhuma credencial.
4. Se a máquina for institucional, o responsável confirma que nenhum agente de backup corporativo copia a pasta escolhida.

---

## Parte 5 — D2: alteração recomendada (não aplicada)

### 5.1 Fundamento medido

| Medida (`ETAPA4_MEDICAO_PUBLICACAO.md`) | Valor |
|---|---|
| Volume enviado dentro da transação | 22.838.486 B = 22,84 MB (21,78 MiB) |
| Inserções / alterações / exclusões | 79.044 linhas em 34 comandos / 18 linhas em 2 comandos / 0 |
| Idas e voltas na transação | 156 |
| Tempo local da transação (3 rodadas) | 8,9–9,1 s, dos quais REFRESH 6,3 s |
| Estimativa no Supabase (F 3,8; latência 45 ms; envio de 5 a 100 Mbit/s) | 78,0 / 59,2 / 49,8 / 44,2 / 42,3 s |
| Folga com 90 s | 1,15× a 2,13× (≥ 2× só com envio ≥ 50 Mbit/s) |
| Folga com 240 s | 3,1× a 5,7× (pior caso extremo, F 5 + 250 ms + 5 Mbit/s: 1,99×) |
| Maior instrução (REFRESH no Supabase) | ~24 s, contra 60 s: 2,5×, **sem mudança** |

### 5.2 Alteração proposta em `scripts/banco/adaptador-remoto.mjs` (linhas 44–53)

Hoje:

```js
//   statement_timeout 60s: ~6× a maior instrução medida (índice de busca, 9,8s); transaction_timeout 90s: lock + instrução
//   com folga; idle_in_transaction 5s: cliente parado com lock forte é encerrado e a transação desfeita.
// Estourar qualquer limite desfaz a transação inteira (o grupo 15–17 continua numa só).
const ESCRITA = { lock_timeout: "3s", statement_timeout: "60s", transaction_timeout: "90s", idle_in_transaction_session_timeout: "5s" };
export const LIMITES = {
  migracao: ESCRITA,
  reversao: ESCRITA,
  publicacao: ESCRITA,
```

Proposto:

```js
//   statement_timeout 60s: ~6× a maior instrução medida (índice de busca, 9,8s); transaction_timeout 90s: lock + instrução
//   com folga; idle_in_transaction 5s: cliente parado com lock forte é encerrado e a transação desfeita.
//   Publicação (Etapa 4, decisão D2): transaction_timeout 240s. É uma transação só, com ~22,8 MB enviados, 156 idas e
//   voltas e o REFRESH do índice: 9 s locais, 42–87 s estimados no Supabase conforme a rede
//   (docs/infra/ETAPA4_MEDICAO_PUBLICACAO.md). Instrução, lock e ociosidade iguais às demais escritas.
// Estourar qualquer limite desfaz a transação inteira (o grupo 15–17 continua numa só).
const ESCRITA = { lock_timeout: "3s", statement_timeout: "60s", transaction_timeout: "90s", idle_in_transaction_session_timeout: "5s" };
export const LIMITES = {
  migracao: ESCRITA,
  reversao: ESCRITA,
  publicacao: { ...ESCRITA, transaction_timeout: "240s" },
```

Efeito:
- `preambulo("publicacao")` passa a emitir `set local transaction_timeout = '240s'`.
- A guarda (`guardaDaFuncao`, que só aceita os valores exatos do preâmbulo) aceita 240 s **só** na publicação; a migração e a reversão continuam aceitando só 90 s.
- Nenhum valor `'0'` passa a ser aceito.
- Nada muda no Supabase: é um `SET LOCAL` por transação, do cliente.

### 5.3 Testes que acompanham a mudança

| Arquivo | Teste |
|---|---|
| `tests/banco/fase20-adaptador.test.mjs` (PGlite) | O preâmbulo da publicação tem `transaction_timeout = '240s'` e mantém `statement_timeout '60s'`, `lock_timeout '3s'` e `idle_in_transaction_session_timeout '5s'`; o da migração e o da reversão continuam com `'90s'`. A guarda da publicação recusa `'90s'`, `'0'` e `'300s'`; a da migração recusa `'240s'` |
| `tests/postgres/bloqueios-e-tempos.test.mjs` (PostgreSQL 17 real) | Dentro de uma transação de publicação, `current_setting('transaction_timeout') = '4min'`, `statement_timeout = '1min'`, `lock_timeout = '3s'`, `idle_in_transaction_session_timeout = '5s'` |
| Suítes existentes | `npm run test:banco` e `tests/postgres` completas, sem regressão (inclui `adaptador-real.test.mjs:104`, que confere que a guarda só aceita os valores de `LIMITES`) |
| Medição | Repetir `medir-publicacao-etapa4.mjs` (3 rodadas) com o limite novo: mesma reconciliação e idempotência |

### 5.4 Documentos a atualizar junto

- `docs/operacao/BLOQUEIOS_E_TEMPOS.md` (linhas 55 e 70: tabela e explicação do `transaction_timeout`, com a coluna da publicação);
- `docs/operacao/PLANO_OPERACIONAL.md:17`;
- `docs/operacao/CHECKLIST_EXECUCAO_REMOTA.md` (item 0.4);
- `ETAPA4_PLANO_SEGURANCA_PUBLICACAO.md` (5.2: critério do R7 com 240 s = iniciar se a estimativa do dia for ≤ 120 s).

### 5.5 O que não muda

`statement_timeout` 60 s, `lock_timeout` 3 s, `idle_in_transaction_session_timeout` 5 s (escrita); todos os limites de migração, reversão, backup e validação; a guarda de 450 MB; a trava `EXECUCAO_REMOTA_LIBERADA = false`; o publicador.

---

## Parte 6 — Decisões e autorizações que dependem do responsável

| # | Item | Tipo | Recomendação | Pré-requisitos | Remoto? |
|---|---|---|---|---|---|
| D1 | Critério de prontidão: 3,75 (constante própria) e R0 com índice ≤ 7,0 s | Decisão + código local | Aprovar | — | Não |
| D2 | `transaction_timeout` da publicação: 90 → 240 s | Decisão + código local | Aprovar | Testes da Parte 5.3 | Não (o efeito é no R7) |
| D3 | Caminho de backup: próprio + `pg_dump` 17.11 (Pro opcional) | Decisão | Aprovar a alternativa 1 | — | Não |
| D4 | Instalar CLI do Supabase e Docker | Decisão | Não instalar | — | Não |
| D5 | Retorno pelo cenário B, ensaiado no B7; R7 só com B7 aprovado | Decisão | Aprovar | B7 | Não (decisão); sim (se usado) |
| D6 | Ensaio B6 sobre a cópia real | Decisão + autorização | Aprovar | D12, R1, R2 (B3–B5) | Não (local, dado real) |
| D7 | Pasta, cifragem, retenção e descarte dos backups | Decisão + confirmação | Definir antes do R1 | Confirmar BitLocker ou arquivo cifrado | Não |
| D8 | Data, hora e responsável pela janela; sem aviso público | Decisão | Fora do horário de uso | — | — |
| D9 | 6A condicional, numa janela própria depois do R8 | Decisão | Aprovar o adiamento | R8 aprovado | Sim (quando executada) |
| D10 | Trocar a senha do `bemtevi_site` | Decisão | Não agora | — | — |
| D11 | Padrões de backup no `.gitignore` | Decisão + código local | Aprovar | — | Não |
| D12 | Autorizar a cópia real (R1) | **Autorização expressa** | Só com os pré-requisitos | Senha trocada, D3, D7, D11 | Sim (leitura) |
| A1 | Trocar a senha do `postgres` (checklist 3.3) | Ação do responsável | Fazer antes de qualquer etapa remota | — | Sim (painel) |
| A2 | R0 do dia (pré-validação só leitura) | Autorização | — | A1 | Sim (leitura) |
| A3 | R2: B3–B5 (obrigatórios), B6–B7 com a cópia real no descartável | Autorização | — | D12, D6 | Não |
| A4 | Liberar `EXECUCAO_REMOTA_LIBERADA` só durante a janela | Autorização | — | N1, N2, N4; D1; D8 | — |
| A5 | R3, R4, R5 (migrações 9–19) | Autorização por etapa | — | A2, A3, A4 | **Sim (escrita)** |
| A6 | R7: publicação, recorte "ligados", regra v1 | Autorização | — | D2, N3, B7 aprovado | **Sim (escrita)** |
| A7 | R8 e R8b (validação e novo backup) | Autorização | — | A6 | Sim (leitura) |
| A8 | R9: commit, push e deploy na Vercel | Autorização própria | — | R8 aprovado | Sim |
| A9 | Executar o cenário B em produção, se necessário | Autorização no momento | — | B7 aprovado | **Sim (destrutivo)** |
| A10 | Contratar o Pro (se D3 incluir) | Decisão financeira | Opcional | — | Sim |
| — | Mantidas sem nova decisão | — | Recorte "ligados"; regra v1 preservada; candidatas pendentes; sem migração 20; IUCN sem publicação; Gemini não chamado | — | — |

---

## Execução desta revisão

| Tipo | Itens |
|---|---|
| Comandos (todos locais, só leitura) | `wc`, `grep`, `ls` e `sed` em documentos e código; `git check-ignore` (5 nomes de teste); `git ls-files` (padrões do D11); `git remote -v` (com a credencial mascarada); consulta de pastas do usuário no registro do Windows; `Get-BitLockerVolume` (recusado por falta de elevação) |
| Testes | Nenhum teste automatizado foi executado: nenhum código mudou nesta revisão |
| Criado | `docs/infra/ETAPA4_REVISAO_DECISOES.md` (este relatório) |
| Alterado | Nada no repositório além deste arquivo |
| Remoto | **Nenhuma operação remota:** nenhuma conexão com o Supabase, a Vercel ou o GitHub; nenhum backup, migração, publicação, alteração de credencial, papel ou permissão |
