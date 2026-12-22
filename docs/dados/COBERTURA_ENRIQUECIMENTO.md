# Fichas "Conhecendo a espécie" — método, cobertura e limitações

**Data:** 21/12/2026, atualizado em 22/12/2026 (execução final, regras endurecidas e curadoria). **Situação:** implementado no código local; **nada foi publicado**, nada foi gravado no Supabase, nenhum commit.

Este documento acompanha a nova seção "Conhecendo a espécie" (página inicial, ao escolher uma espécie, e perfil completo): fotografia em destaque, nome popular e científico, características, hábitat, distribuição, descrição e fontes. A referência visual foi a cena "Conhecendo a onça-pintada" do vídeo institucional (r5, 0:54–1:34), que era **composição demonstrativa**; agora a mesma organização é preenchida só com dados de fontes identificadas.

## 1. De onde vem cada informação

| Bloco | Flora | Fauna | Natureza |
|---|---|---|---|
| Fotografia | Wikimedia Commons (via Wikidata) ou iNaturalist (via GBIF); curadoria humana | idem | original da fonte, ligada por identificador (derivado) ou aprovada individualmente (decisão humana) |
| Nome popular e científico | Flora e Funga do Brasil | CTFB / taxonomia do GBIF | original / tratado (já existente) |
| Características | forma de vida, substrato, origem, endemismo (Flora e Funga do Brasil) | modo de vida (CTFB, `speciesprofile`) | original, com rótulos legíveis no lugar de códigos |
| Hábitat | domínios fitogeográficos e tipos de vegetação (Flora e Funga do Brasil) | ambiente: terrestre, água doce, arborícola etc. (CTFB) | original |
| Distribuição | declaração para MT pela referência + registros públicos em MT | declaração para MT pelo CTFB + registros públicos em MT | declarada (original) × contagem (derivado), nunca misturadas |
| Descrição | 1º parágrafo da Wikipédia em português | idem | texto de enciclopédia colaborativa, reproduzido sem alteração; **não** é referência científica revisada, e a ficha diz isso |
| Fontes | lista no fim da seção, com licença | idem | — |

- Forma de vida, substrato, vegetação, domínios, origem e endemismo da flora **já estavam no banco** (views `publico.perfil` e `publico.distribuicao`) e no ar; só não eram mostrados como características.
- Fotografias, descrição e modo de vida da fauna ficam em **arquivos versionados** (`lib/conteudo/enriquecimento/especies.json`, automático, e `curadoria.json`, aprovação humana), lidos pela rota `/api/v1/especies/{id}` e devolvidos em `dados.conhecer`. **Nenhuma tabela nova, nenhuma migração, nenhuma escrita no Supabase.** A atualização desses arquivos é independente da atualização dos dados taxonômicos.
- Paisagens do hábitat: as 4 fotos de paisagem de Mato Grosso já usadas no site (CC BY-SA 4.0), mostradas para os domínios Amazônia, Cerrado e Pantanal com a legenda "Paisagem ilustrativa (…), não registro da espécie" e o crédito completo.

## 2. Correspondência taxonômica (nunca por semelhança de nome)

1. **Chave do GBIF** confirmada na API de espécies: espécie (`SPECIES`), aceita (`ACCEPTED`) e com nome canônico **idêntico** ao do Bem-te-vi. Origem da chave, nesta ordem: identificador da referência (fauna com taxonomia do GBIF); chaves atribuídas às ocorrências; busca **estrita** por nome no GBIF (`species/match`, `matchType = EXACT`, mesmo reino). Conflito ou sinônimo não resolvido → espécie fica sem enriquecimento.
2. **Wikidata:** item com `P846` = a chave, `P225` = nome aceito e `P105` = espécie; item duplicado → nada.
3. **Imagem do Commons:** a `P18` desse item, recusada quando:
   - o título nomeia **outra** espécie de um gênero da base (sinônimos da própria espécie são aceitos);
   - o título ou a descrição citam um nome científico que o GBIF (`species/match` estrito, correspondência exata) resolve para **outra espécie aceita**. Exemplos encontrados na auditoria: a P18 de *Plecturocebus grovesi* era um *Callicebus bernhardi*; a de *Leopardus braccatus* dizia "Leopardus colocolo". Consulta sem resposta → recusa;
   - é **espécime de museu**: esqueleto, crânio, animal taxidermizado ou peça de museu (como já acontecia com exsicata e mapa). Exemplos: as fotos anteriores do lobo-guará e do tamanduá-bandeira eram esqueletos.
