# Etapa 4: controles locais (D1, D2, D11) e investigação de D10 e D7

**Data:** 11/12/2026. **Natureza:** alterações e verificações **só locais**, autorizadas pelo responsável para D1, D2 e D11.
- **Nenhuma conexão com o Supabase**, nenhum backup remoto, nenhuma restauração, migração ou publicação.
- Nenhum papel remoto criado ou alterado; nenhuma migração 20; sem commit, push ou deploy.
- Nenhuma senha ou variável alterada; nenhum valor de credencial impresso (as verificações da seção 4 só mostram contagens e sim/não).
- Nenhum backup com coordenadas foi aberto, copiado ou movido. O banco local persistente não foi aberto.

**Convenção:** [F] verificado nesta etapa; [D] documentação oficial; [H] estimativa; [R] recomendação.

---

## 1. Resumo

| Decisão | Situação | Resultado |
|---|---|---|
| **D1** Critério de desempenho | **Aplicado** | Fator 3,75; consulta ≤ 7 s; estimativa de cada migração ≤ 40 s; estimativa × 2 < 60 s. A medida de 11/12 (5,9–6,5 s) passa a ser aprovada |
| **D2** Timeout da publicação | **Aplicado** | `transaction_timeout` 240 s **só** na publicação; instrução 60 s, lock 3 s e ociosidade 5 s mantidos; migração e reversão em 90 s. Provado no PostgreSQL 17 real |
| **D11** Proteção do Git | **Aplicado** | 10 padrões; 13 nomes de backup ignorados; 11 arquivos legítimos não ignorados; nenhum arquivo existente atingido; `git add` recusa |
| **D10** Senha do `bemtevi_site` | Investigado | Nunca exposta. **Não trocar agora** |
| **A1** Senha do `postgres` | Investigado | **A senha atual difere da exposta em 02/12:** a troca está confirmada |
| **D7** Armazenamento seguro | Investigado | **Disco C: sem BitLocker.** Alternativas avaliadas; decisão do responsável antes do R1 |

---

## 2. D1 — Critério de desempenho

### 2.1 Alteração

`scripts/auditoria/prontidao.mjs`:
- **Novas constantes:**
  - `RAZAO_CRITERIO_12_14 = 3.75`: maior razão medida em condições controladas (3,13) + 20%; `docs/infra/TEMPOS_ETAPA4.json`;
  - `LIMITE_CONSULTA_MS = 7_000`;
  - `LIMITE_MIGRACAO_MS = 40_000`.
- **Mantidas:**
  - `LIMITE_INSTRUCAO_MS = 60_000`;
  - `RAZAO_MIGRACAO_12_14 = 6.5`, agora **só** como teto da razão medida pelo teste na máquina local, que pode estar carregada (3,2–5,4 em 03/12). Separar as duas constantes evita que o teste fique instável.
- **Nova função `avaliarIndice(ms)`**, usada por `verificarProntidao`. Devolve `estimativa_migracao_12_14_ms`, `condicoes` (`consulta_ate_7s`, `migracao_ate_40s`, `estimativa_x2_abaixo_de_60s`) e `aprovado` (todas verdadeiras).
- O campo `C.prontidao.indice` de `validacao-remota.mjs` continua com `aprovado`, e ganha `fator` e `condicoes`.

### 2.2 Efeito sobre as medidas reais

| Consulta no Supabase | Estimativa (× 3,75) | × 2 | Consulta ≤ 7 s | Estimativa ≤ 40 s | × 2 < 60 s | Resultado | Pelo critério antigo (× 6,5) |
|---|---|---|---|---|---|---|---|
| 5.864 ms (pré-validação) | 21.990 ms | 43.980 | sim | sim | sim | **aprovado** | reprovado (76.232) |
| 6.501 ms (pior repetição) | 24.379 ms | 48.758 | sim | sim | sim | **aprovado** | reprovado |
| 7.001 ms | 26.254 ms | 52.508 | **não** | sim | sim | reprovado | reprovado |
| 8.000 ms | 30.000 ms | 60.000 | não | sim | **não** | reprovado | reprovado |

