# Etapa 4: preparação local P1 a P4

**Data:** 09/12/2026. **Natureza:** preparação e ensaio, **só local**.
- **Não houve nenhuma conexão com o Supabase:** nenhuma consulta, migração, escrita, publicação ou alteração de permissão.
- Nada foi publicado na Vercel; nada foi feito no Git (sem commit, sem push). O Gemini não foi chamado.
- O banco local persistente (`dados/banco-local`) **não foi aberto**: todos os ensaios usaram cópias em pasta temporária.
- A migração 20 não foi criada; nenhuma candidata foi efetivada; as decisões taxonômicas e a regra de divulgação v1 não mudaram.
- O estado remoto citado é o **último conhecido** (02/12/2026, `docs/operacao/VALIDACAO_REMOTA_RESULTADO.md`).

**Convenção:** [F] fato verificado nesta etapa; [H] estimativa; [R] recomendação.

**Correspondência com o diagnóstico.** O diagnóstico (`ETAPA4_DIAGNOSTICO.md`, seção 6) numerava P3 como "ensaio" e P4 como "decisões". Este trabalho segue a divisão do pedido: P1 documentação, P2 ferramenta, P3 segurança, P4 ensaios. As decisões ficam na seção 7, como recomendação.

---

## 1. Resultado por passo

| Passo | Resultado | Resumo |
|---|---|---|
| **P1** Atualização operacional | **Concluído** | Plano, checklist, bloqueios, validação, backup, privilégios e READMEs cobrem as migrações 9 a 19, os lotes 6 a 12, as tabelas da 19, a regra v1 e as 168 ocorrências; valores esperados vindos do ensaio |
| **P2** Ferramenta de publicação | **Concluído** | `publicar-dados.mjs` publica os lotes 10 a 12, as tabelas da 19, a regra v1 e as marcas nacionais, e altera (com conferência do estado anterior) as 18 linhas mudadas pelo lote 12. Integridade, idempotência, contagem, MD5, reconciliação, guarda de espaço, relatório de auditoria. 12 testes novos |
| **P3** Segurança e permissões | **Concluído (proposta; nada adotado)** | Proposta de papéis ampliada e testada no PostgreSQL real com dono não superusuário (10 de 10). Um achado corrigido: a política de alteração bloqueava a reversão da migração 19 |
| **P4** Ensaios | **Concluído** | Duas execuções completas do ensaio (23 e 24 etapas, **0 falhas**) a partir de um banco montado como o Supabase: migrações 9 a 19 com o grupo 15–17 atômico, backup, restauração, reversão estrutural e de dados, publicação, reconciliação, idempotência, rotas, espaço e disponibilidade |

---

## 2. Arquivos alterados e criados

**Criados:**

| Arquivo | Para quê |
|---|---|
| `docs/infra/ETAPA4_PREPARACAO_LOCAL.md` | Este relatório |
| `docs/infra/ENSAIO_ETAPA4.json` | Resumo da segunda execução do ensaio (sem coordenadas nem credenciais) |
| `scripts/banco/ensaio-etapa4.mjs` | Roteiro do ensaio P4 (PostgreSQL descartável, só loopback; banco e papéis próprios apagados no fim; backups com coordenadas apagados) |
| `tests/banco/etapa4-publicacao.test.mjs` | 12 testes da publicação ampliada (PGlite em memória) |
| `tests/banco/fixtures/etapa4-lotes.mjs` | Dados **sintéticos** no formato dos lotes 10, 11 e 12, lista nacional e regra v1 (usados pelos testes PGlite e PostgreSQL) |

**Alterados:**

