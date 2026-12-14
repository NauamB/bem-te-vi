# Auditoria da base taxonômica e de conservação (Etapa 2)

**Data:** 07/12/2026. **Onde:** só o banco local (`dados/banco-local`, 18 migrações), os arquivos originais arquivados em `dados/originais/` e consultas públicas só de leitura (IPT do JBRJ, API do GBIF). **Nada foi gravado** no banco local nem no Supabase. Nenhuma referência foi trocada, nenhum nome foi dividido e nenhuma associação foi criada.

Cópia de segurança do banco local feita antes da auditoria: `~/Downloads/bem-te-vi-backups/banco-local-20261207-etapa2-antes-auditoria` (+ `.sha256`, 1.178 arquivos). Ela foi feita porque um processo de consulta (só leitura) foi interrompido durante o trabalho.

Ferramentas criadas (todas só de leitura):

| Ferramenta | O que faz | Resultado gerado |
|---|---|---|
| `scripts/auditoria/base-taxonomica.mjs` | 27 verificações de integridade (taxonomia, nomes, conservação, originais) e cobertura por grupo | saída no terminal e `--json` |
| `scripts/auditoria/nomes-agrupados.mjs` | Evidências sobre os nomes do CTFB recebidos como lista | `docs/dados/NOMES_AGRUPADOS_CTFB.csv` (83 casos) |
| `scripts/auditoria/cobertura-fauna.mjs` | Separa espécie conhecida (CTFB), distribuição declarada em MT (CTFB) e presença na base; cruza com a lista nacional | `docs/dados/FAUNA_AMEACADA_DECLARADA_MT_AUSENTE.csv` (66 espécies) |

## 1. Estado confirmado

Os números de partida foram reconferidos no banco local e no arquivo original do CTFB. Todos batem.

| Item | Esperado | Confirmado | Como |
|---|---|---|---|
| CTFB carregado | v1.59 | v1.59, lote 10, DOI 10.15468/c4cauy, CC BY 4.0, arquivo com SHA-256 | `protegido.lote`, `arquivo_original`, `licenca_do_lote` |
| Nomes populares originais preservados | 52.484 | 52.484 no banco (34.722 táxons; 45.952 em português) = 52.484 linhas do `vernacularname.txt` | contagem no banco e no arquivo |
| Espécies associadas ao CTFB | 1.890 | 1.890 (1 táxon do CTFB por espécie; critério `binomio_identico_aceito_unico`) | `associacao_por_nome_cientifico` |
| Espécies com nome popular | 490 | 490 | idem |
| Nomes associados | 647 | 647 (570 em português); **646 públicos** depois de remover a repetição exata | `publico.nome_popular` |
| Migração 18 | só local | aplicada no local; Supabase sem ela (último estado conhecido: migrações 1–8) | `bemtevi_local.migracao` |
| Fauna | GBIF provisório | 2.194 espécies (lote 5, GBIF Backbone de 28/08/2023) | `protegido.especie` |
| Flora e fungos | Flora e Funga | 49.494 de flora e 8.466 de fungos (lote 2, v393.433) | idem |
| Conservação | MMA 2026 + IUCN via GBIF | 4 portarias (lotes 6–9); IUCN dos registros do GBIF | views `avaliacao_nacional` e `avaliacao_iucn` |

## 2. Cobertura real

| Grupo | Espécies na base | Com nome popular | Com registro público em MT | Na lista nacional | Com avaliação global (≠ NE) |
|---|---|---|---|---|---|
| Flora | 49.494 | 7.638 | 4.167 | 3.716 | 1.567 |
| Fungos | 8.466 | 19 | 0 | 24 | 0 |
| Fauna | 2.194 | 490 | 1.179 | 21 | 757 |

A fauna é desproporcionalmente pequena:
- A flora tem a lista **completa** da referência brasileira (com ou sem registro em MT).
- A fauna só tem as espécies que apareceram no download de 16/11/2026: exemplares de coleção, MT, ano ≥ 2000. **Só 1.179 delas têm registro público** (as demais têm registros só em conjuntos ainda não aprovados).

| Fauna segundo o CTFB v1.59 | Espécies |
|---|---|
| Aceitas, de binômio único | 131.558 |
| Com distribuição **declarada** em MT (`BR-MT`, distribution.txt) | **11.318** |
| Declaradas em MT e com nome popular no CTFB | 2.026 |
| Declaradas em MT e já na base | 1.201 |
| Na base mas **sem** MT declarado pelo CTFB | 696 (registro em MT sem declaração no catálogo; não é erro de nenhum lado, mas é divergência a mostrar) |

