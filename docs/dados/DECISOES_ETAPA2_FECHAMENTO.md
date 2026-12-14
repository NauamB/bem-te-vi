# Fechamento da Etapa 2: decisões taxonômicas, fontes e dados

**Data:** 07/12/2026. **Natureza:** investigação e recomendação. **Nada foi alterado**: nenhum dado, migração, carga, escrita no Supabase, commit ou publicação.

O que foi lido:
- banco local, só leitura;
- arquivos originais em `dados/originais/`;
- Flora e Funga v393.434, baixada **só para comparação** na pasta temporária da sessão (SHA-256 `c4d5ce2d…a006d2c6`, 20.448.576 bytes; não foi carregada);
- APIs públicas do GBIF e do ChecklistBank;
- documentos oficiais listados na seção 5.

Convenção: **[F]** fato confirmado (com fonte ou medida), **[H]** hipótese ou estimativa, **[R]** recomendação.

---

## 1. Referência taxonômica da fauna

### 1.1 Comparação

| Critério | GBIF Backbone 2023 | Catalogue of Life XR | CTFB v1.59 |
|---|---|---|---|
| Atualidade | [F] edição de 28/08/2023; legado, sem novas edições; o GBIF passou a usar o COL XR como taxonomia padrão em 2026 | [F] lançamentos mensais (ver §5) | [F] versão mensal, 01/12/2026; táxon mais recente modificado em 30/11/2026 |
| Escopo | global | global | **Brasil**, curado por mais de 500 zoólogos |
| Fauna brasileira declarada em MT (amostra de 300 do CTFB) | [F] 255 aceitas com o mesmo nome; **34 sem correspondência**; 6 aproximadas; 3 sinônimos; 2 duvidosas | [F] 248 aceitas com o mesmo nome; 20 provisórias; **28 só aproximadas** (nome exato ausente); 4 sinônimos | referência da amostra |
| Fauna da base atual (amostra de 300 das 2.194) | referência da amostra | [F] 279 aceitas, **18 sinônimos** (ex.: *Leporinus macrocephalus* → *Megaleporinus macrocephalus*), 3 provisórias | [F] 1.890 de 2.194 com aceito único idêntico (auditoria) |
| Famílias | [F] diferem do COL em 38/300 (12,7%) e do CTFB em 271/1.890 | [F] coincidem com o CTFB em 248/256 (96,9%) | [F] rearranjos recentes (Acestrorhamphidae, Stevardiidae, Dipsadidae) |
| Autoria | [F] ausente na classificação usada (só binômio) | [F] presente | [F] presente (1 espécie aceita sem autoria) |
| Identificadores | [F] numéricos (`speciesKey`), **são os atuais** do Bem-te-vi (lote 5) | [F] alfanuméricos (ex.: *Panthera onca* = `4CGXQ`), **incompatíveis** com os atuais | [F] numéricos próprios (*Panthera onca* = 60794); estabilidade entre versões não medida |
| Distribuição por UF | não | não | [F] sim: 212.653 linhas por UF; 11.331 espécies aceitas com BR-MT |
| Nomes populares | agregados de várias fontes, com licenças mistas | agregados | [F] 52.484, CC BY 4.0, já carregados localmente |
| Licença | ver §5 | ver §5 | [F] CC BY 4.0 (eml.xml e GBIF) |

**Leitura da amostra.** São amostras aleatórias de 300 nomes (semente fixa), consultadas em 07/12/2026 pela API de correspondência do GBIF: `/v2/species/match` com `checklistKey` do COL, e `/v1/species/match` para o Backbone.
- [F] Os 18 nomes da base que o COL trata como sinônimo são, em 17 casos, nomes que **não** são aceitos no CTFB. São justamente as espécies do grupo "141 só sinônimo / 155 ausentes" da auditoria.
- [H] O COL serve para **resolver** os nomes desatualizados vindos das ocorrências do GBIF. Ele não substitui o CTFB para a fauna brasileira: cerca de 9% das espécies declaradas em MT não têm nome exato no COL.

### 1.2 Riscos de substituir a referência atual