| Arquivo | Mudança |
|---|---|
| `scripts/banco/publicar-dados.mjs` | Lotes de referência por conector (`ctfb@1`, `ctfb-referencia@1`, `flora-funga-atualizacao@1`); 22 tabelas (eram 10); recorte do lote 10 obrigatório (`completo`, `ligados`, `associados`); alterações do lote 12 por comando fixo, só a partir do estado anterior registrado; correspondências candidatas nunca publicadas; conferência das marcas nacionais pela regra em vigor; guarda de 450 MB dentro da transação; inserção em blocos de 5.000; `reconciliarPublicacao` (só leitura) |
| `scripts/banco/adaptador-remoto.mjs` | Guarda aceita os dois comandos fixos de alteração (e nenhum outro `update`); texto de revisão mostra o recorte, os lotes fora do escopo e as alterações; o recorte fica no plano e a execução usa o mesmo |
| `scripts/banco/executar-etapa.mjs` | `--lote10`; `relatorio.json` gravado depois da publicação; comando `reconciliar` (credencial de backup, só leitura); remoção da pasta temporária com novas tentativas |
| `supabase/propostas/papeis-minimos.sql` e `.reverter.sql` | Proposta ampliada (exige 1–19; seção 7, decisão 2) |
| `tests/postgres/papeis-minimos.test.mjs` | Bloco novo (publicação dos lotes 10–12 com `bemtevi_publicacao`, recusas pelo PostgreSQL); recusa de fonte ajustada (fonte de taxonomia agora é permitida, para o CTFB) |
| `docs/operacao/PLANO_OPERACIONAL.md` | Reescrito para 9–19: etapa 5B (18 e 19), etapa 7 com o conteúdo, o recorte e as 168 ocorrências, etapa 8 com os valores esperados atuais |
| `docs/operacao/CHECKLIST_EXECUCAO_REMOTA.md`, `BLOQUEIOS_E_TEMPOS.md`, `VALIDACAO_REMOTA_FINAL.md`, `BACKUP_E_RECUPERACAO.md`, `PRIVILEGIOS_E_CREDENCIAIS.md`, `PLANO_MIGRACOES.md` | 9–19; medições com volume real; evidências de backup, restauração e reversão; privilégios da proposta ampliada; o "migração 18" do índice único passou a "migração nova (decisão 3)" |
| `supabase/README.md`, `supabase/propostas/README.md`, `docs/infra/ETAPA4_DIAGNOSTICO.md` | Situação em 09/12; ponteiro para este relatório |

---

## 3. Ensaios realizados (P4)

### 3.1 Ambiente

- PostgreSQL 17.11 + PostGIS 3.6.2 descartável (`docs/operacao/POSTGRES_DESCARTAVEL.md`), 127.0.0.1:54329. O Supabase usa PostgreSQL 17.11 e PostGIS 3.3.7 [F, 02/12].
- **Banco "como o Supabase"** montado a partir de uma cópia do banco local:
  - na cópia, a regra v1 e o lote 12 foram revertidos pelas funções do projeto (os nomes da Flora voltam ao estado de v393.433, que é o do remoto);
  - migrações 1 a 8 registradas em `supabase_migrations.schema_migrations`;
  - referências (lotes 1 e 2) por COPY, como `publicar.mjs`;
  - ocorrências dos conjuntos aprovados pelo **próprio publicador** (`publicarLote`).
- Conferência da base [F]: 37.959 ocorrências públicas, 252 só por município, 60.154 espécies, 18.232 nomes populares públicos, 119 conjuntos, 143 marcas de espécie sensível, lotes 1 a 5. **Idênticas** à validação remota de 02/12. Tamanho: **246,1 MB** (o remoto tinha 268 MB; a diferença de ~22 MB são os schemas próprios do Supabase [H]).
- Sondas durante todo o ensaio: uma sessão com o papel `bemtevi_leitura` consulta a busca e os nomes populares a cada ~200 ms, com corte de 8 s (como o site); outra mede `pg_database_size` a cada ~300 ms.

### 3.2 Sequência e resultado (segunda execução; a primeira teve os mesmos resultados)

