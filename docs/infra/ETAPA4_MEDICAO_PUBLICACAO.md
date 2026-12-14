# Etapa 4: medição local do volume e do tempo da publicação (R7)

**Data:** 11/12/2026, 18:34–18:36 UTC. **Natureza:** medição **só local**, no PostgreSQL descartável.
- **Nenhuma conexão com o Supabase.** Nenhum dado do remoto foi copiado; o destino foi montado a partir de uma cópia do banco local, como nos ensaios anteriores.
- Nenhuma publicação real; o `transaction_timeout` da publicação **não foi alterado** (90 s); nenhuma migração 20; nenhum papel remoto criado ou alterado; sem commit, push ou deploy.
- O banco local persistente (`dados/banco-local`) não foi aberto: as origens foram **cópias** em pasta temporária. Cópias, bancos (`bemtevi_publicacao_*`) e papéis do cluster foram **apagados** no fim, e o cluster foi desligado.
- Os resultados têm só contagens, bytes e tempos. **Nenhuma linha de dado e nenhuma coordenada** (a publicação do bloco C não inclui ocorrências; a evidência foi conferida por padrão de texto).

**Convenção:** [F] medido nesta etapa; [H] estimativa; [R] recomendação.

**Base:** `ETAPA4_PLANO_SEGURANCA_PUBLICACAO.md` (seções 1.4 e 1.5, decisão D2), `TEMPOS_ETAPA4.json`, `scripts/banco/publicar-dados.mjs`, recorte do lote 10 = **"ligados"**.

---

## 1. Resultado em uma linha

A transação da publicação leva **9,0 s localmente** (3 rodadas: 8,9–9,1 s) e envia **22,8 MB**. No Supabase, a estimativa é de **42 a 87 s**, conforme a velocidade de envio e a latência. **Cabe em 90 s, mas sem a margem de 2× exigida** pelo plano, salvo com envio de ≥ 50 Mbit/s e latência de ~45 ms. Com **240 s**, a margem fica **≥ 2,6×** em todos os cenários realistas. [R] **Aumentar para 240 s só o `transaction_timeout` da função `publicacao`.**

---

## 2. Metodologia

### 2.1 Roteiro

`scripts/banco/medir-publicacao-etapa4.mjs` (novo):

1. **Destino modelo**, como o Supabase depois da etapa R5:
   - migrações 1–8;
   - lotes 1 e 2 no estado anterior à atualização da Flora;
   - ocorrências dos 119 conjuntos aprovados, pelo publicador real;
   - migrações 9–19 aplicadas;
   - 317,2 MB e 19 migrações registradas [F].

   A montagem é a de `medir-tempos-etapa4.mjs`, cujas funções foram exportadas.
2. **Origem:** cópia do banco local completo, em UTC.
3. **Plano**, uma vez (`planejarPublicacao`, só leitura): linhas por tabela e por lote, bytes do JSON de cada bloco de 5.000 linhas e tempo de serialização (`JSON.stringify`, mediana de 5 repetições).
4. **Três rodadas**, cada uma num banco novo copiado do modelo (`create database … template`), pelo **caminho real**: `simularPublicacao` → `executarPlano` → `publicarDados`.
   - Mesmo adaptador, função `publicacao`, guarda e preâmbulo com os limites atuais (`lock_timeout` 3 s, `statement_timeout` 60 s, `transaction_timeout` 90 s, `idle_in_transaction_session_timeout` 5 s).
   - Uma transação única.
5. **Instrumentação:** o `driverLocal` foi envolvido sem mudar o comportamento. Cada chamada ao banco registra:
   - fase, tipo de operação e tabela;
   - **bytes enviados** (texto SQL + parâmetros, UTF-8: é o que vai pela rede no protocolo de texto);
   - **bytes recebidos** (JSON das linhas devolvidas, aproximação);
   - duração.

   As consultas à origem (PGlite) feitas **com a transação aberta** também são medidas. O restante do tempo da transação é o do cliente (serialização e JavaScript).
