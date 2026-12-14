# Fechamento da Etapa 2.2

**Data:** 07/12/2026. **Escopo:** só o banco local persistente. Nada foi feito no Supabase, na Vercel nem no Git. Nenhuma candidata foi efetivada, nenhum dado da IUCN foi liberado e o Gemini não foi chamado.

## 1. Flora e Funga v393.434: aplicada no banco local

**Antes:**

| Item | Registro |
|---|---|
| Cópia de segurança | `~/Downloads/bem-te-vi-backups/banco-local-20261207-etapa22-antes-flora-434` (+ `.sha256`, 1.207 arquivos) |
| Arquivo arquivado | `dados/originais/flora-funga/lista_especies_flora_brasil-v393.434.zip`, 20.448.576 bytes, SHA-256 `c4d5ce2d72bb4522de913ef1077ab1e6b79f9e971dff63971948f580a006d2c6`, conferido antes de aplicar |
| Manifesto | `dados/referencias/flora-funga-brasil-v393.434.json`: fonte (IPT do JBRJ), versão v393.434 (publicada no IPT em 01/12/2026), DOI 10.15468/1mtkaw, licença CC BY 4.0 (eml.xml e registro do GBIF, conferidos em 07/12/2026), `Last-Modified` do servidor |
| Retrato de antes | `docs/dados/RETRATO_ANTES_FLORA_434.json` |
| Estratégia de reversão | `node scripts/ingestao/flora-funga-atualizacao.mjs reverter dados/referencias/flora-funga-brasil-v393.434.json`: restaura cada nome alterado pelo registro "antes" e retira o lote 12 |

**Durante:** `node scripts/ingestao/flora-funga-atualizacao.mjs aplicar dados/referencias/flora-funga-brasil-v393.434.json` → lote 12.

| Resultado | Quantidade |
|---|---|
| Originais gravados (táxons novos e alterados) | 456 |
| Nomes científicos novos | 440 |
| Espécies novas | **46** (70.164 → **70.210**) |
| Espécies duplicadas | **0**: todas as existentes mantêm o id |
| Táxons alterados | 16 (19 registros de mudança: 6 aceitos que passaram a sinônimo, 13 nomes alterados, sendo 3 deles nomes que seguiram a espécie substituta) |
| Nomes populares novos | 26 recebidos, com a procedência do lote 12 (`publico.nome_popular` com `lote_id = 12`: 25) |
| Ocorrências | **inalteradas** (MD5 dos registros e das views do mapa) |

**Depois:**

| Verificação | Resultado |
|---|---|
| Auditoria taxonômica, de nomes e de conservação (27 verificações) | **0 falhas** (T09 passou de 152 para 155: a v393.434 traz 3 homônimos nomenclaturais novos) |
| Auditoria de consistência das ocorrências, 19 espécies em amostra estratificada | 270 verificações, **0 falhas** (depois da correção da seção 6) |
| Idempotência | segunda aplicação: `ja_aplicada`, sem mudança |
| Reversão numa cópia | 19 registros restaurados, lote retirado, **retrato idêntico** ao de antes (tabelas, espécies existentes e proteção): `docs/dados/REVERSAO_FLORA_434.json` |
| Volume | **+0,37 MB** (504,18 → 504,55 MB) |

**Os seis aceitos que passaram a sinônimo** (ids preservados; nenhum tinha registro nem categoria nacional):

| Id antigo | Nome antigo | Id da substituta | Novo aceito | Nomes que passaram à substituta |
|---|---|---|---|---|
| 3852 | *Pleurophora anomala* | 70194 | *Discarpella anomala* | *P. anomala*, *Anisotes hilarianus*, *Lythrum anomalum*, *L. bahiense* |
| 3853 | *Pleurophora saccocarpa* | 70196 | *Discarpella saccocarpa* | *P. saccocarpa* e 4 variedades, *P. annulosa* |
| 43294 | *Pleurophora pulchra* | 70195 | *Discarpella pulchra* | *P. pulchra* |
| 4210 | *Waltheria bracteosa* | 70203 | *Stegowaltheria bracteosa* | *W. bracteosa* |
| 4213 | *Waltheria macropoda* | 70204 | *Stegowaltheria macropoda* | *W. macropoda* |
| 13022 | *Waltheria operculata* | 70205 | *Stegowaltheria operculata* | *W. operculata* |

*Anisotes hilarianus* (Acanthaceae no nome, mas registrado como Lythraceae pela própria Flora e Funga) aparece como sinônimo de *Discarpella anomala*: está assim na fonte (taxonID 135844 → 643121) e o banco só reflete isso.

