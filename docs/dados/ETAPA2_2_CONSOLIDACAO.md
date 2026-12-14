# Etapa 2.2: consolidação local da base taxonômica

**Data:** 07/12/2026. **Escopo:** só o banco local persistente (`dados/banco-local`). Nada foi feito no Supabase, na Vercel nem no Git. Não houve download de ocorrências nem chamada ao Gemini, e os dados da IUCN não foram liberados.

**Cópia de segurança antes de qualquer alteração:** `~/Downloads/bem-te-vi-backups/banco-local-20261207-etapa22-antes-migracao-19` (+ `.sha256`, 1.176 arquivos).

**Retrato de antes:** `docs/dados/RETRATO_ANTES_ETAPA22.json`. Contém MD5 e contagem de 17 tabelas e views, estado das 60.154 espécies existentes, proteção das ocorrências e tamanhos.

## 1. Alterações implementadas

| Item | Arquivo | O que faz |
|---|---|---|
| Migração 19 | `supabase/migrations/20261207120000_referencia_fauna_e_divulgacao.sql` | Promove a proposta da Etapa 2.1. Cria `correspondencia_taxonomica`, `distribuicao_declarada`, `atualizacao_referencia`, `especie_substituida` e `regra_divulgacao`. Nomes populares passam a ser ligados pelo taxonID **da mesma fonte, em qualquer lote dela**, o que permite lotes sucessivos de uma referência. Cria as views `classificacao_vigente`, `distribuicao_declarada`, `protecao_especie` e `especie_substituida`. Reversão em `supabase/reversao/20261207120000.reverter.sql` |
| Recorte do CTFB | `scripts/ingestao/ctfb-referencia.mjs carregar` | Lote 11. Distribuição só BR-MT (decisão desta etapa) |
| Regra de divulgação | `scripts/banco/sensibilidade.mjs aplicar` | Registra a regra v1 e marca as espécies da lista nacional (CR, CR (PE), EN e VU) como sensíveis |
| Atualização da Flora e Funga | `scripts/ingestao/flora-funga-atualizacao.mjs` | Modo incremental, reversível e idempotente. **Validado numa cópia; não aplicado** |
| Ponte COL XR | `scripts/ingestao/col-ponte.mjs` + `dados/referencias/col-xr-ponte.json` | Evidência datada das respostas do COL XR |
| Análises | `scripts/auditoria/candidatas.mjs`, `comparar-flora.mjs`; auditoria `base-taxonomica.mjs` ajustada | Ajustes da auditoria: T02 ignora espécies substituídas; T04 compara a fonte, não o lote; N02 vale só para nomes do CTFB ligados por binômio |
| Verificação e reversão | `scripts/banco/etapa22.mjs` (`retrato`, `verificar`, `testar-reversao`, `ensaiar-flora`) | Conferências contra o retrato de antes; ensaios em cópias descartáveis |
| Testes | `tests/banco/etapa22.test.mjs` (novo), `ctfb-referencia.test.mjs` (adaptado), `auditoria-base.test.mjs` (+ candidatas e comparação) | Também a contagem de migrações e a lista de views nos testes de migração, reversão, adaptador, backup, permissões e PostgreSQL real |

**Decisão de desenho tomada nesta etapa:** no ensaio, os nomes populares das espécies novas chegavam por uma associação extra. Agora chegam pela regra geral "mesma fonte, mesmo taxonID".
- Os taxonIDs da Flora e Funga não foram removidos nem reaproveitados entre v393.433 e v393.434, conferido.
- O lote do CTFB é o mesmo arquivo v1.59.
- Por isso, nomes registrados nos **sinônimos** do CTFB também chegam às espécies novas: 2.692 nomes, contra 2.669 no ensaio.
- **Para as espécies existentes, os nomes e o índice continuam idênticos** (MD5).

## 2. Quantidades finais

| Espécies | Referência | Quantidade |
|---|---|---|
| Flora | Flora e Funga v393.433 | 49.494 |
| Fungos | Flora e Funga v393.433 | 8.466 |
| Fauna, referência CTFB (espécies novas, lote 11) | CTFB v1.59 | **10.010** |
| Fauna, referência GBIF (ids originais) | GBIF Backbone 2023 | 2.194 |
| **Total** | | **70.164** (eram 60.154) |

