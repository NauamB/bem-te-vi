# Amostra real da consulta de espécies

Recorte versionado de dados reais para os testes de `tests/banco/busca-amostra-real.test.mjs` (Fase 12.1.1). Os testes rodam sem rede, sem o banco local e sem o Supabase.

## Origem e licença

| Arquivos | Fonte | Versão | Licença | O que foi alterado |
|---|---|---|---|---|
| `flora-funga/*` | Flora e Funga do Brasil — Lista Oficial (JBRJ), DOI 10.15468/1mtkaw | v393.433, obtida em 16/11/2026 | CC BY 4.0 | Só a seleção de linhas. `meta.xml` e `eml.xml` vão inteiros. |
| `fauna-gbif-taxonomia.tsv` | GBIF Backbone Taxonomy, DOI 10.15468/39omei, atribuída às ocorrências do download GBIF 10.15468/dl.msfnuh | 2023-08-28 | CC BY 4.0 | Só os campos de classificação de uma ocorrência por espécie. Nenhum dado da ocorrência (local, data, coletor). |

Fonte, versão, citação, regras de seleção, táxons escolhidos e SHA-256 dos originais e de cada arquivo da amostra estão em `manifesto.json`. O SHA-256 é calculado com fim de linha LF.

Desde 01/12/2026, a seleção inclui também, pela regra `taxons_explicitos`, os quatro táxons dos nomes populares auditados em 30/11/2026 (21701, 86838, 624126 e 623952: registros 4499, 10031, 17105 e 17893 do banco local), para os testes da camada de nomes tratados.

## Como gerar e conferir

```
node scripts/testes/amostra-busca.mjs              # gera a partir de dados/originais/ (conferidos pelo SHA-256)
node scripts/testes/amostra-busca.mjs --verificar  # confere que a amostra versionada é a gerada hoje
```

Para gerar, é preciso ter os originais baixados (`npm run taxonomia:baixar` e o download de fauna do GBIF). Para rodar os testes, não.

## Casos da linha de base (30/11/2026)

"Hoje" é o resultado obtido com o código do commit 1203400. "Esperado" é o que as próximas fases devem entregar; esses testes estão marcados como `todo`. A coluna "Depois da 12.1.2" traz o resultado obtido com a normalização e o índice por palavra (migração 20261130120000).

| Busca | Hoje (obtido) | Esperado | Fase | Depois da 12.1.2 |
|---|---|---|---|---|
| `ipê-roxo` | 2: *Handroanthus heptaphyllus*, *H. impetiginosus* | igual | — | 2, igual |
| `ipe roxo` | 0 | as mesmas 2 de `ipê-roxo` | 12.1.2 | **2, as mesmas** ✔ |
| `roxo` | 0 | inclui as 2 *Handroanthus* (nomes "ipe-roxo", "pau-d'arco-roxo") | 12.1.2 | **6 espécies**, incluindo as 2 *Handroanthus* ✔ |
| `pequi` | 11, incluindo *Caryocar brasiliense* (o mesmo total da produção em 30/11) | igual | — | 11; as 4 exatas primeiro |
| `Astyanax bimaculatus` | 1, fauna, por nome científico | igual | — | 1, igual |
| `lambari` | 1 planta: *Tradescantia zebrina* (nome popular na Flora e Funga); nenhum animal | inclui *Astyanax bimaculatus* (fauna) | 12.1.5 | 1 planta, igual (pendente) |
| `traíra` | 0 | inclui *Hoplias malabaricus* (fauna) | 12.1.5 | 0, igual (pendente) |
| `tuiuiu` | 1 planta: *Cayaponia tayuya*; a resposta não traz contagem por grupo | resposta com contagem por grupo, para o aviso de homônimo | 12.1.6 | 1 planta, igual (pendente) |
| `desconhecido` | 3 espécies (*Cribraria tenella*, *Fuligo septica*, *Ophiotheca chrysosperma*) | 0 na consulta pública; o original continua em `protegido` | 12.1.3 | 3, igual (pendente) |
| `eucalipto` | 3 espécies (*Corymbia citriodora*, *Eucalyptus alba*, *E. badjensis*) | igual: nome genérico não é excluído | — | 3, igual |

Os nomes de fauna esperados (`lambari`, `traíra`) vêm do Catálogo Taxonômico da Fauna do Brasil, ainda não carregado. Esses testes só podem passar depois da carga documentada da Fase 12.1.5, nunca por associação manual.