## 3. Espécies ausentes e *Panthera onca*

**Diagnóstico de *Panthera onca*** (onça-pintada):

| Pergunta | Resposta | Evidência |
|---|---|---|
| É conhecida taxonomicamente? | Sim | CTFB taxonID 60794, aceito, *Panthera onca* (Linnaeus, 1758), Felidae; está em `protegido.nome_recebido` do lote 10 |
| Tem nome popular documentado? | Sim, 8 | CTFB: Canguçu, Jaguaretê, Onça-pintada, Onça-verdadeira (pt); Jaguar, Yaguar, Yaguareté (es); Jaguar (en) |
| Tem distribuição declarada em MT? | Sim | CTFB `distribution.txt`: BR-MT, *native* |
| Tem avaliação nacional? | Sim, **VU** | Portaria MMA nº 1.704/2026, linha carregada no lote 7, **sem espécie para associar** |
| Tem registro de ocorrência em MT? | Sim, no GBIF: **42.940** (41.687 observação por equipamento, 1.223 observação humana, 27 exemplares de coleção, 3 amostras) | API do GBIF, `taxonKey=5219426`, `gadmGid=BRA.12_1`, consulta de 07/12/2026 |
| Por que não está na base? | O recorte do download de fauna: só exemplar de coleção, ano ≥ 2000, com coordenada sem problema. **Zero** registros da onça cumprem os três | mesma API, com os filtros do lote 4: `count = 0` |

A ausência é do **recorte**, não da espécie. O mesmo vale para **66 espécies ameaçadas** na lista nacional que o CTFB declara em MT e que não estão na base: 4 CR, 21 EN e 41 VU, 54 delas com nome popular no CTFB. Exemplos: *Chrysocyon brachyurus*, *Myrmecophaga tridactyla*, *Priodontes maximus*, *Pteronura brasiliensis*, *Tapirus terrestris*, *Anodorhynchus hyacinthinus*, *Ateles marginatus*. Lista completa em `FAUNA_AMEACADA_DECLARADA_MT_AUSENTE.csv`.

**Quatro estados que a base precisa distinguir** (hoje ela só distingue o 1 e o 3, e só para as espécies que já estão nela):

| Estado | Fonte | Natureza | Hoje |
|---|---|---|---|
| 1. Conhecida taxonomicamente | Referência (Flora e Funga; para a fauna, hoje só o GBIF do recorte) | original | flora completa; fauna parcial |
| 2. Com nome popular documentado | Flora e Funga; CTFB | original (associação: derivado) | sim |
| 3. Com ocorrência registrada em MT | Downloads do GBIF, conjuntos aprovados | original (contagens: derivado) | sim |
| 4. Sem ocorrência disponível na base | Ausência no recorte | não é dado; a interface diz que ausência de registro não é ausência | sim, por texto |
| (extra) Distribuição declarada em MT | CTFB `distribution.txt`; Flora e Funga `distribution.txt` (domínios e UF) | original, **declaração** do catálogo, nunca registro | **não carregada** para a fauna |

### Proposta de ampliação (não executada)

**Fase A — fauna conhecida pelo CTFB (recomendada).**
1. Carregar o núcleo taxonômico do CTFB (`taxon.txt`) como **referência da fauna**, num lote próprio, com o arquivo já arquivado (SHA-256 no manifesto). As espécies novas ganham `taxon_id` do CTFB, e os sinônimos vêm do próprio catálogo.
2. **Preservar os ids atuais das 2.194 espécies.** Criar uma tabela de correspondência `GBIF speciesKey ↔ CTFB taxonID`, com o mesmo critério da migração 18 (binômio idêntico, aceito, único) e a evidência dos dois lados.
   - As 1.890 já associadas mudam de referência sem trocar de id.
   - As 304 restantes (8 ambíguas, 141 só sinônimo, 155 ausentes do CTFB) **continuam com a classificação do GBIF**, marcadas como "referência provisória". Nada é fundido por semelhança.
