# Checklist de execução remota (Fase 20.4; atualizado na Etapa 4/P1, 09/12/2026)

Para repetir **imediatamente antes** das migrações no Supabase. Cada item tem o comando ou a consulta e o critério. Um único item reprovado **interrompe** a execução.

**Situação em 09/12/2026:** nada foi executado no Supabase. A sequência inteira (migrações 9 a 19 e publicação do bloco C) foi ensaiada no PostgreSQL descartável (`docs/infra/ETAPA4_PREPARACAO_LOCAL.md`).

## 0. Autorização e travas

| # | Item | Critério |
|---|---|---|
| 0.1 | Autorização escrita, com escopo (etapa de `PLANO_OPERACIONAL.md`) e janela de horário | Registrada |
| 0.1a | Decisões da Etapa 4 registradas: recorte do lote 10 (só para a etapa 7), papéis (só para a 6A), estratégia do índice | Registradas pelo responsável |
| 0.2 | `EXECUCAO_REMOTA_LIBERADA` em `scripts/banco/adaptador-remoto.mjs` | `false` até a autorização. A mudança para `true` é revisada e desfeita logo depois da execução |
| 0.3 | Teste de atomicidade com **duas sessões** (`tests/postgres/atomicidade-15-17.test.mjs`) contra um PostgreSQL local descartável com PostGIS (`TESTE_POSTGRES_URL`, ver `POSTGRES_DESCARTAVEL.md`) | Passou. **03/12/2026:** 3 de 3 aprovados, 0 pulados (PostgreSQL 17.11, PostGIS 3.6.2). Repetir junto com as demais suítes de `tests/postgres/` e com o ensaio `scripts/banco/ensaio-etapa4.mjs` (23 etapas, 0 falhas em 09/12/2026) no estado do código que vai ser executado |
| 0.4 | Janelas de bloqueio (`BLOQUEIOS_E_TEMPOS.md`) | Janela de manutenção combinada. As migrações 12, 14, 18 e 19 e a reconstrução do índice na publicação seguram a busca: ~5–6 s cada no ensaio com o volume real, sem erro (corte do site: 8 s); no Supabase pode ser maior. O grupo 15–17 segura `protegido.fonte` por ~11 ms. Os limites do adaptador (`LIMITES`: lock 3 s, instrução 60 s, transação 90 s — **240 s na publicação** (Etapa 4, D2) —, ociosidade 5 s) estão em vigor e testados com sessões concorrentes |
| 0.5 | Medição só leitura no Supabase (`BLOQUEIOS_E_TEMPOS.md`, seção 5) | Critério da Etapa 4 (D1): consulta do índice ≤ 7 s; consulta × 3,75 ≤ 40 s; (consulta × 3,75) × 2 < 60 s. Durante a janela, parar se uma migração passar de 40 s. Senão, interromper e rever os limites |
| 0.6 | Sequência e credenciais | Seguir `PLANO_OPERACIONAL.md`; credenciais e privilégios em `PRIVILEGIOS_E_CREDENCIAIS.md` (conferências P1–P7 antes da etapa 6A) |

## 1. Conexões, TLS e credenciais (local, sem imprimir valores)

| # | Item | Critério |
|---|---|---|
| 1.1 | Variáveis por função no `.env.local`: `SUPABASE_MIGRACAO_URL`, `SUPABASE_REVERSAO_URL`, `SUPABASE_PUBLICACAO_URL`, `SUPABASE_BACKUP_URL` (dono) e `BANCO_LEITURA_URL` (`bemtevi_site`) | Presentes e interpretáveis, conferidas só por sim ou não, **sem parâmetros na URL** (o adaptador recusa `?…`). As de dono não usam o papel do site, e a de validação não usa administrador (o adaptador recusa). São variáveis separadas, mas a mesma credencial `postgres`: ver `PRIVILEGIOS_E_CREDENCIAIS.md` |
| 1.2 | `.env.local` ignorado e não rastreado (`git check-ignore`, `git ls-files`) | Ignorado, sem histórico |
| 1.3 | Varredura de segredos nos arquivos versionados e versionáveis | Zero ocorrências |
| 1.4 | TLS do PostgreSQL nas portas 5432 e 6543 (pedido de TLS e aperto de mão, sem credenciais) | TLS concluído e certificado validado pela raiz do Supabase (SHA-256 em `lib/banco/certificado-supabase.ts`) |

## 2. Estado remoto (só leitura: `node --use-system-ca scripts/auditoria/validacao-remota.mjs <saida.json>`; critérios completos em `VALIDACAO_REMOTA_FINAL.md`)

