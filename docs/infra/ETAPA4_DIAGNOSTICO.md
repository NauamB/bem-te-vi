# Etapa 4: diagnóstico para uma eventual execução remota

**Data:** 07/12/2026. **Natureza:** só diagnóstico.
- **Não houve nenhuma conexão com o Supabase** nesta etapa: nenhuma consulta, migração, escrita ou alteração de permissão.
- Nada foi publicado na Vercel; nada foi feito no Git.
- O estado remoto descrito aqui é o **último conhecido** pelos documentos do projeto. Ele precisa ser reconferido, só em leitura, antes de qualquer decisão.

**Convenção:** [F] fato verificado (local ou em documento datado); [H] estimativa; [R] recomendação.

**Atualização (09/12/2026):** a preparação local P1 a P4 foi feita e está em `ETAPA4_PREPARACAO_LOCAL.md`. Os itens 5 e 6 da seção 3 (ferramenta e documentação) foram resolvidos lá; as estimativas de capacidade da seção 4.1 foram substituídas por medições.

---

## 1. Estado local e remoto conhecido

### 1.1 Local (medido em 07/12/2026)

| Item | Valor |
|---|---|
| Banco | PGlite em `dados/banco-local`, **481,2 MB** [F] |
| Migrações | **19**, todas com SHA-256 do registro (`bemtevi_local.migracao`) igual ao do arquivo [F] |
| Lotes | 12 (ver 1.3) [F] |
| Espécies | 70.210 [F] |
| Ocorrências públicas | 37.959 [F] (as mesmas da publicação de 18/11) |
| Nomes populares públicos | 21.526 [F] |
| Correspondências | 12.035 (11.900 efetivas, 135 candidatas) [F] |
| Espécies sensíveis (marcas) | 3.970 linhas em `taxon_sensivel` (143 espécies pela IUCN; 3.827 marcas nacionais) [F] |
| Cópias de segurança recentes | `~/Downloads/bem-te-vi-backups/banco-local-20261207-etapa22-antes-flora-434` e `…-etapa22-antes-migracao-19` (+ `.sha256`) [F] |

### 1.2 Remoto (Supabase): último estado conhecido

| Item | Valor | Fonte |
|---|---|---|
| Data da última consulta bem-sucedida | **02/12/2026**, parecer "INCONCLUSIVO" | `docs/operacao/VALIDACAO_REMOTA_RESULTADO.md:3-5` |
| Migrações | **1 a 8** aplicadas, SHA-256 igual ao local; 9 em diante ausentes | `:24-28`, `:134` |
| Servidor e tamanho | PostgreSQL 17.11, PostGIS 3.3.7; **268 MB** (limite do plano Free: 500 MB) | `:31` |
| Dados | 37.959 ocorrências públicas, 119 conjuntos, 57.960 espécies da Flora e Funga + 2.194 do GBIF, lotes 1 a 5, 18.232 nomes populares | `:55-67` |
| Papéis | `bemtevi_leitura` (SELECT nas 13 views); `bemtevi_site` (login, herda só a leitura); `anon` e `authenticated` sem nada; os quatro ainda com USAGE em `extensions` (a migração 9 não foi aplicada) | `:33-36` |
| API (com os dados reais remotos, em 02/12) | busca **500** (`publico.busca_palavra` não existe); perfil **500** (coluna `idioma_iso` não existe); as outras 6 rotas 200 | `:73-84` |
| Vercel | não reconferida; o último registro diz que dependia de `BANCO_LEITURA_URL` | `supabase/README.md:13-14` |
| Rede (04/12, rede atual) | o TLS do PostgreSQL cai (5432: ECONNRESET; 6543: sem resposta); proxy de inspeção de TLS ("SEMA") | `VALIDACAO_REMOTA_RESULTADO.md:116-127` |
| Credencial administrativa | foi exposta numa saída de ferramenta em 02/12; segundo o usuário, foi trocada; a troca não foi conferida | `:107` |

### 1.3 Lotes locais × remotos