3. Carregar a distribuição declarada por UF (`distribution.txt`) como dado **original e declarado**, separado das ocorrências. A interface diria "o catálogo declara ocorrência em MT", nunca "registrada em MT".
4. As 1.259 linhas da lista nacional de fauna sem espécie seriam reassociadas pelo mesmo método exato da migração 16. Hoje, 1.135 delas têm aceito único no CTFB.
5. Exige migração nova (o modelo atual só tem `distribuicao_recebida` para a Flora e Funga) e reconstrução do índice de busca. **Volume estimado:** cerca de 131 mil espécies e 28 mil sinônimos. É preciso medir o impacto no limite de 500 MB do Supabase antes de publicar.
6. Alternativa menor: carregar só as 11.318 espécies declaradas em MT. Reduz o volume, mas deixa de fora as espécies sem declaração de UF.

**Fase B — mais registros (independente da A).** Novos downloads do GBIF com HUMAN_OBSERVATION e MACHINE_OBSERVATION.
- Cada conjunto passa pela revisão de licença já existente. Antes, 67–76% dos registros caíram em CC BY-NC.
- Espécies ameaçadas (como a onça) ficam só por município, pela proteção atual.
- Os 41.687 registros por equipamento da onça provavelmente vêm de telemetria. É preciso conferir o conjunto e a sensibilidade antes.

## 4. Os nomes agrupados do CTFB

Critério do carregador: vírgula ou ponto e vírgula → **82 nomes**. Com a barra ("Zigzag Pyrrhulina/Pencilfish", inglês), são **83 candidatos** (80 em português, 3 em inglês).

| Evidência interna (cada parte é usada sozinha em algum táxon do CTFB?) | Casos | Proposta |
|---|---|---|
| Completa | 8 | candidatos à separação, com decisão humana registrada |
| Parcial | 53 | separar só as partes documentadas, com documento externo |
| Nenhuma | 22 | manter como recebido |
| Localidade também em lista (ex.: "Norte, Nordeste, Centro-oeste, Sudeste, Sul") | 2 | **manter**: não se sabe qual nome vale em qual região |

**Achados:**
- **Nenhum** caso tem as partes já repetidas como nomes isolados no mesmo táxon. A lista não é redundante, então dividir **acrescenta** nomes que a fonte não publicou isoladamente para aquela espécie.
- O CTFB não traz fonte nem referência por nome (só idioma e localidade). Não há documentação original que mostre os nomes separados.
- Os 8 casos de evidência completa são "Cobra-de-duas-cabeças, cobra-cega" (5 táxons), "bagrinho, mandi" (2) e "bagrinho, lobó" (1). São termos genéricos, usados para várias espécies.
- **O ganho de busca é pequeno**: a busca por início de palavra já encontra "traíra" dentro de "Dorme-dorme, Lobó, Traíra, Trairitinga". O ganho é de apresentação.

**Separação exige decisão humana**, e o modelo atual não a comporta: os tipos de tratamento permitidos (migração 13) são `separacao_de_citacao`, `separacao_de_anotacao_linguistica`, `correcao_ortografica`, `correcao_de_idioma` e `correcao_de_regiao`. **Não há `separacao_de_lista`.**

Proposta de tratamento versionado (não executada):
1. Migração nova acrescentando o tipo `separacao_de_lista`, com reversão em `supabase/reversao/`.
2. Um tratamento por caso, em `tratamento_nome_popular`, com a justificativa e o documento.
3. Decisão registrada em `decisao_tratamento_nome_popular`.
4. Os nomes resultantes em `nome_popular_tratado`.
5. O original **nunca** é alterado: `nome_popular_recebido` é a fonte, e a camada pública mostra o tratado com o recebido ao lado, como já faz para a flora.
6. A verificação N05 da auditoria confere isso.

## 5. Conservação

| Escopo | Fonte | Versão / data | Critério de associação | Situação |
|---|---|---|---|---|
| Global | Lista Vermelha da IUCN, categoria atribuída pelo GBIF a cada registro (checklist DOI 10.15468/0qnb58) | checklist 2026-1 na consulta de 01/12/2026. O registro **não** traz ano, identificador nem versão da avaliação | pareamento do próprio GBIF | integrada localmente; **publicação bloqueada** pela licença (ver §6) |
| Nacional | MMA, Portarias GM/MMA 1.667/2026 (fauna aquática, 27/04/2026), MMA 1.704/2026 (demais fauna, 16/06/2026), GM/MMA 1.783/2026 (flora, 26/10/2026; revoga a 148/2022), GM/MMA 1.696/2026 (funga, 28/05/2026) | arquivos do portal de 03/11/2026, com SHA-256 | nome exato: 3.728 pelo aceito, 23 por infraespecífico, 16 por sinônimo | integrada localmente |
| Mato Grosso | — | — | — | **lacuna** |