6. **Testes de cada rodada:** reconciliação origem × destino completa (`reconciliarPublicacao`, pela função `backup`) e idempotência (novo plano sem nada a inserir ou alterar).

### 2.2 Ambiente

| Item | Valor |
|---|---|
| Servidor | PostgreSQL 17.11 (x86_64-windows), PostGIS 3.6.2, loopback `127.0.0.1:54329` |
| Máquina | i7-12700 (20 threads), 15,7 GB |
| Node | 26.13.0; driver `postgres` 4.1.1, `prepare: false` |

### 2.3 Comando executado

```
node --env-file=%LOCALAPPDATA%\bemtevi-pg-teste\ambiente.env --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/banco/medir-publicacao-etapa4.mjs <pasta-temporária>\medicao-publicacao.json --rodadas 3 --lote10 ligados
```

Evidência (só contagens, bytes e tempos): `docs/infra/MEDICAO_PUBLICACAO_ETAPA4.json`.

---

## 3. Resultados

### 3.1 Registros por tabela, volume e serialização [F]

| Tabela | Na origem | A inserir | Blocos | Bytes do JSON | Maior bloco | Bytes/linha | Serialização (ms) |
|---|---|---|---|---|---|---|---|
| `fonte` | 3 | 2 | 1 | 1.509 | 1.509 | 755 | 0 |
| `lote` | 7 | 7 | 1 | 10.021 | 10.021 | 1.432 | 0 |
| `arquivo_original` | 7 | 7 | 1 | 2.398 | 2.398 | 343 | 0 |
| `licenca_do_lote` | 8 | 8 | 1 | 3.837 | 3.837 | 480 | 0 |
| `avaliacao_nacional_recebida` | 5.034 | 5.034 | 2 | 2.133.333 | 2.120.570 | 424 | 1,2 |
| `nome_recebido` | 17.601 | 17.601 | 4 | 8.299.584 | **2.373.684** | 472 | 9,8 |
| `nome_popular_recebido` | 3.589 | 3.589 | 1 | 498.810 | 498.810 | 139 | 0,6 |
| `regra_nome_popular` | 1 | 1 | 1 | 487 | 487 | 487 | 0 |
| `decisao_regra_nome_popular` | 1 | 1 | 1 | 621 | 621 | 621 | 0 |
| `tratamento_nome_popular` | 3 | 3 | 1 | 3.058 | 3.058 | 1.019 | 0 |
| `nome_popular_tratado` | 3 | 3 | 1 | 446 | 446 | 149 | 0 |
| `decisao_tratamento_nome_popular` | 3 | 3 | 1 | 893 | 893 | 298 | 0 |
| `especie` | 10.056 | 10.056 | 3 | 2.012.019 | 1.007.048 | 200 | 1,9 |
| `nome_cientifico` | 13.874 | 13.874 | 3 | 4.111.222 | 1.497.347 | 296 | 5,6 |
| `associacao_por_nome_cientifico` | 1.890 | 1.890 | 1 | 650.010 | 650.010 | 344 | 0,8 |
| `correspondencia_taxonomica` (só efetivas) | 11.900 | 11.900 | 3 | 3.657.145 | 1.678.544 | 307 | 5,0 |
| `distribuicao_declarada` | 11.207 | 11.207 | 3 | 944.463 | 421.907 | 84 | 0,6 |
| `atualizacao_referencia` | 19 | 19 | 1 | 15.322 | 15.322 | 806 | 0 |
| `especie_substituida` | 6 | 6 | 1 | 837 | 837 | 140 | 0 |
| `regra_divulgacao` | 2 | 2 | 1 | 1.159 | 1.159 | 580 | 0 |
| `lista_referencia` | 4 | 4 | 1 | 955 | 955 | 239 | 0 |
| `taxon_sensivel` (marcas nacionais) | 3.827 | 3.827 | 1 | 193.543 | 193.543 | 51 | 0,1 |
| **Total de inserções** | — | **79.044** | **34** | **22.541.672** (22,5 MB) | 2,37 MB | 285 | **25,6** |
| Alterações do lote 12 (`nome_cientifico` 16; `especie` 2) | 18 | 18 | 2 | 10.364 | — | — | — |

