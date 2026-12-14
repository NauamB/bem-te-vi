# Etapa 4: prontidão final para a publicação

**Data:** 11/12/2026, 19:58–20:00 UTC (R0). **Natureza:** pré-validação remota só leitura e análise local.

**Nada foi escrito no Supabase:**
- A credencial administrativa foi usada **só dentro de transações `READ ONLY`**, que o servidor impõe (é a única que lê o registro de migrações e o catálogo).
- Os dados e as rotas foram lidos pelo papel do site, que não tem nenhum privilégio de escrita.

**Também não houve:** migração, backup real, acesso a backups antigos, alteração de credencial, commit, push ou deploy.

> **Atualização (11/12):** a execução segue `ROTEIRO_FINAL_PUBLICACAO.md`.
> - A proposta de "estação cifrada" da seção 5 foi substituída por EFS + `gpg` + fluxo neste computador.
> - O D6 foi reduzido ao R2.

**Premissas:** D3 e D5 aprovados com dados sintéticos; D7 sem BitLocker neste computador; D12 e D6 não autorizados; migrações 9–19 pendentes no Supabase.

---

## 1. Resumo

| Item | Situação |
|---|---|
| R0, pré-validação remota | **Aprovado** |
| Estado do Supabase | Igual ao de 11/12 (17:43): migrações **1–8** com SHA-256 igual ao local, **9–19 ausentes**, nenhuma migração só remota; 268 MB |
| Critério de tempo (D1) | **Aprovado:** consulta do índice 5,94 s; estimativa 22,3 s por migração; × 2 = 44,6 s < 60 s |
| Produção (site no ar, commit `1203400`) | **Funcionando:** todas as rotas 200 por HTTP |
| Código local | **Pronto quanto aos testes** (resultados de hoje e de 09/12 continuam válidos; seção 3) |
| **Bloqueio da publicação** | **Falta o backup real conferido (D12) e o ensaio real (D6)**, que exigem uma máquina com disco inteiro cifrado (D7) |
| **Próxima ação indispensável** | **Preparar a estação cifrada (seção 5) e autorizar o D12 nela** |

---

## 2. R0 — estado remoto [F]

Ferramentas: `diagnostico-conexao.mjs --consulta` e `validacao-remota.mjs` (partes A, B e C). Saída fora do repositório, SHA-256 `178a0f56…927b1`.

| Verificação | Resultado |
|---|---|
| Rede e TLS | TLS 1.3 validado pela raiz do Supabase nas portas 5432 e 6543; as duas credenciais autenticaram com `somente_leitura: on` |
| Servidor | PostgreSQL 17.11, PostGIS 3.3.7 (`extensions`); 268 MB |
| Migrações | 1–8 aplicadas, **SHA-256 igual** ao local; 9–19 ausentes; nenhuma só no remoto |
| Tabelas | `protegido`: 19 tabelas, **19 com RLS**, 1 view; `publico`: 13 views; nenhum bucket |
| Papéis | `postgres`: não superusuário, `CREATEROLE`, `BYPASSRLS` (P1); `bemtevi_site`: login, só membro de `bemtevi_leitura`, sem `BYPASSRLS`; `anon`/`authenticated`: SELECT em 0 objetos |
| Privilégios | `bemtevi_leitura`: SELECT nas 13 views, nenhuma escrita, nada em `protegido`; `protegido` negado ao site (42501); `USAGE` em `extensions` ainda presente (a migração 9 o retira) |
| Donos e gatilhos (P2–P6) | Todos os 91 objetos e as 2 funções do `postgres`; 6 gatilhos de evento do Supabase; pooler em modo de sessão na 5432 |
| Contagens | 37.959 ocorrências (CC BY 36.158; CC0 1.801); 252 só por município; 60.154 espécies; 119 conjuntos; 18.232 nomes populares; lotes 1–5; 142 municípios: **iguais** |
| Views exigidas pelo código novo | Faltam `publico.busca_palavra` (10) e `publico.avaliacao_nacional` (16); `avaliacao_iucn` ausente (estado seguro) |
| Rotas do **código local** contra o Supabase | Busca e perfil **500** (faltam migrações); as outras 6 em 200 |
| Prontidão do índice (D1) | 368.777 linhas; 5.940 ms; estimativa 22.275 ms; as três condições cumpridas: **aprovado** |

### 2.1 Produção (leitura HTTP pública, só `GET`, sem credenciais)