Com o fator 3,75, a condição que limita na prática é a da consulta (7 s). A de 40 s só pesaria acima de 10,7 s, e a de 60 s, a partir de 8 s.

O limite de **40 s por migração** também vale **durante a janela**: parar se uma migração passar de 40 s (`CHECKLIST_EXECUCAO_REMOTA.md`, 0.5; `ETAPA4_PLANO_SEGURANCA_PUBLICACAO.md`, 5.2).

### 2.3 Testes

| Arquivo | O que prova |
|---|---|
| `tests/banco/etapa4-prontidao.test.mjs` (novo, 3 testes) | Constantes; as 6 medidas reais de 11/12 aprovadas; 5.864 ms reprovaria com 6,5; fronteiras 7.000 (aprova), 7.001 (reprova pela consulta), 8.000 (reprova também pelo × 2), 11.000 (reprova nas três) |
| `tests/postgres/prontidao.test.mjs` (ajustado) | No PostgreSQL 17 real, com volume sintético: `estimativa = ms × 3,75` e `aprovado` = as três condições. A razão local continua conferida contra 6,5 (medida nesta execução: 2,7) |

---

## 3. D2 — Timeout da publicação

### 3.1 Alteração mínima

`scripts/banco/adaptador-remoto.mjs`: **uma linha de configuração** e o comentário com a justificativa.

```diff
-  publicacao: ESCRITA,
+  publicacao: { ...ESCRITA, transaction_timeout: "240s" },
```

| Limite | Migração | Reversão | **Publicação** | Backup | Validação |
|---|---|---|---|---|---|
| `lock_timeout` | 3 s | 3 s | **3 s** | 3 s | 3 s |
| `statement_timeout` | 60 s | 60 s | **60 s** | 5 min | 5 min |
| `transaction_timeout` | 90 s | 90 s | **240 s** | 30 min | 10 min |
| `idle_in_transaction_session_timeout` | 5 s | 5 s | **5 s** | 60 s | 60 s |

- O preâmbulo (`preambulo`) e a guarda (`guardaDaFuncao`) derivam de `LIMITES`. A guarda da publicação passa a aceitar `'240s'` e **só** esse valor; a da migração e a da reversão continuam aceitando só `'90s'`.
- É um `SET LOCAL` por transação, aplicado pelo cliente. **Nada muda no Supabase.**
- `publicar-dados.mjs` não foi alterado.

### 3.2 Testes

| Arquivo | Teste | O que prova |
|---|---|---|
| `tests/banco/fase20-adaptador.test.mjs` | "limites: 240s de transação só na publicação…" | `LIMITES` exatos das 5 funções; o preâmbulo da publicação tem `'240s'` e não `'90s'`; os de migração e reversão têm `'90s'` e nada com 240; instrução 60 s, lock 3 s e ociosidade 5 s nas três funções de escrita |
| idem | "limites: a guarda de cada função só aceita o seu próprio transaction_timeout…" | A publicação recusa `'90s'`, `'0'`, `'300s'` e `statement_timeout = '240s'`; a migração e a reversão recusam `'240s'` e `'0'` |
| `tests/postgres/bloqueios-e-tempos.test.mjs` | "[D2] transaction_timeout de 240s só na transação de publicação…" | No **PostgreSQL 17 real**, com o mesmo driver e o mesmo preâmbulo: publicação = `4min / 1min / 3s / 5s`; migração e reversão = `90s / 1min / 3s / 5s`; pela conexão da publicação (com a guarda) numa transação de escrita, os mesmos valores; fora da transação, `transaction_timeout = 0` (o `SET LOCAL` não vaza) |
| `tests/postgres/adaptador-real.test.mjs` | Existente | A guarda só aceita os valores de `LIMITES` (sem regressão) |

---

## 4. D10 e A1 — Credenciais

