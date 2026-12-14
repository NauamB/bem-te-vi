# Nomes populares da fauna: fontes avaliadas e integração do CTFB

**Situação em 04/12/2026:** os nomes populares do **Catálogo Taxonômico da Fauna do Brasil (CTFB) v1.59** foram carregados **no banco local** (lote 10). **Nada foi publicado no Supabase.** As seções a partir de "Auditoria de 03/12/2026" são o registro anterior.

**Auditoria de 07/12/2026 (Etapa 2):** números reconferidos, os 83 nomes em lista analisados (`NOMES_AGRUPADOS_CTFB.csv`) e o caso *Panthera onca* reexaminado com a API do GBIF e a distribuição declarada do CTFB. Ver `AUDITORIA_BASE_TAXONOMICA_ETAPA2.md`.

## Integração de 04/12/2026

**Fonte confirmada.**
- DwC-A oficial do IPT do JBRJ: `archive.do?r=catalogo_taxonomico_da_fauna_do_brasil&v=1.59`, de 01/12/2026, com 18.963.596 bytes e SHA-256 `5527132393…0e9c51`. Manifesto em `dados/referencias/ctfb.json`.
- **Licença CC BY 4.0**, confirmada em duas fontes independentes: o `eml.xml` do pacote e o registro do GBIF (chave `811d48a6…`, DOI 10.15468/c4cauy, versão 1.59).
- O `eml.xml` ainda cita a v1.2 (2023); a citação adotada segue o GBIF para a v1.59.

**Estrutura** (`meta.xml`). A extensão VernacularName tem só 4 colunas: `id` (taxonID do CTFB), `vernacularName`, `language` e `locality`.
- **Não há** coluna de fonte nem de referência por nome: a fonte é o próprio catálogo.
- Idiomas: Portuguese 45.952, English 5.931, Spanish 386, French 210, Dutch 5.
- Localidade: "Brasil" em 37.623; vazia em 9.236; o resto, outros países.
- 37 nomes citam táxons que não estão no núcleo do próprio CTFB.

**Associação: só por nome científico idêntico** (critério `binomio_identico_aceito_unico`, migração 18).
- A classificação do GBIF usada para a fauna traz só o binômio, **sem autoria**, por isso a autoria não entra na comparação.
- Uma espécie só recebe nomes quando:
  - o binômio coincide com um táxon **aceito** de rank espécie do CTFB;
  - todos os táxons do CTFB com esse binômio (aceitos ou sinônimos) levam a esse mesmo aceito.
- Ficam sem associação:
  - **8 ambíguas** (ex.: *Pimelodus maculatus*, que também é sinônimo de *Rhamdia schomburgkii*);
  - **141 que só existem como sinônimo** (ex.: *Astyanax xavante* → *Psalidodon xavante*: o "Lambari" deste não vai para aquela);
  - **155 ausentes**.
- Nada por semelhança de texto. A evidência de cada associação (nome com autoria e família dos dois lados) fica em `protegido.associacao_por_nome_cientifico`.

**Originais e tratamentos.**
- Os 52.484 nomes ficam como recebidos (`nome_popular_recebido`, com idioma e localidade da fonte).
- **Listas num só campo não foram divididas** (82 dos nomes associados, ex.: "Dorme-dorme, Lobó, Traíra, Trairitinga"). Dividir é um tratamento, e o modelo de tratamentos exige decisão humana registrada (migração 13). A busca por início de palavra já encontra "traíra" dentro da lista.
- A divisão é uma **decisão pendente** do responsável pelo projeto.

**Repetições.** Os originais repetidos são preservados. Na camada pública, o mesmo nome (sem diferenciar maiúsculas) para a mesma espécie aparece uma vez, como para a flora (`distinct on` em `publico.nome_popular`): prefere o registro com idioma e, depois, o mais antigo. Resultado: 647 nomes associados → 646 públicos.

**Resultado local:** 1.890 espécies associadas; **490 ganharam 647 nomes populares**, 570 deles em português.

| Busca | Antes | Agora (banco local) |
|---|---|---|
| traíra | nada | *Hoplias* spp., inclusive *H. malabaricus* |
| lambari | nada | 23 espécies (*Astyanax*, *Moenkhausia*…) |
| piranha, pacu, tucunaré, curimba | nada | espécies de fauna, fonte CTFB |
| onça-pintada | nada | **nada**: o CTFB confirma o nome para *Panthera onca* (taxonID 60794), mas a espécie não está na base (recorte do download; ver abaixo) |