| # | Etapa | Resultado | Tempo |
|---|---|---|---|
| 1 | Backup do estado 1–8 pelo roteiro | 19 tabelas, 590.990 linhas, 8 migrações | 67 s |
| 2 | Conferência do backup (PGlite isolado) | `problemas` vazio, 28 FKs | 26 s |
| 3 | Migrações 9–14 (6 transações) | 14 registradas | 15 s |
| 3a | Rotas com 1–14 | Busca 200; **perfil e Assistente 500** (esperado: falta `avaliacao_nacional`) | — |
| 3b | Reversão estrutural 14 → 8 | 6 transações; **estrutura idêntica** à original | 8,6 s |
| 3c | 9–14 reaplicadas | 14 registradas | 14,5 s |
| 4 | Grupo 15+16+17 | **1 transação**; IUCN não legível; nacional legível | 0,3 s |
| 5 | Migrações 18 e 19 | 19 registradas | 11,7 s |
| 6 | Rotas com 1–19, antes dos dados | Todas 200; IUCN não legível | — |
| 7a | Reconciliação antes | Mostra o que falta por tabela; as 7 views diferem | 7 s |
| 7b | Simulação com recorte "completo" | 160.509 linhas | 2 s |
| 7c | **Publicação, recorte "ligados"** | 79.044 linhas inseridas, 18 alteradas; marcas nacionais = derivadas pela regra | 13 s |
| 7d | Reconciliação depois | **`completa = true`**: todas as tabelas e as 7 views públicas idênticas à origem (21.526 nomes, 182.094 entradas de busca, 70.210 classificações, 11.207 declarações, 3.970 proteções, 6 substituições, 3.833 avaliações nacionais) | 12 s |
| 7e | Idempotência | Nova simulação: 0 a inserir, 0 a alterar | 2 s |
| 8 | Rotas e regras de proteção | Ver 3.3 | — |
| 9a | Backup depois da publicação | 32 tabelas, 670.034 linhas, 19 migrações | 79 s |
| 9b | **Restauração completa num PostgreSQL novo** | `problemas` vazio: MD5 de todas as tabelas, 44 FKs, estrutura, contagens das views | 30 s |
| 10 | Reversão dos dados (regra v1, lote 12, lote 11) | Ver seção 4 | 176 s |
| 11a–d | Índice de busca: REFRESH comum × CONCURRENTLY | Ver seção 6 | — |

### 3.3 Rotas e regras de proteção depois da publicação [F]

Chamadas às funções reais da API (`lib/api/v1.ts`, `lib/api/assistente.ts` sem provedor generativo) com o papel de leitura:

| Verificação | Resultado |
|---|---|
| Busca "onça-pintada" | 200; 1 resultado: *Panthera onca* (antes dos dados: 0) |
| Perfil *Panthera onca* | 200; distribuição declarada 1 (BR-MT); **0 registros, 0 células** |
| Ocorrência × distribuição declarada | A declaração aparece no perfil e nunca em `publico.ocorrencia`, nas células ou nos municípios |
| *Aspidosperma parvifolium* (protegida só pela lista nacional) | Perfil com proteção nacional; 1 registro, **0 com célula** |
| Pequi (*Caryocar brasiliense*) | Proteção pelo táxon infraespecífico; 4 registros, 0 com célula |
| *Hoplias malabaricus* | 50 registros, 50 com célula (não protegida) |
| Espécie substituída (*Pleurophora anomala*) | 200 |
| Assistente (regras, sem Gemini) | 200 em todas as espécies; distingue registros de distribuição declarada |
| Células, municípios, malha, indicadores, fontes | 200 |
| IUCN pelo papel do site | **Não legível** em todos os estados |
| **168 ocorrências** | **252 → 420 só por município**; as 168 a mais são de **53 espécies** protegidas só pela lista nacional (conferido por consulta) |

---

## 4. Evidências de backup, restauração e reversão