- O recorte "ligados" selecionou 15.324 identificadores de táxon do lote 10, resultando em 3.711 nomes recebidos e 3.563 nomes populares. Nenhum lote da origem ficou fora do escopo.
- As 79.044 linhas são as mesmas do ensaio de 09/12 (`ETAPA4_PREPARACAO_LOCAL.md`, 3.2, etapa 7c), o que confirma a reprodutibilidade.

### 3.2 Registros por lote [F]

| Lote | Conteúdo | Linhas |
|---|---|---|
| 6, 7, 8, 9 (MMA) | avaliações nacionais 490 / 790 / 3.730 / 24; 1 lista em cada | 5.038 |
| 10 (CTFB, nomes, "ligados") | 3.711 nomes recebidos; 3.563 nomes populares; 1.890 associações | 9.164 |
| 11 (CTFB, recorte MT) | 10.010 espécies; 13.434 nomes recebidos; 13.434 nomes científicos; 11.207 distribuições declaradas; 11.900 correspondências efetivas | 59.985 |
| 12 (Flora v393.434) | 46 espécies; 456 nomes recebidos; 440 nomes científicos; 26 nomes populares; 19 registros de atualização; 6 substituições (**+18 alterações**) | 993 |
| Regra v1 (sem lote) | 3.827 marcas nacionais; 2 regras de divulgação | 3.829 |
| Metadados | 2 fontes, 7 lotes, 7 arquivos, 8 licenças, 1 regra e 3 tratamentos de nomes, com as decisões | 35 |
| **Total** | | **79.044 inserções + 18 alterações** |

### 3.3 Operações dentro da transação [F] (iguais nas 3 rodadas)

| Tipo | Chamadas | Linhas | Bytes enviados | Tempo local (ms, 3 rodadas) |
|---|---|---|---|---|
| `INSERT … jsonb_populate_recordset` | 34 | 79.044 | 22.547.112 | 1.259–1.372 |
| `UPDATE` (comandos fixos do lote 12) | 2 | 18 | 11.288 | 3–4 |
| **`DELETE`** | **0** | — | — | — |
| REFRESH do índice (`reconstruir_indice_busca`) | 1 | — | 43 | **6.262–6.332** |
| Conferências MD5 no destino | 24 | — | 267.048 | 424–431 |
| Contagens antes e depois | 46 | — | 2.720 | 178–375 |
| Catálogo (sequência, IUCN) | 23 | — | 7.128 | 17–18 |
| `setval` das sequências | 16 | — | 1.722 | 7 |
| Conferência das marcas nacionais | 1 | — | 1.131 | 73–74 |
| Tamanho do banco | 2 | — | 116 | 138–238 |
| Preâmbulo (`SET LOCAL` dos limites e do fuso) | 5 | — | 178 | 0 |
| `BEGIN` e `COMMIT` (do driver, fora da instrumentação) | 2 | — | — | — |
| **Total** | **156 idas e voltas** | | **22.838.486 B = 22,84 MB (21,78 MiB)** | |
| Recebido do destino | | | 3.557 B | |

### 3.4 Tempos locais [F]

| Medida | Rodada 1 | Rodada 2 | Rodada 3 |
|---|---|---|---|
| **Transação de escrita (total)** | **8.995 ms** | **8.914 ms** | **9.101 ms** |
| … no banco | 8.563 | 8.495 | 8.671 |
| … consultas à origem com a transação aberta (24, MD5) | 392 | 380 | 387 |
| … cliente (serialização e JavaScript) | 40 | 40 | 42 |
| Replanejamento antes da transação (53 transações só leitura; 276 KB enviados, 6 KB recebidos) | 1.344 | 1.061 | 1.005 |
| Execução completa (`executarPlano`) | 9.695 | 9.607 | 9.814 |
| Tamanho do destino: antes → depois | 317,2 → 404,1 MB | igual | igual |