**Nova busca de lista estadual (07/12/2026), sem resultado oficial:**
- As reportagens encontradas tratam da lista nacional ou de planos de ação nacionais (PAN) com espécies que ocorrem em MT. Nenhum dos dois é lista estadual.
- A imprensa cita uma Instrução Normativa SEMA nº 05/2026 sobre supressão de vegetação com espécies ameaçadas. Lida no original em 07/12/2026 (fechamento da Etapa 2): não cria lista própria; remete aos "atos normativos vigentes".
- Até lá, a lacuna continua registrada, e a interface continua dizendo que não há avaliação estadual.

**Resultados da auditoria automática:**
- **Nenhuma falha**: escopos separados, ato e data em toda avaliação nacional, fonte e DOI em toda global, ameaça só em CR/EN/VU (e CR (PE)), NE nunca marcada como avaliada, nenhuma linha da lista nacional associada a duas espécies.
- **Alertas** (dados reais, não erros):
  - 10 espécies ameaçadas na lista nacional e LC na global: divergência esperada entre escopos, e nada é transportado de um para o outro;
  - 205 espécies com categorias globais divergentes entre registros;
  - 1.267 linhas da lista nacional sem espécie na base (1.259 de fauna, 8 de flora).

## 6. Referências: adequação, versões e licenças

| Referência | Na base | Atual (07/12/2026) | Identificador | Licença | Termos na base |
|---|---|---|---|---|---|
| Flora e Funga do Brasil | v393.433 (IPT, 01/11/2026, 166.251 táxons) | **v393.434** (01/12/2026, 166.691 táxons, +440) | taxonID (FB + número), estável, com endereço por táxon | CC BY 4.0 | sim |
| CTFB | v1.59 (01/12/2026) | v1.59, atual | taxonID numérico. Estabilidade entre versões **não verificada** (só há uma versão local) | CC BY 4.0 | sim |
| GBIF Backbone Taxonomy | edição de 28/08/2023 | **a mesma, sem edições novas**; o GBIF adotou o Catalogue of Life eXtended Release (COL XR) como taxonomia padrão em 2026 e mantém o Backbone como legado | speciesKey | CC BY 4.0 no registro do GBIF (DOI 10.15468/39omei) | **não** (`termos_de_uso` nulo) |
| Catalogue of Life (candidato) | — | lançamentos mensais (XR) e anual | ID do COL; o GBIF publica uma tabela de correspondência com o Backbone | CC BY 4.0 (dataset 7ddf754f, DOI 10.48580/dgyy9); licença específica do XR a confirmar | — |

**Compatibilidade entre classificações (auditoria):**
- **271 das 1.890 associações** CTFB↔GBIF têm família diferente: 144 Characidae → Acestrorhamphidae, 46 Characidae → Stevardiidae, 44 Colubridae → Dipsadidae, 8 Furnariidae → Dendrocolaptidae, entre outras.
  - É o Backbone de 2023 atrasado em relação a rearranjos recentes de peixes, serpentes e aves.
  - Hoje a ficha mostra a família do GBIF.
- *Acestrorhynchus microlepis* aparece **duas vezes** na fauna, com dois speciesKey do GBIF e sem autoria. É duplicata da fonte, não fundida.
- **Flora:** 7 nomes de espécie em duplicidade.
  - 6 são a mesma espécie com a autoria grafada de dois modos na própria Flora e Funga (ex.: *Rhizosolenia imbricata* "Brightwell" e "Brightw.").
  - 1 é homônimo verdadeiro (*Dicheirinia binata*, autores diferentes).
- **Flora:** 152 nomes são sinônimo de uma espécie e aceitos de outra. Em 145, a autoria difere (homônimos nomenclaturais); em 7 (rank forma), a autoria é a mesma, o que é inconsistência da fonte.
- **Flora:** 207 sinônimos de espécie ou de táxon infraespecífico ficam sem espécie. Em 167 deles, a própria Flora e Funga remete a um nome que ela publica sem situação taxonômica. Ficam fora da busca, o que é correto: o Bem-te-vi não escolhe espécie por eles.

### O GBIF deve continuar como referência provisória da fauna?

