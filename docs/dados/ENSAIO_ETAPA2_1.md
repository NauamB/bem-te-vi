# Etapa 2.1: ensaio local da arquitetura taxonômica

> **Atualização (Etapa 2.2, 07/12/2026):** a proposta foi promovida à migração 19 (`supabase/migrations/20261207120000_referencia_fauna_e_divulgacao.sql`), com uma mudança: os nomes populares passam a chegar pelo taxonID da mesma fonte, sem o critério de associação extra; e só a declaração de MT é guardada. Ver `ETAPA2_2_CONSOLIDACAO.md`.

**Data:** 07/12/2026. **Resultado:** **aprovado** em todos os critérios do ensaio. Resultado completo, legível por máquina, em `ENSAIO_REFERENCIA_FAUNA_RESULTADO.json`.

**Onde rodou.** Numa **cópia descartável** do banco local (pasta temporária, apagada no fim).
- O banco local persistente não foi aberto para escrita. Conferido depois do ensaio: 18 migrações, último lote 10, 60.154 espécies, 1.890 associações, nenhuma tabela nova.
- Nada foi feito no Supabase, na Vercel ou no Git.
- Nenhum registro de ocorrência foi baixado. A telemetria da onça não foi incorporada. A IUCN continua bloqueada.

## O que foi construído (só local, nada promovido a migração)

| Arquivo | Papel |
|---|---|
| `supabase/propostas/20261207120000_referencia_fauna_ctfb.sql` | **Proposta** de estrutura, fora de `supabase/migrations/` (nenhuma ferramenta a aplica sozinha). Cria `correspondencia_taxonomica` e `distribuicao_declarada`, ambas somente inserção; aceita o critério `taxon_id_da_referencia` na associação; cria as views `publico.classificacao_vigente` e `publico.distribuicao_declarada`. **Nenhuma view existente muda; a API atual não é afetada** |
| `supabase/propostas/20261207120000_referencia_fauna_ctfb.reverter.sql` | Reversão da estrutura (recusa-se a rodar se houver dados) |
| `scripts/ingestao/ctfb-referencia.mjs` | Planejamento puro, carga em transação e reversão do lote de ensaio |
| `scripts/ingestao/col-ponte.mjs` | Consulta só de leitura ao COL XR (pela API do GBIF) para as espécies sem correspondência. Grava a evidência datada em `dados/referencias/col-xr-ponte.json` |
| `scripts/banco/ensaio-referencia-fauna.mjs` | Executor do ensaio: copia, retrata, aplica, carrega, mede, verifica, reverte e compara |
| `scripts/auditoria/comparar-flora.mjs` | Comparação entre versões da Flora e Funga, com impacto medido no banco (só leitura) |
| `tests/banco/ctfb-referencia.test.mjs` | 11 testes com pacote sintético que cobre cada caso |
| `tests/banco/auditoria-base.test.mjs` | +2 testes da comparação da Flora e Funga |

## 1. Volume: estimado × medido

| Componente | Estimado na Etapa 2 | **Medido no ensaio** |
|---|---|---|
| `nome_recebido` | ~5 MB | 4,1 MB (13.434 táxons) |
| `nome_cientifico` | ~7 MB | 5,8 MB (13.434 nomes) |
| `especie` | ~2,5 MB | 2,0 MB (10.010 espécies) |
| Índice de busca | ~7,5 MB | 5,0 MB |
| Distribuição declarada | ~1,2 MB (só MT) | **11,4 MB** (63.183 linhas: todas as UFs brasileiras das 11.207 espécies) |
| Correspondências | não estimado | 4,2 MB (12.035 linhas) |
| Associações de nomes | ~0,6 MB | 0,6 MB |
| **Total** | ~24 MB | **33,1 MB nas tabelas; 33,2 MB no banco** (479,7 → 512,9 MB) |

**Diferenças em relação à estimativa:**
- A distribuição guardou todas as UFs. Guardar só BR-MT (11.207 linhas) reduziria a tabela para cerca de 2 MB e o total para cerca de 24 MB. Isso é decisão de escopo: as demais UFs só servem de contexto.
- As correspondências, que não estavam previstas, custam 4,2 MB.

**Projeção para o Supabase** [H]:
- último tamanho medido: 268 MB (30/11);
- migrações 9–17 pendentes: +60–75 MB [H, não medido];
- este recorte: +25–35 MB;
- total: **~355–380 MB**, dentro da trava de 450 MB. O PGlite e o PostgreSQL 17 do Supabase não ocupam exatamente o mesmo espaço; só um ensaio no PostgreSQL real fecha o número.