4. **Fotos do iNaturalist:** observações com grau de pesquisa publicadas no GBIF com o **mesmo** `speciesKey` e o mesmo nome.
5. **Wikipédia:** artigo em português ligado (sitelink) ao **mesmo** item; se o título redireciona para outro item (por exemplo, o gênero), é recusado.
6. **CTFB:** `speciesprofile.txt` do arquivo v1.59 já baixado, pelo identificador do táxon da correspondência exata já usada na ficha (classificação vigente).
7. Na exibição, a entrada só vale se a referência, o identificador do táxon **e** o nome científico coincidirem com o perfil.
8. Foto repetida em mais de uma espécie é descartada nas duas.

Recusas de arquivos do Commons na execução final (`decisoes.json` da pasta de trabalho): sem miniatura de tamanho padrão 1.298; exsicata 552; nomeia outra espécie 359; licença com atribuição e sem autor 156; licença recusada 103; espécie sensível com lugar citado 65; ilustração fora do domínio público 53; espécime de museu 51; espécie sensível com coordenadas 34.

## 3. Licenças e crédito

- **Aceitas:** CC0, domínio público, CC BY (qualquer versão) e CC BY-SA. Ordem de preferência: CC0/domínio público → CC BY → CC BY-SA; fotografia antes de ilustração.
- **Recusadas:** NC, ND, GFDL, "No restrictions" e qualquer licença ambígua ou ausente; CC BY/BY-SA sem autor identificado; ilustração fora do domínio público; exsicata, mapa e espécime de museu como imagem da espécie.
- **iNaturalist:** vale a licença **da foto**, não a da observação (no teste do jatobá, uma observação CC BY tinha foto CC BY-NC — recusada).
- **Crédito exibido** (título–autor–fonte–licença): obra com link para a página na fonte, autor, fonte, licença com link, "exibida inteira, sem cortes nem outras alterações, na miniatura fornecida pela própria fonte" e como a foto foi ligada à espécie.
- **CC BY-SA e adaptação.** A licença chama de material adaptado o que for "altered, arranged, transformed, or otherwise modified" (seção 1.a) e, nesse caso, exige que a adaptação compartilhada fique sob a mesma licença, com o link dela (seção 3.b). Um recorte pode ser adaptação; para não depender dessa interpretação:
  - **fotos das espécies** são mostradas **inteiras** (`object-contain`, sem recorte), inclusive as miniaturas da galeria. A miniatura é gerada pela própria fonte, e a mudança técnica de formato não produz material adaptado (seção 2.a.4). O Bem-te-vi não faz adaptação;
  - **fotos de paisagem** (já publicadas no site) **são** alteradas (redimensionadas, convertidas para WebP e recortadas). O crédito informa as alterações e passou a dizer que "a versão alterada é disponibilizada sob a mesma licença (CC BY-SA 4.0)", com o link da licença.
- **Conferência final dos créditos** (todas as 12.136 imagens automáticas e a curada): campos completos; rótulo da licença coerente com o link; página de origem no Commons ou no iNaturalist; nenhuma foto repetida; ilustração só em domínio público. Dois ajustes, aplicados no script e no arquivo:
  - 18 fotos do iNaturalist apontavam para o original no Flickr; a página citada passou a ser a da foto no próprio iNaturalist (`inaturalist.org/photos/{id}`);
  - 1 foto do Commons (*Monodelphis emiliae*) era CC BY 4.0 com autor "Unknown": CC BY exige o nome do autor, e o rótulo "autor desconhecido (obra em domínio público)" estaria errado. Foi retirada, e a regra passou a recusar autor desconhecido em CC BY e CC BY-SA.