| Classificação vigente da fauna | Espécies |
|---|---|
| CTFB (10.010 novas + 1.890 com correspondência exata) | 11.900 |
| GBIF, **provisória** (sem correspondência) | **304** |

| Relação | Quantidade |
|---|---|
| Correspondências **efetivas** | 11.900 (1.890 por binômio idêntico, 10.010 da própria referência) |
| Correspondências **candidatas** (sem efeito; nenhuma muda a classificação vigente) | 135 (25 confirmadas pelo COL, 61 só sinônimo no CTFB, 49 só pelo COL) |
| Conflitos que não entraram | 124 (85 nome antigo na base, 38 binômio ambíguo no CTFB, 1 sem associação única) |
| Distribuição declarada | 11.207 linhas, todas BR-MT, uma por espécie, **natureza "declarada"** |
| Nomes científicos novos | 13.434 (3.403 sinônimos; todos com autoria) |
| Nomes populares das espécies novas | 2.692 |
| Espécies sensíveis | 3.897 (143 pela IUCN, como antes; 3.827 marcas nacionais) |

## 3. Volume medido (banco local)

**+24,5 MB** (479,7 → 504,2 MB).

| Tabela | Acréscimo |
|---|---|
| `correspondencia_taxonomica` | 4,2 MB |
| `nome_cientifico` | 5,8 MB |
| `indice_busca` | 5,0 MB |
| `nome_recebido` | 4,1 MB |
| `distribuicao_declarada` | 2,6 MB |
| `especie` | 2,0 MB |
| `taxon_sensivel` | 0,45 MB |
| Demais | < 0,1 MB |

A distribuição só de MT reduziu a tabela de 11,4 MB (no ensaio, com todas as UFs) para 2,6 MB.

## 4. Conservação e sensibilidade

Quatro coisas foram separadas formalmente:

| Elemento | Onde |
|---|---|
| Categoria | dado da fonte: `publico.avaliacao_nacional` (nacional); IUCN só nos registros, **sem leitura pública** |
| Fonte e versão da avaliação | lote da lista (`versao_fonte`, portaria) |
| Data | data de publicação do ato (`data_ato`). **A data da avaliação em si não vem nas fontes** |
| Regra de sensibilidade geográfica e nível de divulgação | `protegido.regra_divulgacao` (decisão humana, somente inserção): v1, escopos global e nacional, categorias CR, CR (PE), EN e VU, nível **município** |

`publico.protecao_especie` mostra, por espécie, o escopo, a **categoria nacional**, a fonte, a versão, o ato, a data e a regra.
- Para o escopo global, mostra só "Lista Vermelha da IUCN (categoria informada pelo GBIF; não publicada)", **sem a categoria**.
- O teste que proíbe qualquer coluna `categoria` legível fora da lista nacional continua passando; por isso a coluna se chama `categoria_nacional`.

**Efeito público da regra v1:**
- Ocorrências: 37.707 → 37.539 em célula e 252 → 420 por município. São **168 ocorrências de 53 espécies** ameaçadas só na lista nacional.
- Nenhuma ocorrência de espécie ameaçada na lista nacional ficou em célula.
- **Nenhum registro de ocorrência foi alterado** (MD5 igual): muda só a forma de exibição.
- A telemetria da onça não foi incorporada; nenhum registro foi baixado.

## 5. *Panthera onca* e as 66 ameaçadas (banco persistente)

| Item | Resultado |
|---|---|
| Busca "onça-pintada" / "Panthera onca" | encontra *Panthera onca* (id 63133), por nome popular / científico |
| Referência | CTFB v1.59, Felidae, autoria "(Linnaeus, 1758)" |
| Nomes populares | Canguçu, Jaguar, Jaguaretê, Onça-pintada, Onça-verdadeira, Yaguar, Yaguareté |
| Lista nacional | VU |
| Sensível | sim (escopo nacional, VU, divulgação por município) |
| Distribuição | BR-MT, natureza "declarada" |
| Ocorrências / células no mapa | **0 / 0** |
| As 66 ameaçadas declaradas em MT | 66 na base, 66 com categoria nacional, 66 com BR-MT declarada, 66 sensíveis, **0 com ocorrência** |

