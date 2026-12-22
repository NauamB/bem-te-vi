# Auditoria geral do Bem-te-vi — diagnóstico e plano de correção

**Data:** 22/12/2026. **Versão auditada:** commit `f2dc293`, em produção (https://bem-te-vi-zeta.vercel.app).

**Modo:** somente leitura. Foram usados:
- o banco publicado, com o papel `bemtevi_site` em transação *read only*;
- a API pública;
- o site real, em computador (1366 px) e celular (390 e 320 px), com Playwright;
- as APIs gratuitas do GBIF, Wikidata, Commons e Wikipédia, com moderação;
- os arquivos e caches do enriquecimento.

Não houve alteração de código, dados, banco, git ou configuração. O Assistente ficou fora do escopo; ele não quebra nenhuma página.

**Evidências detalhadas** (scripts, saídas brutas e capturas), na pasta de rascunho da sessão `…\scratchpad\`:
- `auditoria-ocorrencias\RELATORIO.md`: cadeia de registros e mapa;
- `auditoria-fotos\RELATORIO.md`: fotografias, descrições, características e hábitat;
- `auditoria-interface\RELATORIO.md`: pesquisa, fichas, interface e desempenho, com 32 capturas.

---

## Resposta à pergunta central

> O visitante consegue pesquisar uma espécie, encontrar sua identificação correta, visualizar uma fotografia confiável quando disponível, conhecer suas características e hábitat e consultar seus registros de ocorrência sem receber informações incorretas ou incompletas por falhas da plataforma?

**Parcialmente.** O núcleo é confiável:
- as contagens de registros batem entre banco, API, ficha, mapa e lista, nas 16 espécies conferidas, sem nenhuma diferença inexplicada;
- a proteção das espécies sensíveis está íntegra;
- trocar rápido de espécie não deixa restos da espécie anterior;
- nenhuma foto da amostra estava associada à espécie errada, e não há fotos duplicadas.

O visitante, porém, ainda encontra falhas **causadas pela plataforma**, não pela falta de dados nas fontes:

1. **Fotos perdidas por defeito de código.** Cerca de 750 espécies do recorte ficam sem foto por isso, entre elas pequi, tamanduá-bandeira, ipê-roxo e esquilo/caxinguelê.
2. **Texto científico invertido no celular.** O perfil passa da largura da tela e corta a frase "Ausência de registro **não** é ausência da espécie", que passa a dizer o contrário.
3. **Perfil lento.** Abrir uma espécie leva cerca de 7 s, e chegou a 31 s.
4. **Pesquisa por nome popular.** Os nomes do CTFB estão numa lista num só campo ("Caxinguelê, serelepe, esquilo"). A pesquisa por "esquilo" acha a espécie, mas diz que "nenhum nome começa com 'esquilo'", e o título da ficha mostra a lista inteira.
5. **Mensagens de ausência que não distinguem os casos.** 56.481 espécies nunca foram consultadas, mas a ficha diz "não encontrada nas fontes consultadas". Uma foto que falha ao carregar recebe a mesma frase.
6. **Disponibilidade.** O site ficou fora do ar até 22/12 porque o Supabase gratuito pausou o projeto por inatividade, e isso pode se repetir.

A ausência de registros de onça, capivara, lobo-guará, tamanduá, araras e tucanos **não é defeito de software**. É uma decisão de escopo dos dados: a fauna publicada só inclui exemplares de coleção. A interface já avisa que isso não significa ausência da espécie, mas pode explicar melhor (P2-9).

---

## Números de referência

| Tema | Situação |
|---|---|
| Banco publicado | 352 MB de 500 MB do plano gratuito (70%) |
| Registros publicados | 37.959, todos exemplares preservados (flora 27.495 do lote 3; fauna 10.464 do lote 4), de 119 conjuntos, CC BY ou CC0 |
| GBIF em MT (com coordenada, desde 2000) | 2.034.852 registros: 1.847.897 observações humanas, 138.277 exemplares preservados, 42.235 observações por máquina |
| Exemplares preservados fora da publicação | 96.030; destes, 94,9 mil estão em conjuntos CC BY-NC aguardando revisão humana, inclusive os herbários de MT (CNMT, HERBAM, UFMT, NX, HPAN) |
| Registros sem espécie | 11.415, identificados só até família ou gênero, ou com "sp."; só cerca de 128 poderiam casar com a base atual |
| Fotos (recorte de 13.729) | 6.613 espécies com foto (48,2%) |
| Fotos (base de 70.210) | 56.481 espécies nunca passaram pela busca de fotos |
| Descrições | 2.710 de 13.729; 8.604 espécies com item no Wikidata não têm artigo na Wikipédia em português |
| Características e hábitat | as lacunas (717 e 1.220 no recorte) existem na própria fonte; nada se perde entre banco, API e ficha |
| CI do GitHub | falha desde 14/12 (commits `af0b0e3` e `f2dc293`) |

### Por que 7.116 espécies do recorte estão sem foto

Cada espécie entra no primeiro ponto em que a busca parou.

| Motivo | Espécies | Flora | Fauna |
|---|---:|---:|---:|
| Sem chave aceita idêntica no GBIF (587 são sinônimos no GBIF; 289 não existem lá) | 1.082 | 665 | 413 |
| Chave sem item no Wikidata | 664 | 376 | 287 |
| Item do Wikidata sem imagem (P18) | 4.455 | 3.349 | 1.102 |
| Todas as P18 recusadas | 905 | 741 | 164 |
| Foto aceita, mas descartada por repetida | 10 | 8 | 2 |

Situação no iNaturalist das espécies sem foto:
- 3.648 não têm nenhuma observação com foto;
- 1.869 só têm fotos com licença NC/ND;
- 507 são sensíveis e, pela regra, não são consultadas.

### Pesquisas obrigatórias

| Termo | Espécie | Foto | Registros em MT | Observação |
|---|---|---|---|---|
| esquilo / caxinguelê | *Guerlinguetus aestuans* | **não (defeito)** | 0 | O GBIF trata o nome como sinônimo, então o pipeline não acha a chave. O Wikidata tem item com o nome idêntico, imagem e artigo (P1-5). A pesquisa diz "nenhum nome começa com" (P1-4). |
| cutia | *Dasyprocta azarae* | sim | 0 | ok |
| capivara | *Hydrochoerus hydrochaeris* | sim | 0 | só observações no GBIF (P1-8) |
| tamanduá-bandeira | *Myrmecophaga tridactyla* (sensível) | **não (defeito)** | 0 | `Myresluger2.jpg` foi recusada indevidamente pela miniatura (P1-3) |
| lobo-guará | *Chrysocyon brachyurus* (sensível) | não | 0 | recusas corretas: espécime de museu e lugar citado |
| onça-pintada | *Panthera onca* (sensível) | sim (curadoria) | 0 | 42.919 registros no GBIF, quase todos rastreamento por máquina; nenhum exemplar |
| tatu | várias | depende | — | a planta "tatu" aparece antes (P2-7); *Cabassous squamicaudis* sem foto por sinônimo no GBIF |
| arara | *Ara ararauna*, *Ara chloropterus*, *Anodorhynchus hyacinthinus* | sim, sim, não | 0 | a da arara-azul tem coordenadas (recusa correta); plantas aparecem antes (P2-7) |
| tucano | — | — | — | ***Ramphastos* não existe na base** (P2-8) |
| peixes com registro | 406 espécies | 128 com foto (32%) | sim | |
| anfíbios / répteis com registro | 25 / 15 | 20 / 11 | sim | |
| pequi | *Caryocar brasiliense* (sensível) | **não (defeito)** | 4 | `Pequi01.JPG` (640 px) foi recusada indevidamente (P1-3) |
| jatobá | *Hymenaea courbaril* e outras | sim para *courbaril* e *stigonocarpa* | 11 | nome exibido em minúscula (P2-3) |
| ipê-roxo | *H. heptaphyllus* e *H. impetiginosus* | **não (defeito)** | 1 / 3 | uma imagem recusada pela miniatura; a outra espécie é sinônimo no GBIF; nome exibido "ipe-preto" |
| buriti / castanheira | *Mauritia flexuosa* / *Bertholletia excelsa* | sim | 2 / — | ok |
| bem-te-vi | — | — | — | ***Pitangus sulphuratus* não existe na base** (P2-8) |
| sucuri, pintado, cururu | existem na base | — | — | sem nome popular na base (P2-8) |

---

## Problemas (Etapa A)

Classificação:
- **P0, crítico:** compromete a disponibilidade ou a confiabilidade.
- **P1, alto:** prejudica funcionalidades principais.
- **P2, médio:** prejudica a qualidade ou a experiência.
- **P3, baixo:** melhoria secundária.

### P0

**P0-1. O site pode ficar fora do ar de novo por pausa do Supabase.**
- **Evidência:** em 22/12, todas as rotas com banco respondiam 500. O pooler dizia "tenant/user … not found" e o DNS do projeto não resolvia. A página inicial estava em cache havia 8 dias, sinal de pouco acesso. Depois da restauração, tudo voltou.
- **Causa confirmada:** o plano gratuito pausa projetos com cerca de uma semana sem atividade.
- **Impacto:** pesquisa, fichas e mapa ficam inoperantes, sem aviso para o visitante.
- **Correção:**
  - criar uma rotina agendada e gratuita (GitHub Actions `schedule`) que faça uma consulta de leitura diária à API, com termo variável para escapar do cache da CDN;
  - adicionar uma verificação de saúde que alerte quando falhar.
- **Arquivos:** `.github/workflows/` (novo arquivo).
- **Banco:** nenhuma alteração.
- **Risco:** baixo. Cuidado: a rotina não substitui monitoramento, e o Supabase pode mudar a regra de pausa.

### P1

**P1-1. O texto científico aparece invertido no celular, e uma nota interna fica exposta no perfil.**
- **Evidência:** a 390 px e a 320 px, o perfil (`/especies/{id}`) tem 440 px de largura. Na seção "Limitações destes dados", a frase "Ausência de registro **não** é ausência da espécie" aparece sem o "não" (captura `13-perfil-390-fontes-transborda.png`). Em "Fontes e procedência" aparecem um trecho técnico do `eml.xml` ("This work is licensed…") e "4.0.." com ponto duplo.
- **Causa confirmada:**
  - um endereço longo sem quebra numa coluna da grade que não encolhe (`components/especies/perfil-especie.tsx:413-421`);
  - a nota de proveniência da referência é exibida crua.
- **Impacto:** informação científica com o sentido invertido para quem usa celular.
- **Correção:**
  - permitir quebra de palavra (`min-w-0`, `break-words`) na seção;
  - mostrar só a licença curta e o link;
  - corrigir o ponto duplo.
- **Arquivos:** `perfil-especie.tsx` e, se preciso, o formatador da referência.
- **Banco:** nenhuma alteração.
- **Risco:** baixo.

**P1-2. Abrir o perfil de uma espécie leva cerca de 7 s, e chegou a 31 s.**
- **Evidência:** mediana de 5 medições sem cache da CDN:

  | Rota | Tempo |
  |---|---|
  | perfil | 6.982 ms |
  | busca | 2.003 ms |
  | ocorrências | 1.803 ms |
  | município | 1.608 ms |

  O cabeçalho `X-Vercel-Id: gru1::iad1` mostra que a função roda em Washington (iad1), enquanto o banco fica em São Paulo (sa-east-1). No banco, a consulta de ocorrências leva 36 ms.
- **Causa provável** (a conta bate com a medição):
  - o perfil faz 15 a 16 consultas em sequência (`lib/modulos/taxonomia/especie.ts`, `lib/api/v1.ts`);
  - cada consulta abre sua própria transação (`lib/banco/leitura.ts`, conexão `max:1`);
  - isso dá cerca de 62 idas e voltas de ~110 ms entre os dois continentes.
- **Impacto:** primeira impressão de lentidão, "carregamentos que não terminam" e risco de tempo esgotado.
- **Correção, em ordem:**
  1. rodar as funções em São Paulo (`preferredRegion = "gru1"` nas rotas da API, ou `regions` no `vercel.json`; conferir na documentação do Next 16 em `node_modules/next/dist/docs`);
  2. fazer o perfil numa transação só, ou com consultas independentes em paralelo;
  3. avaliar um `s-maxage` maior para o perfil.
- **Arquivos:** rotas em `app/api/v1/**`, `lib/banco/leitura.ts`, `lib/modulos/taxonomia/especie.ts`.
- **Banco:** nenhuma alteração.
- **Risco:** médio. A mudança mexe na camada de leitura, mas os testes de banco e E2E cobrem.

**P1-3. Fotos válidas recusadas por defeitos no pipeline de enriquecimento.**
- **Evidência e causa confirmada:**
  - **Miniatura:** 1.056 das 1.298 recusas "sem miniatura de tamanho adequado" são arquivos de 500 a 959 px. Quando o arquivo tem menos que o tamanho pedido, o Commons devolve o original sem escala (`thumbnail_unscaled`), e o pipeline exige `/NNNpx-` no endereço. Exemplo conferido: `Pequi01.JPG`, com 640×480. Mais 11 recusas são TIFF.
  - **Erro de expressão, introduzido por mim em 22/12:** `split(/s+/)` em vez de `split(/\s+/)` em `scripts/enriquecimento/enriquecer.mjs:347` e `:490`. Com isso, os sinônimos da própria espécie não são reconhecidos na conferência de nomes citados, o que gerou 29 recusas indevidas.
  - **Hífen:** `[a-z]{3,}` corta epítetos com hífen ("Opuntia ficus-indica" vira "Opuntia ficus"), com 16 recusas.
  - **Ordem das etapas:** a verificação "tem foto do Commons" roda antes de descartar as fotos repetidas. Por isso, 8 espécies não consultaram o iNaturalist, e 6 delas teriam foto.
- **Impacto:** cerca de 267 espécies sem foto, entre elas pequi, tamanduá-bandeira e ipê-roxo (*H. heptaphyllus*). Outras 619 trocariam a foto do iNaturalist pela do Commons.
- **Correção:**
  - montar a miniatura padrão `/thumb/…/500px-…` a partir do original (testado: responde 200);
  - corrigir as duas expressões;
  - reordenar as etapas;
  - reprocessar a partir do cache.
- **Arquivos:** `scripts/enriquecimento/enriquecer.mjs` e `lib/conteudo/enriquecimento/especies.json` (reprocessado).
- **Banco:** nenhuma alteração.
- **Risco:** baixo. As regras das espécies sensíveis não mudam.

**P1-4. Nomes populares do CTFB numa lista num só campo.**
- **Evidência:**
  - "Caxinguelê, serelepe, esquilo" e "Dorme-dorme, Lobó, Traíra, Trairitinga" estão num único nome;
  - "esquilo" acha a espécie, mas diz "Nenhum nome começa com 'esquilo'";
  - "pacu" põe a espécie esperada na 20ª posição;
  - o título da ficha mostra a lista inteira.
- **Causa confirmada:** a importação grava o campo da fonte como está (`scripts/ingestao/ctfb.mjs:58`), e a busca trata a lista como um único nome (`lib/modulos/taxonomia/busca.ts`).
- **Impacto:** a pesquisa por nome popular de fauna fica pior, e a ficha mostra um título estranho.
- **Correção:**
  - na exibição, separar a lista por vírgula e mostrar só a parte encontrada ou a primeira, sem alterar o dado original;
  - na busca, considerar o início de cada parte da lista como "início de nome".
- **Arquivos:** `components/especies/conhecendo-especie.tsx` (nome principal), `components/exploracao/exploracao.tsx`, `lib/modulos/taxonomia/busca.ts`.
- **Banco:** a confirmar. Se o índice `publico.busca_palavra` guardar a posição da palavra, dá para resolver na consulta, sem migração; se não, exige migração, que eu apresentaria à parte.
- **Risco:** médio, porque muda a ordem dos resultados.

**P1-5. Espécies cujo nome o GBIF trata como sinônimo ficam sem foto e sem descrição.**
- **Evidência:**
  - *Guerlinguetus aestuans* (esquilo): o GBIF o trata como sinônimo de *Sciurus aestuans*, mas o Wikidata tem o item Q61021142 com o nome idêntico, imagem e artigo em português;
  - *Handroanthus impetiginosus* (ipê-roxo): o GBIF só tem a grafia "impetiginosum";
  - *Cabassous squamicaudis* (tatu): também sinônimo no GBIF;
  - no total, 587 das 1.082 espécies sem chave são sinônimos no GBIF.
- **Causa confirmada:** o pipeline só procura no Wikidata pela chave **aceita** do GBIF.
- **Correção:**
  - criar um caminho alternativo que exija nome exato (P225), nível espécie (P105), reino coerente e uma chave (P846) cujo registro no GBIF tenha o nome idêntico;
  - nunca consultar o iNaturalist pela chave aceita do sinônimo;
  - fazer revisão humana de uma amostra antes de aceitar.
- **Ganho estimado:** 250 a 300 fotos e cerca de 110 descrições.
- **Arquivos:** `enriquecer.mjs` e o texto `VINCULO` em `lib/modulos/taxonomia/conhecer.ts`.
- **Banco:** nenhuma alteração.
- **Risco:** médio (homônimos e sinônimos *pro parte*); por isso a amostra revisada.

**P1-6. As mensagens de ausência não distinguem "não consultado", "a fonte não tem" e "falha ao carregar".**
- **Evidência:**
  - **Fora do recorte:** *Eperua bijuga*, *Ephuta onca*, *Amanita* e outras espécies que ficaram fora do recorte dizem "nenhuma foto encontrada nas fontes consultadas", embora nunca tenham sido consultadas.
  - **Falha de carregamento:** uma foto que dá erro 429 do Commons (12 de 50 numa amostra automatizada) cai na mesma frase.
  - **Fonte errada:** em *Ephuta onca*, cuja referência é o CTFB, o texto cita "taxonomia do GBIF".
  - **Texto desatualizado:** a mensagem das espécies sensíveis ainda fala em "lugares de Mato Grosso", mas a regra desde 22/12 é qualquer lugar mais preciso que o país.
- **Causa confirmada:** `conhecer.ts:61` marca `disponivel` como verdadeiro para qualquer espécie sempre que o arquivo existe; os textos ficam em `conhecendo-especie.tsx`.
- **Correção:**
  - registrar no arquivo de enriquecimento quais espécies foram consultadas, com a data;
  - usar três textos distintos;
  - diferenciar a falha de carregamento ("a imagem não carregou; tente novamente" ou "abrir na fonte");
  - corrigir a fonte citada e a mensagem das sensíveis.
- **Arquivos:** `enriquecer.mjs`, `conhecer.ts`, `types/conhecer.ts`, `conhecendo-especie.tsx`.
- **Banco:** nenhuma alteração.
- **Risco:** baixo.

**P1-7. A CI está quebrada desde 14/12, então os testes não protegem as publicações.**
- **Evidência:** as execuções dos commits `af0b0e3` e `f2dc293` falharam na etapa "Baixar malha municipal do IBGE (confere SHA-256)", antes dos testes. Os três arquivos baixados daqui (Brasil) batem com o SHA-256 do manifesto.
- **Causa provável:** o servidor do GitHub não consegue acessar o site do IBGE. Não deu para confirmar, porque o log exige autenticação.
- **Correção:**
  - guardar os arquivos no cache do Actions, com chave pelo SHA-256 do manifesto;
  - tentar o download de novo antes de falhar;
  - manter a conferência do SHA-256.
- **Arquivos:** `.github/workflows/ci.yml`.
- **Banco:** nenhuma alteração.
- **Risco:** baixo.

**P1-8. Fauna sem registros de observação: decisão de escopo, não defeito.**
- **Evidência:** onça (42.919 registros no GBIF em MT), capivara (1.136), tamanduá (217), lobo-guará (51), arara-canindé (8.490) e tucano-de-bico-verde (7.059) têm 0 registros no Bem-te-vi. O lote 4 da fauna só inclui exemplares preservados.
- **Impacto:** as espécies mais procuradas pelo público aparecem sem registros.
- **Opções**, todas exigem decisão e Supabase:
  - **(a)** Publicar só uma camada agregada por espécie e município, de natureza "derivado", vinda de observações com licença aberta. A generalização das sensíveis continua valendo.
    - Espaço: pequeno, se só agregado.
    - Linhas brutas não cabem: 1,84 milhão de observações dariam cerca de 4 GB, e só o rastreamento da onça cerca de 92 MB.
  - **(b)** Manter como está e melhorar o texto (P2-9).
- **Ver:** seção "Necessidades no Supabase".

### P2

- **P2-1. Concordância:** aparece "Declarada para Mato Grosso **pela** Catálogo Taxonômico…".
  - Locais: `conhecendo-especie.tsx` (cerca de 3 lugares) e `especie-selecionada.tsx:228`.
  - Correção: "segundo o …", ou artigo definido por fonte.
  - Risco: baixo.
- **P2-2. Espaçamento do crédito da foto:** no celular, a 390 px, os intervalos entre linhas variam de 14 a 32 px e o bloco tem 207 px.
  - Causa: links com `inline-flex min-h-11` no meio do texto (`conhecendo-especie.tsx`, constante `LINK`).
  - Correção: ampliar a área de toque com `py-3 -my-3`, sem altura mínima no texto corrido. É preciso manter o teste de 44 px.
- **P2-3. Nome popular em destaque inconsistente:** "jatobá" em minúscula, "ipe-preto" sem acento, "Canguçu" ao lado de *Panthera onca* na lista.
  - Causa: o primeiro nome em ordem alfabética (`especie.ts:113`).
  - Regra proposta, sem inventar grafia:
    1. maiúscula inicial só na exibição;
    2. preferir a variante acentuada que já está na fonte;
    3. preferir o nome que abre o artigo da Wikipédia do mesmo item;
    4. usar a mesma escolha na lista e na ficha.
- **P2-4. Fontes repetidas na ficha:** o CTFB aparece duas vezes, e o Commons uma vez por licença (`conhecendo-especie.tsx`). Correção: agrupar por fonte.
- **P2-5. Família diferente na mesma tela:** *Astyanax* aparece como Characidae no selo e na lista e como Acestrorhamphidae na tabela e na ficha.
  - Causa: o selo e a busca usam a classificação antiga (`perfil-especie.tsx:183` e `busca.ts:73`).
  - Correção: usar a classificação vigente em todos os lugares.
- **P2-6. Fotos aceitas com ressalvas:**
  - cerca de 16 de zoológico ou aquário sem aviso de cativeiro (*Tapirus terrestris*, *Phrynops geoffroanus*, *Arapaima gigas*);
  - 11 títulos com "cf." ou "aff." (identificação incerta);
  - espécimes de coleção não detectados (*Cephalotes pallens*, *Aellopos fadus*);
  - 7 ilustrações exibidas como "Foto";
  - 2 cultivares ornamentais;
  - o iNaturalist acertou 30 de 30 na amostra.
  - Correção no pipeline: recusar "cf." e "aff."; marcar cativeiro quando o texto citar zoológico ou aquário (aviso igual ao da curadoria); ampliar a detecção de espécimes e ilustrações; recusar cultivar.
  - Ao reprocessar.
- **P2-7. Ordem da busca desfavorece animais:**
  - em "tatu", "jacaré" e "arara", plantas homônimas com registros aparecem antes dos animais;
  - não há tolerância a erro de digitação ("capivra" dá 0);
  - "mico" é dominado por *Miconia*.
  - Causa: o critério "com registro antes", e a fauna tem poucos registros (P1-8).
  - Correção: desempatar pelo nome popular exato, por exemplo dando prioridade a quem tem o termo como nome popular inteiro. Tolerância a erro de digitação seria uma melhoria futura.
- **P2-8. Lacunas da base taxonômica:**
  - *Ramphastos* (tucanos) e *Pitangus sulphuratus* (o próprio bem-te-vi) não existem na base;
  - sucuri (*Eunectes murinus*), pintado e cururu existem, mas sem nome popular.
  - Causa provável: a fauna da base vem do CTFB e das espécies com exemplares no GBIF.
  - Exige decisão sobre o escopo da lista de espécies e uma nova carga no Supabase.
- **P2-9. O texto de ausência de registros é incompleto:** 1.015 espécies de fauna têm 0 registros públicos, mas têm exemplares retidos por licença (ex.: *Ara ararauna*).
  - Correção: frase condicional ("há exemplares em coleções ainda não publicados por questão de licença"), usando uma contagem agregada.
  - Isso exige um dado novo no Supabase ou um arquivo versionado agregado.
- **P2-10. "cf." e "aff." contados como a espécie nos registros:** 1.106 com "cf." e 266 com "aff." (ex.: *Astyanax* aff. *bimaculatus*, 17).
  - Exige decisão taxonômica e reprocessamento das ocorrências no Supabase.
- **P2-11. Duplicatas entre conjuntos:** 3.200 grupos, com 7.933 registros de mesma espécie, célula e data em conjuntos diferentes (duplicatas típicas de herbário).
  - As contagens são de registros, não de exemplares.
  - Correção: deixar isso claro no texto; não apagar nada.
- **P2-12. iNaturalist limitado a 20 observações por espécie:** cerca de 210 espécies ganhariam foto paginando até 300 (cerca de 250 consultas gratuitas ao GBIF).
- **P2-13. Possível espécie duplicada:** *Acestrorhynchus microlepis* aparece duas vezes na busca (ids 58028, com 23 registros, e 59568, com 0), e há mais 9 pares semelhantes, sem registros.
  - Causa provável: referências diferentes (CTFB e GBIF).
  - Correção: investigar e decidir. Não excluir nada automaticamente.

### P3

- **Rótulos do CTFB:** "Aguas subterraneas" e "Cavernicola" sem acento; o código `MUTUAL` não tem rótulo (o mapa usa `MUTUALISTA`); outros códigos também sem rótulo.
- **Descrições curtas recusadas:** 270 artigos foram recusados por terem menos de 80 caracteres; vale rever o limite.
- **Contagem divergente:** `resumo.json` da execução conta 6.614 com foto, e a cobertura conta 6.613 (documentado, mas confunde).
- **Pesquisa:**
  - termo curto ("ip") avisa, mas mantém a lista anterior na tela;
  - as mensagens mostram o termo normalizado ("bem te vi") em vez do digitado.
- **Erros e requisições:**
  - `/especies/abc` mostra uma mensagem técnica da API;
  - o perfil pede os municípios duas vezes.
- **Autoria crua** no crédito ("de Taken by Deathworm…").
- **Ordem de foco:** os links do crédito vêm antes de "Abrir o perfil".
- **Mapa:**
  - o painel do município mostra 8 registros sem um "ver todos";
  - o cabeçalho do mapa filtrado aparece ao lado do total da ficha sem aviso.
- **Precisão das células:** 38 registros têm incerteza maior que 11 km, mas aparecem numa célula de 0,1°. Mostrá-los só por município aumentaria a proteção.
- **Ocorrências:**
  - 94 registros de flora ambíguos e 34 de fauna poderiam casar com a base atual;
  - os parâmetros de período da API (`ano_de`/`ano_ate`) diferem dos da página (`de`/`ate`); o comportamento está correto, mas convém documentar.
- **Alvo de toque:** o link "Perfil" na lista tem 31×44 px.

### Pontos verificados e corretos (sem problema)

- **Contagens:** perfil, lista paginada até o fim, soma por município, células mais registros só por município e contagem no banco são iguais nas 16 espécies.
- **Totais:** 37.959 registros em 137 municípios; as células somam 37.539, e 420 aparecem só por município.
- **Geometria:** o município é atribuído por ponto dentro do polígono da malha do IBGE 2025. Nenhum registro fica fora de MT, sem município, com coordenada inválida ou com `gbifID` duplicado.
- **Sinônimos nas ocorrências:** contados na espécie aceita (1.282 confirmados na flora).
- **Espécies sensíveis:** nenhuma célula, data, link ou coordenada sai pela API.
- **Filtros e paginação:** município, período e a combinação dos dois batem com o banco. O mapa usa agregados sem limite e não descarta nada.
- **Troca rápida, voltar/avançar e links diretos:** sem condição de corrida; a requisição da espécie anterior é abortada.
- **Fichas:** nenhum bloco vazio em 24 espécies; nenhuma imagem sem `alt`; créditos completos.
- **Links de fontes:** 55 testados respondem 200.
- **Página inicial:** LCP de 1,8 s no primeiro acesso.
- **Âncoras:** não ficam sob o cabeçalho.
- **Fotos:** nenhuma duplicada; nenhuma associada à espécie errada na amostra.

---

## Plano de correção (Etapa B)

Os lotes agrupam problemas com a mesma causa. Cada lote vira um commit separado, para poder ser revertido sozinho. Nenhum lote do 1 ao 4 exige alteração no Supabase.

### Lote 1 — Estabilidade e CI (P0-1, P1-7)

- **O que será feito:**
  - uma rotina diária no GitHub Actions, gratuita, que lê a API pública com termo variável e falha se a resposta não for 200;
  - na CI, cache dos arquivos do IBGE com chave pelo SHA-256 e nova tentativa de download.
- **Arquivos:** `.github/workflows/manter-ativo.yml` (novo) e `ci.yml`.
- **Banco e reprocessamento:** não.
- **Teste:** executar a rotina manualmente (`workflow_dispatch`) e ver a CI ficar verde.
- **Reversão:** apagar o arquivo da rotina ou reverter o commit.

### Lote 2 — Correções de interface sem dados novos (P1-1, P1-4 na exibição, P2-1 a P2-5, P3 de interface)

- **O que será feito:**
  - quebra de linha no perfil e nota técnica escondida;
  - concordância ("segundo o …");
  - espaçamento do crédito;
  - nome popular: separar listas do CTFB, maiúscula inicial só na exibição, preferência pela variante acentuada da fonte, mesma escolha na lista e na ficha;
  - fontes agrupadas;
  - família vigente em todos os lugares;
  - termo curto limpa a lista;
  - mensagens com o termo digitado;
  - página de erro para identificador inválido;
  - ordem de foco.
- **Arquivos:** `perfil-especie.tsx`, `conhecendo-especie.tsx`, `especie-selecionada.tsx`, `exploracao.tsx`, `busca.ts` (só a família exibida) e testes E2E novos (320 e 390 px sem rolagem horizontal; texto "não é ausência" visível; título da ficha sem vírgulas).
- **Banco e reprocessamento:** não.
- **Teste:** testes de banco, E2E em computador e celular, verificação no site depois da publicação.
- **Reversão:** reverter o commit.

### Lote 3 — Desempenho do perfil (P1-2)

- **O que será feito:**
  - região das funções em São Paulo (gru1), conforme a documentação do Next 16;
  - perfil numa transação só, ou com consultas paralelas;
  - revisão do `s-maxage`.
- **Arquivos:** rotas `app/api/v1/**`, `lib/banco/leitura.ts`, `lib/modulos/taxonomia/especie.ts`.
- **Banco e reprocessamento:** não.
- **Teste:**
  - comparar a mediana de 5 medições antes e depois;
  - meta: perfil abaixo de 1,5 s sem cache;
  - testes de banco (leitura) e E2E.
- **Reversão:** reverter o commit. A região é configuração do código.

### Lote 4 — Busca por nome popular (P1-4 na busca, P2-7)

- **O que será feito:**
  - tratar o início de cada parte da lista do CTFB como "início de nome";
  - desempatar pelo nome popular exato antes do critério "com registro".
- **Arquivos:** `lib/modulos/taxonomia/busca.ts` e testes (`tests/banco/busca-*.test.mjs`, com uma amostra real: esquilo, pacu, tatu, arara, jacaré).
- **Banco:** só se `busca_palavra` não tiver posição; nesse caso, apresento a migração à parte antes de fazer.
- **Teste:** tabela de posições antes e depois para os 40 termos da auditoria.
- **Reversão:** reverter o commit.

### Lote 5 — Reprocessamento das fotos e mensagens de ausência (P1-3, P1-5, P1-6, P2-6, P2-12, P3 de rótulos e descrições)

- **O que será feito:**
  1. **Correções no `enriquecer.mjs`:**
     - montar a miniatura a partir do original e aceitar TIFF via miniatura JPEG;
     - corrigir `\s+` e o hífen;
     - reordenar a verificação de repetidas;
     - paginar o iNaturalist até 300;
     - recusar "cf.", "aff." e cultivares;
     - marcar cativeiro (zoológico ou aquário) e ilustração;
     - registrar quais espécies foram consultadas.
  2. **Caminho do Wikidata por nome exato** para sinônimos do GBIF (P1-5), com amostra de 30 para revisão humana antes de aceitar.
  3. **Rótulos do CTFB** com acento e códigos que faltam.
  4. **Três textos de ausência** e diferenciação de falha de carregamento; mensagem das sensíveis atualizada.
- **Arquivos:** `scripts/enriquecimento/enriquecer.mjs`, `lib/modulos/taxonomia/conhecer.ts`, `types/conhecer.ts`, `components/especies/conhecendo-especie.tsx`, `lib/conteudo/enriquecimento/especies.json` (regenerado), `docs/dados/COBERTURA_ENRIQUECIMENTO.md`, testes.
- **Banco:** não.
- **Reprocessamento:** sim, offline; a maior parte vem do cache. Consultas novas, todas gratuitas: cerca de 12 ao Wikidata, cerca de 250 ao GBIF e as miniaturas.
- **Regras das sensíveis:** inalteradas. A auditoria ao vivo das sensíveis é repetida.
- **Teste:**
  - comparar a cobertura antes e depois;
  - conferir que nenhuma foto antiga correta foi perdida, com uma lista de diferenças por espécie;
  - auditoria das sensíveis;
  - amostra visual de 40 fotos novas;
  - testes de banco e E2E.
- **Ganho estimado:** cerca de 750 espécies do recorte com foto (de 48% para cerca de 54%), sendo cerca de 170 de fauna; e cerca de 110 descrições.
- **Reversão:** a versão anterior do `especies.json` é guardada na pasta de trabalho; basta reverter o commit.

### Lote 6 (opcional, demorado) — Base inteira

- **O que será feito:** rodar o enriquecimento corrigido nas 56.481 espécies que ficaram fora do recorte (`--todas`).
- **Ganho estimado pela amostra:** cerca de 5.500 fotos de flora, 680 de fauna e 440 de fungos, com faixas largas.
- **Custo:** cerca de 1 dia de consultas gratuitas, limitado pela taxa do GBIF. O `especies.json` cresceria para cerca de 25 a 35 MB, e é preciso medir o efeito no tempo de carga das funções.
- **Banco:** não.
- **Reversão:** voltar ao arquivo anterior.

### Opção a avaliar — Commons por "retrata" (P180) ou categoria (P373)

- Mais 300 a 450 espécies com foto.
- A amostra mostrou P180 errada e pranchas com várias espécies. Só valeria com revisão humana item a item, como a curadoria da onça.
- **Não recomendo automatizar.**

---

## Necessidades no Supabase (apresentadas à parte; nada foi feito)

Estes pontos exigem escrita ou migração no banco publicado e decisão de escopo. Cada um precisa de autorização própria.

| Item | Por quê | Impacto | Espaço estimado |
|---|---|---|---|
| S1. Revisão humana dos conjuntos CC BY-NC retidos (herbários de MT: CNMT 11.915, HERBAM 7.244, UFMT 6.256, NX 4.651, HPAN 3.047) e dos cerca de 1.180 registros de licença aberta pendentes (Field Museum, LSUMZ, Snow) | Os herbários de MT ficam de fora por causa da licença | Mais registros de flora no mapa | ~73 MB só os 5 herbários de MT; tudo (~210 MB) passaria do teto de 450 MB |
| S2. Camada agregada de observações por espécie e município (derivado, só licenças abertas, generalização das sensíveis mantida) | Onça, capivara, araras e outras espécies muito procuradas aparecem com 0 registros | Mapa com presença derivada, separada dos exemplares | Pequeno (agregado); exige migração nova e mudança no texto de registros |
| S3. Inclusão de espécies que faltam na base (*Ramphastos*, *Pitangus sulphuratus* e outras com observações em MT) e nomes populares que faltam | O bem-te-vi e os tucanos não existem na base | Pesquisa mais completa | Pequeno; exige definir a fonte da lista |
| S4. Regra para "cf." e "aff." nas ocorrências | Hoje 1.372 registros são contados como a espécie | Contagens mais rigorosas | Reprocessamento de ocorrências |
| S5. Contagem de exemplares retidos por espécie (para P2-9) | Explicar ao visitante por que há 0 registros | Texto mais honesto | Muito pequeno; poderia ser arquivo versionado em vez de banco |
| S6. Espécies possivelmente duplicadas (*Acestrorhynchus microlepis* e mais 9 pares) | Mesma espécie em duas referências | Busca sem repetição | Correção de dados; exige análise caso a caso |
| S7. Registros com incerteza maior que 11 km só por município | Precisão aparente maior que a real | Aumenta a proteção | Reprocessamento de células |

---

## Ordem recomendada

1. **Lote 1**, estabilidade e CI, e **Lote 2**, a interface, incluindo o texto invertido no celular: risco baixo e efeito imediato.
2. **Lote 3**, desempenho.
3. **Lote 5**, as fotos (com o Lote 4, a busca, em seguida).
4. **Decisões S1 a S7** sobre os dados no Supabase e **Lote 6**, conforme a disponibilidade.

Cada lote é testado e apresentado para aprovação antes do commit e da publicação.
