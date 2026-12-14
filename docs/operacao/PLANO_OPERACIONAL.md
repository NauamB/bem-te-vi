# Plano operacional: migrações 9–19 e publicação do bloco C (atualizado na Etapa 4/P1, 09/12/2026)

**Nada aqui está autorizado.** Cada etapa precisa de autorização escrita própria, com escopo e janela de horário. Este plano descreve **o que** seria feito e **como verificar**. Ele não pressupõe que alguma etapa vá acontecer.

> **Atualização (11/12/2026): a execução segue `docs/infra/ROTEIRO_FINAL_PUBLICACAO.md`**, com os comandos exatos e as autorizações A0–A6. Este plano continua valendo para os critérios de cada etapa. Mudanças em relação ao texto abaixo:
> - **Proteção do backup real sem BitLocker:**
>   - o `pg_dump` vai em fluxo para o `gpg` e volta em fluxo para o `pg_restore`, nunca em claro no disco;
>   - o backup próprio, as cópias temporárias (`TMP`/`TEMP`) e o diretório de dados do PostgreSQL descartável ficam em pastas com EFS;
>   - a guarda é só em `.gpg`.
> - **Etapa 1 (backup):** backup próprio **e** `pg_dump` 17.11 (D3).
> - **Etapa 2 (conferência):** V1–V5 com a cópia real. V6 e V7 decorrem de V4 + V5. O tempo da restauração (B4) é a estimativa do retorno.
> - **D6 reduzido:** não há ensaio de migração e publicação sobre a cópia real. A cobertura vem do B4 (PostGIS e tempo), da simulação só leitura do R7 (a publicação é atômica), dos ensaios com volume real reconstruído e do ensaio sintético de retorno.
> - **Etapas 3–5:** validação intermediária reduzida a `remoto.mjs inspecionar`; validação completa depois da 5B.
> - **Etapa 6A:** fora da conclusão (D9).
> - **Etapa 7:** `transaction_timeout` de 240 s (D2).
> - **Etapa 9:** push = deploy. O código em produção (`1203400`) funciona em todos os estados de 8 a 19; o código novo exige ≥ 17.
> - **Retorno depois da etapa 7:** remover os 3 schemas, restaurar o dump e reaplicar a reversão da 9, numa transação. **Não** usar `pg_restore --clean` (falha; `ETAPA4_ENSAIO_RESTAURACAO.md`).
> - **Testes:** não se repetem antes da janela (nenhum código mudou depois dos aprovados). Não rodar testes com a trava liberada.

A sequência inteira foi **ensaiada** no PostgreSQL 17.11 descartável, a partir de um banco montado como o Supabase de 02/12 (migrações 1 a 8, lotes 1 a 5, só conjuntos aprovados; contagens idênticas às da validação remota). Resultados em `docs/infra/ETAPA4_PREPARACAO_LOCAL.md` (roteiro do ensaio: `scripts/banco/ensaio-etapa4.mjs`).

Documentos de apoio: `CHECKLIST_EXECUCAO_REMOTA.md` (itens a repetir antes de cada execução), `BLOQUEIOS_E_TEMPOS.md`, `PRIVILEGIOS_E_CREDENCIAIS.md`, `BACKUP_E_RECUPERACAO.md`, `PLANO_MIGRACOES.md` (dependências e reversões), `docs/dados/REGRA_DIVULGACAO_GEOGRAFICA.md`.

## Regras comuns a todas as etapas

- **Uma etapa por vez**, cada uma com autorização própria. Ao fim de cada uma: parar, guardar as evidências e decidir a próxima.
- **Ferramenta:** `scripts/banco/executar-etapa.mjs`, roteiro que só encadeia as funções revisadas do adaptador e do backup (testado de ponta a ponta: `tests/postgres/executar-etapa.test.mjs` e o ensaio da Etapa 4).
  - `simular` grava `plano.json` e `revisao.sql` na pasta da etapa (fora do repositório) e imprime o SHA-256. A revisão humana é feita sobre `revisao.sql`.
  - `executar` exige esse SHA-256, confere que `revisao.sql` não mudou, e o adaptador replaneja e recusa plano ou banco que mudou.
  - Com o Supabase, `executar` é **recusado** enquanto `EXECUCAO_REMOTA_LIBERADA = false` (testado: recusa antes de conectar). Liberar exige decisão registrada, e a trava volta a `false` logo depois.
  - `reconciliar` (novo, só leitura nos dois lados) compara a origem com o destino por tabela, pelas linhas alteradas e pelas views públicas, e grava `reconciliacao.json`.