## 2. Correspondências taxonômicas

Das **11.331** espécies aceitas do CTFB declaradas em MT:

| Resultado | Espécies | O que acontece |
|---|---|---|
| **Novas** | **10.010** | Espécie nova no lote 11 (CTFB v1.59), com autoria, sinônimos (3.403), subespécies, família e nomes populares (2.669 nomes, 1.717 espécies) |
| **Já na base** | **1.197** | Nada muda na espécie; recebe a distribuição declarada pela correspondência efetiva |
| Conflito: um sinônimo no CTFB é o nome de uma espécie da base | 85 | **Não entra.** É a mesma espécie com nome antigo vindo do GBIF (ex.: *Moenkhausia cosmops* → *Bario cosmops*, *Leporinus gomesi* → *Hypomasticus gomesi*, *Corydoras xinguensis* → *Hoplisoma xinguense*). Vira candidata |
| Conflito: binômio ambíguo no próprio CTFB | 38 | **Não entra** (ex.: *Cylindrostethus linearis*, *Hydrotaea aenescens*) |
| Conflito: binômio na base sem associação única | 1 | **Não entra** |

**Correspondências registradas:**
- **11.900 efetivas**: as 1.890 associações exatas da migração 18 (todas, não só as de MT) e as 10.010 espécies novas.
- **135 candidatas, sem nenhum efeito** (situação `candidata`; tabela somente inserção, que não aceita promoção por `update`):
  - 25 sinônimos no CTFB confirmados pelo COL XR;
  - 61 sinônimos no CTFB sem confirmação do COL;
  - 49 ligadas só pelo COL XR a um aceito único do CTFB.
- **COL XR:** 303 nomes consultados em 07/12/2026, com 300 respostas exatas e 3 aproximadas. **As 3 aproximadas não foram usadas.**
- **Limitação:** a API do GBIF usa a cópia do COL que o GBIF mantém (registro indica 2026-08-26 XR); a vigente no ChecklistBank é a 2026-11-20 XR.

**Classificação vigente da fauna:**
- 11.900 espécies com classificação do CTFB;
- **304 com a classificação do GBIF, marcadas como provisórias**, todas ainda disponíveis;
- em 271 espécies a família muda para a do CTFB, e a família anterior fica registrada (`familia_na_referencia_anterior`).

## 3. IDs internos e dados preservados

Comparação por MD5 antes e depois da carga, restrita às 60.154 espécies existentes:

| Verificação | Resultado |
|---|---|
| Linhas de `especie` existentes (id e conteúdo) | **iguais** |
| Nomes científicos das espécies existentes | **iguais** |
| Nomes populares públicos das espécies existentes | **iguais** |
| Categorias nacionais das espécies existentes | **iguais** (nenhuma ficou ambígua por causa dos nomes novos) |
| Índice de busca das espécies existentes | **igual** |
| Ocorrências, views do mapa (municípios e células) | **iguais** |
| Nomes novos: autoria diferente da recebida / sinônimo em outra espécie | **0 / 0** |
| Nomes novos sem autoria | 0 |

## 4. *Panthera onca* e as 66 ameaçadas

**Onça-pintada**, consultada pelas mesmas funções da API pública na cópia:

| Item | Resultado |
|---|---|
| Busca "onça-pintada" | **encontra** *Panthera onca* (id interno novo 63133, na cópia) |
| Referência | CTFB v1.59, Felidae, autoria "(Linnaeus, 1758)", sem sinônimos no catálogo |
| Nomes populares | 7 públicos: Canguçu, Jaguar, Jaguaretê, Onça-pintada, Onça-verdadeira, Yaguar, Yaguareté. Dos 8 recebidos, "Jaguar" vem em espanhol e em inglês e aparece uma vez, pela regra existente de repetição |
| Lista nacional | **VU**, Portaria MMA nº 1.704/2026 (associada automaticamente pelo nome exato) |
| Distribuição declarada | 21 UFs, inclusive BR-MT (natureza "declarada") |
| Ocorrências / células no mapa | **0 / 0**: a distribuição declarada não gerou ponto |

**As 66 ameaçadas declaradas em MT e ausentes:** 66 de 66 entram na base, todas com categoria nacional e BR-MT declarada, e **nenhuma com ocorrência**. A lista nacional de fauna passa de 21 para 87 espécies associadas, e as linhas sem espécie caem de 1.267 para 1.201.

## 5. Reversibilidade