- **[F] Identificadores.** As 2.194 espécies da fauna usam `speciesKey` do GBIF. Trocar a referência sem tabela de correspondência quebraria URLs (`/especies/{id}` usa o id interno, que **não muda**), as associações do CTFB (migração 18), as ligações da lista nacional e o índice de busca.
- **[F] Ocorrências.** Os registros do GBIF chegam conciliados ao `speciesKey` do Backbone. Com outra referência, cada registro precisa de conciliação nova, por nome e com a mesma regra de unicidade.
- **[F] Divergências reais.** 304 espécies da base não têm aceito único no CTFB (8 ambíguas, 141 só sinônimo, 155 ausentes). Forçar correspondência seria inventar associação.
- **[H] Volume e índice.** Ver §2.

### 1.3 Arquitetura recomendada [R] (separação de funções, sem substituição automática)

```
                ┌──────────────────────────────────────────────────────────────┐
  REFERÊNCIA    │ CTFB (fauna) · Flora e Funga (flora e fungos)                 │  autoridade brasileira:
  TAXONÔMICA    │ nome aceito, sinônimos, autoria, família, nomes populares     │  é o que a ficha mostra
                └──────────────────────────────────────────────────────────────┘
                              ▲ correspondência registrada (critério + evidência)
                ┌──────────────────────────────────────────────────────────────┐
  PONTE DE      │ COL XR: resolve nomes vindos das ocorrências do GBIF          │  nunca exibido como
  NOMES         │ (sinônimos e grafias) para o aceito; não decide sozinho       │  classificação
                └──────────────────────────────────────────────────────────────┘
                              ▲
                ┌──────────────────────────────────────────────────────────────┐
  OCORRÊNCIAS   │ GBIF: registros com DOI de download, licença por registro     │  só "registrado em"
                └──────────────────────────────────────────────────────────────┘
```

Regras:
1. **Ids internos não mudam.** Cada espécie guarda a referência e o `taxon_id` vigentes. Uma tabela `correspondencia_taxonomica` liga `(fonte, id)` de GBIF, COL e CTFB, com critério, evidência e data, como a `associacao_por_nome_cientifico`.
2. Para a fauna, o CTFB vira a referência das espécies com **aceito único idêntico** (hoje 1.890). As outras 304 ficam com a classificação do GBIF, marcadas como provisórias. Nenhuma é fundida por semelhança.
3. O COL XR entra **só como ponte**: um nome do GBIF que o COL aponta como sinônimo de um aceito que também é aceito único no CTFB vira candidato a correspondência, com decisão registrada, nunca automática.
4. O Backbone fica congelado como histórico do lote 5 (proveniência dos registros já carregados).

**Impacto:**
- migração nova (tabela de correspondência; referência por espécie já existe);
- reconciliação das ocorrências da fauna;
- índice de busca reconstruído;
- a ficha passa a mostrar a família do CTFB, com a do GBIF como divergência informada (271 casos).

---

## 2. Escopo da incorporação do CTFB

### 2.1 Números [F] (medidos no arquivo original v1.59)

| Item | CTFB completo | Só espécies declaradas em MT |
|---|---|---|
| Espécies aceitas | 131.694 | 11.331 |
| Táxons ligados às espécies (aceitos, sinônimos, subespécies) | 161.839 (de 206.416 linhas no total) | 15.728 (4.206 sinônimos de espécie, 190 subespécies e sinônimos) |
| Nomes populares desses táxons | 52.484 (já carregados) | 3.338 |
| Linhas de distribuição por UF (BR-xx) | 212.653 | 12.455 linhas BR-MT (uma por espécie e meio de estabelecimento) |
| Perfil (forma de vida, hábitat) | 96.547 | 9.721 |
| Binômios aceitos repetidos no próprio CTFB | 67 | 7 |
| Binômios iguais a espécies da Flora e Funga (homônimos entre reinos) | 7 | 3 (*Herbertia brasiliensis*, *Smilax pilosa*, *Kurzia brasiliensis*) |
| Espécies já na base (1.201 em MT), que viram correspondência e não duplicata | 1.890 | 1.201 |
| Espécies da base **sem** MT declarado no CTFB (ficam, por terem registro) | — | 696 |
| Ameaçadas nacionais sem espécie hoje que passariam a ter (fauna) | até 1.135 | **66** (4 CR, 21 EN, 41 VU), inclusive *Panthera onca* |

### 2.2 Volume estimado [H]