- **Sem cópia:** as miniaturas das espécies são servidas pela própria fonte (tamanhos padrão do Commons, 960 ou 500 px; "large" do iNaturalist). Nada é baixado nem guardado no Bem-te-vi.

## 4. Espécies com localização protegida

Decisão de 14/12/2026 ("sensíveis sem localização"), endurecida em 22/12/2026 depois da auditoria das fotos:
- **nunca** foto de observação do iNaturalist (a página da observação mostra o local);
- do Commons, só arquivo **sem coordenadas** (página e metadados) e **sem lugar citado** no título, na descrição ou nas categorias: Mato Grosso ou qualquer localidade mais precisa que o país (unidade de conservação, propriedade, via, rio, serra, município, unidade da federação, "type locality"…), em português, inglês e espanhol. Na dúvida, recusa. O texto é lido em memória; guarda-se só sim/não;
- a regra é aplicada no enriquecimento e repetida no servidor (só Commons para sensíveis).

**Auditoria (22/12/2026), conferida ao vivo no Commons:**
- antes do endurecimento: 79 fotos de 74 espécies sensíveis, nenhuma com coordenadas, mas 35 citavam lugar. A foto automática da onça-pintada dizia "Registro de Onça-pintada em Parque Estadual Encontro das Águas" (MT), nome que a lista anterior não continha;
- depois: **32 fotos de 31 espécies**, todas do Commons, nenhuma com coordenadas; as que citam algum lugar citam só o país ("in Brazil") ou um zoológico.

## 5. Curadoria humana (`lib/conteudo/enriquecimento/curadoria.json`)

Imagens aprovadas **uma a uma** por revisão humana, fora da regra automática, mostradas antes das automáticas. Cada entrada registra espécie (referência, identificador e nome), obra, autor, licença, local informado pela fonte, condição de cativeiro, identificação, a conferência feita antes da aprovação e a aprovação. Só valem para a mesma espécie e só do Commons. Nenhuma imagem entra sem aprovação expressa.