| Rota em `bem-te-vi-zeta.vercel.app` | Status |
|---|---|
| `/`, `/especies/5096` | 200 |
| `/api/v1/especies?q=tabebuia` (52 resultados), `/api/v1/especies/5096` | 200 |
| `/api/v1/distribuicao/municipios`, `/api/v1/territorio/municipios`, `/api/v1/ocorrencias?especie=5096`, `/api/v1/fontes` | 200 |

O site no ar é o último commit enviado (`1203400`, 23/11), compatível com o estado 1–8.

### 2.2 Compatibilidade do código em produção com as migrações [F]

Teste local: a API do commit `1203400`, extraída por `git archive` para uma pasta temporária, contra bancos PGlite em memória com dados sintéticos. Mesmo método de `scripts/auditoria/compatibilidade-api.mjs`.

| Migrações aplicadas | Código em produção (`1203400`) | Código local |
|---|---|---|
| 1–8 | **todas as rotas 200** | busca e perfil 500 |
| 1–9 | todas 200 | busca e perfil 500 |
| 1–14 | todas 200 | perfil 500 |
| 1–17 | todas 200 | todas 200 |
| 1–19 | **todas 200** | todas 200 |

**Consequência:**
- As migrações 9–19 **não derrubam o site no ar**: o código em produção continua respondendo em todos os estados intermediários.
- O deploy do código novo só pode vir **depois** da migração 17.
- Fora as esperas de lock já medidas (~21 s por migração pesada), não há indisponibilidade.

---

## 3. Código local: prontidão

| Verificação | Resultado | Por que não foi repetida |
|---|---|---|
| `npm run test:banco` | 608: 605 aprovados, 0 falhas, 3 `todo` (11/12) | Nenhum código mudou depois; só entrou um teste novo de PostgreSQL |
| `tests/postgres` | **54 de 54** (11/12, com o ensaio de restauração) | Nenhuma mudança depois |
| `tsc --noEmit`, ESLint | Sem erros (11/12, depois do último arquivo novo) | Idem |
| `next build` | Concluído (11/12); 0 senhas no `.next` | Nenhum arquivo do aplicativo mudou depois |
| E2E (Playwright) | 199 de 199 (09/12, `status: passed`) | **Nenhum arquivo de `app/`, `components/`, `lib/`, `public/`, `tests/e2e/` nem da configuração mudou** depois de 09/12 14:01 (conferido por data) |
| Conteúdo de um futuro commit | 46 modificados, 20 apagados, 198 novos; nenhum acima de 1 MB; **0 ocorrências** das senhas reais; nenhum campo de coordenada nas evidências | — |

**Pendência formal:** as mudanças não estão em commit; o commit depende de autorização. Push equivale a deploy (integração Git/Vercel). Ver a seção 4.

---

## 4. Dependências entre backup, migrações, publicação e deploy

```
Estação cifrada (D7) ─► D12/R1 backup real ─► R2 conferência (V1–V7) ─► D6 ensaio real (B6) + retorno (B7b)
                                                                                    │
R0 do dia (aprovado) ───────────────────────────────────────────────────────────────┤
                                                                                    ▼
                                      R3–R5 migrações 9–19 (janela) ─► R7 publicação ─► R8 validação + R8b backup
                                                │                                             │
                                                └─(≥ 17: o código novo funciona)──► R9 commit + push = deploy ◄┘ (preferência)
```

| Dependência | Motivo |
|---|---|
| R1 → R2 → D6 → R3 | Nenhuma migração sem backup real conferido e retorno ensaiado no estado exato do Supabase (plano Free sem backup automático) |
| D7 → R1 | Os backups têm coordenadas precisas; a conferência exige a cópia aberta em disco |
| R3–R5 → R9 | O código novo exige 1–17; antes disso, busca e perfil dariam 500 em produção |
| R3–R5 → R7 | A publicação exige as tabelas das migrações 11–19 |
| R7 → R8 → R9 (preferência) | Publicar o código novo só com os dados novos conferidos. O código atual aguenta 1–19 (seção 2.2), então não há pressa |
| D2 (240 s) → R7 | A publicação estimada (42–87 s) não cabe com folga em 90 s |
| Origem da publicação → R7 | É o banco local persistente (`dados/banco-local`); precisa estar na máquina que executa o R7 |

---

## 5. Proposta: D12 e D6 numa estação com disco inteiro cifrado

Objetivo: fazer R1, R2, D6 e a janela R3–R8 **num computador sob controle do responsável**, sem depender do BitLocker deste computador.

### 5.1 Requisitos da estação