Outras buscas conferidas na API local: "lobo-guará" → *Chrysocyon brachyurus*; "pequi" → *Caryocar brasiliense* e outras; "traíra" → *Hoplias* spp.; "Hoplias malabaricus" → nome científico.

## 6. As 25 candidatas confirmadas pelo Catalogue of Life

Tabela completa, com famílias, autorias e motivos, em `docs/dados/CANDIDATAS_COL_CONFIRMADAS.csv` (`node scripts/auditoria/candidatas.mjs`).
- Em todas, o CTFB tem o nome recebido como sinônimo do táxon aceito, e o COL XR (consulta de 07/12/2026, nome exato) leva o mesmo nome recebido ao mesmo aceito.
- Nenhuma tem homônimo no CTFB.
- Em 24 de 25, a família do COL é a mesma do CTFB.
- **Nenhuma foi efetivada.**

| Nome recebido (GBIF) | speciesKey · id interno | Nome do CTFB (taxonID, autoria) | Sinônimo no CTFB (taxonID) | Catalogue of Life (id do nome → aceito) | Tipo | Registros públicos · nomes · lista nacional | Recomendação |
|---|---|---|---|---|---|---|---|
| *Anostomoides passionis* | 2355511 · 60056 | *Insperanos nattereri* (237269, (Steindachner, 1876)) | 29412 | 66WB5 (SYNONYM) → QPGS8 *Insperanos nattereri* | sinonímia com outro epíteto | 0 · 0 · — | **manter pendente (revisão especializada)** |
| *Astyanax eigenmanniorum* | 5204293 · 58026 | *Psalidodon eigenmanniorum* (49675, (Cope, 1894)) | 241346 | J5RC (SYNONYM) → D5CXF *Psalidodon eigenmanniorum* | mudança de gênero (mesmo epíteto) | 0 · 0 · — | **efetivar após decisão registrada** |
| *Astyanax guianensis* | 5204269 · 58836 | *Makunaima guianensis* (89394, (Eigenmann, 1909)) | 247244 | J5S2 (SYNONYM) → D5CRH *Makunaima guianensis* | mudança de gênero (mesmo epíteto) | 6 · 0 · — | **efetivar após decisão registrada** |
| *Astyanax marionae* | 5204249 · 57968 | *Psalidodon marionae* (73277, (Eigenmann, 1911)) | 246388 | J5T7 (SYNONYM) → D5CX8 *Psalidodon marionae* | mudança de gênero (mesmo epíteto) | 7 · 0 · — | **efetivar após decisão registrada** |
| *Astyanax xavante* | 5204335 · 58094 | *Psalidodon xavante* (46488, (Garutti & Venere, 2009)) | 246651 | J5VS (SYNONYM) → D5CWV *Psalidodon xavante* | mudança de gênero (mesmo epíteto) | 28 · 0 · — | **efetivar após decisão registrada** |
| *Bryconadenos tanaothoros* | 10846341 · 58967 | *Knodus tanaothoros* (237261, (Weitzman, Menezes, Evers & Burns, 2005)) | 54560 | NH92 (SYNONYM) → PLG92 *Knodus tanaothoros* | mudança de gênero (mesmo epíteto) | 16 · 0 · — | **efetivar após decisão registrada** |
| *Centromochlus meridionalis* | 7411122 · 58989 | *Ferrarissoaresia meridionalis* (81321, (Sarmento-Soares, Cabeceira, Carvalho, Zuanon & Akama, 2013)) | 262659 | 5XHKW (SYNONYM) → D5FYV *Ferrarissoaresia meridionalis* | mudança de gênero (mesmo epíteto) | 3 · 0 · — | **efetivar após decisão registrada** |
| *Centromochlus perugiae* | 2344638 · 59139 | *Duringlanis perugiae* (60146, (Steindachner, 1882)) | 262664 | 5XHKV (SYNONYM) → D5FYN *Duringlanis perugiae* | mudança de gênero (mesmo epíteto) | 0 · 0 · — | **efetivar após decisão registrada** |
| *Centromochlus schultzi* | 2344770 · 59208 | *Balroglanis schultzi* (64822, (Rössel, 1962)) | 262639 | 5XHKZ (SYNONYM) → D5FZ2 *Balroglanis schultzi* | mudança de gênero (mesmo epíteto) | 9 · 0 · — | **efetivar após decisão registrada** |
| *Curimatella alburna* | 2354987 · 59036 | *Curimatella alburnus* (67555, (Müller & Troschel, 1844)) | 263527 | 32KBC (SYNONYM) → 32KBB *Curimatella alburnus* | correção de grafia (terminação do epíteto) | 1 · 0 · — | **efetivar após decisão registrada** |
| *Hisonotus acuen* | 8624582 · 59318 | *Rhinotocinclus acuen* (246926, (Silva, Roxo & Oliveira, 2014)) | 246924 | 3M4V5 (SYNONYM) → SFYN5 *Rhinotocinclus acuen* | mudança de gênero (mesmo epíteto) | 16 · 0 · — | **efetivar após decisão registrada** |
| *Hisonotus bockmanni* | 7965642 · 60054 | *Rhinotocinclus bockmanni* (248676, (Carvalho & Datovo, 2012)) | 48118 | 3M4V9 (SYNONYM) → SFYN9 *Rhinotocinclus bockmanni* | mudança de gênero (mesmo epíteto) | 0 · 0 · — | **efetivar após decisão registrada** |
| *Hyphessobrycon copelandi* | 2354545 · 58062 | *Megalamphodus copelandi* (34695, (Durbin, 1908)) | 247156 | 3NRWR (SYNONYM) → TZLB5 *Megalamphodus copelandi* | mudança de gênero (mesmo epíteto) | 3 · 0 · — | **efetivar após decisão registrada** |
| *Hyphessobrycon eques* | 2354612 · 58545 | *Megalamphodus eques* (157131, (Steindachner, 1882)) | 237299 | 3NRX7 (SYNONYM) → 6QVZN *Megalamphodus eques* | mudança de gênero (mesmo epíteto) | 2 · 0 · — | **efetivar após decisão registrada** |
| *Hyphessobrycon haraldschultzi* | 2354571 · 59076 | *Megalamphodus haraldschultzi* (46228, (Travassos, 1960)) | 247171 | 3NRXM (SYNONYM) → V93XJ *Megalamphodus haraldschultzi* | mudança de gênero (mesmo epíteto) | 1 · 0 · — | **efetivar após decisão registrada** |
| *Hyphessobrycon luetkenii* | 2354595 · 59096 | *Deuterodon luetkenii* (78021, (Boulenger, 1887)) | 246885 | 6N23X (SYNONYM) → D5CYF *Deuterodon luetkenii* | mudança de gênero (mesmo epíteto) | 0 · 0 · — | **efetivar após decisão registrada** |
| *Hyphessobrycon megalopterus* | 2354646 · 58112 | *Megalamphodus megalopterus* (191725, Eigenmann, 1915) | 247189 | 3NRYF (SYNONYM) → 72VZN *Megalamphodus megalopterus* | mudança de gênero (mesmo epíteto) | 6 · 0 · — | **efetivar após decisão registrada** |
| *Leptodactylus chaquensis* | 5217514 · 58326 | *Leptodactylus macrosternum* (42069, Miranda-Ribeiro, 1926) | 77331 | 3TN3Z (SYNONYM) → 3TN5X *Leptodactylus macrosternum* | sinonímia com outro epíteto | 0 · 0 · — | **manter pendente (revisão especializada)** |
| *Merodoras nheco* | 2343988 · 59120 | *Amblydoras nheco* (190646, (Higuchi, Birindelli, Sousa & Britski, 2007)) | 261691 | 3ZVMY (SYNONYM) → D5FWV *Amblydoras nheco* | mudança de gênero (mesmo epíteto) | 3 · 0 · — | **efetivar após decisão registrada** |
| *Odontostilbe pequira* | 2352514 · 57985 | *Holoshesthes pequira* (237729, (Steindachner, 1882)) | 237880 | 48RN8 (SYNONYM) → 6LXLW *Holoshesthes pequira* | mudança de gênero (mesmo epíteto) | 7 · 0 · — | **efetivar após decisão registrada** |
| *Oreobates crepitans* | 10710468 · 59898 | *Oreobates heterodactylus* (51730, (Miranda-Ribeiro, 1937)) | 55211 | 754PH (SYNONYM) → 6SSPF *Oreobates heterodactylus* | sinonímia com outro epíteto | 0 · 0 · — | **manter pendente (revisão especializada)** |
| *Parotocinclus amazonensis* | 2340255 · 58052 | *Rhinotocinclus britskii* (248611, (Boeseman, 1974)) | 27025 | 764QB (SYNONYM) → KP43K *Rhinotocinclus britskii* | sinonímia com outro epíteto | 0 · 0 · — | **manter pendente (conflito)** |
| *Parotocinclus britskii* | 2340265 · 58004 | *Rhinotocinclus britskii* (248611, (Boeseman, 1974)) | 78207 | 764QC (SYNONYM) → KP43K *Rhinotocinclus britskii* | mudança de gênero (mesmo epíteto) | 0 · 0 · — | **manter pendente (conflito)** |
| *Rhinella paraguayensis* | 8948267 · 58315 | *Rhinella stanlaii* (251685, (Lötters & Köhler, 2000)) | 38792 | 6WTLV (SYNONYM) → 4S7PZ *Rhinella stanlaii* | sinonímia com outro epíteto | 0 · 0 · — | **manter pendente (revisão especializada)** |
| *Trichomycterus chapadensis* | 11219030 · 59547 | *Oreiadoglanis chapadensis* (242728, (Costa & Katz, 2021)) | 242732 | D5G52 (SYNONYM) → V93R2 *Oreiadoglanis chapadensis* | mudança de gênero (mesmo epíteto) | 0 · 0 · — | **efetivar após decisão registrada** |