- **Limites** em toda transação (`LIMITES`): `lock_timeout` 3 s, `statement_timeout` 60 s, `transaction_timeout` 90 s (**240 s na publicação**, Etapa 4, D2) e ociosidade 5 s. Estourar qualquer um deles desfaz a transação inteira.
- **Janela de manutenção:** as migrações 12, 14, 18 e 19 e a publicação (etapa 7) recriam ou reconstroem o índice de busca. No ensaio com o volume real, cada uma deixou a busca **esperando até ~5–6 s** (abaixo do corte de 8 s do site, sem erro); no Supabase o tempo pode ser maior (ver `BLOQUEIOS_E_TEMPOS.md`). Executar fora do horário de uso.
- **Evidências** ficam fora do repositório, numa pasta da execução: arquivos de revisão, SHA-256 anotados, `relatorio.json`, `reconciliacao.json`, saídas de validação e horários. **Nunca** gravar senha, URL com credencial nem coordenada sensível.
- **Credenciais:**
  - sem a proposta de papéis, as de dono são o `postgres`, cada uma pela sua variável;
  - com a proposta (etapa 6A), cada operação usa o seu login;
  - a variável só é preenchida durante a janela da etapa.

## Etapas

### Etapa 0 — Pré-validação

| Item | Conteúdo |
|---|---|
| Pré-condições | Autorização escrita da etapa; código no mesmo estado que será usado; testes locais verdes: `npm run test:banco`, as suítes de `tests/postgres`, `tsc`, `lint` e `test:e2e` |
| Credencial | `bemtevi_site` (dados públicos) e, só para metadados, `postgres` em transação só leitura (ou `bemtevi_validacao`, se a 6A já existir) |
| Comandos | `node --use-system-ca scripts/auditoria/validacao-remota.mjs <saida.json>`: partes A, B e C, todas só leitura (`VALIDACAO_REMOTA_FINAL.md`) |
| Resultado esperado | Migrações 1 a 8 com SHA-256 igual ao local, **9 a 19 ausentes**; contagens da Fase 19 (`CHECKLIST_EXECUCAO_REMOTA.md`, 2.8); IUCN ausente; `C.prontidao.indice.aprovado = true`; tamanho do banco anotado (último conhecido: 268 MB) |
| Interromper se | Qualquer divergência de SHA-256, de contagem ou de privilégio; `C.prontidao.indice.aprovado = false` (consulta > 7 s, ou consulta × 3,75 > 40 s, ou × 2 ≥ 60 s; Etapa 4, D1); tamanho acima de ~300 MB (a margem calculada até a guarda de 450 MB deixa de valer) |
| Recuperação | Nada foi alterado: só corrigir a causa e repetir |
| Evidências | `saida.json` e o seu SHA-256; resultados de P1–P7; tempo medido |

### Etapa 1 — Backup

| Item | Conteúdo |
|---|---|
| Pré-condições | Etapa 0 aprovada |
| Credencial | Função `backup` (`SUPABASE_BACKUP_URL`): hoje `postgres` (snapshot só leitura); com a 6A, `bemtevi_backup` |
| Comando | `node --use-system-ca scripts/banco/executar-etapa.mjs backup <pasta>` |
| Resultado esperado | `manifesto.json` com todas as tabelas de `protegido`, contagens, MD5, SHA-256, 8 migrações registradas e estrutura. No ensaio: 62 s, sem efeito na busca |
| Interromper se | Erro de RLS (`row-level security`), de tempo ou de fuso; contagens diferentes das da etapa 0 |
| Recuperação | Nada foi alterado no Supabase; repetir |
| Evidências | Pasta do backup **fora do repositório**, com acesso restrito (contém coordenadas precisas); SHA-256 do `manifesto.json` |