| # | Item | Critério (valores da Fase 20.1) |
|---|---|---|
| 2.1 | Migrações registradas | 1 a 8, com SHA-256 igual ao local; 9 a 19 ausentes; nenhuma só no remoto |
| 2.2 | Views de `publico` | As 13 de 18/11. Nenhuma de `busca_palavra`, `avaliacao_iucn`, `avaliacao_nacional` nem das 4 views da 19 |
| 2.3 | `bemtevi_leitura` | SELECT nas 13 views; nada de escrita; nada em `protegido`; sem CREATE |
| 2.4 | `bemtevi_site` | Pode entrar, não é superusuário, não ignora RLS, só herda `bemtevi_leitura`; `select` em `protegido` negado (42501) |
| 2.5 | `anon` e `authenticated` | SELECT em 0 objetos; sem USAGE em `publico` |
| 2.6 | RLS | 19 de 19 tabelas de `protegido` |
| 2.7 | **IUCN não pública** | `to_regclass('publico.avaliacao_iucn')` nulo (antes do passo B) |
| 2.8 | Contagens | 37.959 ocorrências; 11.415 sem espécie; CC BY 36.158 e CC0 1.801; **CC BY-NC 0**; 252 só por município; flora 27.495 e fauna 10.464; 60.154 espécies; 119 conjuntos; 142 municípios; 18.232 nomes populares; lotes 1 a 5 com as versões e DOIs de 18/11 |
| 2.9 | Amostra de 18 espécies (municípios, células, registros) × banco local | 0 divergências |

## 3. Backup (ver `BACKUP_E_RECUPERACAO.md`)

| # | Item | Critério |
|---|---|---|
| 3.1 | Exportação pela função `backup` (só leitura, snapshot) | Concluída; `manifesto.json` com SHA-256 registrado |
| 3.2 | Restauração em banco isolado | `problemas` vazio: MD5, chaves estrangeiras, estrutura e contagens |
| 3.3 | Guarda da cópia | Fora do repositório, com o SHA-256 do manifesto anotado |

## 4. Testes locais (no mesmo estado do código que vai ser executado)

| # | Comando | Critério |
|---|---|---|
| 4.1 | `npm run test:banco` | 0 falhas (os `todo` existentes continuam `todo`) |
| 4.2 | `npx tsc --noEmit` e `npm run lint` | Sem erros |
| 4.3 | `npm run test:e2e` (build, Playwright e responsividade) | 0 falhas |

## 5. Simulação e revisão

| # | Item | Critério |
|---|---|---|
| 5.1 | `simular migracao <pasta> --ate 20261201140000` (etapa 3), `simular migracao <pasta> --ate 20261204120000` (etapa 5) e `simular migracao <pasta>` (etapa 5B) | Etapa 3: 6 transações (9 a 14, uma a uma). Etapa 5: 1 transação com **15 + 16 + 17 juntas**. Etapa 5B: 2 transações (18 e 19) |
| 5.1a | `simular publicacao <pasta> --lote10 <recorte decidido>` (etapa 7) e `reconciliar <pasta> --lote10 <recorte>` | O texto revisado mostra o recorte, os lotes fora do escopo (nenhum esperado), as tabelas, as 18 linhas alteradas e os SHA-256 |
| 5.2 | Revisão humana do arquivo, com o SHA-256 anotado | Aprovada |
| 5.3 | Plano de reversão simulado antes (`executar-etapa.mjs simular reversao <pasta> 20261118120000`) | Gerado e revisado (só lê o registro) |

## 6. Execução (quando autorizada)

- Uma operação por vez: `node --use-system-ca scripts/banco/executar-etapa.mjs executar <operação> <pasta> <sha256>` (roteiro sobre `executarPlano`; sequência em `PLANO_OPERACIONAL.md`).
- Se o banco ou o plano mudou desde a revisão, a execução é recusada: simular e revisar de novo.

## 7. Depois de cada passo

| # | Item | Critério |
|---|---|---|
| 7.1 | `validacao-remota.mjs` | Migrações aplicadas com SHA-256 igual; contagens da seção 2.8 inalteradas |
| 7.2 | IUCN | `has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') = false` |
| 7.3 | Rotas | Busca, perfil, ocorrências, mapa (células e municípios) e Assistente sem Gemini com status 200 (pelas funções da API, com o papel do site). O perfil responde 500 entre as etapas 3 e 5 (esperado) |
| 7.3a | Depois da etapa 7 | `reconciliar`: `completa = true`; 420 ocorrências só por município (eram 252); *Panthera onca* com distribuição declarada e 0 registros |
| 7.4 | Auditoria das 18 espécies (`consistencia.mjs`) | 0 falhas |
| 7.5 | Trava | `EXECUCAO_REMOTA_LIBERADA` de volta a `false` |

