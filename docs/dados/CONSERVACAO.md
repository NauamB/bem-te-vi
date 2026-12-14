# Dados de conservação

**Situação (01/12/2026):** implementado e aplicado **só no banco local** (migrações 20261201140000 e 20261201150000). O Supabase não recebeu essas migrações nem as listas nacionais.

Toda informação de conservação traz o **escopo** (global, nacional, estadual), a fonte, a versão e a licença. Ela também traz o método de associação à espécie. Uma fonte nunca substitui outra. Ter categoria não é o mesmo que estar ameaçada: só **CR, EN e VU** (e **CR (PE)** nas listas brasileiras) são categorias de ameaça.

## Fontes por escopo

| Escopo | Fonte | Situação | Onde está |
|---|---|---|---|
| Global | Lista Vermelha da IUCN, categoria que o GBIF atribui a cada registro de ocorrência. Checklist "The IUCN Red List of Threatened Species" no GBIF, DOI 10.15468/0qnb58, CC BY 4.0, versão 2026-1 na consulta | **Integrada** | `publico.avaliacao_iucn` |
| Nacional | Listas Nacionais Oficiais de Espécies Ameaçadas de 2026 (MMA): Portarias GM/MMA 1.667/2026 (fauna aquática), MMA 1.704/2026 (demais fauna), GM/MMA 1.783/2026 (flora; revoga a 148/2022) e GM/MMA 1.696/2026 (funga) | **Integrada** | `protegido.avaliacao_nacional_recebida` (original) e `publico.avaliacao_nacional` |
| Mato Grosso | Nenhuma lista oficial estadual localizada | **Lacuna** | — |
| Ameaças por espécie | SALVE (ICMBio), CNCFlora (JBRJ), API da IUCN | **Não integradas** | — |

## Global: categoria da IUCN

- **Origem:** `protegido.ocorrencia_recebida.iucn_red_list_category`, o campo `iucnRedListCategory` dos downloads do GBIF de 16/11/2026 (DOI 10.15468/dl.5wwkxs e 10.15468/dl.msfnuh).
  - O GBIF atribui a categoria ao **táxon com que pareou o registro**. Por isso o valor é um dado derivado pelo GBIF, não do publicador.
  - É a avaliação **global**.
- **O que o registro não traz:** ano da avaliação, identificador da avaliação e versão da checklist usada. Essas colunas existem e ficam **nulas**.
- **Quais registros entram:** só os de conjuntos de dados aprovados e não removidos na fonte, que são os mesmos que vão para o Supabase.
- **Categorias divergentes:** 205 espécies têm categorias diferentes entre registros, quase sempre LC × NE, porque o GBIF pareou registros a um sinônimo ou a uma subespécie. A view mostra todas as categorias, com contagem e `concordancia = 'divergente'`, e não escolhe nenhuma.
- **NE (Não Avaliada)** não é avaliação, e `avaliada = false`.
- **Espécies sensíveis:** das 143 espécies protegidas como sensíveis (por registro CR, EN ou VU em qualquer lote carregado), 68 têm categoria de ameaça nos registros publicados. As outras 75 receberam a marca por registros de conjuntos ainda não publicados. O perfil e o Assistente explicam isso.

Ao todo, 5.346 espécies têm alguma categoria nos registros publicados. Só 2.324 delas têm uma avaliação de fato (categoria diferente de NE).

| Categoria única nos registros publicados | Espécies |
|---|---|
| NE — Não Avaliada | 3.022 |
| LC — Pouco Preocupante | 1.976 |
| DD — Dados Insuficientes | 58 |
| VU — Vulnerável | 41 |
| NT — Quase Ameaçada | 23 |
| EN — Em Perigo | 20 |
| CR — Criticamente em Perigo | 1 |
| *Categorias divergentes* | 205 |