| Evidência | Resultado [F] |
|---|---|
| Backup 1–8 e conferência num PGlite isolado | `problemas` vazio (duas execuções) |
| Backup 1–19 com dados e restauração num **PostgreSQL** novo | `problemas` vazio: contagem e MD5 de 32 tabelas, 44 chaves estrangeiras, estrutura e contagens das views |
| Reversão estrutural 14 → 8 pelo roteiro | Estrutura final idêntica à de antes (`estrutura.mjs`), depois reaplicação sem erro |
| Publicação: falha no meio | Testado (PGlite): uma restrição violada depois das alterações desfaz tudo, inclusive as linhas alteradas |
| Reversão dos dados no PostgreSQL real | `reverterRegra` (2 regras, 4 listas, 3.827 marcas); `reverterAtualizacao(12)` (19 linhas restauradas; 440 nomes, 46 espécies, 26 nomes populares retirados); `reverterReferencia(11)` (10.010 espécies, 13.434 nomes, 11.900 correspondências, 11.207 declarações). Ocorrências só por município voltaram a 252 |
| O que a reversão de dados **não** desfaz | Lotes 6 a 10, avaliações do MMA, licenças, regras e tratamentos, nomes e associações do lote 10: tabelas somente inserção, sem função de reversão. Só o backup cobre |
| Arquivos | Os backups do ensaio continham coordenadas precisas e foram **apagados**. O resumo (contagens, tempos, tamanhos, rotas; sem coordenadas) está em `docs/infra/ENSAIO_ETAPA4.json` |

**Limitação:** as funções de reversão de dados usam `delete` e desligam o gatilho "somente inserção" dentro da transação. A guarda do adaptador as recusa, e no Supabase exigiriam procedimento próprio e autorizado. A restauração **no Supabase** continua não implementada.

---

## 5. Capacidade e picos de armazenamento

**Medido localmente** [F] e **projetado para o Supabase** [H], somando os ~22 MB de diferença da base (246 local × 268 remoto). A projeção supõe que o remoto ainda tenha 268 MB; a etapa 0 precisa medir de novo.

| Momento | Local medido | Supabase projetado |
|---|---|---|
| Base (1–8) | 246 MB | 268 MB (último medido) |
| Depois de 9–14 | 302 MB (pico transitório 344–358 MB) | ~324 MB (pico ~380 MB) |
| Depois do grupo 15–17 | 303 MB | ~325 MB |
| Depois de 18 e 19 | 303 MB (pico transitório 353–359 MB) | ~325 MB (pico ~381 MB) |
| **Publicação "ligados": pico dentro da transação** | **405 MB** (`pg_database_size` antes do COMMIT, depois do REFRESH) | **~427 MB** |
| Depois da publicação "ligados" | 330 MB | **~352 MB** (70% de 500) |
| Publicação "completo" (+81.465 linhas: 32.544 nomes recebidos e 48.921 nomes populares a mais) | não executada; +~18 MB [H] pelo tamanho médio por linha | final ~370 MB; **pico ~445 MB** |
| Índice único + REFRESH CONCURRENTLY (se adotado) | índice de busca 61 → 89 MB (+28 MB permanentes); pico +42 MB durante o REFRESH | +28 MB permanentes |

Leitura:
- O diagnóstico estimava ~375 MB finais e pico de ~435 MB. Com o recorte "ligados", o medido projeta **~352 MB finais** e **~427 MB de pico**: **23 MB abaixo da guarda de 450 MB**.
- Com o recorte "completo", o pico projetado (~445 MB) fica a ~5 MB da guarda: a publicação pode ser **desfeita pela própria guarda**.
- O espaço morto das reconstruções é liberado no COMMIT (a view materializada antiga é removida). O `vacuum` comum recuperou só ~6 MB depois do ensaio todo.

---

## 6. Disponibilidade da busca

**Medido** [F], sonda a cada ~200 ms com o papel de leitura e corte de 8 s (como o site):

| Operação | Maior espera da busca | Falhas |
|---|---|---|
| Migrações 12 e 14 | 5,4 s e 5,6 s | 0 |
| Migrações 18 e 19 | 5,7 s (a 19 também segura os nomes populares: 5,6 s) | 0 |
| Grupo 15–17 | — (51 ms) | 0 |
| Publicação (REFRESH dentro da transação) | 6,2 s | 0 |
| REFRESH comum isolado | 5,4 s | 0 |
| **REFRESH CONCURRENTLY** (índice único criado só no banco do ensaio) | **0,14 s** (8,0 s de reconstrução, sem bloquear a leitura) | 0 |
| Backup, reconciliação, restauração em outro banco | < 0,3 s | 0 |

