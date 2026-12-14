# Etapa 4: fechamento do D7 (armazenamento cifrado dos backups reais)

**Data:** 11/12/2026. **Natureza:** decisão técnica e procedimento.
- Só verificações locais de leitura, sem elevação.
- Nenhum programa instalado, nenhuma configuração do Windows alterada, nenhum backup antigo acessado, nenhum backup real gerado, nenhuma conexão com o Supabase.

**Base:** `ETAPA4_CONTROLES_LOCAIS.md` (seção 5), `ETAPA4_ENSAIO_RESTAURACAO.md` (seção 5), `docs/operacao/BACKUP_E_RECUPERACAO.md` (seções 7 e 8). D3 e D5 concluídos pelos ensaios sintéticos.

---

## 1. Recomendação

**Ativar o BitLocker no disco C: com cifragem do disco inteiro**, antes de qualquer cópia real.

Com o disco cifrado, a guarda de longo prazo usa **arquivos `gpg` AES-256**: a ferramenta já presente e ensaiada. O descarte é **por destruição da chave**: apaga-se o arquivo cifrado e a frase-senha.

Nenhuma outra opção disponível nesta máquina, sem instalar nada, atende os três requisitos:

| Requisito | BitLocker (disco C:) | EFS (pastas) | Só `gpg` |
|---|---|---|---|
| 1. Guardar backups cifrados | sim | sim | **sim** |
| 2. Conferir e restaurar sem deixar dado aberto em disco | **sim**: cobre NDJSON, diretório do PostgreSQL descartável (com WAL), cópias do PGlite em `%TEMP%` e `C:\pagefile.sys` | **não**: `pagefile.sys` e o que for gravado fora das pastas marcadas ficam abertos | **não**: a conferência exige a cópia aberta |
| 3. Eliminar com segurança no fim | **sim**: o que foi gravado só existe cifrado; apagar basta | parcial | parcial (as cópias abertas ficam no SSD) |

---

## 2. Fatos desta máquina [F]

| Item | Resultado | Consequência |
|---|---|---|
| BitLocker em C: | Desligado (verificado antes; não se presume ativo) | O bloqueio continua |
| TPM | **Presente, versão 2.0, pronto** (`tpmtool getdeviceinformation`) | O BitLocker é tecnicamente viável sem senha de inicialização |
| Edição | Windows 11 Pro | BitLocker e EFS disponíveis |
| **Administração** | **Máquina ingressada num domínio Active Directory corporativo** (`dsregcmd /status`: `DomainJoined: YES`); registros de MDM só com os provedores internos do Windows | Ativar o BitLocker é mudança de configuração da máquina: **depende da administração do domínio**. Administradores do domínio têm acesso administrativo a ela |
| Política local de BitLocker (`HKLM\…\Policies\Microsoft\FVE`) | ausente: nada bloqueia nem exige guarda da chave no AD | A TI define onde fica a chave de recuperação |
| Política de EFS e agentes de recuperação do domínio | ausentes no registro local | — |
| Disco | **SSD NVMe** 512 GB; **TRIM ativo** | Sobrescrever (`cipher /w`, `sdelete`) **não garante** apagamento em SSD; a eliminação segura vem de só gravar cifrado |
| Paginação e hibernação | `C:\pagefile.sys`; hibernação desligada | A memória dos processos (Node, PostgreSQL) pode ir para o disco: só o BitLocker cobre isso |
| `gpg` | 2.4.9 (Git para Windows); ida e volta AES-256 já ensaiada | Pronto para a guarda |
| Resíduos anteriores | Ensaios de 02/12 e 09/12 copiaram o banco **local** (com coordenadas) para `%TEMP%` e os apagaram; o disco nunca foi cifrado | **Escolher "cifrar o disco inteiro"**, não "só o espaço usado": cifra também o espaço livre, onde podem restar esses blocos |

---

## 3. Requisitos que dependem do responsável

| # | Requisito | Como comprovar |
|---|---|---|
| R-1 | **Autorização da administração da máquina** para ativar o BitLocker em C:, e para guardar nela uma cópia de dados com coordenadas precisas de espécies sensíveis (a administração do domínio tem acesso administrativo ao equipamento) | Registro escrito (data, quem autorizou) |
| R-2 | **BitLocker ativado** pela administração ou com a autorização dela: TPM, **disco inteiro**, XTS-AES (128 ou 256) | `manage-bde -status C:` (terminal como administrador): `Porcentagem Criptografada: 100,0%` e `Status da Proteção: Proteção Ativada`. Sem elevação, a propriedade do volume deve passar de **2** para **1** (seção 5, passo 1) |
| R-3 | **Chave de recuperação do BitLocker** com custódia definida (no AD, pela política da TI, e/ou impressa ou no gerenciador de senhas do responsável; nunca no repositório nem num arquivo neste disco) | Registro de onde está (sem o valor) |
| R-4 | **Frase-senha do `gpg`** gerada no gerenciador de senhas (≥ 32 caracteres aleatórios), só lá | Registro de que existe (sem o valor) |
| R-5 | Decisão sobre os **backups antigos** do banco local em `Downloads\bem-te-vi-backups`: depois do BitLocker, já ficam cifrados em repouso; manter (e cifrar com `gpg`) ou apagar | Registro da decisão |