| # | Requisito | Como comprovar |
|---|---|---|
| E1 | Sob controle do responsável (sem administração de terceiros) | Declaração do responsável |
| E2 | **Disco inteiro cifrado**, incluindo o espaço de troca (swap ou arquivo de paginação) | Windows: `manage-bde -status C:` = 100% e "Proteção Ativada"; macOS: `fdesetup status` = "FileVault is On"; Linux: raiz e swap em LUKS (`lsblk -o NAME,TYPE,FSTYPE` mostra `crypt`) |
| E3 | Rede sem inspeção de TLS (a rede institucional derruba o TLS do PostgreSQL) | `diagnostico-conexao.mjs` sem falha de camada |
| E4 | Node 26.x, Git, `gpg` | `node --version`, `gpg --version` |
| E5 | PostgreSQL 17 (cliente **17.11 ou mais novo**) e servidor descartável com PostGIS, como em `POSTGRES_DESCARTAVEL.md` | `pg_dump --version`; `tests/postgres` aprovado nessa máquina |
| E6 | Gerenciador de senhas com a frase-senha do `gpg` e as credenciais | Declaração do responsável |

### 5.2 O que levar e como

| Material | Como | Observação |
|---|---|---|
| Código, no estado exato deste computador | `git ls-files -co --exclude-standard` → arquivo `tar`, com uma lista de SHA-256 de cada arquivo; conferir a lista na estação | Sem commit (não autorizado). Ficam fora pelo `.gitignore`: `.env.local`, `node_modules`, `dados/banco-local`. Na estação: `npm ci` |
| Banco local persistente (`dados/banco-local`, origem da publicação, **dados reais com coordenadas**) | **Em fluxo, sem cópia aberta:** `tar -cf - dados/banco-local \| gpg --symmetric --cipher-algo AES256 -o banco-local.tar.gpg`; levar o `.gpg`; decifrar só na estação; conferir o SHA-256 | Exige autorização (cópia de dado real). Este computador já guarda esse banco aberto desde novembro (situação existente, não criada pela proposta) |
| `prod-ca-2021.crt` | Copiar (é público) | Impressão digital conferida pelas ferramentas |
| Credenciais | **Digitadas** na estação a partir do gerenciador de senhas, num `.env.local` novo | Nunca copiar o `.env.local` por e-mail, chat ou nuvem |

### 5.3 Sequência na estação

1. Confirmar E1–E6.
2. Rodar `npm run test:banco` e `tests/postgres` **uma vez**. Justificativa: é outra máquina, e o teste confirma o ambiente.
3. R0 (só leitura).
4. **D12/R1:** backup próprio e `pg_dump`, direto do Supabase para a estação (`ETAPA4_ENSAIO_RESTAURACAO.md`, seção 2).
5. **R2:** B3–B5, com V1–V7.
6. **D6:**
   - B6: migrações 9–19 e publicação "ligados" sobre a cópia real, com a origem decifrada, medindo tempos e tamanho;
   - B7b: retorno, medindo o tempo com o volume real.
7. Janela R3–R8, executada da própria estação. Ela tem a origem, o dump para o retorno e a rede adequada.
8. Guarda (`.tar.gpg`), limpeza B8, retenção e descarte (`ETAPA4_D7_CIFRAGEM.md`, seção 5).

---

## 6. O que ainda bloqueia a publicação

| # | Bloqueio | Depende de |
|---|---|---|
| 1 | **Não existe estação com disco inteiro cifrado** (este computador: BitLocker desligado e máquina de domínio corporativo) | Responsável (seção 5.1) |
| 2 | **D12 (backup real) não autorizado** | Responsável, depois do 1 |
| 3 | **D6 (ensaio e retorno com a cópia real) não autorizado** | Responsável, depois do 2 |
| 4 | Migrações 9–19 e publicação: autorização da janela | Responsável, depois do 3 |
| 5 | Commit, push e deploy: autorização própria | Responsável, depois das migrações (≥ 17) |

---

## 7. Próxima ação indispensável

**Preparar a estação cifrada (E1–E6) e, nela, autorizar o D12.** Sem backup real conferido, nenhuma migração pode começar. Todo o resto (código, testes, critérios, procedimentos, retorno) já está pronto e aprovado.

---

## 8. Arquivos desta etapa

| Arquivo | Mudança |
|---|---|
| `docs/infra/ETAPA4_PRONTIDAO_FINAL.md` | Novo (este relatório) |
| `docs/operacao/CHECKLIST_EXECUCAO_REMOTA.md` | Nova seção 9: sequência mínima restante |

Fora do repositório (pasta temporária da sessão): a saída do R0 e o código de `1203400` extraído para o teste de compatibilidade.