### Etapa 2 — Validação de integridade do backup

| Item | Conteúdo |
|---|---|
| Pré-condições | Etapa 1 concluída |
| Credencial | Nenhuma remota. Banco **isolado** local |
| Comando | `node --use-system-ca scripts/banco/executar-etapa.mjs conferir-backup <pasta>` (PGlite novo em pasta temporária, apagado no fim) |
| Resultado esperado | `problemas` vazio. No ensaio: 23 s |
| Interromper se | Qualquer problema |
| Recuperação | Refazer a etapa 1 |
| Evidências | Relatório da restauração. Apagar o banco isolado depois |

### Etapa 3 — Migrações 9 a 14

| Item | Conteúdo |
|---|---|
| Pré-condições | Etapas 0–2 aprovadas; janela de manutenção |
| Credencial | Função `migracao` (`SUPABASE_MIGRACAO_URL`), `postgres`. **Não usar a 6A antes da 9** (ver `PRIVILEGIOS_E_CREDENCIAIS.md`, 2.1) |
| Comandos | `simular migracao <pasta> --ate 20261201140000` (6 transações: 9 a 14; o grupo fica de fora); revisão de `revisao.sql` e anotação do SHA-256; liberação da trava; `executar migracao <pasta> <sha256>` |
| Resultado esperado | 14 migrações registradas, com SHA-256 igual ao local. No ensaio: 13,5 s; tamanho de 246 → 302 MB (pico transitório 354 MB) |
| Interromper se | Qualquer erro, inclusive `lock timeout` ou `statement timeout`. A transação em curso é desfeita, e as anteriores ficam aplicadas |
| Recuperação | **Depois de um tempo-limite:** simular de novo (o plano antigo é recusado), revisar e continuar das pendentes. **Para desfazer:** `simular reversao <pasta> 20261118120000`, revisão e `executar reversao <pasta> <sha256>`. **Ensaiado:** reversão 14 → 8 em 7,9 s, com a estrutura final idêntica à original, e reaplicação em seguida |
| Evidências | `revisao.sql` e o SHA-256 aprovado; horário de início e fim de cada transação; mensagens de erro, se houver |

### Etapa 4 — Validação intermediária

| Item | Conteúdo |
|---|---|
| Pré-condições | Etapa 3 concluída |
| Credencial | `bemtevi_site` e metadados como na etapa 0 |
| Comandos | `validacao-remota.mjs`; busca com status 200; `has_schema_privilege('bemtevi_leitura', 'extensions', 'USAGE') = false` (efeito da 9) |
| Resultado esperado | 1 a 14 com SHA-256 igual; contagens da etapa 0 inalteradas; nenhum privilégio novo de `bemtevi_leitura` além de SELECT nas views novas. **O perfil (e o Assistente) responde 500 até a etapa 5** (`avaliacao_nacional` ainda não existe; confirmado no ensaio) |
| Interromper se | Qualquer divergência |
| Recuperação | Reversão até a 8 (etapa 3) |
| Evidências | Saída da validação e o seu SHA-256 |

### Etapa 5 — Grupo atômico 15 + 16 + 17

| Item | Conteúdo |
|---|---|
| Pré-condições | Etapa 4 aprovada; testes de duas sessões e de bloqueios verdes no mesmo estado do código |
| Credencial | Função `migracao`, `postgres` |
| Comandos | `simular migracao <pasta> --ate 20261204120000`: deve haver **uma** transação, com as três migrações; revisão; `executar migracao <pasta> <sha256>` |
| Resultado esperado | 17 migrações; IUCN sem leitura pública; perfil volta a 200. No ensaio: 51 ms |
| Interromper se | Erro ou tempo-limite. O grupo inteiro é desfeito e nada fica registrado (testado) |
| Recuperação | Depois de um `lock timeout`, o **mesmo plano** pode ser reexecutado. Para desfazer, a reversão até a 14 reverte as três numa transação; ela se recusa se já houver fonte de conservação, ou seja, depois da etapa 7 |
| Evidências | Arquivo de revisão, SHA-256 e horário |