- O **REFRESH responde por ~70%** do tempo da transação. Ele é maior do que nas medidas sem publicação (5,1 s), porque o índice cresce com os nomes novos.
- A **serialização é desprezível**: 25,6 ms para todo o JSON; 40 ms de tempo de cliente na transação.
- 404,1 MB de pico **local** antes do COMMIT; a guarda de 450 MB foi respeitada. No Supabase, somam-se ~22 MB de schemas próprios [H]: ~426 MB, como projetado em 09/12 (~427 MB).

### 3.5 Testes [F]

| Teste | Rodada 1 | Rodada 2 | Rodada 3 |
|---|---|---|---|
| Reconciliação origem × destino | `completa = true`; 7 de 7 views iguais | idem | idem |
| Idempotência (novo plano) | 0 a inserir, 0 a alterar | idem | idem |
| Marcas nacionais = derivadas pela regra v1 | 3.827 | 3.827 | 3.827 |
| Erros | nenhum | nenhum | nenhum |

---

## 4. Estimativa no Supabase

### 4.1 Modelo

Tempo da transação no Supabase = **banco × F** + origem e cliente (locais, inalterados) + **idas e voltas × latência** + **bytes × 1,03 ÷ velocidade de envio**.

| Parâmetro | Valor | Origem |
|---|---|---|
| Banco local (maior rodada) | 8,671 s | [F] 3.4 |
| F (Supabase ÷ local) | **3,8** (pior medida); variações 3,39 (só servidor) e 5,0 (folga para CPU compartilhada) | [F] `TEMPOS_ETAPA4.json` |
| Origem e cliente | 0,43 s | [F] |
| Idas e voltas | 156 | [F] 3.3 |
| Latência (ida e volta) | **~45 ms** nesta rede: TCP 36–40 ms e SSLRequest 34–36 ms em 11/12 [F]; uma transação com 4 idas e voltas levou 159–180 ms [F]. Variações de 100 e 250 ms | ver nota |
| Bytes enviados | 22,84 MB × 1,03 (cabeçalhos TCP/IP e TLS) = 23,5 MB = 188 Mbit | [F] + [H] |
| Velocidade de envio | **não medida** (exigiria conectar a um serviço externo); cenários de 5 a 100 Mbit/s | [H] |

**Nota (correção do plano de segurança):** a seção 1.2 do plano tratou os 159–180 ms de uma transação inteira (4 idas e voltas) como se fossem **uma** ida e volta, e estimou ~1,5 s de rede por transação de migração. A latência real é de ~40–45 ms. As estimativas das migrações estavam, portanto, **conservadoras** (~1 s a mais por transação). A correção não muda nenhuma conclusão do plano.

### 4.2 Tempo total estimado da transação [H] (entre parênteses: margem até 90 s | até 240 s)

**F = 3,8 (cenário de referência):**

| Latência \ envio | 5 Mbit/s | 10 Mbit/s | 20 Mbit/s | 50 Mbit/s | 100 Mbit/s |
|---|---|---|---|---|---|
| **45 ms** | 78,0 s (1,15× \| 3,08×) | 59,2 s (1,52× \| 4,05×) | **49,8 s (1,81× \| 4,82×)** | 44,2 s (2,04× \| 5,43×) | 42,3 s (2,13× \| 5,68×) |
| 100 ms | 86,6 s (1,04× \| 2,77×) | 67,8 s (1,33× \| 3,54×) | 58,4 s (1,54× \| 4,11×) | 52,7 s (1,71× \| 4,55×) | 50,9 s (1,77× \| 4,72×) |
| 250 ms | 110,0 s (**0,82×** \| 2,18×) | 91,2 s (**0,99×** \| 2,63×) | 81,8 s (1,10× \| 2,93×) | 76,1 s (1,18× \| 3,15×) | 74,3 s (1,21× \| 3,23×) |

**Sensibilidade ao fator F (latência de 45 ms):**

