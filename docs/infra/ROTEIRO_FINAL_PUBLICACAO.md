# Roteiro final de publicação do Bem-te-vi

**Data:** 11/12/2026. **Natureza:** roteiro operacional. **Nenhum comando abaixo foi executado.** Cada fase remota exige a autorização indicada.

**Base (aprovada, não se repete):**
- D1 (critério de tempo) e D2 (240 s na publicação) aplicados e testados;
- D3 e D5 ensaiados com dados sintéticos (8/8);
- D11 (`.gitignore`);
- R0 aprovado em 11/12;
- suítes aprovadas: banco 605 aprovados e 3 `todo`; PostgreSQL 54/54; E2E 199/199; `tsc`, ESLint e build;
- código em produção (`1203400`) compatível com todos os estados de 8 a 19.

Fontes: `ETAPA4_PRONTIDAO_FINAL.md`, `ETAPA4_ENSAIO_RESTAURACAO.md`, `ETAPA4_MEDICAO_PUBLICACAO.md`, `docs/operacao/PLANO_OPERACIONAL.md`.

---

## 1. Proteção sem BitLocker: EFS + `gpg` + fluxo

| Onde o dado real aparece | Proteção |
|---|---|
| Dump do Supabase (`pg_dump`) | **Nunca em claro no disco:** `pg_dump \| gpg` ao gerar e `gpg -d \| pg_restore` ao usar |
| Backup próprio (NDJSON do B1) e sua conferência | Pasta de trabalho com **EFS**: os arquivos já nascem cifrados. Depois do R2, vira `.tar.gpg` e a pasta aberta é apagada |
| Cópias temporárias (PGlite da conferência e cópia da origem na publicação) | `TMP` e `TEMP` da sessão apontando para `…\tmp`, dentro da pasta EFS |
| Cópia restaurada no PostgreSQL descartável (dados e WAL) | Diretório `dados` do cluster e o log cifrados com EFS (o servidor roda com o mesmo usuário) |
| Guarda e descarte | Só `.gpg`. No fim, apagar o arquivo e a frase-senha do gerenciador |

**Por que é o mais simples:**
- o EFS é nativo do Windows 11 Pro, por usuário e sem elevação;
- o `cipher.exe` e o `gpg` 2.4.9 (Git Bash) já estão aqui;
- não precisa de outra máquina.

**Riscos residuais, que o responsável precisa aceitar (A0):**
- **Arquivo de paginação (`C:\pagefile.sys`) sem cifragem.** A memória do Node e do PostgreSQL pode ir para o disco. A carga é pequena (< 1 GB) diante de 15,7 GB de RAM, e a hibernação está desligada.
- **Máquina de domínio corporativo.** Os administradores do domínio têm acesso administrativo a ela, e uma política futura de recuperação do EFS valeria para os arquivos novos.
- **O banco local persistente (`dados/banco-local`) já está em claro neste disco** desde novembro. É uma situação existente, não criada por este roteiro.
- **A chave EFS fica presa à conta do Windows.** Se ela se perder, só os arquivos de trabalho se perdem: as cópias `.gpg` continuam abríveis com a frase-senha.

**Regras de manuseio:**
- nenhum comando imprime linhas de dados;
- nada desta pasta vai para e-mail, chat, nuvem, pendrive ou repositório;
- comandos com `|` entre programas que trocam dados binários rodam no **Git Bash**. O PowerShell 5.1 corrompe binários em pipe.

---

## 2. Etapas eliminadas ou reduzidas (já aprovadas, não se repetem)