Testes com amostra real: `tests/banco/ctfb.test.mjs` sobre `tests/banco/fixtures/amostra-ctfb/` (gerada e conferida por `scripts/testes/amostra-ctfb.mjs`).

## Auditoria de 03/12/2026 (reformulação da exploração)

Feita sobre uma **cópia temporária** do banco local (o persistente não foi aberto), apagada depois:

| Verificação | Resultado |
|---|---|
| Consulta (`publico.busca_palavra`, `lib/modulos/taxonomia/busca.ts`) | Correta e indiferente ao grupo. Acentos, hífens, espaços e caixa são normalizados; o início de qualquer palavra casa; o filtro de grupo funciona. Testado com flora real ("ipê-amarelo" = "ipe amarelo" → *Handroanthus albus*, *H. serratifolius*, *Tabebuia aurea*; "pequi" → *Caryocar brasiliense*) e com uma espécie de fauna **sintética** com nome popular (`tests/banco/busca-nome-popular-fauna.test.mjs`) |
| Nomes populares por grupo (`publico.nome_popular`) | Flora 18.143 (7.638 espécies), fungos 20 (19 espécies), **fauna 0** |
| Fontes de nomes populares carregadas | Só `flora-funga-brasil` (19.017 nomes recebidos). Nenhuma fonte de fauna |
| Exclusão, falta de índice ou associação errada | Nenhuma: não há nome de fauna a indexar |
| "traíra", "curimba", "onça-pintada" | Nenhum resultado. *Hoplias malabaricus* e *Prochilodus lineatus* existem (pelo nome científico), sem nome popular; *Panthera onca* **não existe** na base |
| `vernacularName` dos registros do GBIF (download 0010861) | Preenchido em 6.113 de 45.778 registros de animais, 205 espécies (quase todas peixes); 5.561 vêm de um só conjunto. Mistura idiomas sem informá-lo ("Redeye tetra", "Curimba") e repete nomes genéricos em várias espécies ("Cascudo", "Tetra"). **Não foi armazenado** na base e não serve como fonte confirmada de nomes populares |

**Mudanças nesta etapa, sem dado novo:**
- a busca devolve, para cada espécie, um nome popular documentado (`nome_popular`, com fonte e licença) também quando ela é encontrada pelo nome científico;
- quando nada é encontrado, ou com filtro de grupo, a API informa quantas espécies de cada grupo têm nome popular (`nomes_populares_por_grupo`). Com isso, a interface diz, a partir do dado, que a fauna não tem nomes populares na base.

**O que falta para a busca por nome popular da fauna funcionar com dados reais** (decisões, não código):
1. Confirmar os termos do portal do CTFB e as colunas do `vernacularname.txt` (seção "Proposta de integração", abaixo).
2. Decidir importar o CTFB como fonte de nomes (associação só pelo nome científico aceito exato), o que altera o banco local.
3. Para *Panthera onca* e outras espécies sem registro no recorte atual: adotar o CTFB como referência taxonômica da fauna, ou ampliar os downloads de ocorrências.
4. Publicar no Supabase exigiria uma etapa própria de publicação (os nomes novos não fazem parte do bloco C).

## Por que "onça-pintada" e *Panthera onca* não aparecem

A busca no banco local não encontra *Panthera onca* em **nenhuma** tabela: nomes recebidos, nomes científicos, ocorrências recebidas (inclusive de conjuntos não revisados) e ocorrências tratadas.

A causa não é a busca, mas o **recorte dos dados**:
- O único download de animais (DOI 10.15468/dl.msfnuh) tem estes filtros, lidos de `protegido.lote`, id 4:
  - Mato Grosso (`GADM_GID = BRA.12_1`);
  - `KINGDOM_KEY = 1`;
  - **só `PRESERVED_SPECIMEN`** (exemplares de coleções);
  - ano ≥ 2000;
  - com coordenada, sem problema geoespacial;
  - `OCCURRENCE_STATUS = PRESENT`.
- Observações em campo, armadilhas fotográficas e registros anteriores a 2000 ficam de fora. Nenhum exemplar de *Panthera onca* preenche esse recorte.
- A referência da fauna tem **só as 2.194 espécies desse download**. A classificação foi obtida do GBIF para as espécies do download 0010861-261110092616502.

**Consequência:** importar nomes populares **não basta** para a onça aparecer. Ela não existe na base. Para a fauna ter cobertura de espécies, seria preciso:
- uma referência taxonômica completa da fauna (por exemplo, o CTFB);
- ou downloads com outros tipos de registro, cada conjunto revisado quanto à licença.

## Fontes avaliadas