### 4.1 Onde a credencial do `bemtevi_site` é usada [F]

| Local | Uso |
|---|---|
| `lib/banco/leitura.ts` | Única leitura no site: `BANCO_LEITURA_URL`, com `import "server-only"`; recusa usuários administradores; TLS pela raiz do Supabase; transação só leitura, 8 s, `prepare: false` |
| `scripts/auditoria/consulta-remota.mjs`, `validacao-remota.mjs`, `diagnostico-conexao.mjs` | Validação só leitura (lê o `.env.local`) |
| `scripts/banco/adaptador-remoto.mjs` | Função `validacao` (recusa administrador) |
| `playwright.config.ts` | Força `BANCO_LEITURA_URL: ""` nos testes E2E (nunca usa a real) |
| `tests/banco/acesso-codigo.test.mjs` | Garante que a variável só aparece em `lib/banco/leitura.ts` no código do site |
| `.env.local` | Valor local (ignorado pelo Git: `.gitignore:39`) |
| **Vercel** | Variável de servidor `BANCO_LEITURA_URL` (registro em `supabase/README.md:119` e `docs/operacao/PUBLICACAO_DE_OCORRENCIAS.md`). O projeto está ligado pela integração Git/Vercel (`README.md:48`); não há pasta `.vercel` local. O valor na Vercel **não foi conferido** (exigiria acesso remoto) |

O build do Next não embute a credencial: ela é lida em tempo de execução pelo servidor (conferido: 0 ocorrências no `.next`).

### 4.2 Verificação de exposição [F]

Método:
- as duas senhas foram lidas do `.env.local` **dentro do processo** e procuradas como texto;
- foram impressos só contagens e sim/não;
- nenhum valor saiu do processo.

| Onde | Senha do `bemtevi_site` | Senha atual do `postgres` |
|---|---|---|
| Históricos de sessão do Claude Code deste projeto (todos os arquivos) | 0 | 0 |
| Histórico do Git (`git log --all -p`) | 0 | 0 |
| Arquivos do repositório (versionados e não ignorados) | 0 | 0 |
| Build (`.next`) | 0 | 0 |

**Exposição de 02/12, por sim ou não:** o padrão genérico de URL do `postgres` com senha aparece em 2 arquivos de histórico.

| Arquivo | Mesmo usuário e projeto? | Senha igual à atual? | Conclusão |
|---|---|---|---|
| sessão de 02/12 (`f3f0e77c…`) | **sim** | **não** | É a exposição de 02/12: a senha exposta **não é mais a senha atual** |
| agente de documentação de 11/12 (`agent-a78e08af…`) | não | não | Exemplo da documentação do Supabase, de outro projeto |

**Conclusão sobre A1:** a troca da senha do `postgres` depois da exposição está **confirmada por evidência**. Um papel do PostgreSQL tem uma só senha, então a exposta deixou de valer. Antes, a troca só se presumia pela data de gravação do `.env.local`.
- [R] Opcional: apagar o histórico de sessão de 02/12 (`~/.claude/projects/…/f3f0e77c-….jsonl`), que guarda a senha antiga em texto. Ela não vale mais.
- [R] Trocar de novo a senha do `postgres` depois da janela, se a etapa 6A for adotada (já previsto).

### 4.3 Recomendação D10 [R]

**Não trocar a senha do `bemtevi_site` agora.**
- **Não houve exposição:** zero ocorrências em todos os lugares verificados.
- **O papel é de menor privilégio** (`ETAPA4_PREVALIDACAO_REMOTA.md`, 2.2 e 6.1):
  - só lê as 13 views de `publico`;
  - não lê `protegido`;
  - transação só leitura e 8 s por instrução, impostos pelo próprio papel;
  - sem `CREATEROLE`, `CREATEDB` nem `BYPASSRLS`.