- O índice único é viável: **0 linhas repetidas** em (especie_id, tipo, texto, chave, posicao); criação em 0,3–0,4 s.
- O CONCURRENTLY **não ajuda as migrações 12, 14, 18 e 19**: elas removem e recriam a view materializada. Só ajudaria a publicação e as reconstruções futuras.
- Localmente, nenhuma espera passou do corte de 8 s. **No Supabase o tempo é desconhecido**: a consulta do índice nunca foi medida lá (a medição só leitura da etapa 0 existe, mas não foi executada), e o plano Free tem CPU compartilhada. Esperas acima de 8 s viram erro 500 na busca e no perfil.

---

## 7. Recomendações para as três decisões pendentes (nada foi efetivado)

### Decisão 1 — Recorte do lote 10 (nomes do CTFB)

| Opção | Linhas do lote 10 | Efeito público | Espaço |
|---|---|---|---|
| `completo` | 36.255 táxons, 52.484 nomes, 1.890 associações | Igual ao local | +~18 MB; pico ~445 MB (perto da guarda) |
| **`ligados`** | 3.711 táxons, 3.563 nomes, 1.890 associações | **Igual ao local**: as 7 views públicas idênticas (provado no ensaio); 21.526 nomes públicos | Pico ~427 MB |
| `associados` | só os táxons com associação ou correspondência de espécies de outra referência | **Perde 2.692 nomes de 1.721 espécies** do recorte MT, inclusive "onça-pintada" (o nome de *Panthera onca* vem pelo taxonID do lote 11) | Menor |

[R] **`ligados`.** Resultado público idêntico ao local, metade das linhas e ~18 MB a menos, com o pico longe da guarda. Os 48.921 nomes deixados de fora não estão ligados a nenhuma espécie da base e não aparecem em nenhuma view. Se espécies novas forem ligadas depois, uma nova publicação com o mesmo recorte acrescenta só o que faltar (idempotente).

Ressalvas:
- No remoto, o lote 10 ficaria **parcial**: o registro do lote descreve o arquivo completo. O recorte fica registrado no texto revisado e no `relatorio.json`, e o relatório de publicação deve citá-lo.
- O recorte "associados" do diagnóstico ("só os 647 nomes associados") esconderia nomes hoje públicos no local: **não recomendado**.

### Decisão 2 — Papéis e permissões mínimas

O que foi testado [F] (`tests/postgres/papeis-minimos.test.mjs`, 10 de 10, dono não superusuário com os atributos esperados do `postgres` do Supabase):
- `bemtevi_publicacao` publica tudo (lotes 10 a 12, tabelas da 19, alterações do lote 12, regra v1) **sem ser dono**.
- O PostgreSQL recusa:
  - alterar nome ou espécie não registrados na atualização, ou trocar o `id`;
  - apagar;
  - inserir correspondência candidata, fonte de ocorrências ou marca fora das listas de conservação;
  - ler ocorrências.
- `bemtevi_backup` exporta tudo e restaura idêntico, sem conseguir escrever.
- A reversão das migrações 15 a 19 funciona com a proposta aplicada.
- O site e a IUCN ficam inalterados.

**Achado corrigido:** uma subconsulta direta na política de alteração criava dependência de `atualizacao_referencia` e **bloqueava a reversão da migração 19**. A condição passou para uma função SQL num schema da proposta (`bemtevi_operacao`), removido pela reversão da proposta.

[R] **Adotar a proposta como etapa 6A**, depois da etapa 6 e antes da 7, e publicar com `bemtevi_publicacao` e fazer os backups com `bemtevi_backup`. Condições:
- as conferências P1–P7 (só leitura) confirmarem os atributos do `postgres` do Supabase (`rolbypassrls`, `rolcreaterole`, donos);
- novo backup antes;
- senha do `postgres` trocada e fora do uso diário depois da janela.