| Lote | Conteúdo | Local | Remoto conhecido |
|---|---|---|---|
| 1 | IBGE, malha municipal 2025 | sim | sim |
| 2 | Flora e Funga v393.433 | sim | sim |
| 3, 4 | GBIF, ocorrências (flora e fauna) | sim | sim (só conjuntos aprovados) |
| 5 | GBIF, classificação da fauna (provisória) | sim | sim |
| 6–9 | MMA, listas nacionais 2026 | sim | **não** |
| 10 | CTFB v1.59, nomes populares (52.484) e associações (1.890) | sim | **não** |
| 11 | CTFB v1.59, recorte MT (10.010 espécies, 11.207 declarações) | sim | **não** |
| 12 | Flora e Funga v393.434, atualização incremental (46 espécies, 6 substituições) | sim | **não** |
| — | Regra de divulgação v1 + marcas nacionais em `taxon_sensivel` | sim | **não** |
| — | Licenças de lote, regras e tratamentos de nomes populares | sim | **não** |

---

## 2. Inventário das migrações

| # | Arquivo | SHA-256 (início) | Remoto conhecido | Efeito no remoto | Reversão |
|---|---|---|---|---|---|
| 1–8 | `20261116180000`… `20261118120000` | iguais (`39cfe66b`… `a3b0c010`) | aplicadas | — | — |
| 9 | `20261118180000_leitura_sem_schema_extensions` | `4ad0cdc1` | ausente | só revoga USAGE em `extensions` | `supabase/reversao/20261118180000.reverter.sql` |
| 10 | `20261130120000_indice_de_busca_por_palavras` | `a31616ab` | ausente | cria `protegido.indice_busca` (matview) e `publico.busca_palavra`: **necessária para a busca** | sim |
| 11 | `20261130130000_regras_de_nome_popular` | `a2f59305` | ausente | tabelas de regras (somente inserção) | sim |
| 12 | `20261130140000_proveniencia_do_nome_popular` | `698195e1` | ausente | `nome_popular` com `idioma_iso` e procedência; **recria o índice** | sim |
| 13 | `20261201120000_tratamento_de_nome_popular` | `55347c57` | ausente | tratamentos e decisões | sim |
| 14 | `20261201130000_nome_popular_efetivo` | `f60a76a1` | ausente | nome efetivo; **recria o índice** | sim |
| 15 | `20261201140000_categoria_iucn_publica` | `b0eb7eb1` | ausente | view IUCN; papel `conservacao`. **Grupo atômico 15+16+17** | sim (o grupo inteiro) |
| 16 | `20261201150000_listas_nacionais_de_ameacadas` | `553d56de` | ausente | listas do MMA; `avaliacao_nacional`: **necessária para o perfil** | sim (o grupo inteiro) |
| 17 | `20261202120000_avaliacao_iucn_sem_leitura_publica` | `2cc5d072` | ausente | revoga a leitura pública da IUCN | sim (nunca devolve a leitura) |
| 18 | `20261204120000_nome_popular_associado_por_nome_cientifico` | `2478e8ea` | ausente | associação por nome (CTFB); **recria o índice** | sim |
| 19 | `20261207120000_referencia_fauna_e_divulgacao` | `098faaf8` | ausente | correspondências, distribuição declarada, atualização de referência, regra de divulgação; nomes por fonte; **recria o índice**; 4 views novas | `supabase/reversao/20261207120000.reverter.sql` |

**Compatibilidade da API atual com cada estado**, verificada nesta etapa: `scripts/auditoria/compatibilidade-api.mjs` roda as rotas reais em bancos em memória com dados sintéticos e o papel do site. Resultado em `docs/infra/COMPATIBILIDADE_API.json`.

| Migrações aplicadas | Busca | Perfil (e Assistente, que usa o perfil) | Demais rotas | IUCN legível | Campos da Etapa 3 |
|---|---|---|---|---|---|
| 1–8 (Supabase hoje) | **500** | **500** | 200 | não | — |
| 1–9 | **500** | **500** | 200 | não | — |
| 1–14 | 200 | **500** (`avaliacao_nacional` não existe) | 200 | não | — |
| 1–17 | 200 | 200 | 200 | não | vazios (a API não consulta) |
| 1–18 | 200 | 200 | 200 | não | vazios |
| 1–19 | 200 | 200 | 200 | não | **presentes** |