**"rosa-silvestre": a hipótese anterior estava errada.**
- O nome novo (taxonID 643147) foi registrado na variedade *Rosa multiflora* var. *multiflora*, que se liga corretamente à espécie *Rosa multiflora* (id 47669).
- Essa espécie **já tinha** "rosa-silvestre", recebido na v393.433 para o próprio táxon da espécie.
- `publico.nome_popular` mostra cada nome uma vez por espécie (mesmo nome, sem diferenciar maiúsculas) e escolhe o recebido mais antigo. Por isso, o novo não aparece duplicado.
- O nome está público para *R. multiflora* e também para *R. sempervirens*, que tem o seu próprio registro.
- **Nada a corrigir.**
- Na Etapa 2.2, eu havia atribuído a ausência à regra de variedades sem espécie única; isso não se confirmou.


## 2. As 19 correspondências candidatas: propostas individuais

**Registros de decisão preparados:** `dados/referencias/decisoes-correspondencia.json` (`node scripts/auditoria/propostas-correspondencia.mjs`). Os 19 estão em `"situacao": "aguardando_decisao"`, com `decidido_por`, `decidido_em` e `justificativa` em branco.
- O arquivo traz, por caso: os identificadores; a evidência do CTFB (sinônimo → aceito) e do COL XR (nome → aceito, consulta de 07/12/2026); a justificativa proposta; e o impacto sobre espécie e id, classificação, sinônimos, busca, nomes populares, ocorrências, distribuição declarada e lista nacional.
- O script se recusa a sobrescrever o arquivo se já houver decisão registrada.

Em todos os 19:
- o CTFB registra o nome recebido do GBIF como sinônimo do mesmo aceito que o COL XR indica;
- não há homônimo no CTFB;
- nenhuma outra candidata leva ao mesmo aceito;
- o aceito não é outra espécie da base.

Tipo: 18 mudanças de gênero (mesmo epíteto) e 1 correção de grafia.

| # | Id interno · speciesKey GBIF | Nome anterior → destino | CTFB (aceito · sinônimo) | COL XR (nome → aceito) | Tipo | Registros públicos · nomes populares | Distribuição MT (CTFB) | Lista nacional do destino |
|---|---|---|---|---|---|---|---|---|
| 1 | 58026 · 5204293 | *Astyanax eigenmanniorum* → *Psalidodon eigenmanniorum* | 49675 · 241346 | J5RC → D5CXF | mudança de gênero (mesmo epíteto) | 0 · 0 | sim | — |
| 2 | 58836 · 5204269 | *Astyanax guianensis* → *Makunaima guianensis* | 89394 · 247244 | J5S2 → D5CRH | mudança de gênero (mesmo epíteto) | 6 · 0 | sim | — |
| 3 | 57968 · 5204249 | *Astyanax marionae* → *Psalidodon marionae* | 73277 · 246388 | J5T7 → D5CX8 | mudança de gênero (mesmo epíteto) | 7 · 0 | sim | — |
| 4 | 58094 · 5204335 | *Astyanax xavante* → *Psalidodon xavante* | 46488 · 246651 | J5VS → D5CWV | mudança de gênero (mesmo epíteto) | 28 · 0 | sim | — |
| 5 | 58967 · 10846341 | *Bryconadenos tanaothoros* → *Knodus tanaothoros* | 237261 · 54560 | NH92 → PLG92 | mudança de gênero (mesmo epíteto) | 16 · 0 | sim | — |
| 6 | 58989 · 7411122 | *Centromochlus meridionalis* → *Ferrarissoaresia meridionalis* | 81321 · 262659 | 5XHKW → D5FYV | mudança de gênero (mesmo epíteto) | 3 · 0 | sim | — |
| 7 | 59139 · 2344638 | *Centromochlus perugiae* → *Duringlanis perugiae* | 60146 · 262664 | 5XHKV → D5FYN | mudança de gênero (mesmo epíteto) | 0 · 0 | sim | — |
| 8 | 59208 · 2344770 | *Centromochlus schultzi* → *Balroglanis schultzi* | 64822 · 262639 | 5XHKZ → D5FZ2 | mudança de gênero (mesmo epíteto) | 9 · 0 | sim | — |
| 9 | 59036 · 2354987 | *Curimatella alburna* → *Curimatella alburnus* | 67555 · 263527 | 32KBC → 32KBB | correção de grafia (terminação do epíteto) | 1 · 0 | sim | — |
| 10 | 59318 · 8624582 | *Hisonotus acuen* → *Rhinotocinclus acuen* | 246926 · 246924 | 3M4V5 → SFYN5 | mudança de gênero (mesmo epíteto) | 16 · 0 | sim | — |
| 11 | 60054 · 7965642 | *Hisonotus bockmanni* → *Rhinotocinclus bockmanni* | 248676 · 48118 | 3M4V9 → SFYN9 | mudança de gênero (mesmo epíteto) | 0 · 0 | sim | — |
| 12 | 58062 · 2354545 | *Hyphessobrycon copelandi* → *Megalamphodus copelandi* | 34695 · 247156 | 3NRWR → TZLB5 | mudança de gênero (mesmo epíteto) | 3 · 0 | sim | — |
| 13 | 58545 · 2354612 | *Hyphessobrycon eques* → *Megalamphodus eques* | 157131 · 237299 | 3NRX7 → 6QVZN | mudança de gênero (mesmo epíteto) | 2 · 0 | sim | — |
| 14 | 59076 · 2354571 | *Hyphessobrycon haraldschultzi* → *Megalamphodus haraldschultzi* | 46228 · 247171 | 3NRXM → V93XJ | mudança de gênero (mesmo epíteto) | 1 · 0 | sim | — |
| 15 | 59096 · 2354595 | *Hyphessobrycon luetkenii* → *Deuterodon luetkenii* | 78021 · 246885 | 6N23X → D5CYF | mudança de gênero (mesmo epíteto) | 0 · 0 | sim | — |
| 16 | 58112 · 2354646 | *Hyphessobrycon megalopterus* → *Megalamphodus megalopterus* | 191725 · 247189 | 3NRYF → 72VZN | mudança de gênero (mesmo epíteto) | 6 · 0 | sim | — |
| 17 | 59120 · 2343988 | *Merodoras nheco* → *Amblydoras nheco* | 190646 · 261691 | 3ZVMY → D5FWV | mudança de gênero (mesmo epíteto) | 3 · 0 | sim | — |
| 18 | 57985 · 2352514 | *Odontostilbe pequira* → *Holoshesthes pequira* | 237729 · 237880 | 48RN8 → 6LXLW | mudança de gênero (mesmo epíteto) | 7 · 0 | sim | — |
| 19 | 59547 · 11219030 | *Trichomycterus chapadensis* → *Oreiadoglanis chapadensis* | 242728 · 242732 | D5G52 → V93R2 | mudança de gênero (mesmo epíteto) | 0 · 0 | sim | — |