| F | 5 Mbit/s | 10 Mbit/s | 20 Mbit/s | 50 Mbit/s | 100 Mbit/s |
|---|---|---|---|---|---|
| 3,39 | 74,5 s (1,21× \| 3,22×) | 55,7 s (1,62× \| 4,31×) | 46,3 s (1,95× \| 5,19×) | 40,6 s (2,22× \| 5,91×) | 38,7 s (2,32× \| 6,20×) |
| 5,0 | 88,4 s (1,02× \| 2,71×) | 69,6 s (1,29× \| 3,45×) | 60,2 s (1,49× \| 3,99×) | 54,6 s (1,65× \| 4,40×) | 52,7 s (1,71× \| 4,56×) |

Composição no cenário de referência (F 3,8; 45 ms; 20 Mbit/s): banco **32,9 s** (dos quais REFRESH **24,1 s**), rede (idas e voltas) 7,0 s, envio 9,4 s, local 0,4 s = **49,8 s**.

### 4.3 Outros limites [H]

| Limite | Verificação | Margem |
|---|---|---|
| `statement_timeout` 60 s (por instrução) | Maior instrução = REFRESH, ~24,1 s (6,33 s × 3,8); maior INSERT < 1 s de banco + envio de 2,37 MB (2,0 s a 10 Mbit/s; 3,9 s a 5 Mbit/s) | **2,5×** |
| `idle_in_transaction_session_timeout` 5 s | Maior intervalo do cliente entre comandos: consultas MD5 à origem, < 0,1 s cada (0,39 s somadas em 24). O envio de um bloco grande não é "ocioso": o comando chega primeiro (Parse) e os dados vêm em seguida, já com o servidor processando a mensagem. Mesmo que contasse, o maior bloco leva 3,9 s a 5 Mbit/s | ≥ 1,3× a 5 Mbit/s; ≥ 2,5× a 10 Mbit/s |
| `lock_timeout` 3 s | Inserções não esperam a leitura do site; o REFRESH precisa de lock exclusivo no índice, que espera consultas da busca em andamento (cortadas pelo site em 8 s) | Igual ao das migrações: até 2 novas tentativas |
| Disponibilidade da busca | Só o REFRESH bloqueia a busca: **~24 s**, com 90 ou 240 s de limite | Não muda com o limite |
| Fora da transação | O replanejamento (53 transações curtas só leitura, ~424 idas e voltas) leva ~20 s a 45 ms; cada transação fica muito abaixo dos limites | — |

---

## 5. Avaliação: é preciso subir para 240 s?

**Critério do plano** (`ETAPA4_PLANO_SEGURANCA_PUBLICACAO.md`, 5.2): estimativa × 2 dentro do limite, ou ao menos × 1,5 para iniciar.

| Limite | Cenários (F 3,8) que atendem a × 2 | Cenários que atendem a × 1,5 | Cenários em que **estoura** |
|---|---|---|---|
| **90 s** (atual) | Só 45 ms com envio ≥ 50 Mbit/s | 45 ms com envio ≥ 10 Mbit/s; 100 ms com envio ≥ 20 Mbit/s | 250 ms com envio ≤ 10 Mbit/s |
| **240 s** | **Todos** (o pior, 250 ms e 5 Mbit/s, fica em 2,18×; com F = 5, em 1,99×) | Todos | Nenhum |

Fundamentos:
1. **Com 90 s, a publicação provavelmente passa, mas sem a margem que o plano exige para as outras etapas.** A margem depende de duas grandezas que não controlamos no dia: a velocidade de envio (não medida) e o CPU compartilhado do plano gratuito (F variou de 3,4 a 3,8 em minutos).
2. **Estourar o limite não corrompe nada:** a transação é desfeita por inteiro. Mas custa uma nova janela, com o REFRESH de ~24 s e o replanejamento repetidos.
3. **Subir o limite da transação não piora a disponibilidade.** As inserções não bloqueiam a leitura do site. O único bloqueio é o REFRESH no fim, de ~24 s com qualquer limite. O `statement_timeout` de 60 s continua protegendo contra uma instrução travada, e o `lock_timeout` de 3 s contra esperas de lock.
4. **O risco que sobra com 240 s** é uma sessão presa até 4 min em caso de falha de rede no meio. Com o `idle_in_transaction_session_timeout` de 5 s, uma sessão parada é encerrada em segundos.
5. **Dividir a publicação** (uma transação por lote) reduziria cada transação, mas criaria estados intermediários publicados e exigiria refazer as ferramentas e os testes. **Não recomendado.**