[F] O código atual **quebra a busca e o perfil** em qualquer Supabase com menos de 17 migrações. O mínimo funcional é **1–17**. Com 1–17, o site funciona sem os blocos novos da ficha, porque a API confere a migração 19 antes de usá-la.

---

## 3. Diferenças identificadas

1. **Estrutura:** faltam 11 migrações no remoto (9 a 19) [F].
2. **Dados:** os lotes 6 a 12, licenças, regras, tratamentos, regra de divulgação e marcas nacionais existem só no local [F].
3. **Nomes populares:** 18.232 no remoto × 21.526 no local. A diferença soma as regras e tratamentos (−69) e o CTFB (+646 associados e os nomes das espécies novas do lote 11) [F].
4. **Proteção geográfica:** no remoto valem só as 143 espécies marcadas pela IUCN. A regra v1 local acrescenta as marcas nacionais (168 ocorrências de 53 espécies passam de célula para município) [F]. **Publicar a regra torna a exibição mais restritiva.**
5. **Ferramentas:** `scripts/banco/publicar-dados.mjs` (bloco C) conhece MMA, licenças, regras e tratamentos, **mas não** os lotes 10 a 12, `associacao_por_nome_cientifico`, `correspondencia_taxonomica`, `distribuicao_declarada`, `atualizacao_referencia`, `especie_substituida`, `regra_divulgacao` nem as marcas nacionais de `taxon_sensivel` [F] (`publicar-dados.mjs:28-39`; `PLANO_MIGRACOES.md:309`).
6. **Documentação desatualizada** [F]:
   - `PLANO_OPERACIONAL.md`, `CHECKLIST_EXECUCAO_REMOTA.md`, `BLOQUEIOS_E_TEMPOS.md` e `VALIDACAO_REMOTA_FINAL.md` cobrem só as migrações 9 a 17.
   - Os valores esperados (18.163 nomes, 9 lotes) são anteriores aos lotes 10 a 12.
   - `BLOQUEIOS_E_TEMPOS.md:26` chama de "migração 18" um índice único proposto; o número 18 já é do CTFB.
   - `supabase/README.md` está datado de 23/11.
   - O README de `supabase/reversao/` foi corrigido nesta etapa para "9 a 19".

---

## 4. Riscos e bloqueios

| Tipo | Risco | Evidência | Mitigação |
|---|---|---|---|
| **Bloqueio de rede** | O TLS do PostgreSQL não passa na rede institucional | `VALIDACAO_REMOTA_RESULTADO.md:116-132` | Usar outra rede ou pedir liberação das portas 5432 e 6543 sem inspeção. Nunca desligar a verificação de TLS |
| **Segurança** | Credencial administrativa exposta em 02/12; troca não conferida | `:107` | Confirmar a troca antes de tudo; credenciais por função (`SUPABASE_*_URL`, hoje não definidas) |
| **Segurança** | Só o código limita o papel `postgres`; migração e reversão teriam o mesmo poder | `PRIVILEGIOS_E_CREDENCIAIS.md:15`, `:42` | Etapa 6A (papéis mínimos), testada localmente; decisão pendente |
| **Segurança** | Leitura pública da IUCN | — | Grupo 15+16+17 numa transação (sem janela de exposição); conferir `has_table_privilege` = false depois. Verificado: nenhum estado testado expõe a IUCN |
| **Disponibilidade** | Migrações 12, 14, 18 e 19 e cada reconstrução do índice deixam a busca indisponível por **~9–19 s**; o site corta consultas em 8 s, e há 500 nessa janela | `BLOQUEIOS_E_TEMPOS.md:16-24` (12 e 14 medidas; 18 e 19 [H], mesma operação) | Janela de manutenção combinada; opção pendente: índice único + `REFRESH CONCURRENTLY` |
| **Disponibilidade** | Entre as migrações 9 e 16 o perfil continua quebrado | seção 2 | Aplicar 9 a 17 na mesma janela; deploy (bloco D) só depois |
| **Capacidade** | Ver 4.1 | — | Medir num ensaio no PostgreSQL descartável antes; guarda de 450 MB nas ferramentas |
| **Integridade** | O bloco C não conhece os dados novos (lotes 10 a 12 etc.) | seção 3, item 5 | Ampliar `publicar-dados.mjs` e testar entre bancos em memória e no PostgreSQL descartável antes de qualquer uso remoto |
| **Integridade** | Ids internos: o remoto precisa receber as espécies novas (lotes 11 e 12) com **os mesmos ids** do local | ids 60.155–70.210 só no local | A publicação deve copiar ids, não regerar (conferir por MD5 depois) |
| **Integridade** | A ordem dos dados importa: as marcas nacionais dependem das espécies novas e da lista do MMA | `scripts/banco/sensibilidade.mjs` | Publicar a regra **depois** dos lotes 6 a 12; ou rodar a sincronização no remoto com a mesma regra |
| **Desempenho** | `publico.especie.ocorrencias` é subconsulta por espécie (~100 ms) | `docs/operacao/DESEMPENHO.md` | A busca já usa um agregado; conferir os tempos com 70 mil espécies |
| **Reversão** | Não há reversão automática dos dados do bloco C no remoto | `PLANO_OPERACIONAL.md:128` | Backup antes; as reversões locais de lote (`reverterReferencia`, `reverterAtualizacao`, `reverterRegra`) existem, mas **nunca foram usadas no remoto** |
| **Backup** | Nenhum backup remoto feito; a restauração no Supabase não foi implementada; os backups do plano Free não foram verificados | `BACKUP_E_RECUPERACAO.md:7`, `:75-76` | Etapa 1 (backup) e 2 (conferência) obrigatórias; restauração só ensaiada em banco isolado |