**Impacto comum aos 19, se aprovados:**
- **Espécie e id:** iguais. Os registros (somados, 108 públicos) e os nomes continuam na mesma espécie. **Nenhuma transferência.**
- **Classificação exibida:** passa à do CTFB (nome aceito, autoria e família) e deixa de ser "provisória". Em 10 casos a família muda (ex.: Characidae → Acestrorhamphidae ou Stevardiidae).
- **Distribuição declarada:** todos os 19 aceitos são declarados em MT pelo CTFB e passariam a mostrar BR-MT, como declaração.
- **Busca:** **efetivar sozinho não muda a busca.**
  - O nome antigo continua encontrando a espécie.
  - O nome aceito do CTFB (ex.: *Psalidodon xavante*) **não** passa a ser encontrado, porque a correspondência não cria nome científico.
  - Para isso, é preciso uma regra nova, a aprovar junto: registrar o nome aceito e os sinônimos do táxon do CTFB como nomes científicos da espécie, com procedência.
- **Nomes populares:** 2 dos 19 aceitos têm nome popular no CTFB e chegariam só com a regra de nomes acima:
  - *Psalidodon xavante*: "Lambari" (é o caso já descrito na Etapa 2: hoje esse "Lambari" não vai para *Astyanax xavante*, e com a regra iria, com procedência);
  - *Curimatella alburnus*: "Llambina" e "Branquinha".
  - Os outros 17 não mudam.
- **Lista nacional:** nenhum dos nomes de destino consta das listas nacionais; nada muda.

**Mecanismo para aplicar as aprovações (não executado; exige migração 20, a autorizar):**
1. Novo critério efetivo `decisao_humana`, permitido só com referência à candidata e a um registro de decisão.
2. Tabela de decisões somente inserção: quem, quando, justificativa e situação (aprovada, rejeitada ou revogada). A decisão anterior nunca é editada: uma nova a revoga.
3. Um script que lê `decisoes-correspondencia.json` e aplica **só** os itens com `situacao = "aprovada"` e campos preenchidos, recusando o resto.
4. A regra de nomes da busca, descrita acima, se aprovada.

## 3. Casos bloqueados (sem efeito, conferido no banco)