## 8. Interromper e reverter

- **Interromper** em qualquer item reprovado ou em qualquer condição de `PLANO_MIGRACOES.md`, seção 7.
- **Reverter** com `simular reversao`, revisão e `executarPlano` (função `reversao`). Os scripts recusam-se a apagar dados. Se a reversão for recusada, a recuperação dos dados vem do backup da seção 3.

## 9. Sequência mínima restante para concluir (11/12/2026)

> **Substituída pelo roteiro final: `docs/infra/ROTEIRO_FINAL_PUBLICACAO.md`.** A "estação cifrada" (outra máquina) deu lugar à proteção EFS + `gpg` + fluxo neste computador. O D6 foi reduzido ao R2. As fases são: 0 aceite (A0) → 1 pasta cifrada → 2 R0 → 3 D12 → 4 R2 e guarda → 5–6 migrações 9–19 → 7 publicação → 8 validação e backup final → 9 fechar a janela → 10 commit, push = deploy → 11 limpeza. A tabela abaixo fica como registro.

Situação e fundamentos: `docs/infra/ETAPA4_PRONTIDAO_FINAL.md`. Cada passo remoto tem autorização própria. **Push = deploy** (integração Git/Vercel).

| # | Passo | Onde | Pré-requisito | Aprovação | Situação |
|---|---|---|---|---|---|
| 1 | **Estação cifrada:** computador sob controle do responsável, com disco inteiro cifrado, Node 26, ferramentas 17.11 e PostgreSQL descartável (`ETAPA4_PRONTIDAO_FINAL.md`, seção 5) | outra máquina | — | Critérios de D7 cumpridos naquela máquina | **pendente: próxima ação** |
| 2 | **D12 / R1:** backup real (B1 próprio + B2 `pg_dump`) direto do Supabase para a estação cifrada | estação | 1; autorização D12 | Manifesto e SHA-256 registrados | pendente |
| 3 | **R2:** B3–B5 (V1–V7) com a cópia real | estação | 2 | V1–V7 aprovados | pendente |
| 4 | **D6:** B6 (9–19 + publicação "ligados" sobre a cópia real) e B7b (retorno) com tempos medidos | estação | 3; cópia **cifrada** do banco local levada à estação | N3 e N4 aprovados; tempos dentro de `BLOQUEIOS_E_TEMPOS.md` | pendente |
| 5 | **R0 do dia:** `diagnostico-conexao.mjs --consulta` e `validacao-remota.mjs` | qualquer | — | `indice.aprovado = true`; estado igual ao do R1 | aprovado em 11/12 (repetir no dia) |
| 6 | **R3–R5:** migrações 9–19 numa janela (`EXECUCAO_REMOTA_LIBERADA = true` só durante ela) | estação | 3, 4 e 5 | 19 registradas, SHA igual, IUCN não legível, 8 rotas 200 | pendente |
| 7 | **R7:** publicação, recorte "ligados", regra v1, `transaction_timeout` 240 s | estação | 6 | Reconciliação completa; 252 → 420 só por município | pendente |
| 8 | **R8 e R8b:** validação funcional e novo backup do estado final | estação | 7 | Tudo 200; auditoria sem falhas | pendente |
| 9 | **R9:** commit, push (= deploy) e conferência das rotas de produção por HTTP | qualquer | 6 (o código novo exige ≥ 17); de preferência 8 | Rotas 200 em produção | pendente |
| 10 | **Fechamento:** trava de volta a `false`, variáveis por função esvaziadas, limpeza B8 na estação, retenção e descarte (`ETAPA4_D7_CIFRAGEM.md`, seção 5) | estação | 9 | Registro | pendente |

**Ordem obrigatória:**
- **2 → 3 → 4 → 6:** nenhuma migração sem backup real conferido e retorno ensaiado.
- **6 antes do 9:** o código novo exige as migrações 1–17.
- O código em produção (commit `1203400`) responde 200 em todos os estados de 8 a 19 (conferido em 11/12). Por isso o deploy pode esperar o fim do passo 8 sem tirar o site do ar.
- A 6A (papéis mínimos) fica para depois do passo 8, numa janela própria (D9).