Se P1–P7 falharem, a alternativa é seguir com o `postgres` e as guardas do adaptador (proteção só de código) e trocar a senha depois da janela.

Custos a aceitar:
- o editor do painel e a CLI do Supabase passam a precisar de `set role bemtevi_dono`;
- **toda migração futura que recriar uma tabela usada pela publicação precisa repetir as concessões** (limitação testada);
- migração e reversão continuam com poderes equivalentes.

### Decisão 3 — Busca durante a reconstrução do índice

| Opção | Exige | Efeito |
|---|---|---|
| **A. Janela de manutenção** (REFRESH comum, como hoje) | Nada novo | 5 episódios de ~5–6 s locais (12, 14, 18, 19, publicação); no Supabase, possivelmente mais de 8 s → erro 500 na busca e no perfil durante a janela |
| B. Índice único + REFRESH CONCURRENTLY | **Migração nova** (seria a 20, não autorizada) e mudar `reconstruir_indice_busca` | Publicação e reconstruções futuras sem bloquear a busca (medido: 0,14 s). +28 MB permanentes, +42 MB de pico, REFRESH ~50% mais lento. Não resolve as migrações 12, 14, 18 e 19 |
| C. Construir outra view e trocar | Migração nova e reescrita das views | Troca em milissegundos; mais complexa; não ensaiada |

[R] **A para esta atualização**: janela de manutenção combinada, fora do horário de uso, com as etapas 3, 5B e 7 seguidas. As migrações 12, 14, 18 e 19 bloqueiam de qualquer forma, e B acrescentaria uma migração e espaço justamente na etapa mais perto da guarda.
- **B depois**, como decisão própria, se as reconstruções do índice passarem a ser frequentes (novas publicações com o site no ar).
- Antes da janela, medir no Supabase (só leitura, etapa 0) a consulta do índice. Se a projeção passar de 8 s, avisar que a busca ficará indisponível por alguns minutos.

---

## 8. Riscos e bloqueios remanescentes

| Tipo | Risco | Situação |
|---|---|---|
| Rede | O TLS do PostgreSQL não passa na rede institucional (inspeção "SEMA") | **Bloqueio**: exige outra rede ou liberação das portas sem inspeção |
| Segurança | Credencial administrativa exposta em 02/12; troca não conferida | Conferir antes de tudo |
| Segurança | Sem a 6A, só o código limita o `postgres` | Decisão 2 |
| Estado remoto | Tudo vem de 02/12; o tamanho pode ter mudado | Etapa 0 obrigatória |
| Capacidade | Pico projetado ~427 MB ("ligados") com guarda de 450 MB; a projeção supõe 268 MB no remoto | Medir na etapa 0; recorte "completo" arrisca a guarda |
| Disponibilidade | Esperas locais de 5–6 s; no Supabase, desconhecidas; acima de 8 s o site dá 500 | Janela de manutenção (decisão 3) |
| Disponibilidade | Entre as etapas 3 e 5 o perfil e o Assistente dão 500 com o código atual | Etapas 3, 4, 5 e 5B na mesma janela |
| Tempo de transação | A publicação levou 13 s localmente; o limite é 90 s, e no Supabase a ida e volta dos dados é pela rede (~79 mil linhas em JSON) | Medir na janela; o limite desfaz tudo se estourar |
| Recuperação | Depois da etapa 7, voltar ao estado anterior no Supabase exige restaurar do backup, o que **não está implementado** | Decisão e ferramenta próprias, se necessário |
| Integridade | A fonte já publicada precisa ser idêntica nos dois lados (`criado_em` incluído); se o remoto divergir, a ferramenta recusa | Comportamento desejado; conferir na simulação |
| Diferença do ensaio | PostGIS 3.6.2 local × 3.3.7 no Supabase; sem pooler; sem os schemas do Supabase | Limitação do ambiente local |
| Testes | O E2E "infraestrutura não configurada" depende do `.env.local` (registro anterior) | Ver seção 10 |

---

## 9. Operações que ainda exigem autorização expressa