| Item do plano anterior | Decisão | Motivo |
|---|---|---|
| Suítes de teste antes da janela | **Não repetir** | Nenhum arquivo do aplicativo ou dos scripts mudou depois das execuções aprovadas. A trava `EXECUCAO_REMOTA_LIBERADA` só muda durante a janela e volta a `false`, e há um teste que exige `false`: não rodar testes com ela ligada |
| Estação cifrada (outra máquina) | **Substituída** | Seção 1 |
| **D6 completo** (migrações e publicação sobre a cópia real, mais retorno com a cópia real) | **Reduzido ao R2** (proposta D6') | O que só o dado real mostraria já está coberto: (a) compatibilidade PostGIS 3.3.7 → 3.6.2 e tempo da restauração real pelo B4; (b) conflitos da publicação pela simulação só leitura no R7, e a publicação é atômica; (c) volume e tempos pelos ensaios de 09/12 e 11/12 com volume real reconstruído; (d) procedimento de retorno pelo ensaio sintético; o tempo do retorno real ≈ tempo do B4 (mesma restauração) |
| V6 e V7 sobre a cópia real | **Não repetir** | São consequência de V4 (MD5 de todas as tabelas) e V5 (estrutura idêntica, views incluídas). No remoto, `validacao-remota.mjs` faz o equivalente em R0 e R8 |
| Validação completa depois do R3 e do R4 | **Reduzida** a `remoto.mjs inspecionar` (registro de migrações) | A validação completa fica para depois do R5 e do R8 |
| Etapa 6A (papéis mínimos) | **Fora do roteiro** | D9: janela própria, depois da conclusão |

---

## 3. Roteiro em ordem

Legenda: **[L]** local, **[R-l]** remoto só leitura, **[R-e]** remoto com escrita, **[A]** autorização necessária.

| # | Fase | Tipo | Autorização |
|---|---|---|---|
| 0 | Aceitar a proteção da seção 1 e as reduções da seção 2 | — | **A0** |
| 1 | Preparar a pasta cifrada e a frase-senha | [L] | — |
| 2 | R0 do dia | [R-l] | **A1** (conexão de leitura) |
| 3 | **D12:** backup real (B1 + B2 em fluxo) | [R-l] | **A2** |
| 4 | R2: conferência (B3, B4 com tempo, V4 e V5) e guarda | [L] | — |
| 5 | Janela: liberar a trava e as credenciais por função | [L] | **A3** |
| 6 | R3, R4, R5: migrações 9–19 | [R-e] | **A3** |
| 7 | R7: publicação | [R-e] | **A4** |
| 8 | R8: validação e R8b, backup final | [R-l] | (A3/A4) |
| 9 | Fechar a janela (trava, credenciais) | [L] | — |
| 10 | R9: commit, push = deploy, conferência por HTTP | [L] + Vercel | **A5** |
| 11 | Limpeza, retenção e descarte | [L] | — |
| — | Retorno ao estado anterior, só se necessário | [R-e] | **A6** |

---

## 4. Comandos

Variáveis usadas abaixo:

| Variável | PowerShell | Git Bash |
|---|---|---|
| Pasta de trabalho | `$T = "$env:USERPROFILE\bem-te-vi-trabalho"` | `T="$(cygpath -u "$USERPROFILE")/bem-te-vi-trabalho"` |
| Ferramentas 17.11 | `$PGBIN = "$env:LOCALAPPDATA\bemtevi-pg-teste\pgsql\bin"` | `PGBIN="$(cygpath -u "$LOCALAPPDATA")/bemtevi-pg-teste/pgsql/bin"` |
| Projeto | `cd C:\Users\nauamoliveira\Downloads\bem-te-vi` | `cd /c/Users/nauamoliveira/Downloads/bem-te-vi` |

Bloco **[Supabase, Git Bash]**, para B2, R8b e o retorno. Tudo sai do `SUPABASE_DB_URL` do `.env.local`; a senha vai direto para o ambiente do processo, sem eco e sem aparecer no comando:

```bash
eval "$(node -e "process.loadEnvFile('.env.local');const u=new URL(process.env.SUPABASE_DB_URL);console.log('export PGHOST='+u.hostname+' PGPORT='+u.port+' PGUSER='+decodeURIComponent(u.username)+' PGDATABASE=postgres')")"
export PGSSLMODE=verify-full PGSSLROOTCERT="$PWD/prod-ca-2021.crt" PGTZ=UTC
export PGPASSWORD="$(node -e "process.loadEnvFile('.env.local');process.stdout.write(decodeURIComponent(new URL(process.env.SUPABASE_DB_URL).password))")"
```

Bloco **[gpg, Git Bash]**. A frase é digitada **só na janela do Pinentry** (`pinentry-w32`, já em `$T/tmp/gnupg/gpg-agent.conf`): nunca em terminal, variável, arquivo ou log. Ao cifrar, `--no-symkey-cache` obriga a digitar duas vezes e não guarda a frase; a primeira decifração confere a frase do gerenciador e a deixa no cache do agente por até 15 min (B4 e guarda); no fim, `gpgconf --kill` apaga o cache:

```bash
G="gpg --homedir $T/tmp/gnupg --no-tty --yes --pinentry-mode ask"
# ao terminar a fase 4 (e a R8b):
gpgconf --homedir "$T/tmp/gnupg" --kill gpg-agent
```

Bloco **[PostgreSQL descartável, Git Bash]**. Credenciais do cluster local de `ambiente.env`:

```bash
eval "$(node --env-file="$(cygpath -w "$LOCALAPPDATA")\\bemtevi-pg-teste\\ambiente.env" -e "const u=new URL(process.env.TESTE_POSTGRES_URL);console.log('export LH='+u.hostname+' LP='+u.port+' LU='+u.username+' LS='+JSON.stringify(decodeURIComponent(u.password))+' LCA='+JSON.stringify(process.env.TESTE_POSTGRES_CA))")"
local_pg(){ PGHOST=$LH PGPORT=$LP PGUSER=$LU PGPASSWORD=$LS PGSSLMODE=verify-full PGSSLROOTCERT=$LCA PGTZ=UTC "$@"; }
```

### Fase 1 — Pasta cifrada [L]

PowerShell. Com o cluster descartável **parado**:

```powershell
New-Item -ItemType Directory -Force $T | Out-Null
cipher /e "$T"                                             # tudo o que for criado dentro já nasce cifrado
New-Item -ItemType Directory -Force "$T\tmp","$T\b1","$T\b2","$T\r" | Out-Null
& "$PGBIN\pg_ctl.exe" -D "$env:LOCALAPPDATA\bemtevi-pg-teste\dados" stop 2>$null
cipher /e /a /s:"$env:LOCALAPPDATA\bemtevi-pg-teste\dados"
cipher /e /a "$env:LOCALAPPDATA\bemtevi-pg-teste\servidor.log"
# Conferência: as duas contagens devem ser 0 (nenhum arquivo sem cifragem)
@(Get-ChildItem -Recurse -File "$env:LOCALAPPDATA\bemtevi-pg-teste\dados" | Where-Object { -not ($_.Attributes -band [IO.FileAttributes]::Encrypted) }).Count
@(Get-Item "$T","$T\tmp","$T\b1","$T\b2","$T\r" | Where-Object { -not ($_.Attributes -band [IO.FileAttributes]::Encrypted) }).Count
```

Frase-senha do `gpg` (antes da fase 3):
1. Gerar fora do terminal (≥ 32 caracteres aleatórios ou 7 palavras diceware).
2. Salvar em `chrome://password-manager/passwords` → **Adicionar**: site `https://backup-gpg.bemtevi.invalid`, usuário `bemtevi.dump.gpg (AES256)`, observação com a data. Abrir a entrada e conferir.
3. Teste descartável (Git Bash), copiando a frase do Chrome para o Pinentry (2 vezes ao cifrar, 1 ao decifrar):

```bash
TESTE="$T/tmp/teste-frase.gpg"
[ -e "$TESTE" ] && { echo "já existe: $TESTE"; exit 1; }
echo "teste descartável $(date -u +%FT%TZ)" | $G --no-symkey-cache --symmetric --cipher-algo AES256 --output "$TESTE"
$G --no-symkey-cache --decrypt "$TESTE" && rm -f "$TESTE"
```

### Fase 2 — R0 do dia [R-l] (A1)

Rede sem inspeção de TLS (não a institucional). PowerShell:

```powershell
node --use-system-ca scripts/auditoria/diagnostico-conexao.mjs --consulta
node --use-system-ca scripts/auditoria/validacao-remota.mjs "$T\r\r0.json"
```

Aprovar se:
- TLS validado nas duas conexões;
- migrações 1–8 com SHA-256 igual e 9–19 ausentes;
- contagens 37.959 / 60.154 / 18.232 / 119 / lotes 1–5;
- tamanho ≤ 300 MB;
- `C.prontidao.indice.aprovado = true`.

### Fase 3 — D12: backup real [R-l] (A2)

**B1** (PowerShell). Acrescentar ao `.env.local`, num editor, `SUPABASE_BACKUP_URL=` com a mesma string do `postgres`; tirar ao fim da fase 9.

```powershell
$env:TMP = "$T\tmp"; $env:TEMP = "$T\tmp"
node --use-system-ca scripts/banco/executar-etapa.mjs backup "$T\b1"
```

**B2** (Git Bash, com os blocos [Supabase] e [gpg]):

```bash
"$PGBIN/pg_dump" --format=custom --schema=protegido --schema=publico --schema=supabase_migrations \
  | tee >(sha256sum > "$T/b2/bemtevi.dump.sha256") | $G --no-symkey-cache --symmetric --cipher-algo AES256 -o "$T/b2/bemtevi.dump.gpg"
"$PGBIN/pg_dumpall" --roles-only --no-role-passwords -f "$T/b2/papeis.sql"
unset PGPASSWORD
# Conferência pelo arquivo inteiro (o pg_restore --list lê só o índice e fecha o pipe: "Broken pipe" e SHA parcial)
[ "$($G -d "$T/b2/bemtevi.dump.gpg" | sha256sum | cut -d' ' -f1)" = "$(cut -d' ' -f1 "$T/b2/bemtevi.dump.sha256")" ] && echo "SHA-256 igual"
sha256sum "$T/b2/bemtevi.dump.gpg" "$T/b2/papeis.sql" "$T/b1/manifesto.json"
```

Registrar os SHA-256. Se o `pg_dumpall` for recusado por privilégio, registrar e seguir: os papéis estão nas migrações.

### Fase 4 — R2: conferência e guarda [L]

**B3 / V1–V2** (PowerShell, com `TMP`/`TEMP` da fase 3):

```powershell
node scripts/banco/executar-etapa.mjs conferir-backup "$T\b1"        # "problemas": [] obrigatório
& "$PGBIN\pg_ctl.exe" -D "$env:LOCALAPPDATA\bemtevi-pg-teste\dados" -l "$env:LOCALAPPDATA\bemtevi-pg-teste\servidor.log" start
```

**B4 / V3** (Git Bash, com os blocos [gpg] e [PostgreSQL descartável]). **O tempo medido é a estimativa local do retorno:**

```bash
local_pg "$PGBIN/psql" -X -d postgres -c "create database bemtevi_copia_real"
local_pg "$PGBIN/psql" -X -d postgres -c "create role anon nologin; create role authenticated nologin; create role service_role nologin; create role bemtevi_leitura nologin; create role bemtevi_site nologin in role bemtevi_leitura;"
# Se o pg_restore parar por papel inexistente, criá-lo sem login e repetir a restauração. Não criar supabase_admin
# nem authenticator: o driver local recusa servidor com esses papéis (proteção contra apontar para o Supabase).
local_pg "$PGBIN/psql" -X -d bemtevi_copia_real -c "create schema extensions; create extension postgis with schema extensions; grant usage on schema extensions to bemtevi_leitura;"
time ( $G -d "$T/b2/bemtevi.dump.gpg" | local_pg "$PGBIN/pg_restore" --exit-on-error --single-transaction -d bemtevi_copia_real )
```

**V4 / V5** (PowerShell): manifesto da cópia, pela mesma ferramenta do B1, e comparação:

```powershell
node --env-file="$env:LOCALAPPDATA\bemtevi-pg-teste\ambiente.env" --input-type=module -e "const u=new URL(process.env.TESTE_POSTGRES_URL); u.pathname='/bemtevi_copia_real'; process.env.BEMTEVI_TESTE_POSTGRES_LOCAL=u.toString(); const {backup}=await import('./scripts/banco/executar-etapa.mjs'); console.log(await backup(process.argv[1]))" "$T\b5"
node --input-type=module -e "import {readFileSync as r} from 'node:fs'; import {comparar} from './scripts/banco/estrutura.mjs'; const [a,b]=process.argv.slice(1); const m=(p)=>JSON.parse(r(p+'/manifesto.json','utf8')); const t=(x)=>Object.fromEntries(x.tabelas.map(z=>[z.tabela,z.linhas+':'+z.md5])); const A=t(m(a)), B=t(m(b)); const dif=[...new Set([...Object.keys(A),...Object.keys(B)])].filter(k=>A[k]!==B[k]); const e=comparar(JSON.parse(r(a+'/estrutura.json','utf8')), JSON.parse(r(b+'/estrutura.json','utf8'))); console.log({V4_tabelas: Object.keys(A).length, V4_divergentes: dif, migracoes_iguais: JSON.stringify(m(a).migracoes)===JSON.stringify(m(b).migracoes), V5_estrutura_igual: Object.keys(e).length===0})" "$T\b1" "$T\b5"
```

Aprovar só com `V4_divergentes: []`, `migracoes_iguais: true` e `V5_estrutura_igual: true`. Qualquer outro resultado: descartar e repetir a fase 3.

**Guarda** (Git Bash) e remoção da cópia:

```bash
tar -C "$T" -cf - b1 | tee >(sha256sum > "$T/b1.tar.sha256") | $G --no-symkey-cache --symmetric --cipher-algo AES256 -o "$T/b1.tar.gpg"
# só apaga a pasta aberta se o arquivo decifrado (com a frase do gerenciador) for idêntico
[ "$($G --no-symkey-cache -d "$T/b1.tar.gpg" | sha256sum | cut -d' ' -f1)" = "$(cut -d' ' -f1 "$T/b1.tar.sha256")" ] && rm -rf "$T/b1" "$T/b5"
local_pg "$PGBIN/psql" -X -d postgres -c "drop database bemtevi_copia_real with (force)"
```

### Fase 5 — Abrir a janela [L] (A3)

1. Em `scripts/banco/adaptador-remoto.mjs`, trocar `export const EXECUCAO_REMOTA_LIBERADA = false;` por `true`, **só com `sed -i` no Git Bash** (o `Set-Content` do PowerShell 5.1 recodifica o arquivo). É a única mudança de código, e volta na fase 9.
2. No `.env.local`, num editor: `SUPABASE_MIGRACAO_URL=` e `SUPABASE_PUBLICACAO_URL=` com a mesma string do `postgres`.
3. PowerShell: `$env:TMP = "$T\tmp"; $env:TEMP = "$T\tmp"`.

### Fase 6 — Migrações 9–19 [R-e] (A3)

Antes de cada `executar`, conferir que não há consulta longa do site (Git Bash, bloco [Supabase], sessão forçada a só leitura):

```bash
PGOPTIONS='-c default_transaction_read_only=on' "$PGBIN/psql" -X -A -t -c "select count(*) from pg_stat_activity where state = 'active' and query_start < now() - interval '5 seconds' and query ilike '%publico.%'"   # esperado: 0
```

PowerShell. Cada `simular` imprime o `token`, que é o SHA-256 de `revisao.sql`. Revisar o `revisao.sql` antes de executar.

```powershell
# R3: 9 a 14 (6 transações)
node --use-system-ca scripts/banco/executar-etapa.mjs simular migracao "$T\r\r3" --ate 20261201140000
node --use-system-ca scripts/banco/executar-etapa.mjs executar migracao "$T\r\r3" <token-R3>
node --use-system-ca scripts/banco/remoto.mjs inspecionar        # 14 migrações registradas
# R4: grupo 15+16+17 (1 transação)
node --use-system-ca scripts/banco/executar-etapa.mjs simular migracao "$T\r\r4" --ate 20261204120000
node --use-system-ca scripts/banco/executar-etapa.mjs executar migracao "$T\r\r4" <token-R4>
node --use-system-ca scripts/banco/remoto.mjs inspecionar        # 17 migrações
# R5: 18 e 19
node --use-system-ca scripts/banco/executar-etapa.mjs simular migracao "$T\r\r5"
node --use-system-ca scripts/banco/executar-etapa.mjs executar migracao "$T\r\r5" <token-R5>
node --use-system-ca scripts/auditoria/validacao-remota.mjs "$T\r\r5.json"
```

Aprovar depois do R5:
- 19 migrações com SHA-256 igual;
- IUCN não legível;
- as 8 rotas do código local em 200;
- nenhum privilégio novo do site além das views novas.

**Interromper:**
- qualquer erro (a transação já foi desfeita);
- migração acima de 40 s;
- tamanho acima de 450 MB.

**Reverter** (até a 8; dentro da janela, com A3):

```powershell
node --use-system-ca scripts/banco/executar-etapa.mjs simular reversao "$T\r\rev" 20261118120000
node --use-system-ca scripts/banco/executar-etapa.mjs executar reversao "$T\r\rev" <token>
```

### Fase 7 — Publicação [R-e] (A4)

Recorte "ligados", regra v1 preservada, candidatas e IUCN não publicadas, limite de 240 s. PowerShell, com `TMP`/`TEMP` na pasta EFS: a cópia da origem vai para lá.

```powershell
node --use-system-ca scripts/banco/executar-etapa.mjs simular publicacao "$T\r\r7" --lote10 ligados
# revisar $T\r\r7\revisao.sql: linhas por tabela (≈ 79.044 inserções e 18 alterações), recorte "ligados", nenhum lote fora do escopo
node --use-system-ca scripts/banco/executar-etapa.mjs executar publicacao "$T\r\r7" <token-R7> --lote10 ligados
node --use-system-ca scripts/banco/executar-etapa.mjs reconciliar "$T\r\r7-reconciliacao" --lote10 ligados   # "completa": true
```

### Fase 8 — Validação e backup final [R-l]

PowerShell:

```powershell
node --use-system-ca scripts/auditoria/validacao-remota.mjs "$T\r\r8.json"
node --use-system-ca --input-type=module -e "import {criarConsultaRemota} from './scripts/auditoria/consulta-remota.mjs'; import * as v1 from './lib/api/v1.ts'; const {consultar,encerrar}=criarConsultaRemota(); const r=await v1.rotaEspecies(new URLSearchParams('q=onça-pintada'),consultar); const c=await r.json(); console.log(r.status, c.dados?.especies?.map(e=>e.nome)); await encerrar()"
```

Aprovar se:
- todas as rotas em 200;
- "só por município" = 420;
- 21.526 nomes populares;
- *Panthera onca* na busca;
- IUCN não legível;
- auditoria da amostra sem falhas.

**R8b** (Git Bash, blocos [Supabase] e [gpg]):

```bash
"$PGBIN/pg_dump" --format=custom --schema=protegido --schema=publico --schema=supabase_migrations \
  | tee >(sha256sum > "$T/b2/final.dump.sha256") | $G --symmetric --cipher-algo AES256 -o "$T/b2/final.dump.gpg"
unset PGPASSWORD
```

### Fase 9 — Fechar a janela [L]

1. Voltar `EXECUCAO_REMOTA_LIBERADA` para `false`. Conferir com `git diff scripts/banco/adaptador-remoto.mjs`, que não deve mostrar a trava.
2. No `.env.local`, apagar `SUPABASE_BACKUP_URL`, `SUPABASE_MIGRACAO_URL` e `SUPABASE_PUBLICACAO_URL`.

### Fase 10 — R9: commit, push = deploy [A5]

```powershell
git status --short | Select-String -Pattern '\.(dump|gpg|ndjson)$|papeis\.sql'   # deve sair vazio
git add -A
git commit -m "feat: Etapa 4 — migrações 9–19, publicação dos dados e controles de segurança"
git push origin main            # a Vercel publica automaticamente
```

Conferir a produção (Git Bash):

```bash
B=https://bem-te-vi-zeta.vercel.app
for p in / "/api/v1/especies?q=on%C3%A7a-pintada" /api/v1/especies/5096 /api/v1/distribuicao/municipios /api/v1/fontes /api/v1/territorio/municipios; do curl -s -o /dev/null -w "%{http_code}  $p\n" "$B$p"; done
```

Se algo der 500, **reverter o deploy** no painel da Vercel ("Instant Rollback" para o deploy anterior, `1203400`), que funciona com o banco 1–19.

### Fase 11 — Limpeza, retenção e descarte [L]

PowerShell:

```powershell
& "$PGBIN\pg_ctl.exe" -D "$env:LOCALAPPDATA\bemtevi-pg-teste\dados" stop
Remove-Item -Recurse -Force "$T\tmp", "$T\r"
```

- Manter só `$T\b1.tar.gpg`, `$T\b2\*.gpg` e os `.sha256`, até o R8 aprovado + 30 dias.
- No fim do prazo, apagar esses arquivos **e** a frase-senha do gerenciador, registrando data e SHA-256.
- O cluster descartável recebeu dados reais (cifrados por EFS): recriá-lo antes de usá-lo de novo em testes (`POSTGRES_DESCARTAVEL.md`, "Limpeza completa").
- Os backups antigos em `Downloads` dependem de decisão do responsável: não foram tocados.

### Retorno ao estado anterior, só se necessário [R-e] (A6)

Ensaiado com dados sintéticos (`ETAPA4_ENSAIO_RESTAURACAO.md`, 4.3). Git Bash, blocos [Supabase] e [gpg]. **O site fica em erro enquanto a transação durar.**

```bash
{ printf 'drop schema if exists protegido cascade;\ndrop schema if exists publico cascade;\ndrop schema if exists supabase_migrations cascade;\n'
  $G -d "$T/b2/bemtevi.dump.gpg" | "$PGBIN/pg_restore" -f -
  cat supabase/reversao/20261118180000.reverter.sql; } \
  | "$PGBIN/psql" -X -q --single-transaction -v ON_ERROR_STOP=1 -f -
```

Depois, `validacao-remota.mjs` deve mostrar o estado do R0: 8 migrações, contagens iguais. Se o deploy novo já tiver sido feito, reverter também o deploy na Vercel.

---

## 5. Autorizações

| # | Autorização | Antes de |
|---|---|---|
| A0 | Aceitar a proteção EFS + `gpg` + fluxo e os riscos residuais da seção 1; aceitar as reduções da seção 2 (inclusive D6') | Fase 1 |
| A1 | Conexão de leitura com o Supabase no dia | Fase 2 |
| A2 | **D12:** gerar o backup real | Fase 3 |
| A3 | Janela das migrações 9–19 (trava liberada durante a janela) | Fases 5 e 6 |
| A4 | Publicação dos dados (R7) | Fase 7 |
| A5 | Commit, push e deploy | Fase 10 |
| A6 | Retorno ao estado anterior em produção | Só se necessário |

---

## 6. Registro de execução

| Fase | Data | Resultado |
|---|---|---|
| 1 — Pasta cifrada | 11/12/2026 | **Concluída.** `%USERPROFILE%\bem-te-vi-trabalho` e `tmp`, `b1`, `b2`, `r` marcadas com EFS (0 não cifradas). Arquivo novo nasce cifrado: `E`, AES-256, só a conta atual pode decifrar; **nenhum certificado de recuperação** (o domínio não define agente de recuperação EFS). Certificado EFS da conta presente, com chave privada (`B105EEAE…`, autoassinado, válido até 2126). Diretório `dados` do PostgreSQL descartável e `servidor.log` cifrados (0 arquivos com conteúdo sem cifragem; os 167 arquivos vazios não têm conteúdo a cifrar); servidor 17.11 sobe e responde sobre os arquivos cifrados e foi desligado. Nenhum dado real copiado, nenhum backup antigo tocado, nenhuma conexão remota |
| 2 — R0 do dia | 11/12/2026 | **Interrompida, sem nenhuma consulta ao banco.** `diagnostico-conexao.mjs --consulta`: DNS e TCP ok; porta 5432 com `ECONNRESET` no handshake TLS (46 ms); porta 6543 sem resposta ao pedido de SSL (10 s); HTTPS do projeto 401 (no ar). A conexão ativa era a **rede institucional por cabo (perfil de domínio)**, não a rede móvel; o certificado de `api.gbif.org` chegou com cadeia autoassinada (inspeção de TLS). É o mesmo bloqueio de 04/12. `validacao-remota.mjs` **não** foi executada; nada contornado. Repetir a fase 2 com o computador **só** na rede móvel (cabo desconectado e Wi-Fi institucional desligado) |
| 2 — R0 do dia (repetição) | 11/12/2026, 20:26–20:28 UTC | **Aprovada.** Rede móvel (Wi-Fi do celular, perfil público; certificado de `api.gbif.org` emitido por Let's Encrypt, sem inspeção). TLS 1.3 validado pela raiz do Supabase nas portas 5432 e 6543; as duas consultas com `somente_leitura: on`. `validacao-remota.mjs` → `r\r0.json` (EFS; SHA-256 `934af883…de440`). **Igual a `ETAPA4_PRONTIDAO_FINAL.md`, sem divergências:** PostgreSQL 17.11, PostGIS 3.3.7, 268 MB; migrações 1–8 com SHA-256 igual, 9–19 ausentes, nenhuma só remota; `protegido` 19 tabelas com RLS; `publico` 13 views; `bemtevi_leitura` sem escrita e sem `protegido`; `anon`/`authenticated` 0 objetos; `bemtevi_site` sem `BYPASSRLS`, só membro de `bemtevi_leitura`; P1 e P3 iguais; pooler em modo de sessão; 37.959 ocorrências (CC BY 36.158, CC0 1.801), 252 só por município, 60.154 espécies, 119 conjuntos, 18.232 nomes, 142 municípios, lotes 1–5; `protegido` negado ao site (42501); rotas do código local: busca e perfil 500, demais 200 (esperado com 1–8). **Índice: 6.024 ms (antes 5.940), estimativa 22.590 ms; as três condições do D1 cumpridas: aprovado** |
| 2 — R0 do dia | 14/12/2026, 16:27–16:28 UTC | **Aprovada.** `r\r0-1412.json`: migrações 1–8 com SHA-256 igual e 9–19 ausentes; contagens iguais às de 11/12 (37.959 / 60.154 / 18.232 / 119 / lotes 1–5); índice 5.756 ms, estimativa 21.585 ms, as três condições do D1 cumpridas |
| 3 — B1 | 14/12/2026, 12:30–12:34 (horário local) | **Gerado** em `b1` (EFS). B3: `conferir-backup` com 19 tabelas, 590.990 linhas, 28 chaves estrangeiras, `problemas: []` (26 s) |
| 3 — B2 (1ª tentativa) | 14/12/2026, 12:35 | **Interrompida** a pedido do responsável: o `gpg` esperava no Pinentry uma frase-senha que ainda não existia. Nenhum `.gpg` gravado; `b2/bemtevi.dump.sha256` ficou com o hash de um fluxo parcial (inválido, será sobrescrito). Procedimento da frase corrigido: só Pinentry, sem arquivo |
| 1 — Teste da frase | 14/12/2026, 13:07 | **Aprovado.** Cifrar e decifrar com `--no-symkey-cache`, frase colada do gerenciador |
| 3 — B2 (2ª tentativa) | 14/12/2026, 13:09 | **Descartada.** Dump cifrado com uma frase diferente da salva (`Bad session key` na conferência, duas vezes). Mantida como `b2/bemtevi.dump.gpg.invalido` |
| 3 — B2 (3ª tentativa) | 14/12/2026, 13:40–13:45 | **Aprovada.** `b2/bemtevi.dump.gpg` (29.924.198 bytes; SHA-256 `d6d9b1bd…bcaba`); dump em claro `fcac97e7…9f237e`, igual ao decifrado do arquivo inteiro; 238 entradas no índice. `papeis.sql` gerado (`5414d8da…852f`). A conferência pelo `pg_restore --list` deu `Broken pipe` (método corrigido acima) |
| 4 — B4 | 14/12/2026, 13:47 | **Aprovado.** Restauração em `bemtevi_copia_real` em uma transação, status 0, **6,6 s** (estimativa local do retorno) |
| 4 — V4/V5 | 14/12/2026, 13:48 | **Aprovados.** 19 tabelas, `V4_divergentes: []` (linhas e MD5), migrações iguais, estrutura idêntica |
| 4 — Guarda | 14/12/2026, 13:49 | **Concluída.** `b1.tar.gpg` (35.437.680 bytes; `cc44248a…81b65`), tar em claro `2ad40058…52fa9b` igual ao decifrado; `b1` e `b5` apagados; cópia restaurada removida; cache do agente apagado; cluster parado |
| 5 — Abrir a janela (A3) | 14/12/2026 | Trava em `true` só durante as fases 6; `SUPABASE_MIGRACAO_URL` **só no ambiente do processo** (nunca no `.env.local`). Linha de base: 8 migrações, 268 MB (281.278.131 bytes), 0 consultas longas |
| 6 — R3/R4/R5 | 14/12/2026 | **Concluídas, sem erro.** Executadas **uma transação por vez** (simular com `--ate`, conferir o plano, executar pelo token, medir) para aplicar o limite de 40 s por migração. Tempos (com conexão e replanejamento): 9 = 1,4 s; 10 = 12,4 s; 11 = 1,3 s; 12 = 18,5 s; 13 = 1,5 s; 14 = 14,9 s; 15+16+17 (uma transação) = 1,8 s; 18 = 15,7 s; 19 = 13,9 s. Tamanho: 268 → 324 MB (índice de busca, migração 10) → **325 MB** (340.752.051 bytes). Pastas `rm09`…`m19`, `r4` |
| 9 — Fechar a janela | 14/12/2026 | **Concluída.** `EXECUCAO_REMOTA_LIBERADA = false`, `git diff` do adaptador vazio; nenhuma credencial de janela no `.env.local` |
| 6 — Validação R5 | 14/12/2026 | **Aprovada** (`r5.json`). 19 migrações com SHA-256 igual, nenhuma só remota; `bemtevi_site` somente leitura, sem escrita, sem `protegido` (42501), `avaliacao_iucn` sem leitura pública, 19 views com leitura; `anon`/`authenticated` 0 objetos; RLS 32/32; contagens iguais ao R0; as 11 rotas do código local em 200; auditoria 18/18 sem erro; índice aprovado. Produção (`1203400`) em 200 nas 6 rotas conferidas por HTTP |
| Achado | 14/12/2026 | O pooler ignora `PGOPTIONS` (`default_transaction_read_only` não chega ao servidor): conferências pelo `psql` devem usar `begin read only` explícito (fase 6) |
| 7 — Publicação (A4) | 14/12/2026, 18:08 UTC | **Executada.** Token `0125d3a8…63a8f`, recorte `ligados`; 79.044 inseridas e 18 atualizadas, como simulado; 70,1 s; 325 → **427 MB**; IUCN não pública; trava de volta a `false`. Reconciliação: 24/24 tabelas iguais; 3 views com MD5 diferente por collation (`C` × `en_US.UTF-8`), com conteúdo idêntico linha a linha; `completa: false`. R8/R8b aguardam decisão. Detalhes: `ETAPA4_A4_PUBLICACAO.md` |
| 7 — Reconciliação (correção) | 14/12/2026 | `collate "C"` na comparação de views (`publicar-dados.mjs`); testes 31/31; `r7-reconciliacao-2`: 24/24 tabelas e 7/7 views iguais, **`completa: true`** |
| 8 — R8 | 14/12/2026 | **Aprovado** (`r8.json`): 19 migrações iguais; 11/11 rotas em 200; só por município 420; 21.526 nomes populares; IUCN não legível; auditoria 18/18; índice 6.407 ms aprovado; 352 MB. `onça-pintada` → só *Panthera onca* (CTFB v1.59, nome popular original do lote 10, CC-BY-4.0) |
| 8 — R8b | 14/12/2026, 14:37 | **Aprovado.** `b2inal.dump.gpg` (32.036.740 bytes; `2b10292b…969dc`); SHA-256 do dump `a202e9e1…77e23` igual ao decifrado integralmente; 418 entradas no índice; cache do agente apagado |
| Incidente | 14/12/2026 | `Set-Content` do PowerShell 5.1 recodificou `adaptador-remoto.mjs` (não versionado) ao mudar a trava no A4; revertido byte a byte, testes 31/31. **Mudar a trava só com `sed` no Git Bash.** Detalhes: `ETAPA4_A4_PUBLICACAO.md`, seção 8 |

## 7. Pendências de segurança (não bloqueiam a publicação)

| # | Pendência | Motivo do adiamento |
|---|---|---|
| S1 | Exportar o certificado EFS da conta (`.pfx` com senha) e guardá-lo fora do disco C: | Sem certificado de recuperação, perder o perfil torna `bem-te-vi-trabalho` ilegível; as cópias `.gpg` continuam abríveis com a frase-senha |
| S2 | Contar, sem exibir valores, as ocorrências de espécies de `taxon_sensivel` presentes em `b1` | O B1 já é tratado como sensível (coordenadas precisas em `ocorrencia` e `ocorrencia_recebida`); a contagem só confirma |