**Resumo:**

| Recomendação | Casos | Critério |
|---|---|---|
| Efetivar após decisão registrada | **19** | Mesma espécie com outro gênero (18) ou grafia corrigida (*Curimatella alburna* → *alburnus*) |
| Manter pendente: revisão especializada | **4** | O nome recebido é sinônimo de **outra** espécie (*Anostomoides passionis* → *Insperanos nattereri*; *Leptodactylus chaquensis* → *L. macrosternum*; *Oreobates crepitans* → *O. heterodactylus*; *Rhinella paraguayensis* → *R. stanlaii*). Os registros identificados com o nome antigo passariam a contar para a outra espécie |
| Manter pendente: conflito | **2** | *Parotocinclus amazonensis* e *Parotocinclus britskii* levam ao mesmo aceito (*Rhinotocinclus britskii*): efetivar as duas fundiria duas espécies da base |

**Correção feita durante a análise:**
- A primeira versão da regra recomendava efetivar as 25.
- A revisão individual mostrou os dois tipos de risco acima.
- A regra passou a classificar o tipo de mudança pelos epítetos e a detectar dois nomes levando ao mesmo aceito; testes cobrem os casos.

**As 110 demais candidatas** (61 só sinônimo no CTFB, 49 só pelo COL) continuam pendentes, sem análise individual nesta etapa.