- **Trocar a senha exigiria escrita no Supabase** (`alter role`), atualizar a variável na Vercel e um novo deploy, com o site fora do ar entre a troca e o deploy. É risco operacional sem ganho de segurança.
- **Quando trocar:**
  - se houver suspeita de exposição (log, print, mensagem);
  - se alguém com acesso à Vercel ou a esta máquina deixar o projeto;
  - ou numa manutenção periódica combinada com um deploy já previsto (por exemplo, o R9).

---

## 5. D7 — Armazenamento seguro

### 5.1 Estado desta máquina [F]

| Item | Resultado |
|---|---|
| Sistema | Windows 11 Pro (BitLocker e EFS disponíveis na edição) |
| Disco | C: único, NTFS, 475 GB |
| **BitLocker em C:** | **Desligado.** A propriedade do volume `System.Volume.BitLockerProtection` = **2**, lida sem elevação ("desligado" no mapeamento do Windows: 1 ligado, 2 desligado, 3 cifrando) [F/H]; `HKLM\…\BitLockerStatus\BootStatus` = 0 |
| Elevação | O usuário pertence aos Administradores, mas o terminal não está elevado (grupo "usado para negar"); `Get-BitLockerVolume` retornou "Acesso negado" |
| OneDrive | Configurado; **`Downloads`, `Documentos` e `Área de trabalho` não são sincronizados** (pastas locais no registro do usuário) |
| Ferramentas de cifragem sem instalar nada | `cipher.exe` (EFS), `manage-bde.exe` (BitLocker), **`gpg` 2.4.9** e **`openssl` 3.5.9** (Git Bash). 7-Zip, VeraCrypt e `age` **não** instalados |
| Backups existentes | `%USERPROFILE%\Downloads\bem-te-vi-backups` (cópias do banco **local** de 07/12, com coordenadas precisas). **Não foi aberto, copiado nem movido**; hoje está num disco sem cifragem |

**Como confirmar com elevação** (terminal "Executar como administrador"):

```powershell
manage-bde -status C:
# ou
Get-BitLockerVolume -MountPoint C: | Format-List MountPoint, VolumeStatus, ProtectionStatus, EncryptionMethod, KeyProtector
```

Esperado hoje: `Status da Proteção: Proteção Desativada` / `ProtectionStatus: Off`.

### 5.2 Alternativas

| Opção | Protege | Exige | Vantagens | Limitações |
|---|---|---|---|---|
| **A. BitLocker no disco C:** | Tudo no disco: backups, cluster descartável (com WAL), `%TEMP%`, histórico de sessões | Elevação; TPM; **guardar a chave de recuperação** fora da máquina; em máquina institucional, provavelmente a TI | Cobre todo o fluxo B1–B8 sem mudar procedimentos; transparente | Não protege contra processos do próprio usuário com a máquina ligada; cifragem inicial leva tempo; perder a chave de recuperação = perder o disco |
| **B. EFS (`cipher /e`) nas pastas** | Pastas marcadas: a do backup (B0), o diretório de dados do cluster descartável e uma pasta temporária própria | Nada além do usuário; **exportar o certificado EFS** (`cipher /x`) para não perder o acesso | Sem elevação; transparente para o PostgreSQL e o Node do mesmo usuário | Só as pastas marcadas (o `%TEMP%` padrão fica de fora, a menos que se defina `TMP`/`TEMP` para uma pasta cifrada); depende da conta do Windows |
| **C. Arquivo cifrado com `gpg`** (AES-256, senha no gerenciador) | O backup **em repouso** | Nada (o `gpg` 2.4.9 já está no Git Bash) | Portável; independe do disco; bom para a retenção depois do R2 | Para usar (B3–B7), é preciso decifrar, e a cópia aberta fica sem proteção durante o uso; apagar a cópia aberta depois |
| D. Arquivo 7-Zip AES-256 ou contêiner VeraCrypt | Como C | Instalar software (autorização; talvez a TI) | Ferramentas conhecidas | Instalação; mesmas limitações de C (7-Zip) |