Bytes por linha medidos no banco local, com índices, nas tabelas equivalentes da Flora e Funga: `nome_recebido` ≈ 307 B, `nome_cientifico` ≈ 420 B, `especie` ≈ 224 B, índice de busca ≈ 2 linhas de ≈ 197 B por nome, nome popular ≈ 171 B, distribuição ≈ 100 B (estimado).

| Componente | Completo | Só MT |
|---|---|---|
| `nome_recebido` | ~63 MB | ~5 MB |
| `nome_cientifico` | ~68 MB | ~7 MB |
| `especie` | ~30 MB | ~2,5 MB |
| Índice de busca | ~84 MB | ~7,5 MB |
| Distribuição | ~21 MB (UFs) | ~1,2 MB (só MT) |
| Nomes populares | ~9 MB | ~0,6 MB |
| **Total** | **~275 MB** | **~24 MB** |

**Supabase (plano Free, 500 MB):**
- [F] Último tamanho medido: 268 MB (30/11/2026), com as migrações 1–8.
- [H] As migrações 9–17 ainda pendentes incluem o índice de busca por palavras, que no banco local ocupa cerca de 73 MB com os índices. Somado às listas do MMA e aos nomes, o Supabase chegaria perto de **340–350 MB antes de qualquer CTFB**. Esse valor precisa ser **medido** num ensaio, não presumido.
- CTFB completo: ~620 MB, **acima do limite**. Inviável no plano Free.
- Só MT: ~365–375 MB, dentro do limite de 450 MB que as ferramentas de publicação usam como trava.

**[R] Para o piloto: incorporar só as espécies declaradas em MT**, mais as espécies já na base, que ficam por terem registro.
- O local pode guardar o CTFB completo como original arquivado (o zip já está guardado).
- A camada pública recebe o recorte MT.
- A interface diz que a lista é o recorte "declaradas em MT pelo CTFB e espécies com registro", e não toda a fauna brasileira.

---

## 3. Revisão dos registros de ocorrência

### 3.1 Por que *Panthera onca* não passa [F]

Filtro do download de fauna (lote 4): MT, `kingdomKey=1`, **só `PRESERVED_SPECIMEN`**, **ano ≥ 2000**, com coordenada, sem problema geoespacial, `PRESENT`.

| Registros de *P. onca* em MT no GBIF (07/12/2026) | Quantidade | Por que fica fora |
|---|---|---|
| Exemplares de coleção | 27 | **todos de 1925–1971** (2, 3, 2, 14 por ano), barrados pelo ano ≥ 2000 |
| Observação por equipamento | 41.687 | tipo de registro; 41.686 são do *Jaguar Movement Database* (telemetria GPS, 2010–2018) |
| Observação humana | 1.223 (com coordenada e sem problema, ≥ 2000) | tipo de registro; só 95 informam incerteza ≤ 10 km |
| Amostra de material | 3 | tipo de registro |

### 3.2 O que existe para a fauna de MT [F]

| Tipo | Registros | Licença declarada nos registros | Conjuntos principais |
|---|---|---|---|
| Total de animais em MT | 2.018.283 | CC BY 1.791.497 · CC BY-NC 168.410 · CC0 58.376 | — |
| Filtro atual | 45.806 | — | coleções |
| Observação humana (≥ 2000, coordenada sem problema) | 1.836.791 | CC BY 1.704.273 · CC BY-NC 128.509 · CC0 4.009 | **eBird 1.626.505** (CC BY 4.0) · iNaturalist RG 77.635 (CC BY-NC no conjunto) · ICMBio/SISBio 57.381 (CC BY 4.0) · Ictio 24.709 (CC BY-NC) · Observation.org 12.762 (CC BY-NC) |
| Observação por equipamento (≥ 2000) | 42.221 | CC0 42.136 nos registros | **Jaguar Movement Database 41.686** (conjunto CC BY 4.0: diverge da licença dos registros) · Macaulay Library 450 (CC0) |
| Observação humana com incerteza ≤ 10 km informada | 62.534 | — | — |