## 7. Atualização da Flora e Funga v393.434

**Mecanismo:**
1. **Compara** o arquivo novo com o original mais recente de cada taxonID no banco.
2. **Grava**, num lote sucessor, só os originais novos e alterados e os nomes populares novos.
3. **Cria** espécies só para os aceitos novos.
4. **Atualiza no lugar** cada nome científico alterado, **com o mesmo id**, para que ocorrências e nomes continuem ligados, registrando antes e depois em `atualizacao_referencia`.
5. **Aceito que passou a sinônimo:** a espécie (id preservado) vai para `especie_substituida`, apontando para a espécie do novo aceito, e os nomes dela seguem para a substituta.
6. **Táxon removido na fonte:** só é registrado, nunca apagado.
7. A mesma versão aplicada de novo não faz nada.
8. A reversão é feita pelo registro.

**Limitação registrada:** distribuição e perfil não são atualizados por este mecanismo; ficam os da carga original.

**Resultado na cópia do banco persistente, com o arquivo real v393.434** (SHA-256 `c4d5ce2d…a006d2c6`; `docs/dados/ENSAIO_ATUALIZACAO_FLORA_434.json`):

| Verificação | Resultado |
|---|---|
| Táxons | +440 nomes científicos, **46 espécies novas** (70.164 → 70.210), 0 removidos |
| Duplicação | **nenhuma**: as 70.164 espécies existentes mantêm os ids |
| Alterados | 16 táxons, 19 registros de mudança: 10 nomes alterados, 6 aceitos que viraram sinônimo, 3 nomes que seguiram a espécie substituta |
| Os 6 aceitos → sinônimo | *Pleurophora anomala* → *Discarpella anomala*; *P. saccocarpa* → *D. saccocarpa*; *P. pulchra* → *D. pulchra*; *Waltheria bracteosa* → *Stegowaltheria bracteosa*; *W. macropoda* → *S. macropoda*; *W. operculata* → *S. operculata* (ids antigos preservados, sem nomes restantes) |
| Nome corrigido | a busca encontra "*Pyracantha koidzumii*" (antes "koidzumi"), mesma espécie |
| Nomes populares | 26 recebidos com a procedência do lote novo; 25 públicos. O que fica de fora é "rosa-silvestre", de uma **variedade**. Causa provável, não confirmada: a regra herdada da carga original só liga variedade a uma espécie quando há uma única com o mesmo gênero e epíteto |
| Ocorrências e mapa | **inalterados** |
| Auditoria | **0 falhas** |
| Idempotência | segunda aplicação: "ja_aplicada"; diferença residual entre banco e arquivo: 0 |
| Reversão | 19 registros restaurados, lote retirado; **retrato idêntico** ao de antes |