**[R] Recomendação final:** **subir para 240 s apenas o `transaction_timeout` da função `publicacao`** em `scripts/banco/adaptador-remoto.mjs`.
- Mantidos: `statement_timeout` 60 s, `lock_timeout` 3 s, `idle_in_transaction_session_timeout` 5 s; migração e reversão continuam em 90 s.
- A mudança é no **cliente** (aplicada por `SET LOCAL` em cada transação). **Não é** configuração do Supabase.
- Precisa de **decisão registrada (D2)** e de teste da guarda: ela só aceita os valores exatos de `LIMITES`.
- **Não foi feita nesta etapa.**

**Condição complementar:** no R0, no dia da janela, medir a **velocidade de envio** da rede usada (qualquer teste de velocidade comum, sem relação com o Supabase) e a latência (`diagnostico-conexao.mjs`). Critério de início do R7, com o limite escolhido, pelo modelo da seção 4.1:
- **90 s:** iniciar só se a estimativa for ≤ 60 s (× 1,5);
- **240 s:** iniciar se a estimativa for ≤ 120 s (× 2).

---

## 6. Limitações

- **Velocidade de envio não medida:** exigiria conexão com um serviço externo, fora do escopo. Os cenários cobrem de 5 a 100 Mbit/s.
- **F estimado:** vem da consulta do índice (`TEMPOS_ETAPA4.json`), não de inserções no Supabase. A inserção por `jsonb_populate_recordset` e o REFRESH podem escalar de forma diferente. Por isso há o cenário F = 5.
- **Bytes recebidos:** medidos pelo JSON das linhas devolvidas, aproximação do protocolo de texto (3,6 KB: irrelevante). Os bytes enviados são o texto SQL mais os parâmetros, sem o cabeçalho do protocolo do PostgreSQL (desprezível: 156 mensagens), com 3% para TCP/IP e TLS.
- **TCP:** o modelo supõe envio à velocidade nominal. Em blocos de 0,5 a 2,4 MB com 45 ms de latência, a partida lenta do TCP acrescenta frações de segundo por bloco, cobertas pelos cenários de latência maior.
- **Ambiente local:** sem pooler (Supavisor), sem TLS no loopback, sem os gatilhos de evento do Supabase (`pgrst_ddl_watch` não dispara em INSERT). PostGIS 3.6.2 local × 3.3.7 remoto (não afeta tabelas sem geometria).
- **Destino montado a partir do banco local**, no estado que reproduz o remoto (contagens idênticas às da pré-validação de 11/12), mas não é uma cópia do remoto. Isso só será feito no B6, com autorização.

---

## 7. Arquivos

| Arquivo | Situação |
|---|---|
| `docs/infra/ETAPA4_MEDICAO_PUBLICACAO.md` | Novo (este relatório) |
| `docs/infra/MEDICAO_PUBLICACAO_ETAPA4.json` | Novo: evidência (só contagens, bytes e tempos) |
| `scripts/banco/medir-publicacao-etapa4.mjs` | Novo: roteiro da medição (só PostgreSQL descartável) |
| `scripts/banco/medir-tempos-etapa4.mjs` | Alterado: `prepararBase`, `urlLocal`, `conectar` e `PAPEIS` passaram a ser exportados (sem mudança de comportamento) |
| `docs/infra/ETAPA4_PLANO_SEGURANCA_PUBLICACAO.md` | Alterado: nota apontando para esta medição e corrigindo a latência |
| `scripts/banco/adaptador-remoto.mjs`, `publicar-dados.mjs` | **Não alterados** (o limite de 90 s continua) |