**Consequências:**
- [H] Cada ocorrência publicada custa ≈ 2,2 kB no Supabase. Estimativa feita com o banco remoto em 186 MB antes e 268 MB depois de publicar 37.959 ocorrências.
- [H] Só o eBird somaria ~3,5 GB. Registros individuais de observação humana em massa são **inviáveis** no plano Free.
- [F] A telemetria GPS da onça traz pontos sem generalização nem incerteza, repetidos para os mesmos indivíduos.
- [H] Ela não representa ocorrências independentes e expõe a localização precisa de uma espécie VU.

### 3.3 Critérios objetivos propostos [R]

| Aspecto | Critério |
|---|---|
| **Identificação** | Conciliado a espécie da referência pelo nome do registro, com a regra de unicidade da migração 18. Pela ponte do COL, só com decisão registrada. Registros não conciliados ficam guardados e não aparecem. iNaturalist: só *Research Grade* (o conjunto já é isso) |
| **Data** | `eventDate` ou `year` presente. **Sem corte fixo de ano para exemplares de coleção**: o ano ≥ 2000 exclui coleções históricas como as da onça. A interface informa o período. Para observações, ≥ 1990 [H, a decidir] |
| **Localização** | Coordenada presente, sem problemas geoespaciais do GBIF (`hasGeospatialIssue=false`), dentro de MT pela malha do IBGE. Incerteza ≤ 10 km quando informada. Sem incerteza: aceito, mas exibido só por município e célula de 0,1° (já é o caso) |
| **Qualidade** | Excluir `OCCURRENCE_STATUS=ABSENT`, `FOSSIL_SPECIMEN` e `LIVING_SPECIMEN`. Problemas do GBIF que rebaixam a localização: `COORDINATE_ROUNDED` não exclui, `ZERO_COORDINATE` e `COUNTRY_COORDINATE_MISMATCH` excluem |
| **Duplicidade** | (1) mesmo `gbifID` em downloads diferentes = mesmo registro (já tratado); (2) mesma espécie, data, célula de 0,1° e conjunto = um evento; (3) telemetria e listas do eBird **agregadas** por espécie, município e ano, com contagem de registros de origem e DOI. Nunca somar como indivíduos |
| **Sensibilidade** | Mantém a regra atual: CR/EN/VU nacional ou global → só município, sem data exata nem link. Telemetria de espécie ameaçada: **só agregada por município e ano**, ou excluída |
| **Volume** | Registro individual só para coleções e para conjuntos pequenos e revisados. Observação em massa (eBird) como **dado derivado agregado** (espécie × município × ano), com o DOI do download e a licença |
| **Proveniência** | Download do GBIF com DOI por lote. Licença efetiva por registro com a regra da mais restritiva (conjunto × registro: o *Jaguar Movement* diz CC BY no conjunto e CC0 nos registros → vale CC BY). CC BY-NC só com revisão humana, como hoje |
| **Separação de naturezas** | Ocorrência ("registrado em", original ou derivado) nunca se mistura com distribuição declarada pelo CTFB ou pela Flora e Funga ("declarado para MT") nem com ausência ("sem registro na base") |

---

## 4. Atualização da Flora e Funga (v393.433 → v393.434) [F]

| Item | Resultado |
|---|---|
| Táxons | 166.251 → 166.691 (**+440**, **0 removidos**) |
| Espécies aceitas | 57.960 → 58.000 |
| Adicionados por tipo | 310 sinônimos de espécie, 46 espécies aceitas, 13 espécies sem situação, 43 sinônimos de variedade, 11 de forma, 6 gêneros aceitos, 3 sinônimos de gênero e outros |
| Alterados (mesmo taxonID) | 16 táxons. 6 aceitos viraram sinônimo (ex.: *Pleurophora anomala*, *Pleurophora saccocarpa*, *Waltheria bracteosa*), 11 com novo aceito, 6 com nome corrigido (ex.: *Pyracantha koidzumi* → *koidzumii*), 3 com autoria normalizada |
| Identificadores | nenhum taxonID removido ou reaproveitado |
| Nomes populares | 18.937 → 18.963 pares (táxon, nome): **+26**, 0 retirados |
| Impacto em ocorrências públicas | **0** espécies com ocorrência afetadas por alteração |
| Impacto em nomes populares | 1 espécie com nome popular público afetada |
| Impacto na lista nacional | **0** associações afetadas |
| Estrutura | mesmas 26 colunas; licença CC BY 4.0 no eml.xml |