**[R] Recomendação:**
1. **Preferência: A (BitLocker)**, se permitido pela política da máquina, com a chave de recuperação guardada fora dela. É a única opção que cobre também o cluster descartável, o `%TEMP%` e os históricos.
2. **Se A não for possível:** **B + C**.
   - EFS na pasta do backup, no diretório de dados do cluster descartável e numa pasta temporária própria (`TMP`/`TEMP` apontando para ela durante B3–B7).
   - Depois do R2, guardar as cópias como `gpg --symmetric --cipher-algo AES256` e apagar as abertas.
3. Em qualquer caso:
   - aplicar a mesma regra aos backups locais já existentes (`Downloads\bem-te-vi-backups`);
   - registrar a custódia: onde, quem, até quando, descarte.

**Decisão do responsável:** escolher A ou B + C, confirmar a cifragem (comando da seção 5.1) e só então autorizar o R1 (D12).

**Atualização (11/12, fechamento do D7, `ETAPA4_D7_CIFRAGEM.md`):** a opção **A (BitLocker no disco inteiro)** é a única que atende os três requisitos. B + C deixaria o `pagefile.sys` aberto.
- Com o BitLocker, o `gpg` fica para a guarda e o descarte é pela destruição da chave.
- A máquina pertence a um domínio corporativo e tem TPM 2.0 pronto: ativar o BitLocker depende da administração da máquina.

---

## 6. D11 — Proteção do Git

### 6.1 Padrões acrescentados ao `.gitignore`

```
*.dump
*.backup
*.ndjson
*.ndjson.gz
papeis.sql
.pgpass
pgpass.conf
bem-te-vi-backups*/
backup-*/
supabase-*/
```

Padrões genéricos foram evitados de propósito:
- `manifesto.json` atingiria `tests/banco/fixtures/*/manifesto.json`;
- `backup*` atingiria `scripts/banco/backup.mjs`;
- a pasta `supabase/` não é atingida por `supabase-*/`.

### 6.2 Validação [F]

| Verificação | Resultado |
|---|---|
| `git check-ignore`: devem ser ignorados | **13 de 13**: `x.dump`, `banco.backup`, `tabela.ndjson`, `protegido.ocorrencia.ndjson.gz`, `papeis.sql`, `.pgpass`, `pgpass.conf`, `bem-te-vi-backups/manifesto.json`, `bem-te-vi-backups-20261211/estrutura.json`, `backup-antes/manifesto.json`, `supabase-20261211/bemtevi.dump`, `dados/x.ndjson`, `scripts/x.dump` |
| `git check-ignore`: não devem ser ignorados | **11 de 11 não ignorados**: `scripts/banco/backup.mjs`, `tests/banco/fase20-backup.test.mjs`, `tests/postgres/backup-real.test.mjs`, os dois `tests/banco/fixtures/*/manifesto.json`, uma migração, um script de reversão, `supabase/propostas/papeis-minimos.sql`, `docs/infra/TEMPOS_ETAPA4.json`, `docs/operacao/BACKUP_E_RECUPERACAO.md`, `dados/referencias/ctfb.json` |
| Arquivos versionados que passaram a ser ignorados (`git ls-files -ci --exclude-standard`) | **nenhum** |
| Arquivos não versionados atingidos pelos padrões novos | **nenhum** |
| Adição acidental, com iscas **vazias** (`isca.dump`, `isca.ndjson`, `backup-isca/manifesto.json`) | `git add -n` recusou ("paths are ignored"); `git add -n -A` não incluiu nenhuma; `git status` não as mostrou. Iscas apagadas; índice do Git inalterado |

**Limite:** `git add -f` força a inclusão. A regra "backup nunca dentro do repositório" continua valendo; o `.gitignore` é a segunda barreira, e o `foraDoRepositorio` de `executar-etapa.mjs` a primeira.

---

## 7. Testes e verificações