### 4.1 Capacidade [H]

Estimativa a partir dos tamanhos locais por tabela (com índices). **Não substitui uma medição.**

| Componente | Estimativa |
|---|---|
| Remoto hoje (último medido) | 268 MB |
| Índice de busca (migração 10, recriado por 12, 14, 18 e 19), com os nomes do recorte | +~61 MB (local: 60,6 MB) |
| Lotes 6–9 (MMA) | +~2 MB |
| Lote 10 (CTFB nomes + táxons + associações) | +~21 MB (publicar só os 647 nomes associados: ~0,06 MB; decisão pendente) |
| Lote 11 (recorte MT) | +~24 MB (medido na Etapa 2.2) |
| Lote 12, regra, marcas nacionais, licenças, regras | +~1 MB |
| **Total estimado** | **~375 MB** (75% do limite) |
| **Pico transitório** (cada reconstrução do índice cria a matview nova antes de liberar a antiga; tuplas mortas até o vacuum) | **até ~435 MB**: perto da guarda de 450 MB |

[R] Antes de qualquer etapa remota, ensaiar a sequência inteira no **PostgreSQL descartável** (Fase 20.5) a partir de um backup remoto, medindo o tamanho em cada passo. Considerar publicar só os 647 nomes associados do lote 10.

---

## 5. Plano de backup e reversão

| Momento | O quê | Ferramenta | Situação |
|---|---|---|---|
| Antes de tudo | Backup do banco local persistente | cópia de pasta + `.sha256` | feito (2 cópias de 07/12) |
| Etapa 1 (remota) | Backup do Supabase: NDJSON por tabela, registro de migrações, estrutura, contagens das views e manifesto com SHA-256 | `executar-etapa.mjs backup` (`backup.mjs`) | pronto; **nunca executado no remoto** |
| Etapa 2 | Conferência do backup: restauração num PGlite isolado (MD5, FKs, estrutura) | `executar-etapa.mjs conferir-backup` | ensaiada localmente (877.149 linhas) |
| Reversão de estrutura | Migrações 19 → 9, cada uma numa transação; grupo 17+16+15 inteiro; recusa remover tabela com dados | `executar-etapa simular/executar reversao` + `supabase/reversao/` | 9–19 com script; testada em PGlite e no PostgreSQL descartável |
| Reversão de dados | Lote do CTFB (11), atualização da Flora (12), regra v1 | `reverterReferencia`, `reverterAtualizacao`, `reverterRegra` | testadas localmente (retrato idêntico); **não adaptadas ao adaptador remoto** |
| Restauração completa no Supabase | — | — | **não implementada**; depende de decisão (restaurar do backup próprio ou do backup do plano) |