**Riscos:**
- [H] Baixos. As 6 espécies que viram sinônimo deixam de ser espécie: os ids internos delas perderiam o nome aceito, e é preciso decidir como a página dessas espécies responde (aviso de "nome passou a sinônimo de …").
- A carga é por lote novo (não sobrescreve o v393.433). Exige refazer as associações do MMA, a auditoria (0 falhas) e o índice.

**[R]** Integrar à próxima carga, junto com o CTFB, para fazer uma só reconstrução do índice. A atualização não é urgente: muda menos de 0,3% dos táxons.

---

## 5. Licenças e conservação

Consulta de 07/12/2026, só em fontes oficiais. gbif.org, catalogueoflife.org e iucnredlist.org recusam acesso automatizado (Cloudflare). Nesses casos foi lida a cópia da Wayback Machine, indicada em cada item. O DOU (in.gov.br) não respondeu, e as portarias foram lidas nas cópias do DOU publicadas pelo próprio MMA no portal de dados abertos.

| Fonte | Situação | Licença e condições (trecho original) | Evidência |
|---|---|---|---|
| **GBIF Backbone** | **[F] confirmada** | CC BY 4.0 no registro do conjunto. Termos do GBIF: dados "available for any use provided that attribution is appropriately given". Acordo do usuário: "the identifier of ownership of data must be retained with every data record shared onward" e reconhecimento por DOI | `api.gbif.org/v1/dataset/d7dddbf4-…` (DOI 10.15468/39omei); gbif.org/terms (Wayback 31/08/2026); /terms/data-user (Wayback 24/07/2026) |
| GBIF Backbone: situação | **[F] legado** | "The GBIF backbone was last updated in 2023, and will not be updated again" (blog de dados do GBIF, 23/06/2026). Continua disponível "for backwards compatibility"; a API de ocorrências ainda usa o Backbone por padrão | data-blog.gbif.org/post/catalogue-of-life-taxonomic-backbone; techdocs.gbif.org |
| **COL XR** | **[F] parcial** | Versão vigente **2026-11-20 XR** (COL26.11 XR), ChecklistBank key 317037, **CC BY**, DOI 10.48580/dgzzc, com citação própria. Base anual 2026 (04/12/2026, DOI 10.48580/dgzzv) ainda sem XR derivado. O registro do COL no GBIF está defasado (2026-08-26 XR). Das 240 fontes do XR: 199 CC BY, 40 CC0, **1 sem licença especificada** (PaleoBioDB) | `api.checklistbank.org/dataset/3LXR` (conferido também nesta sessão); `/dataset/317037/source` |
| COL: página de licença e tabela Backbone→COL | **pendente** | Página de licença do COL não aberta (403, sem cópia). A tabela de correspondência oficial existe por referência do GBIF (`download.checklistbank.org/col/gbif/README.html`), mas não abriu (403). Alternativa oficial: `/v2/species/match?checklistKey=…&scientificNameID=gbif:<taxonKey>` | blog do GBIF |
| **IUCN: termos** | **[F] confirmados (via Wayback)** | Termos v3.1 (jun/2024): §3 proíbe uso comercial de dados e de obras derivadas sem permissão escrita, mas "places no restrictions on use of the IUCN Red List Categories associated with each named taxonomic entity". §4: "reposting … or other forms of redistribution of IUCN Red List Data … strictly prohibited without the prior written permission of IUCN". §5: uso para conservação, educação e pesquisa. §6: citar a versão. §7: não usar versão superada | Wayback de 03/12/2026 de iucnredlist.org/terms/terms-of-use |
| IUCN: checklist no GBIF | **[F] confirmado** | Conjunto 19491596-…, **CC BY 4.0**, versão 2026-1. Comentário do registro: "License update from CC BY-NC to CC BY on consultation with IUCN contact" (17/11/2023) | `api.gbif.org/v1/dataset/doi/10.15468/0qnb58` e EML |
| IUCN: conclusão | **conflito aparente** | [H] Os termos liberam expressamente **só a categoria por táxon**, que é o único dado que o Bem-te-vi publica: sem texto, critérios, ameaças ou mapas. Isso sustenta publicar a categoria com citação da versão. Mas a falta de ano e versão no registro esbarra no §7 (versão superada), e a publicação deve ser não comercial. **Sem parecer da IUCN, não há autorização confirmada** | — |
| **Lista nacional (MMA)** | **[F] confirmada** | Portal de dados abertos do MMA (CKAN): `license_id "cc-by"`, "Creative Commons Atribuição", modificado em 16/11/2026; recursos de 03/11/2026 (4 CSV, dicionário e PDFs do DOU). Portarias: GM/MMA 1.667 (27/04/2026; DOU 28/04, ed. 78, S.1 p. 96; revoga a 445/2014); GM/MMA 1.696 (28/05/2026; DOU 01/06, ed. 101, S.1 p. 59; funga); MMA 1.704 (16/06/2026; DOU 17/06, ed. 111-B, Extra B p. 15; fauna); GM/MMA 1.783 (26/10/2026; DOU 28/10, ed. 204, S.1 p. 55; "Fica revogada a Portaria MMA nº 148, de 7 de junho de 2022"). A nota do pacote no portal ainda cita a 148/2022 (texto desatualizado do portal) | dados.mma.gov.br/dataset/especies-ameacadas |
| **IN SEMA-MT nº 05/2026** | **[F] existe e foi lida** | "Instrução Normativa nº 05, de 01 de outubro de 2026", DOE nº 29.329 de 02/10/2026. Estabelece medidas mitigadoras e compensatórias na supressão de vegetação com espécies da flora "proibidas de corte, ameaçadas de extinção ou vulneráveis, **assim definidas em atos normativos vigentes**" (art. 1º). O anexo tem a coluna "Lista oficial de referência". **Não cria lista estadual** | iomat.mt.gov.br/portal/edicoes/download/19360 (texto conferido nesta sessão) |
| **Lista estadual de MT** | **não localizada** | Nenhuma lista oficial estadual de espécies ameaçadas em SEMA-MT, IOMAT ou CONSEMA. A Portaria SEMA nº 1.347/2025 é de exóticas invasoras (localizada por agregador, não lida no IOMAT) | — |