**Termos de uso: decisão humana pendente.** O GBIF publica a checklist sob CC BY 4.0 ("License update from CC BY-NC to CC BY on consultation with IUCN contact", 17/11/2023). Já os termos do site da IUCN, que o agente de pesquisa leu só em fontes secundárias (o site recusou acesso automatizado), restringem a redistribuição sem permissão escrita. Antes de publicar no Supabase, decida se a licença do GBIF basta ou se é preciso consultar a IUCN.

## Nacional: listas oficiais do MMA (2026)

- **Arquivos:** CSV do portal de dados abertos do MMA (licença "Creative Commons Atribuição", conferida na API CKAN). Manifesto com SHA-256 dos CSVs, do dicionário e dos PDFs do DOU em `dados/referencias/mma-especies-ameacadas-2026.json`.
- **Carga:** `node scripts/ingestao/mma-ameacadas.mjs carregar`.
  - Um lote por arquivo, com licença e arquivo original.
  - É idempotente: um arquivo já carregado (mesmo SHA-256) não é carregado de novo.
- **Associação à espécie:** pelo **nome científico exato** (sem autoria), na referência taxonômica do mesmo grupo.
  - `metodo_associacao` diz se o nome é o aceito, um sinônimo ou um táxon infraespecífico.
  - Nome que corresponde a mais de uma espécie **não é associado**: são 4 na flora (*Anemia blechnoides*, *Aspidosperma occidentale*, *Dyckia meziana* e *Xyris blepharophylla*).
  - Nenhuma semelhança aproximada é usada.
- **Não constar não é avaliação de risco baixo:** as listas oficiais só incluem espécies ameaçadas (e EW).
- **Fora da carga:** o Anexo II da Portaria 1.704/2026 (fauna extinta, EX/RE) só existe no PDF e não foi carregado.

| Arquivo | Linhas | Associadas a espécies do Bem-te-vi | Com registro público em MT |
|---|---|---|---|
| Fauna aquática (Portaria 1.667/2026) | 490 | 21 espécies de fauna, somando os dois arquivos | 7 |
| Demais fauna (Portaria 1.704/2026) | 790 | (incluídas acima) | (incluídas acima) |
| Flora (Portaria 1.783/2026) | 3.730 | 3.716 espécies em 3.722 linhas associadas (3.684 pelo nome aceito, 23 por táxon infraespecífico, 15 por sinônimo); 4 ambíguas e 4 sem correspondência | 80 |
| Funga (Portaria 1.696/2026) | 24 | 24 espécies | 0 |

A fauna associa poucas espécies porque a taxonomia de fauna do Bem-te-vi só tem as espécies com registros do GBIF em Mato Grosso.

## Lacunas registradas

- **Lista estadual de Mato Grosso:** nenhuma lista oficial foi localizada (pesquisa de 01/12/2026 em SEMA-MT, IOMAT, ALMT, CONSEMA e literatura; refeita em 07/12/2026 sem resultado oficial; a IN SEMA nº 05/2026 (DOE nº 29.329, 02/10/2026) foi lida no IOMAT: trata de compensação na supressão de flora ameaçada "assim definida em atos normativos vigentes" e não cria lista estadual — ver `DECISOES_ETAPA2_FECHAMENTO.md`).
  - A SEMA-MT usa a lista nacional nos próprios relatórios.
  - A Portaria SEMA nº 1.347/2025 é lista de **exóticas invasoras**, não de ameaçadas.
  - As regras de pesca da Lei 12.434/2024 também não são lista de ameaçadas.
  - O "MTfauna" não foi localizado.
- **Ameaças por espécie:**
  - SALVE (ICMBio) e CNCFlora (JBRJ) não têm API nem termos de reutilização publicados. Os sites gov.br estão sob CC BY-ND 3.0, que veda obras derivadas, e o SALVE bloqueia acesso automatizado.
  - Os termos da IUCN vedam redistribuir dados de ameaças sem autorização escrita.
  - Nada foi importado. Uma alternativa sem cópia de dados é apenas linkar a ficha de avaliação (DOI do SALVE), o que exige decisão.