| Fonte | Autoridade | Licença | Nomes populares | Associação às espécies | Parecer |
|---|---|---|---|---|---|
| **Catálogo Taxonômico da Fauna do Brasil (CTFB)**, JBRJ, v1.59 de 01/12/2026, DOI 10.15468/c4cauy | Curadoria de mais de 500 zoólogos, catálogo oficial brasileiro | **CC BY 4.0** (IPT e GBIF) | Extensão VernacularName com **52.484 nomes** para 206.416 táxons. *Panthera onca* (taxonID 60794, ACCEPTED): Canguçu, Jaguaretê, Onça-pintada, Onça-verdadeira (pt); Jaguar, Yaguar, Yaguareté (es); Jaguar (en) | Pelo taxonID do CTFB. Ligação à espécie atual só pelo nome científico aceito **exato**, com autoria | **Recomendada para o piloto** |
| Listas oficiais do MMA 2026 | Oficial | CC BY | **Não trazem nome comum.** O cabeçalho do CSV local é `Nº;;Grupo taxonômico;Classe;Ordem;Família;Espécie ou Subespécie;Categoria de risco` | — | Não serve para nomes |
| SALVE (ICMBio) | Oficial | **Sem licença nem termos publicados**; sem API nem download em massa (403) | A busca do site aceita nome popular | — | **Exige autorização escrita** |
| Nomes vernaculares agregados pelo GBIF (`/species/{key}/vernacularNames`) | Variada | **Por conjunto.** Para *Panthera onca*, os 8 nomes em português vêm do CTFB (CC BY), do Catalogue of Life XR e da IUCN | Mistura de fontes, sem país "BR" | — | **Não usar:** mistura licenças. Importar direto de cada fonte |
| CBRO, Lista das Aves do Brasil, 2ª ed. 2021 (Zenodo 5138368) | Comitê científico | CC BY 4.0 | Planilha com "Nomes Vernáculos" (coluna não conferida) | Nome científico | Complemento possível para aves, depois de conferir a planilha. É de 2021 |
| SBMz, Mamíferos do Brasil v2025-1 (Zenodo 18378485) | Sociedade científica | CC BY 4.0 | **Não confirmado** que tenha nomes populares | Nome científico | Conferir a planilha antes |
| SBH, répteis | Sociedade científica | Lista de espécies CC BY 4.0. A "Lista dos Nomes Populares dos Répteis no Brasil" (2020) **não tem licença localizada** | Só no artigo de 2020 | — | **Exige confirmar a licença** |
| Wikidata | Colaborativa, sem curadoria científica | CC0 | Nomes de *Panthera onca* **sem referência** | Identificadores externos | **Não usar como fonte** |

## Proposta de integração (não executada)

Antes de importar, confirmar:
1. as colunas de `meta.xml` e de `vernacularname.txt` (idioma, localidade, fonte do nome);
2. os termos do portal fauna.jbrj.gov.br;
3. a estabilidade do taxonID do CTFB entre versões mensais;
4. a citação correta (o IPT mostra v1.2, mas o arquivo é v1.59).

**Fluxo,** igual ao da Flora e Funga (`scripts/ingestao/flora-funga.mjs`):
1. Baixar o DwC-A do IPT (`archive.do?r=catalogo_taxonomico_da_fauna_do_brasil`, cerca de 19 MB) e registrar versão, DOI, licença e citação no manifesto.
2. Carregar como **fonte própria** (`ctfb`), com lote, data e licença. Os nomes ficam como **dado original** do CTFB e nunca se misturam com outros.
3. Associar os nomes às espécies atuais **só** quando o nome científico aceito do CTFB coincidir **exatamente** com o nome aceito da espécie, inclusive na autoria normalizada. Homônimos e ambiguidades ficam sem associação, com relatório. Nada de semelhança textual.
4. Na interface, mostrar "Nome popular segundo o Catálogo Taxonômico da Fauna do Brasil (JBRJ), v1.59, CC BY 4.0".
5. Reconstruir o índice de busca (`protegido.reconstruir_indice_busca()`). Isso exige migração ou carga, a ser autorizada.

**Alternativa mais ampla, a decidir:** adotar o CTFB como referência taxonômica da fauna no lugar do Backbone, que está descontinuado. A fauna passaria a ter todas as espécies brasileiras, com ou sem registro, como já acontece com a flora. É uma mudança de modelo e precisa de fase própria.

**Exemplo esperado depois da integração:** a busca por "onça-pintada" encontraria *Panthera onca* **só** se a espécie estiver na referência da fauna. Com o recorte atual, ela continuaria ausente.