---

## 6. Decisões finais

| # | Decisão | Evidências | Recomendação | Impacto técnico | Risco | Autorização sua? |
|---|---|---|---|---|---|---|
| D1 | Referência da fauna | §1: Backbone legado; famílias COL×CTFB 96,9% iguais e COL×GBIF 87,3%; CTFB com UF e nomes; ids do COL incompatíveis | CTFB como referência brasileira; COL XR só como ponte de nomes; GBIF só para ocorrências e para as 304 espécies sem correspondência | Tabela de correspondência, migração nova, reconciliação da fauna, índice | Médio: correspondência errada se o critério for afrouxado | **Sim** |
| D2 | Escopo do CTFB | §2: completo ~275 MB (acima do limite); só MT ~24 MB | Só espécies declaradas em MT, mais as que têm registro; completo só no arquivo local | Carga de ~15,7 mil táxons e 3,3 mil nomes | Baixo; volume [H] a medir em ensaio | **Sim** |
| D3 | Critérios de ocorrência | §3: onça barrada pelo ano ≥ 2000 e pelo tipo; eBird 1,6 mi; telemetria 41,7 mil | Tirar o corte de ano das coleções; observações individuais só de conjuntos pequenos e revisados; eBird e telemetria **agregados** por espécie × município × ano | Novo download, regra de agregação (dado derivado), revisão de licença por conjunto | Alto se feito em massa (volume, licença NC, sensibilidade) | **Sim** |
| D4 | Telemetria da onça (*Jaguar Movement*) | Pontos GPS sem incerteza; conjunto CC BY × registros CC0; espécie VU | Não publicar pontos; no máximo presença agregada por município e ano, com a mais restritiva (CC BY) | Agregação | Alto se publicada em ponto | **Sim** |
| D5 | Flora e Funga v393.434 | §4: +440, 0 removidos, 16 alterados, 0 impacto em ocorrências e no MMA | Incluir na próxima carga, em lote novo, junto com o CTFB | Recarga, reassociação do MMA, auditoria | Baixo | **Sim** (é carga) |
| D6 | Termos do GBIF Backbone na base | §5: CC BY 4.0 confirmado no registro e nos termos | Registrar os termos com a evidência. Isso libera a classificação provisória da fauna para o modelo, sob a barreira de licença | Uma linha de metadado (`fonte.termos_de_uso`) | Baixo | **Sim** (altera dado) |
| D7 | Categoria IUCN no Supabase | §5: termos liberam as categorias por táxon; proíbem redistribuir dados e uso comercial; o registro não traz versão (§7 dos termos) | Manter **bloqueado** até consulta escrita à IUCN, ou publicar só a categoria, com citação da versão da checklist, uso não comercial e aviso de versão desconhecida | Nenhum agora (`PUBLICAR_CATEGORIA_IUCN` desligado) | Jurídico, se publicado sem parecer | **Sim** |
| D8 | Fonte estadual de conservação | IN 05/2026 lida: não cria lista; nenhuma lista estadual oficial | Manter a lacuna "sem avaliação estadual"; registrar a IN como norma de compensação, não como fonte de categoria | Só documentação | Nenhum | Não (só registro) |
| D9 | Nomes agrupados (83) | Etapa 2: sem documentação da fonte; ganho só de apresentação | Manter como recebidos | Nenhum | Nenhum | Sim, se quiser separar |
| D10 | Licença de fontes do COL | 1 fonte do XR sem licença | Usar o COL só como ponte de nomes, sem publicar dados do XR; se publicar, filtrar por fonte com licença | Nenhum na ponte | Baixo | Não, enquanto só ponte |

