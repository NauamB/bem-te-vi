# Amostra real dos nomes populares da fauna (CTFB)

Recorte versionado de dados reais para os testes de `tests/banco/ctfb.test.mjs`. Os testes rodam sem rede, sem o banco local e sem o Supabase.

## Origem e licença

| Arquivos | Fonte | Versão | Licença | O que foi alterado |
|---|---|---|---|---|
| `ctfb/*` | Catálogo Taxonômico da Fauna do Brasil (JBRJ), DOI 10.15468/c4cauy | v1.59, obtida em 04/12/2026 | CC BY 4.0 | Só a seleção de linhas. `meta.xml` e `eml.xml` vão inteiros. `distribution.txt`, `speciesprofile.txt` e `resourcerelationship.txt` ficam só com o cabeçalho (o conector não os usa) |
| `fauna-gbif-taxonomia.tsv` | GBIF Backbone Taxonomy, DOI 10.15468/39omei, atribuída às ocorrências do download GBIF 10.15468/dl.msfnuh | 2023-08-28 | CC BY 4.0 | Só os campos de classificação de uma ocorrência por espécie. Nenhum dado da ocorrência (local, data, coletor) |

## Casos cobertos

| Espécie da fauna | Situação no CTFB |
|---|---|
| *Hoplias malabaricus* | Associada; nome popular em lista num só campo: "Dorme-dorme, Lobó, Traíra, Trairitinga" |
| *Prochilodus lineatus* | Associada; "Corimbatá, Curimba, Grumatã" |
| *Astyanax bimaculatus* | Associada; família divergente (GBIF Characidae, CTFB Acestrorhamphidae) |
| *Phanaeus palaeno* | Associada: o sinônimo com subgênero leva ao mesmo táxon aceito |
| *Pimelodus maculatus* | **Não** associada: o binômio é aceito (Lacépède, 1803) e também sinônimo de *Rhamdia schomburgkii* ("jundiá") |
| *Astyanax xavante* | **Não** associada: no CTFB é só sinônimo de *Psalidodon xavante* ("Lambari") |
| *Astyanax maximus* | **Não** associada: ausente do CTFB |

Também entram *Panthera onca* (taxonID 60794: "Onça-pintada" e outros sete nomes), que **não está** na base de fauna, e um nome popular cujo táxon (18627) não está no núcleo do CTFB v1.59.

Fonte, versão, citação, regras de seleção, táxons escolhidos e SHA-256 do original e de cada arquivo da amostra estão em `manifesto.json`. O SHA-256 é calculado com fim de linha LF.

## Como gerar e conferir

```
node scripts/testes/amostra-ctfb.mjs              # gera a partir de dados/originais/ (conferidos pelo SHA-256)
node scripts/testes/amostra-ctfb.mjs --verificar  # confere que a amostra versionada é a gerada hoje
```