| Alternativa | Evidência | Consequências |
|---|---|---|
| **1. Manter o GBIF Backbone** | Edição de 2023, legado no próprio GBIF; 271 famílias desatualizadas; termos não registrados na base; só 2.194 espécies | Nada muda agora. A defasagem cresce, a onça e 66 ameaçadas continuam ausentes, e a classificação não pode ir ao modelo |
| **2. CTFB como referência da fauna** (recomendada) | Catálogo oficial brasileiro, CC BY 4.0, mensal, 131.558 espécies, distribuição por UF, nomes populares, já arquivado | Fauna completa como a flora; identificadores do catálogo nacional; exige a fase A acima (migração, correspondência, volume). As 304 espécies sem correspondência exata ficam com a classificação do GBIF, marcadas como provisórias |
| **3. COL XR** | Taxonomia padrão do GBIF desde 2026; CC BY 4.0; global; tabela oficial de correspondência com o Backbone | Alinha as ocorrências do GBIF à taxonomia nova, mas não é a autoridade brasileira e não traz distribuição por UF. Pode servir de **ponte** de identificadores entre registros do GBIF e o CTFB |

Recomendação: **2, com 3 só como ponte** para os novos downloads do GBIF. A decisão é humana. Nenhuma referência foi substituída.

## 7. Auditoria de integridade (27 verificações, banco local)

| Grupo | Falhas (devem ser 0) | Resultado | Alertas e medidas |
|---|---|---|---|
| Taxonomia | T01–T05: identificador ausente, aceito ≠ 1, id fora da fonte, nome em outra referência, sinônimo na espécie errada | **0** | T06 sinônimos sem espécie: 207; T07 cadeias de sinônimo: 106; T08 espécies com o mesmo nome: 8; T09 sinônimo × aceito: 152; T10 família divergente: 271 |
| Nomes populares | N01–N06: sem procedência, CTFB sem associação, associação não única, originais alterados, tratado sem original, tratamento sem decisão | **0** | N07 listas num campo: 82 |
| Conservação | C01–C05 | **0** | C06: 10; C07: 205; C08: 1.267 |
| Originais | — | — | O01: lote 5 (GBIF taxonomia) sem arquivo original arquivado; O02: `gbif-taxonomia` sem termos de uso |

**Testes que garantem a auditoria:**
- `tests/banco/auditoria-base.test.mjs`: cada falha é **injetada** numa transação desfeita e precisa ser detectada. Também testa a análise dos nomes agrupados e o cruzamento de cobertura.
- `tests/banco/ctfb.test.mjs` e `tests/banco/conservacao.test.mjs`: a auditoria roda sobre a amostra real do CTFB e sobre as listas do MMA, e os totais precisam bater com os relatórios de carga.

## 8. Decisões que dependem de aprovação humana

1. **Referência da fauna:** manter o GBIF, adotar o CTFB (fase A) ou o COL XR.
2. **Escopo da fase A:** CTFB completo ou só as espécies declaradas em MT. Também medir o volume antes de publicar no Supabase.
3. **Novos downloads de ocorrências** (fase B): tipos de registro, revisão de licença por conjunto, tratamento de dados de telemetria.
4. **Nomes agrupados:** aprovar a migração `separacao_de_lista` e decidir caso a caso, ou manter os 83 como recebidos (recomendado até haver documento).
5. **Termos do GBIF Backbone:** registrar CC BY 4.0 (evidência: registro do GBIF, 07/12/2026). Isso é alteração de dados e libera a classificação da fauna para o modelo de linguagem.
6. **Flora e Funga v393.434:** atualizar ou não. A atualização refaz a carga com +440 táxons e exige reconferir as associações do MMA.
7. **IUCN:** a licença de redistribuição continua pendente (CC BY no GBIF × termos da IUCN).
8. ~~IN SEMA nº 05/2026~~: lida em 07/12/2026; não cria lista estadual (ver `DECISOES_ETAPA2_FECHAMENTO.md`).

## 9. Pendências para a Etapa 3

- Família divergente na ficha: mostrar a família do CTFB ao lado da do GBIF, com fonte, quando houver associação. Não foi feito: é mudança de interface.
- Aviso na ficha para homônimos e duplicatas da fonte (T08 e T09), com a autoria em destaque na busca.
- Publicação no Supabase: migrações 9–18 e dados (bloco C ainda sem o CTFB), tudo bloqueado por autorização.
- Reexecutar `node scripts/auditoria/base-taxonomica.mjs` depois de qualquer carga. O critério é 0 falhas.