| Id | Espécie da base | Candidata para | Motivo | Classificação vigente | Correspondência efetiva | Registros · nomes · distribuição |
|---|---|---|---|---|---|---|
| 60056 | *Anostomoides passionis* | *Insperanos nattereri* | sinonímia com outro epíteto | GBIF, provisória | nenhuma | 0 · 0 · 0 |
| 58326 | *Leptodactylus chaquensis* | *Leptodactylus macrosternum* | sinonímia com outro epíteto | GBIF, provisória | nenhuma | 0 · 0 · 0 |
| 59898 | *Oreobates crepitans* | *Oreobates heterodactylus* | sinonímia com outro epíteto | GBIF, provisória | nenhuma | 0 · 0 · 0 |
| 58315 | *Rhinella paraguayensis* | *Rhinella stanlaii* | sinonímia com outro epíteto | GBIF, provisória | nenhuma | 0 · 0 · 0 |
| 58052 | *Parotocinclus amazonensis* | *Rhinotocinclus britskii* | conflito: dois nomes para o mesmo aceito | GBIF, provisória | nenhuma | 0 · 0 · 0 |
| 58004 | *Parotocinclus britskii* | *Rhinotocinclus britskii* | conflito: dois nomes para o mesmo aceito | GBIF, provisória | nenhuma | 0 · 0 · 0 |

Nenhuma das 135 candidatas tem efeito sobre a classificação vigente (consulta: 0). As outras 110 continuam pendentes.

## 4. Regra de divulgação geográfica

Especificação completa em `docs/dados/REGRA_DIVULGACAO_GEOGRAFICA.md`:
- **Categorias:** CR, EN e VU, mais CR (PE).
- **Avaliações:** global **ou** nacional, sem estadual; vale a mais protetora.
- **Nível:** município, sem célula, sem data exata e sem link; demais espécies em célula de 0,1°; coordenada exata nunca.
- **Registro sem categoria:** regra geral, sem afirmar baixo risco.
- **Impacto medido:** 3.897 espécies e 420 ocorrências por município.
- **Ampliar a regra exige uma versão 2 com impacto medido.**

## 5. Proposta da ficha taxonômica

`docs/produto/PROPOSTA_FICHA_ETAPA3.md`:
- campos novos da API;
- 7 blocos;
- distribuição declarada só em texto, nunca no mapa;
- 12 critérios de aceite testáveis.

**Não implementada.**

## 6. Validação e correções

| Verificação | Resultado |
|---|---|
| Auditoria taxonômica, de nomes populares e de conservação (`base-taxonomica.mjs`) | **0 falhas** |
| Auditoria das ocorrências (`consistencia.mjs`, 19 espécies: protegidas só pela lista nacional, protegidas pela IUCN, flora e fauna comuns, onça, substituída, substituta, tocada pela atualização, candidata) | 270 verificações, **0 falhas** |
| Buscas (API local) | "onça-pintada" → *Panthera onca*; "lobo-guará" → *Chrysocyon brachyurus*; "pequi" → *Caryocar brasiliense*; "traíra" → *Hoplias* spp.; nome antigo *Pleurophora anomala* → *Discarpella anomala* (sinônimo); "Pyracantha koidzumii" encontrado |
| Idempotência | Flora: `ja_aplicada`; regra de divulgação e Flora: testes em `tests/banco/etapa22.test.mjs` |
| Reversibilidade | Flora numa cópia do persistente: retrato idêntico; regra e recorte do CTFB (Etapa 2.2) numa cópia: retrato idêntico; migração 19: testes de reversão |
| Testes de banco (PGlite), inclusive busca científica e popular, CTFB, conservação, permissões, migrações, reversão, idempotência e regra de divulgação | **585**: 582 aprovados, **0 falhas**, 3 pendentes já documentados |
| TypeScript e ESLint | sem erros |
| PostgreSQL real | não reexecutado nesta tarefa (nenhuma migração nova; 43/43 na Etapa 2.2) |
| Build e E2E | não executados: a aplicação não mudou |

**Correção feita:** a auditoria de consistência (`scripts/auditoria/consistencia.mjs`) acusava 3 falhas na espécie substituída *Pleurophora anomala*, porque esperava encontrá-la pelo próprio nome. Para espécie substituída, ela agora confere o comportamento correto:
- a busca pelo nome antigo leva à substituta, como sinônimo;
- o id antigo não aparece na busca;
- o id antigo não tem registros próprios.

## 7. Números finais do banco local

| Item | Valor |
|---|---|
| Migrações | 19 |
| Espécies | 70.210 (flora 49.540, fungos 8.466, fauna 10.010 do CTFB + 2.194 do GBIF) |
| Nomes científicos | 182.319 |
| Nomes populares recebidos / públicos | 71.527 / 21.526 |
| Correspondências efetivas / candidatas | 11.900 / 135 |
| Espécies substituídas | 6 |
| Distribuição declarada (BR-MT) | 11.207 |
| Tamanho do banco | **504,6 MB** (479,7 MB antes da Etapa 2.2: +24,9 MB no total) |