1. Qualquer conexão com o Supabase, inclusive a pré-validação só leitura (R0/etapa 0) e as conferências P1–P7.
2. Uso de rede alternativa ou pedido de liberação de portas à TI.
3. Liberar `EXECUCAO_REMOTA_LIBERADA` em `scripts/banco/adaptador-remoto.mjs` (e `PUBLICACAO_REMOTA_LIBERADA` no publicador de ocorrências, que esta etapa não usa).
4. Criar e preencher as credenciais por função (`SUPABASE_MIGRACAO_URL`, `…_REVERSAO_URL`, `…_PUBLICACAO_URL`, `…_BACKUP_URL`).
5. Backup remoto (etapa 1).
6. Migrações remotas, cada etapa com janela: 9–14 (etapa 3), grupo 15–17 (etapa 5), 18–19 (etapa 5B).
7. Alteração de papéis e permissões remotas (etapa 6A), conforme a decisão 2.
8. Publicação dos dados (etapa 7), conforme a decisão 1 (recorte), incluindo a regra v1, que torna 168 ocorrências mais gerais.
9. Qualquer reversão remota, estrutural ou de dados.
10. Commit, push e deploy na Vercel (etapa 9).
11. Fora deste plano e não autorizados: criar a migração 20 (inclusive para o índice único da decisão 3), efetivar as 19 candidatas, chamar o Gemini real, publicar a categoria da IUCN.

---

## 10. Testes finais (09/12/2026, no estado final do código)

| Verificação | Resultado |
|---|---|
| Testes de banco (`npm run test:banco`, PGlite) | **603**: 600 aprovados, **0 falhas**, 3 pendentes (`todo` já documentados: amostra sem o CTFB, coberta por `ctfb.test.mjs`). Inclui os 12 novos de `etapa4-publicacao.test.mjs` e os 28 de publicação e adaptador da Fase 20, sem regressão |
| PostgreSQL real (`tests/postgres`, 8 arquivos) | **45 de 45** aprovados, 0 pulados (última execução completa) |
| TypeScript (`tsc --noEmit`) | Sem erros |
| ESLint | Sem erros |
| Build (`next build`) | Concluído |
| E2E (Playwright), computador e celular | **199 de 199** aprovados (inclui busca, ficha, mapa, Assistente, critérios da Etapa 3 em 390 px e 1366 px, responsividade, teclado, segurança) |
| Rotas de busca, ficha, mapa e Assistente com o PostgreSQL real e o volume real | 200 em todas, depois da publicação (seção 3.3) |
| Proteção e distinção ocorrência × distribuição declarada | Mantidas: 0 células para espécies protegidas; distribuição declarada só no perfil, nunca no mapa nem nas contagens; IUCN não legível em nenhum estado |
| Ensaio P4 (`scripts/banco/ensaio-etapa4.mjs`) | 2 execuções completas, 0 falhas; resumo em `docs/infra/ENSAIO_ETAPA4.json` |

**Falhas encontradas durante a execução e o que foi feito** (nenhuma foi tratada como aprovada antes de corrigida e repetida):

| Falha | Causa | Correção |
|---|---|---|
| Reversão da migração 19 recusada com a proposta de papéis aplicada (`cannot drop table … atualizacao_referencia`) | Subconsulta na política de alteração cria dependência no catálogo | Condição numa função SQL de corpo em texto, schema `bemtevi_operacao`, removido pela reversão da proposta; 10 de 10 |
| Conferência do backup marcada como falha depois de concluída (`ENOTEMPTY` ao apagar a pasta temporária) | Windows libera os arquivos do PGlite com atraso | `rm` com novas tentativas em `executar-etapa.mjs`; o teste repetido 3 vezes e na suíte completa: aprovado |
| Sonda de disponibilidade atribuía a espera à fase seguinte | A fase era lida no fim da consulta | Fase lida no início; ensaio repetido inteiro |
| Recorte "associados" igual a "ligados" | Incluía as correspondências das próprias espécies do CTFB | Só correspondências de espécies de outras referências; teste específico |