### O que está pronto para aprovação e o que falta

**Suficientemente fundamentadas (evidência oficial e medida local):**
- **D1** (arquitetura: CTFB, COL como ponte, GBIF para ocorrências);
- **D2** (recorte MT);
- **D5** (Flora e Funga v393.434);
- **D6** (termos do Backbone);
- **D8** (lacuna estadual);
- **D9** (manter os agrupados).

**Dependem de evidência ou documento adicional:**
- **D7 IUCN:** parecer ou permissão escrita da IUCN. A versão de cada categoria no registro do GBIF não é informada.
- **D3 e D4 (ocorrências):** primeiro um ensaio de volume e de licença por conjunto, só local, ainda não feito. Também falta decidir a regra de agregação e o corte de data para observações.
- **D2 (volume):** a estimativa [H] precisa de um ensaio local com as migrações 9–18, medindo o tamanho final antes de publicar.
- **COL XR:** a página de licença e a tabela oficial Backbone→COL não puderam ser abertas (403). Isso só importa se o COL for além de ponte de nomes.

**Limitações deste relatório:**
- As comparações COL × Backbone × CTFB são **amostras de 300** nomes.
- Os volumes são estimativas por bytes por linha das tabelas da flora.
- As contagens do GBIF são da API de busca em 07/12/2026 e mudam com o tempo; um download com DOI as fixaria.
- O tamanho atual do Supabase é o último medido (268 MB, 30/11/2026), não o de hoje.

---

## 7. Arquitetura final proposta [R]

| Camada | Conteúdo | Fonte | Natureza | Na interface |
|---|---|---|---|---|
| **Referência taxonômica** | espécie, nome aceito, autoria, sinônimos, classificação | Flora e Funga (flora/fungos); CTFB (fauna, recorte MT + espécies com registro); GBIF só para as 304 sem correspondência | original (classificação: tratado) | ficha: "Classificação" |
| **Correspondência** | GBIF speciesKey ↔ COL ID ↔ CTFB taxonID ↔ id interno | derivada, por critério exato e decisão registrada | derivado | só na procedência |
| **Nomes populares** | nomes com idioma e localidade; listas não divididas | Flora e Funga; CTFB | original (tratados: com decisão) | ficha: "Nomes populares" |
| **Distribuição declarada** | UF (e domínio, na flora) declarada pelo catálogo | CTFB `distribution.txt`; Flora e Funga | original, **declaração** | "O catálogo declara a espécie em MT" |
| **Ocorrências** | registros individuais (coleções e conjuntos pequenos) e agregados (observação em massa, telemetria) | GBIF, por download com DOI | original (agregados: derivado) | mapa: "Registrado em" |
| **Conservação** | global (IUCN via GBIF, se autorizado), nacional (MMA), estadual (lacuna) | ver §5 | original (ligação: derivado) | ficha: três escopos separados |
| **Ausência** | não é dado | — | — | "Sem registro na base não significa ausência" |