[R] Critério para reverter: qualquer erro, SHA-256 divergente, contagem diferente do esperado, privilégio novo, IUCN legível ou 500 novo (critérios de `PLANO_MIGRACOES.md:139-145`, que precisam incluir as rotas da Etapa 3).

---

## 6. Plano de execução recomendado (futuro; nada autorizado)

**Fase preparatória — local:** pode ser feita sem autorização remota, se você aprovar.

| Passo | O quê |
|---|---|
| P1 | Atualizar `PLANO_OPERACIONAL.md`, o checklist e os valores esperados para as migrações 9 a 19 e os lotes 6 a 12 |
| P2 | Ampliar o bloco C (`publicar-dados.mjs`) para os lotes 10 a 12, as tabelas da migração 19 e a regra v1, com ids preservados e conferência por MD5 |
| P3 | Ensaiar a sequência completa no PostgreSQL descartável a partir de uma cópia com o estado 1–8 e os dados do remoto (backup sintético hoje; real depois da etapa 1), medindo tempo, bloqueios e tamanho |
| P4 | Decidir: recorte do lote 10, etapa 6A, `REFRESH CONCURRENTLY`, termos do GBIF Backbone |

**Fase remota** (cada passo com autorização expressa e janela combinada):

| Etapa | O quê | Depende de |
|---|---|---|
| R0 | Pré-validação só de leitura: rede, TLS, credencial nova, estado (migrações, tamanho, contagens) | rede liberada; senha trocada |
| R1 | Backup remoto | R0 |
| R2 | Conferência do backup (restauração isolada) | R1 |
| R3 | Migrações 9 a 14, uma por transação, **em janela de manutenção** (busca indisponível por ~10 s na 12 e na 14) | R2 |
| R4 | Grupo 15+16+17 numa transação; conferir que a IUCN não está legível | R3 |
| R5 | Migrações 18 e 19, cada uma numa transação (busca indisponível por ~10 s em cada) | R4 |
| R6 | Permissões: conferência; 6A só se aprovada | R5 |
| R7 | Bloco C: lotes 6–9, 10 (ou recorte), 11, 12, regras, tratamentos, regra v1, marcas nacionais; reconstrução do índice ao fim | R6; P2 |
| R8 | Validação funcional: as 8 rotas, busca da onça, perfil com os campos da Etapa 3, contagens por MD5 | R7 |
| R9 | Push e deploy na Vercel (bloco D) | R8 e autorização própria |

Com R3 a R5 seguidos, o site atual (que exige 1–17) só funciona no fim de R4. O deploy da versão nova (R9) só depois de R8. Hoje produção e código já estão desalinhados (seção 1.2).

---

## 7. Operações que exigirão autorização expressa

1. **Qualquer conexão com o Supabase**, inclusive a pré-validação só de leitura (R0).
2. Uso da rede alternativa ou pedido de liberação das portas à TI.
3. Liberar a trava `EXECUCAO_REMOTA_LIBERADA` em `scripts/banco/adaptador-remoto.mjs`.
4. Criar e usar as credenciais por função (`SUPABASE_MIGRACAO_URL`, `…_REVERSAO_URL`, `…_PUBLICACAO_URL`, `…_BACKUP_URL`).
5. Backup remoto (R1).
6. Cada etapa de migração (R3, R4 e R5), com janela de manutenção.
7. Alteração de permissões ou papéis remotos (R6 e 6A).
8. Publicação de dados (R7): inclui o recorte do lote 10, a regra v1 (que torna 168 ocorrências mais gerais) e a decisão sobre a IUCN, que continua **sem** publicação.
9. Push no GitHub e deploy na Vercel (R9).
10. Fora deste plano, e não autorizados: criar a migração 20, efetivar as 19 candidatas, chamar o Gemini real.

**Limitação deste diagnóstico:** tudo o que diz respeito ao remoto vem de documentos de 02/12 (estado) e 04/12 (rede). Nada foi reconferido nesta etapa, porque isso exige conexão, que não foi autorizada.