| Espécie | Obra | Autor | Licença | Local | Conferência |
|---|---|---|---|---|---|
| Onça-pintada (*Panthera onca*) | [Chapultepec Zoo - Jaguar (02)](https://commons.wikimedia.org/wiki/File:Chapultepec_Zoo_-_Jaguar_(02).jpg) | Katie Chan | CC BY-SA 4.0 | Zoológico de Chapultepec, Cidade do México (cativeiro) | sem coordenadas na página, no EXIF e nos dados estruturados; P180 (retrata) = Q35694; imagem em destaque e de qualidade no Commons; escolhida em 22/12/2026 entre cinco candidatas |

Na ficha, o crédito diz "Animal em cativeiro (…): a foto não indica onde a espécie vive na natureza" e "aprovada individualmente por revisão humana em 22/12/2026".

## 6. Cobertura (execução final de 22/12/2026)

Números gerados por `scripts/enriquecimento/cobertura.mjs`, também em `docs/dados/cobertura-enriquecimento.json`. Execução completa, **0 falhas de consulta**. Depois dela, a conferência final dos créditos (seção 3) retirou 1 foto (o bloco `execucao` do JSON guarda o resumo da execução, antes dessa conferência).

**Recorte processado:** as 13.729 espécies com registros públicos ou com nome popular, que são as que a pesquisa mais encontra. As outras 56.481 espécies da base ainda **não** passaram pela busca de fotos e descrição; características e hábitat delas vêm do banco e já aparecem na ficha. Os números abaixo contam só o enriquecimento automático; a curadoria acrescenta 1 foto (onça-pintada).

| Conjunto | Espécies | Com foto | (Commons / iNaturalist) | Com características | Com hábitat | Declarada em MT | Com descrição | Foto + características + hábitat | Precisam de enriquecimento | Sem nenhuma informação além da taxonomia |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Base inteira | 70.210 | 6.613 | 3.693 / 2.920 | 54.889 | 43.917 | 18.916 | 2.710 | 5.878 | 64.332 | 14.623 |
| Recorte processado | 13.729 | 6.613 (48,2%) | 3.693 / 2.920 | 13.012 (94,8%) | 12.509 (91,1%) | 6.539 | 2.710 (19,7%) | 5.878 | 7.851 | 283 |
| — flora | 10.555 | 5.416 | 2.957 / 2.459 | 10.226 | 9.712 | 3.937 | 1.854 | 4.907 | 5.648 | — |
| — fauna | 3.155 | 1.187 | 730 / 457 | 2.768 | 2.783 | 2.602 | 855 | 965 | 2.190 | — |
| — fungos | 19 | 10 | 6 / 4 | 18 | 14 | 0 | 1 | 6 | 13 | — |
| Com registros públicos em MT | 5.346 | 2.466 (46,1%) | 1.164 / 1.302 | 5.043 | 5.045 | 3.925 | 877 | 2.320 | 3.026 | 107 |
| Sensíveis no recorte | 564 | 31 (+1 curada) | 31 / 0 | 559 | 554 | 138 | 146 | 30 | 534 | — |

- **Fontes identificadas:** 70.210 de 70.210. Toda espécie tem a referência taxonômica com versão e licença; cada bloco adicional cita a sua fonte.
- **"Precisam de enriquecimento"** = sem foto, sem características ou sem hábitat. O principal déficit é **fotografia** (7.116 espécies do recorte sem foto) e **descrição** (11.019).
- **Versões anteriores guardadas como recuperação** na pasta de trabalho: execução longa de 21–22/12, antes do endurecimento (`especies-execucao-longa-1.json`, 6.202 com foto); versão rápida de 21/12 (`especies-versao-rapida.json`, 4.626 com foto). São números de versões superadas, não da versão final.
- **Distribuição declarada:** o banco traz das referências **só a declaração para Mato Grosso**. A ficha diz isso e não conta estados.

**Espécies de teste** (dados reais, cópia do banco local, mesmas funções da API; telas reais em 1366 e 390 px):

| Espécie | Pesquisa | Foto | Características | Hábitat | Descrição |
|---|---|---|---|---|---|
| Onça-pintada (*Panthera onca*), sensível | "onça-pintada" e "Panthera onca" | sim, **curada**: Commons, CC BY-SA 4.0, Katie Chan, cativeiro (Zoológico de Chapultepec) | modo de vida: predador, vida livre (CTFB) | terrestre (CTFB) | sim (Wikipédia) |
| Jatobá (*Hymenaea courbaril*) | "jatobá" → espécies de *Hymenaea*; "Hymenaea" | sim, Commons, CC BY 2.0 | árvore, terrícola, nativa, não endêmica | domínios + tipos de vegetação | sim |
| *Hymenaea stigonocarpa* (também "jatobá") | "jatobá" | sim, Commons, CC BY 2.0 | sim | sim | **não** (sem artigo ligado) |
| Pequi (*Caryocar brasiliense*), sensível | "pequi" | **não** (nenhuma foto conferida sem lugar citado) | sim | sim | sim |
| Ipê-roxo (*Handroanthus impetiginosus*), com 17 sinônimos | "ipê-roxo" e o sinônimo "Tabebuia impetiginosa" | **não** | sim | sim | não |
| Buriti (*Mauritia flexuosa*) | "buriti" | sim, Commons, CC BY-SA 2.0 | palmeira, terrícola | sim | sim |
| Lobo-guará (*Chrysocyon brachyurus*), sensível | "lobo-guará" | **não** (a foto anterior era de esqueleto de museu) | sim (CTFB) | terrestre | sim |
| Traíra (*Hoplias* spp.) | "traíra" → várias *Hoplias* | depende da espécie (iNaturalist CC0, Commons domínio público) | predador (CTFB) | água doce | depende |
| Lambari (*Astyanax* spp.) | "lambari" | depende da espécie | vida livre | água doce | depende |
| *Buritia lepida* (nenhum dado além da taxonomia) | — | não | não | não | não; a ficha explica cada ausência |

## 7. Testes (22/12/2026, depois da execução final)

- **Banco e unidade:** 623 passando, 0 falhas, 3 pendentes já existentes (`npm run test:banco`). `tests/banco/conhecer.test.mjs` (8 testes): correspondência só com a mesma referência, identificador e nome; regra das sensíveis; curadoria (mesma espécie, antes das automáticas, cativeiro, nunca iNaturalist); arquivos reais com licenças aceitas, autor, página de origem, miniatura em tamanho padrão, nenhuma foto repetida e curadoria com conferência sem coordenadas.
- **E2E (Playwright, API sintética):** 218/218, em 1366 px e 390 px. `tests/e2e/conhecer-especie.spec.ts`: foto com crédito, inteira (`object-fit: contain`), nomes, modo de vida e hábitat do CTFB, descrição e fontes; foto curada com cativeiro e aprovação no crédito; troca de espécie sem restos da anterior; espécie sem foto e sem características; espécie sensível; perfil completo; mapa que tira o município selecionado ao trocar de espécie.
- **Dados reais:** `scripts/enriquecimento/evidencias-fichas.mjs` (busca por nome popular, científico e sinônimo; perfil pelas funções da API) e `capturas.mjs` (telas reais; cada foto **carrega** da fonte; a troca onça → jatobá muda a foto).
- `tsc` e `next build` sem erros; `eslint` sem erros nem avisos nos arquivos do projeto (os 11 avisos restantes estão em `docs/video/`, fora do commit).

## 8. Limitações que continuam

1. **Sem revisão humana individual** das fotos automáticas: a ligação é por identificador, e a ficha diz isso. O filtro de nomes citados barra o erro conhecido (P18 de outra espécie com o nome no título ou na descrição), mas uma P18 errada **sem** nome nenhum no texto ainda pode passar.
2. **Filtros conservadores:** algumas fotos corretas foram recusadas (planta viva em jardim botânico com "museu" no nome; grafia variante do nome, como *Cymbopogon martini*/*martinii*; epíteto com hífen). Perde-se foto, nunca se mostra espécie errada.
3. **Características físicas** (tamanho, cor, forma) só aparecem quando a Wikipédia as traz; nenhuma referência científica carregada tem descrição morfológica estruturada. A Wikipédia é rotulada como "não é referência científica revisada".
4. **Fauna:** 9.436 espécies da base sem perfil do CTFB (sem correspondência); a fauna com registros vem de coleções e muitas espécies não têm foto aberta.
5. **Espécies sensíveis:** só 31 de 564 têm foto automática (as regras de localização são rígidas de propósito); as demais dependem de curadoria.
6. **Base inteira:** faltam 56.481 espécies na busca de fotos e descrições (`--todas` no enriquecedor; com o limite do GBIF, cerca de 1 dia de consultas).
7. **Hotlink:** as miniaturas vêm do Commons e do iNaturalist; se a fonte remover o arquivo, a ficha mostra a próxima foto ou a mensagem de ausência.
8. **Tamanho:** `especies.json` tem cerca de 9 MB, lido uma vez por instância do servidor.
9. **Mapa:** nenhum problema novo encontrado além do corrigido (seleção e período herdados da espécie anterior). Os municípios vêm de geometria (ponto no polígono do IBGE); registros sem município continuam contados à parte.