### Etapa 5B — Migrações 18 e 19

| Item | Conteúdo |
|---|---|
| Pré-condições | Etapa 5 concluída; janela de manutenção (as duas recriam o índice de busca) |
| Credencial | Função `migracao`, `postgres` |
| Comandos | `simular migracao <pasta>` (2 transações: 18 e 19, cada uma sozinha); revisão; `executar migracao <pasta> <sha256>` |
| Resultado esperado | 19 migrações; views novas `classificacao_vigente`, `distribuicao_declarada`, `protecao_especie`, `especie_substituida` legíveis pelo site (vazias até a etapa 7); campos da Etapa 3 presentes na API, ainda vazios. No ensaio: 10,7 s; 302 → 303 MB (pico transitório 353 MB) |
| Interromper se | Erro ou tempo-limite (só a transação em curso é desfeita) |
| Recuperação | Reversão até a 17 (`simular reversao <pasta> 20261202120000`): os scripts da 19 e da 18 recusam-se a apagar tabelas com dados |
| Evidências | Arquivo de revisão, SHA-256 e horário |

### Etapa 6 — Validação de permissões e views

| Item | Conteúdo |
|---|---|
| Pré-condições | Etapa 5B concluída |
| Credencial | `bemtevi_site`; metadados como na etapa 0 |
| Comandos | `validacao-remota.mjs` (A: `privilegios_bemtevi_leitura.publico_sem_select` = só `avaliacao_iucn`; `anon_authenticated` com 0 objetos); `has_table_privilege(p, 'publico.avaliacao_iucn', 'SELECT') = false` para `bemtevi_leitura`, `bemtevi_site`, `anon` e `authenticated`; as 4 views da 19 legíveis; as 8 rotas e o Assistente (sem Gemini) com status 200 |
| Interromper se | IUCN legível por qualquer papel público; rota com erro 500 nova |
| Recuperação | Reversão até a 17 ou até a 14 |
| Evidências | Saída das consultas |

### Etapa 6A (opcional, decisão separada) — Papéis mínimos

| Item | Conteúdo |
|---|---|
| Pré-condições | Etapa 6 aprovada; P1–P7 conferidos e compatíveis; novo backup (etapa 1); **decisão 2 de `ETAPA4_PREPARACAO_LOCAL.md`** |
| Credencial | `postgres` |
| Comando | `supabase/propostas/papeis-minimos.sql` (ampliada na Etapa 4: exige 1–19; cobre os lotes 10 a 12, as tabelas da 19 e a regra v1), revisado, numa transação |
| Resultado esperado | Tudo de `protegido` e `publico` com dono `bemtevi_dono`; privilégios públicos idênticos; site respondendo |
| Interromper se | Qualquer conferência do próprio script falhar (o script se desfaz sozinho) |
| Recuperação | `papeis-minimos.reverter.sql` (testado: estrutura idêntica à anterior) |
| Evidências | Saída do script e a comparação da estrutura |

### Etapa 7 — Publicação do bloco C