**Se a administração não autorizar o BitLocker,** não há solução que cumpra o requisito 2 nesta máquina sem mudar configurações. As alternativas são:
- (a) fazer R1 e R2 com a cópia real num computador sob controle do responsável, com cifragem de disco inteiro e os mesmos critérios desta seção;
- (b) manter a cópia real suspensa.

O EFS sozinho **não** é recomendado, porque deixa o `pagefile.sys` aberto. Ativar a cifragem do arquivo de paginação também seria uma mudança de configuração.

---

## 4. Critério para considerar o D7 fechado

O D7 está fechado quando **R-1 a R-4** estiverem registrados e a verificação do passo 1 da seção 5 confirmar o BitLocker ativo em 100%. Só então o D12 (cópia real, R1) pode ser autorizado.

---

## 5. Procedimento operacional (com a cópia real, depois do D12)

**1. Conferir a cifragem**, sem elevação, antes de começar:

```powershell
(New-Object -ComObject Shell.Application).NameSpace('C:').Self.ExtendedProperty('System.Volume.BitLockerProtection')
# 1 = protegido. Qualquer outro valor: PARAR.
```

**2. Pasta de trabalho** fora do repositório e do OneDrive, por exemplo:
- `%USERPROFILE%\bem-te-vi-backups\AAAAMMDD-r1\`
- com as subpastas `b1\`, `b2\` e `tmp\`.

**3. R1 (backup) e R2 (conferência, B3–B7)** pelo procedimento já aprovado (`ETAPA4_ENSAIO_RESTAURACAO.md`, seções 2 e 4.3).
- Os arquivos abertos ficam só no disco cifrado.
- Nenhum comando imprime linhas de dados.

**4. Guarda**, depois de o R2 ser aprovado. No Git Bash, com a frase-senha lida do gerenciador para um arquivo temporário **dentro da pasta de trabalho**, apagado logo depois:

```bash
P="$USERPROFILE/bem-te-vi-backups/AAAAMMDD-r1"; P="/c${P#C:}"; P="${P//\\//}"   # caminho no formato do gpg do Git
tar -C "$P" -cf "$P.tar" b1 b2
gpg --batch --pinentry-mode loopback --passphrase-file "$P/frase.tmp" --symmetric --cipher-algo AES256 -o "$P.tar.gpg" "$P.tar"
gpg --batch --pinentry-mode loopback --passphrase-file "$P/frase.tmp" -d "$P.tar.gpg" | sha256sum   # tem de ser igual a:
sha256sum "$P.tar"
rm -f "$P/frase.tmp" "$P.tar"
```

Registrar o SHA-256 do `.tar` e do `.tar.gpg`. **A pasta aberta só é apagada depois do R8** (o retorno B7b precisa do `bemtevi.dump`).

**5. Limpeza (B8)**, ao fim do R8 ou se o processo for abortado:
- apagar a pasta de trabalho aberta (`b1`, `b2`, `tmp`);
- apagar os bancos do ensaio no PostgreSQL descartável;
- **recriar o cluster descartável**, para que o WAL com dados reais não fique (`POSTGRES_DESCARTAVEL.md`, "Limpeza completa", e depois a instalação de novo);
- apagar `%TEMP%\bemtevi-*`.

Com o disco cifrado e o TRIM ativo, apagar basta: os blocos só existiram cifrados. **Não** usar sobrescrita como garantia em SSD.

**6. Retenção e descarte final**, até o R8 aprovado + 30 dias:
- manter só o `.tar.gpg`;
- no fim, apagar o arquivo **e** a frase-senha do gerenciador. Sem a frase, cópias que tenham escapado ficam ilegíveis;
- registrar data e SHA-256 do que foi descartado.

---

## 6. O que esta etapa não fez

- Não ativou o BitLocker nem o EFS, não mudou o arquivo de paginação, não instalou nada.
- Não abriu os backups antigos. Não gerou nenhum backup real.
- Não alterou código. Nenhuma operação remota, migração, publicação, commit, push ou deploy.