| Verificação | Resultado |
|---|---|
| `npm run test:banco` (PGlite) | **608 testes: 605 aprovados, 0 falhas, 3 `todo`** (os mesmos `todo` documentados: amostra sem o CTFB e homônimos). Antes: 603; +5 novos (2 do D2, 3 do D1) |
| `tests/postgres/*.test.mjs` (PostgreSQL 17.11 descartável, um arquivo por vez) | **46 de 46 aprovados**, 0 falhas, 0 pulados (eram 45; +1 do D2). Prontidão: razão local 3,3 (teto 6,5). Cluster limpo e desligado ao fim |
| `tsc --noEmit` | Sem erros |
| ESLint (projeto inteiro) | Sem erros |
| `next build` | Concluído sem erros. Depois do build, as senhas reais do `.env.local` aparecem 0 vezes no `.next` (conferido por contagem) |
| E2E (Playwright) | Não executado: nenhuma mudança em páginas, rotas ou componentes |

---

## 8. Arquivos alterados e criados

| Arquivo | Mudança |
|---|---|
| `scripts/banco/adaptador-remoto.mjs` | D2: `publicacao: { ...ESCRITA, transaction_timeout: "240s" }` e comentário |
| `scripts/auditoria/prontidao.mjs` | D1: constantes `RAZAO_CRITERIO_12_14`, `LIMITE_CONSULTA_MS`, `LIMITE_MIGRACAO_MS`; função `avaliarIndice`; `verificarProntidao` passa a usá-la |
| `tests/banco/fase20-adaptador.test.mjs` | +2 testes (D2) |
| `tests/banco/etapa4-prontidao.test.mjs` | **Novo**, 3 testes (D1) |
| `tests/postgres/bloqueios-e-tempos.test.mjs` | +1 teste no PostgreSQL real (D2) |
| `tests/postgres/prontidao.test.mjs` | Asserções do critério novo (D1) |
| `.gitignore` | D11: 10 padrões |
| `docs/operacao/BLOQUEIOS_E_TEMPOS.md` | Tabela de limites por função; justificativa dos 240 s; critério D1 (2 trechos) |
| `docs/operacao/PLANO_OPERACIONAL.md` | Limites (240 s na publicação); critério de interrupção da etapa 0 |
| `docs/operacao/CHECKLIST_EXECUCAO_REMOTA.md` | Itens 0.4 e 0.5 |
| `docs/operacao/VALIDACAO_REMOTA_FINAL.md` | Critério de `C.prontidao.indice` e explicação do fator |
| `docs/operacao/BACKUP_E_RECUPERACAO.md` | Nova seção 7 (guarda das cópias, Git, cifragem, validação) |
| `docs/operacao/PRIVILEGIOS_E_CREDENCIAIS.md` | Nova seção 6 (situação das senhas) |
| `docs/infra/ETAPA4_PLANO_SEGURANCA_PUBLICACAO.md` | Nota de atualização |
| `docs/infra/ETAPA4_REVISAO_DECISOES.md` | Nota de atualização |
| `docs/infra/ETAPA4_CONTROLES_LOCAIS.md` | **Novo** (este relatório) |

**Não alterados:** `scripts/banco/publicar-dados.mjs`, as migrações, `.env.local`, `.env.example`, o banco local persistente.

---

## 9. Pendências

| # | Pendência | De quem |
|---|---|---|
| 1 | Escolher a cifragem (BitLocker, ou EFS + `gpg`) e confirmá-la com elevação (seção 5.1) | Responsável |
| 2 | Aplicar a mesma guarda aos backups locais existentes (`Downloads\bem-te-vi-backups`) | Responsável |
| 3 | (Opcional) Apagar o histórico de sessão de 02/12 com a senha antiga | Responsável |
| 4 | D3, D5, D6, D8, D9 e D12 continuam pendentes (`ETAPA4_REVISAO_DECISOES.md`, Parte 6) | Responsável |
| 5 | Conferir, só pelo nome, as variáveis da Vercel (nenhuma com a credencial do `postgres`) | Responsável (acesso à Vercel) |
| 6 | Commit das alterações desta etapa | Só com autorização |