| Item | Conteúdo |
|---|---|
| Pré-condições | Etapa 6 aprovada; **decisão 1 (recorte do lote 10)** registrada; janela de manutenção (a reconstrução do índice segura a busca até o fim da transação); origem = **cópia temporária** de `dados/banco-local` feita pelo roteiro (o banco persistente nunca é aberto), em UTC, apagada no fim |
| Credencial | Função `publicacao`: `postgres` ou, com a 6A, `bemtevi_publicacao` |
| Comandos | `reconciliar <pasta-antes> --lote10 <recorte>` (só leitura: o que falta); `simular publicacao <pasta> --lote10 <recorte>`; revisão de `revisao.sql` (recorte, lotes fora do escopo, tabelas, linhas, alterações, SHA-256 do conteúdo); `executar publicacao <pasta> <sha256>` (grava `relatorio.json`); `reconciliar <pasta-depois> --lote10 <recorte>` |
| O que entra (uma transação) | Lotes 6 a 9 (MMA: fonte, lotes, arquivos, 5.034 avaliações); licenças dos lotes 2 e 6 a 12; 1 regra, 1 decisão, 3 tratamentos, 3 nomes tratados, 3 decisões; **lote 10** conforme o recorte; **lote 11** (13.434 nomes recebidos, 10.010 espécies, 13.434 nomes científicos, 11.207 declarações de distribuição); **lote 12** (456 nomes recebidos, 26 nomes populares, 46 espécies, 440 nomes científicos, 19 registros de mudança, 6 espécies substituídas) e a **alteração de 16 nomes científicos e 2 espécies** já existentes, só se estiverem no estado anterior registrado; 1.890 associações por nome; **11.900 correspondências efetivas** (as 135 candidatas não entram); **regra v1** (2 linhas), 4 listas nacionais e **3.827 marcas nacionais** |
| Resultado esperado (recorte "ligados", ensaiado) | 79.044 linhas inseridas e 18 alteradas; MD5 origem × destino iguais por tabela; marcas nacionais idênticas às que a regra deriva no destino; índice refeito; IUCN fechada; `reconciliar` com `completa = true` (as 7 views públicas idênticas à origem). No ensaio: 12,2 s; tamanho 303 → 330 MB, com **pico de 405 MB dentro da transação** |
| Efeito visível | **168 ocorrências de 53 espécies passam a ser exibidas só por município** (no ensaio: 252 → 420), por causa das marcas nacionais da regra v1. A exibição fica **mais restritiva**, nunca menos |
| Interromper se | Plano diferente do revisado; licença não publicável; conflito; linha alterada fora do estado anterior e do final; marcas diferentes das derivadas; tamanho acima de 450 MB; tempo-limite |
| Recuperação | Falha = nada gravado (uma transação; testado com falha depois das alterações). Depois de concluída: ver `BACKUP_E_RECUPERACAO.md`, seção 6 (reversão dos dados ensaiada localmente; no Supabase exige procedimento autorizado) |
| Evidências | `revisao.sql`, SHA-256, `relatorio.json` (contagens, MD5, tamanho antes e depois) e `reconciliacao.json` antes e depois |

### Etapa 8 — Validação funcional

| Item | Conteúdo |
|---|---|
| Pré-condições | Etapa 7 concluída |
| Credencial | `bemtevi_site`; metadados como na etapa 0 |
| Comandos | `validacao-remota.mjs`; auditoria das 18 espécies (`scripts/auditoria/consistencia.mjs`); busca, perfil, mapa e Assistente pela API com o papel do site |
| Resultado esperado | 12 lotes; 70.210 espécies; **21.526 nomes populares públicos** (recortes "ligados" e "completo"); 3.970 marcas de espécie sensível; 37.959 ocorrências públicas (inalterado), **420 só por município**; busca "onça-pintada" → *Panthera onca*, perfil com distribuição declarada BR-MT, 0 registros e 0 células; *Aspidosperma parvifolium* (protegida só pela lista nacional) com 0 células; pequi com a proteção do táxon infraespecífico; Assistente (regras) separando registro de declaração; 0 falhas na auditoria |
| Interromper se | Qualquer falha |
| Recuperação | Decisão própria (ver a etapa 7) |
| Evidências | Saídas e SHA-256 |

### Etapa 9 — Preparação do push e do deploy (separada)

| Item | Conteúdo |
|---|---|
| Pré-condições | Etapas 3–8 aprovadas; autorização **específica** para commit, push e deploy (o push dispara o deploy automático da Vercel) |
| Credencial | Nenhuma de banco |
| Comandos | Revisão do diff; `npm run test:e2e` no estado exato; commit e push **só com autorização** |
| Resultado esperado | Site publicado com o código que exige as migrações 1 a 17 (e usa a 19 quando presente) |
| Interromper se | Qualquer teste falhar |
| Recuperação | Reverter o deploy pela Vercel (as migrações são compatíveis com o código antigo: nenhuma coluna pública some) |
| Evidências | Hash do commit e identificador do deploy |
