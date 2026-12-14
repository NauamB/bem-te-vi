# Proposta: ficha taxonômica na Etapa 3

**Situação:** proposta (07/12/2026), **não implementada**. Base de dados pronta no banco local (migração 19). A interface atual (`components/exploracao/especie-selecionada.tsx`, `components/especies/perfil-especie.tsx`) e a API (`/api/v1/especies/{id}`) ainda não usam as views novas.

## Princípio

Quatro coisas diferentes, nunca misturadas no texto, na cor ou no mapa:

| O quê | De onde vem | Como se diz | Onde aparece |
|---|---|---|---|
| **Ocorrência registrada** | registros do GBIF (conjuntos aprovados) | "registrado em" + contagem | mapa (célula ou município) e lista de registros |
| **Distribuição declarada** | CTFB (`publico.distribuicao_declarada`, BR-MT) e domínios da Flora e Funga | "o catálogo declara a espécie em Mato Grosso" | só na ficha, em texto; **nunca no mapa** |
| **Ausência de registro** | não é dado | "sem registro nos conjuntos carregados; isso não significa ausência" | ficha |
| **Avaliação de conservação** | MMA (nacional), IUCN (global, sem categoria pública) | por escopo, com fonte, versão e data | bloco Conservação |

## 1. API (`/api/v1/especies/{id}`): campos novos, sem quebrar os atuais

| Campo | Origem | Conteúdo |
|---|---|---|
| `classificacao_vigente` | `publico.classificacao_vigente` | nome, autoria, reino a gênero, `referencia`, `referencia_versao`, `taxon_id`, `provisoria`, `familia_na_referencia_anterior` |
| `distribuicao_declarada` | `publico.distribuicao_declarada` | `[{ uf, natureza: "declarada", fonte, versao_fonte, licenca }]` |
| `protecao` | `publico.protecao_especie` | `[{ escopo, categoria_nacional, fonte, versao_fonte, ato_normativo, data_ato, regra_versao, nivel_divulgacao }]` |
| `substituicao` | `publico.especie_substituida` | `{ substituta_id, fonte, versao_fonte }` ou `null` |
| `procedencia` | lotes | por bloco: fonte, versão, licença, data de obtenção, natureza |

## 2. Blocos da ficha (ordem)

1. **Cabeçalho:** nome aceito vigente com autoria; nomes populares; grupo.
   - Se a classificação é **provisória**: selo "Classificação provisória (GBIF)" e a frase "Esta espécie ainda não tem correspondência exata no Catálogo Taxonômico da Fauna do Brasil".
   - Se a espécie foi **substituída**: aviso no topo "Este nome passou a sinônimo de *X* na Flora e Funga do Brasil (v393.434)", com link para a espécie substituta; a ficha antiga não mostra mapa.
2. **Classificação:** reino a gênero da referência vigente, com fonte e versão ("CTFB v1.59", "Flora e Funga v393.434", "GBIF Backbone 2023 — provisória").
   - Quando a família mudou em relação à referência anterior: "Família segundo o CTFB: *Acestrorhamphidae* (antes: *Characidae*, classificação do GBIF)".
3. **Nomes científicos:** nome aceito com autoria; **sinônimos** com autoria (lista completa no perfil). Na fauna do CTFB, nomes antigos usados pelo GBIF aparecem como sinônimos quando a correspondência for efetivada.
4. **Onde ocorre**, em dois sub-blocos visualmente distintos:
   - *Registros em Mato Grosso:* "N registros públicos em M municípios" e o botão para o mapa. Zero: "Nenhum registro nos conjuntos de dados carregados. Isso não significa que a espécie não ocorra no estado".
   - *Distribuição declarada:* "O Catálogo Taxonômico da Fauna do Brasil (v1.59) declara a espécie em Mato Grosso". Natureza "declarada", sem ícone de mapa e sem contagem.
5. **Conservação:** três linhas (Global, Nacional, Mato Grosso), como hoje.
   - Global sem categoria pública; nacional com categoria, portaria e data do ato; Mato Grosso: "nenhuma lista estadual oficial".
6. **Por que a localização é aproximada:** só quando a espécie é protegida.
   - "Os registros desta espécie aparecem só por município, sem data exata e sem link, porque ela é VU na Lista Nacional Oficial (Portaria MMA nº 1.704/2026, publicada em 17/06/2026) — regra de divulgação v1".
   - Para a global: "porque há avaliação global com categoria de ameaça (Lista Vermelha da IUCN; categoria não publicada)".
7. **Fontes e versões:** uma linha por bloco: fonte, versão, licença, data de obtenção e natureza (original, tratado, derivado, declarado).

## 3. Mapa

- Continua mostrando só ocorrências registradas.
- **Nenhuma camada de distribuição declarada.** Se um dia houver, só como contorno de UF, com legenda "declarada pelo catálogo", em outra etapa e com decisão.
- Espécie protegida: só municípios. Espécie sem registro: mapa vazio com o texto de ausência (como hoje).

## 4. Critérios de aceite (testáveis)

| # | Critério |
|---|---|
| A1 | *Panthera onca*: a ficha mostra "declarada em Mato Grosso (CTFB v1.59)" **e** "nenhum registro nos conjuntos carregados"; o mapa não tem célula nem município destacado |
| A2 | Nenhuma tela usa "ocorre", "registrada" ou "presente" para distribuição declarada; nenhum teste de interface encontra a distribuição declarada dentro do mapa |
| A3 | Espécie com classificação provisória (uma das 304): selo "provisória (GBIF)" visível no cabeçalho e na classificação |
| A4 | Espécie com família alterada (uma das 271): mostra as duas famílias, cada uma com a fonte |
| A5 | Espécie substituída (ex.: *Pleurophora anomala*, id 3852): aviso com link para a substituta; a busca pelo nome antigo leva à substituta |
| A6 | Espécie protegida só pela lista nacional (ex.: uma das 53): ficha explica o motivo com portaria, data e versão da regra; o mapa só mostra municípios; nenhum registro com data exata ou link |
| A7 | Espécie protegida pela IUCN: o motivo aparece sem a categoria global (nenhuma resposta da API contém a categoria IUCN) |
| A8 | Todo bloco tem fonte, versão e natureza; nada sem procedência |
| A9 | Candidatas pendentes não aparecem: a ficha de *Astyanax xavante* continua com a classificação do GBIF até a decisão |
| A10 | Os 4 casos de revisão especializada e os 2 conflitos não mudam nada na ficha |
| A11 | Celular (390 px) e computador (1366 px): ficha legível, sem rolagem horizontal; testes E2E com API sintética |
| A12 | O Assistente responde "onde ocorre?" separando registros de distribuição declarada, com as fontes |

## 5. Fora do escopo da Etapa 3 (decisões separadas)

- Efetivar as 19 correspondências: depende da aprovação individual e da regra de nomes descrita em `docs/dados/ETAPA2_2_FECHAMENTO.md`.
- Publicar no Supabase: migrações 9 a 19 e dados.
- Camada de distribuição declarada no mapa.