1. `reverterReferencia` conferiu que o lote é o de ensaio, sem ocorrências ligadas. Apagou, com o gatilho de somente inserção desligado **só dentro da transação**: 1.717 associações, 12.035 correspondências, 63.183 distribuições, 13.434 nomes científicos, 10.010 espécies, 13.434 nomes recebidos, arquivo, licença e o lote. Depois reconstruiu o índice.
2. A reversão da estrutura removeu tabelas e views e restaurou a restrição original (`criterio = 'binomio_identico_aceito_unico'`).
3. **O retrato final é idêntico ao inicial em todas as 14 medidas**: 8 tabelas, a matview de busca e 5 views públicas.
4. A reversão da estrutura **recusa-se** a rodar com dados presentes. A reversão de dados **recusa-se** em qualquer lote que não seja o de ensaio. As duas recusas foram testadas.

## 6. Auditoria

Na cópia, com o recorte carregado: **0 falhas** em 27 verificações. Alertas:
- N07 (nomes em lista) passa de 82 para 109, por causa dos nomes das espécies novas. Continuam como recebidos;
- C08 (linhas da lista nacional sem espécie) cai de 1.267 para 1.201;
- os demais alertas não mudam.

## 7. Flora e Funga v393.434 (validação, sem carga)

`node scripts/auditoria/comparar-flora.mjs <zip>`:

| Item | Resultado |
|---|---|
| Táxons | +440, 0 removidos, 16 alterados |
| Aceitos que viram sinônimo | 6: *Pleurophora anomala*, *P. saccocarpa*, *P. pulchra*, *Waltheria bracteosa*, *W. macropoda*, *W. operculata* |
| Espécies tocadas no banco | 10: 0 com ocorrência, 1 com nome popular, 0 com categoria nacional |
| Nomes populares | +26, 0 retirados |
| Licença | CC BY 4.0 nas duas versões |

**Problema encontrado:**
- O carregador atual (`flora-funga.mjs carregar`) **não tem modo de atualização**: recusa-se a rodar se a Flora e Funga já está carregada.
- A função de carga, chamada direto, criaria um lote novo com **58.000 espécies duplicadas**.
- A atualização **não pode** ser feita com a ferramenta atual. Ela precisa de um modo que:
  1. ligue cada taxonID da versão nova à espécie existente (id preservado);
  2. crie só as 46 espécies novas;
  3. trate as 6 espécies que deixam de ser aceitas (a página da espécie diria "passou a sinônimo de …", sem apagar o id);
  4. registre o novo lote como versão sucessora.

## 8. Problemas encontrados e corrigidos durante o ensaio

| Problema | Correção |
|---|---|
| O plano inicial registrava correspondência efetiva só para as 1.197 espécies declaradas em MT | Passou a registrar as 1.890 associações exatas da migração 18 |
| Uma resposta aproximada do COL poderia gerar candidata (associação por semelhança) | Só respostas **exatas** do COL são usadas; teste cobre o caso |
| Candidata em dobro quando dois sinônimos têm o mesmo binômio | Uma candidata por par espécie × táxon |
| A fixture de teste da lista nacional não tinha licença | A auditoria (C01) acusou; fixture corrigida |

## 9. Pendências que exigem decisão ou autorização

1. **Promover a proposta a migração** (19ª) e carregar o recorte no banco local persistente: autorização sua.
2. **Escopo da distribuição declarada:** todas as UFs (11,4 MB) ou só BR-MT (~2 MB).
3. **As 135 candidatas:** decisão humana caso a caso. Com aprovação, viram correspondência efetiva, e a espécie da base passa a mostrar o nome aceito do CTFB, mantendo o id. Sugestão: começar pelas 25 confirmadas pelo COL.
4. **As 38 ambíguas e as 85 com nome antigo** só entram depois da decisão do item 3.
5. **Interface (Etapa 3):** a ficha ainda lê `especie.familia` e a referência da espécie. Ela precisa passar a usar `publico.classificacao_vigente` e mostrar a distribuição declarada como "declarada pelo catálogo", nunca no mapa.
6. **Sensibilidade:** hoje a marca de espécie sensível vem só da categoria IUCN nos registros. A onça, VU na lista nacional, não está marcada, o que não importa enquanto não houver ocorrências dela. Antes de incorporar registros, decidir se a categoria **nacional** também marca a espécie como sensível.
7. **Modo de atualização da Flora e Funga** (seção 7): desenvolvimento novo, antes da carga da v393.434.
8. **Ensaio no PostgreSQL real** (cluster descartável da Fase 20.5) para fechar o volume no Supabase.