Tempo de aplicação: 8 s. **A atualização definitiva não foi executada no banco persistente**: aguarda sua autorização e o arquivamento do arquivo v393.434 em `dados/originais/` com manifesto.

## 8. Reversibilidade

| Teste | Resultado |
|---|---|
| Banco persistente inteiro, numa cópia: regra (3.827 marcas, 4 listas, 2 regras), recorte do CTFB (12.035 correspondências, 11.207 distribuições, 13.434 nomes, 10.010 espécies, lote) e estrutura da migração 19 | **retrato idêntico ao de antes da etapa** (`docs/dados/REVERSAO_ETAPA22.json`) |
| Migração 19 (estrutura) | `tests/banco/fase20-reversao.test.mjs`: estado 18 idêntico (estrutura e dados). Também no PostgreSQL 17 real (`tests/postgres/`) |
| Atualização da Flora | retrato idêntico (seção 7) |
| Regra de divulgação | volta das ocorrências ao estado anterior (`etapa22.test.mjs`) |
| Recusas | estrutura não sai com dados; lote errado recusado; atualização posterior precisa ser revertida antes |

## 9. Testes

| Suíte | Resultado |
|---|---|
| Testes de banco (PGlite) | **585**: 582 aprovados, **0 falhas**, 3 pendentes já documentados |
| PostgreSQL 17 real (cluster descartável local, ligado só durante o teste) | **43 de 43** |
| Auditoria no banco persistente | **0 falhas** em 27 verificações |
| Verificação de ids e preservação (MD5) | espécies, nomes científicos, nomes populares, categorias nacionais e índice das espécies existentes **iguais**; registros de ocorrência iguais |
| TypeScript, ESLint | sem erros |
| Build e E2E | **não executados**: a aplicação (`app/`, `components/`, `lib/`) não mudou; as views novas ainda não são usadas pela interface |

## 10. Pendências e decisões

1. **As 19 candidatas recomendadas:** autorizar a efetivação, que precisa de um registro de decisão (quem, quando, justificativa). Exige pequena mudança: hoje a tabela de correspondências é somente inserção e uma candidata não vira efetiva por atualização. Sugestão: inserir uma correspondência efetiva nova com o critério "decisão humana" e a referência à candidata.
2. **As 4 de revisão especializada e as 2 em conflito**, além das 110 não analisadas.
3. **Flora e Funga v393.434:** autorizar a aplicação definitiva e o arquivamento do zip com manifesto.
4. **Regra de divulgação v1:** está aplicada localmente. Publicá-la tornará 168 ocorrências mais gerais no site.
5. **Interface (Etapa 3):** a ficha ainda usa a referência da espécie. É preciso passar a usar `classificacao_vigente` (família do CTFB e provisória do GBIF), `distribuicao_declarada` ("declarada pelo catálogo", nunca no mapa), `protecao_especie` (por que a localização é geral) e `especie_substituida` ("passou a sinônimo de …").
6. **Variedades sem espécie única** (ex.: o nome "rosa-silvestre"): decidir se a regra de ligação de variedades deve mudar.
7. **Publicação no Supabase:** migrações 9 a 19 e dados, tudo bloqueado por autorização.
