# Auditoria de licenças e fontes (Fase 19)

**Data:** 02/12/2026.

**Como foi feita:**
- No banco local, foram lidas as tabelas `protegido.fonte`, `protegido.lote`, `protegido.conjunto_dados` e `protegido.revisao_vigente`, só com leitura.
- Na web, foram consultadas as APIs do GBIF e do CKAN do MMA, o IPT do JBRJ e o Zenodo.
- **gbif.org, iucnredlist.org, ibge.gov.br, floradobrasil.jbrj.gov.br e fauna.jbrj.gov.br recusaram o acesso automático** (erro 403 ou tela anti-robô). Nesses casos, o que vem de resumo de buscador está marcado como **não confirmado**.

A licença de um agregador **não** se estende automaticamente aos dados que ele reúne. No GBIF, cada conjunto de dados tem a sua licença. A IUCN mantém termos próprios, mesmo que o conjunto dela no GBIF declare outra licença.

## Resumo

| Fonte | Versão no Bem-te-vi | Licença ou termos | Uso permitido | Restrições | Autorização? | Situação no Bem-te-vi |
|---|---|---|---|---|---|---|
| Flora e Funga do Brasil (JBRJ), DOI 10.15468/1mtkaw | v393.433 (obtida em 16/11/2026). No IPT, a versão atual é 393.434, de 01/12/2026 | CC BY 4.0. O IPT diz "This work is licensed under a Creative Commons Attribution (CC-BY 4.0) License", e a API do GBIF confirma | Amplo, inclusive comercial | Atribuição, com DOI e versão. Os termos do site não foram lidos (bloqueio) | Não | Publicada: taxonomia da flora e dos fungos, nomes populares, perfil e distribuição. Pode ir ao Assistente |
| GBIF Backbone Taxonomy, DOI 10.15468/39omei | 2023-08-28 | CC BY 4.0 na API do GBIF. **Não está registrada no Bem-te-vi**: em `protegido.fonte`, os termos estão nulos | Pela licença declarada, amplo | Atribuição. **Não confirmado** se a licença do conjunto cobre nomes e classificação vindos das checklists de origem | Não, mas os termos precisam ser **registrados** | Publicada como referência provisória da fauna (2.194 espécies). Não vai ao Assistente: falta registro dos termos (Fase 17.1). **O Backbone está descontinuado**: o GBIF o chama de "legacy" e não o atualiza desde 2023. O substituto é o Catalogue of Life XR (COL26.6 XR, CC BY 4.0, DOI 10.48580/dgyy9) |
| Ocorrências do GBIF: downloads 10.15468/dl.5wwkxs (plantas) e 10.15468/dl.msfnuh (animais) | Downloads de 16/11/2026 | **Por conjunto de dados**: CC0, CC BY 4.0 ou CC BY-NC 4.0. O Data User Agreement exige citar o DOI do download, o que foi confirmado em techdocs.gbif.org. Que a licença do publicador prevalece veio só de resumo de buscador | Depende do conjunto | Citar o DOI. CC BY-NC impede uso comercial | Não. A revisão de cada conjunto é feita pelo projeto | **Publicados só os aprovados**: 102 conjuntos CC BY e 17 CC0. **174 conjuntos CC BY-NC (92.493 registros) estão sem revisão e não são publicados.** Só CC0 e CC BY vão ao Assistente |
| Categoria global da IUCN: atributo `iucnRedListCategory` dos registros do GBIF e checklist DOI 10.15468/0qnb58 | 2026-1 na consulta | **Conflito.** O GBIF declara CC BY 4.0, com a nota "License update from CC BY-NC to CC BY on consultation with IUCN contact". Os termos da IUCN (v3.1, não confirmado: 403) exigem autorização escrita para uso comercial e vedam republicar e redistribuir | Incerto | Pelos termos da IUCN: sem redistribuição nem produtos derivados sem permissão | **Sim. Decisão humana pendente** | Carregada no banco local (migração 15, `20261201140000`; antes chamada de 14 por engano). **Não está no Supabase e não vai ao Assistente** (`ASSISTENTE_IUCN_NO_MODELO` vazio) |
| Listas Nacionais Oficiais de Espécies Ameaçadas (MMA, Portarias de 2026) | Arquivos de 03/11/2026 (lotes 6 a 9) | "Creative Commons Atribuição" (`license_id: cc-by` no CKAN). A versão do CC BY não aparece no CKAN; a ficha de catalogação, registrada em `dados/referencias/mma-especies-ameacadas-2026.json`, indica 4.0 | Amplo, inclusive comercial | Atribuição | Não | Carregadas **só no banco local** (migração 16, `20261201150000`, que depende da 15; antes chamadas de "15 e 16" por engano). Vão ao Assistente |
| IBGE, Malha Municipal Digital 2025 | 2025 (lote 1) | O Bem-te-vi registrou "compatível com CC BY 4.0" a partir da Nota Metodológica 01/2026 (pp. 5–8), lida numa fase anterior. **Nesta fase a nota não pôde ser relida** (403). O geoftp diz "Todos os arquivos aqui disponíveis são públicos". Há relato não confirmado de rodapé CC BY-ND 3.0 no portal | Livre, com crédito ao IBGE, conforme o registro do projeto | Citar o IBGE. Limites aproximados; informar a generalização | Não, conforme o registro do projeto. **Reconferir** o conflito com o rodapé | Publicada: malha simplificada e nomes de município |
| Catálogo Taxonômico da Fauna do Brasil (CTFB), candidata a nomes populares | v1.59, de 01/12/2026, DOI 10.15468/c4cauy | CC BY 4.0 no IPT e no GBIF ("The publisher and rights holder of this work is Instituto de Pesquisas Jardim Botanico do Rio de Janeiro") | Amplo | Atribuição. Os termos do portal fauna.jbrj.gov.br não foram lidos (bloqueio) | Não, pela licença. Confirmar os termos do portal | **Não importado.** Ver `NOMES_POPULARES_FAUNA.md` |

## O Assistente e as licenças

O que vai ao provedor externo segue a barreira da Fase 17.1, sem mudanças nesta fase:
- só fatos de fontes CC0 ou CC BY **com termos registrados**;
- contagens refeitas filtrando a licença de cada registro;
- IUCN e CC BY-NC só com autorização.

A auditoria integrada (`scripts/auditoria/consistencia.mjs`) confere, espécie por espécie, que a contagem enviada ao modelo é o total menos os registros CC BY-NC.

## Pendências de licença

1. **IUCN:** obter manifestação escrita da IUCN, ou decidir não publicar a categoria global.
2. **GBIF Backbone:** registrar os termos (CC BY 4.0) em `protegido.fonte`. Avaliar a troca pelo COL XR, que substitui o Backbone, numa fase própria, porque muda a taxonomia da fauna.
3. **IBGE:** reler a Nota Metodológica 2025 e o rodapé do portal para resolver o possível conflito entre CC BY 4.0 e CC BY-ND 3.0.
4. **Flora e Funga e CTFB:** ler os termos dos portais quando o acesso for possível. As licenças dos conjuntos já estão confirmadas no IPT e no GBIF.
5. **CC BY-NC:** os 174 conjuntos sem revisão continuam fora até a revisão humana.
