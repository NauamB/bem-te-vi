# Regra de divulgação geográfica — versão 1

**Situação:** aplicada **só no banco local** (07/12/2026, Etapa 2.2). Não publicada.
- Registro formal em `protegido.regra_divulgacao` (decisão humana, somente inserção: uma regra nova é uma versão nova, nunca uma edição).
- Aplicação: `node scripts/banco/sensibilidade.mjs aplicar` / `reverter`.

## 1. Enunciado

> Uma espécie cuja avaliação **global** (Lista Vermelha da IUCN, categoria informada pelo GBIF) **ou** cuja avaliação **nacional** (Listas Nacionais Oficiais do MMA, 2026) esteja em **CR, CR (PE), EN ou VU** tem a divulgação geográfica de **todos** os seus registros limitada ao **município**: sem célula de 0,1°, sem data exata e sem link para o registro de origem.

## 2. Elementos, um a um

| Pergunta | Resposta |
|---|---|
| **Categorias abrangidas** | CR, EN e VU. Inclui **CR (PE)**, que é CR com a marca "possivelmente extinta" nas listas brasileiras (2 espécies). Nada mais: NT, LC, DD e NE **não** limitam. EX, EW e RE das listas nacionais também não; hoje nenhuma espécie da base está associada a essas categorias |
| **Avaliação considerada** | As duas: **global e nacional**. Não há avaliação **estadual** oficial de Mato Grosso (lacuna registrada; a IN SEMA nº 05/2026 não cria lista). Nenhuma categoria é transportada de um escopo para outro: cada escopo vale por si |
| **Conflito entre avaliações** | Vale a **mais protetora**, como união: basta um escopo com categoria de ameaça. Ex.: LC global e VU nacional → município (10 espécies); VU global e ausente da lista nacional → município (70 espécies). Ter um escopo sem ameaça nunca "cancela" o outro |
| **Nível de divulgação permitido** | Espécie protegida: **município** (sem célula, sem data exata, sem link). Demais: **célula de 0,1°** (cerca de 11 km), com ano, data e link. **Coordenada exata nunca é publicada**, para nenhuma espécie |
| **Registro sem categoria** | Segue a regra geral (célula de 0,1°). Ausência de categoria **não** significa risco baixo: o site diz isso e nunca chama de "não ameaçada" |
| **Proteção pelo próprio registro** | Independente da espécie e anterior a esta regra (migração 6): se o próprio registro traz CR, EN ou VU da IUCN, ou se a fonte generalizou ou reteve a localização, o registro sai só por município, mesmo sem conciliação taxonômica |
| **Base da marca da espécie** | Global: categoria CR/EN/VU em **qualquer** registro carregado da espécie, inclusive de conjuntos ainda não publicados (`lista_referencia` "IUCN Red List…", lotes 3 e 4). Nacional: associação da linha da lista à espécie pelo nome exato (`publico.avaliacao_nacional`) |
| **Data e versão** | Nacional: portaria e data de publicação do ato no DOU (a data da avaliação em si não vem na fonte). Global: o registro do GBIF não informa ano nem versão |
| **O que é público** | `publico.protecao_especie`: escopo, **categoria nacional**, fonte, versão, ato, data do ato, versão da regra e nível. A categoria **global não é exposta** (redistribuição da IUCN não autorizada); o site diz só "avaliação global com categoria de ameaça" |
| **Telemetria** | Não incorporada. Se um dia entrar, valerá esta regra e, além dela, só como dado agregado (decisão D4 da Etapa 2) |

## 3. Impacto medido (banco local, 07/12/2026)

| Medida | Antes da regra v1 | Com a regra v1 |
|---|---|---|
| Espécies com divulgação limitada | 143 (só a marca IUCN) | **3.897**: 70 só global, 3.754 só nacional, 73 nos dois |
| Ocorrências públicas em célula de 0,1° | 37.707 | **37.539** |
| Ocorrências públicas só por município | 252 | **420**: +168, de 53 espécies ameaçadas só na lista nacional |
| Motivo das 420 por município | — | 294 pela marca nacional da espécie, 251 pela marca global da espécie, 226 pela categoria do próprio registro, 0 por generalização na fonte (um registro pode ter mais de um motivo) |
| Ocorrências por município com data exata ou link | — | **0 / 0** |
| Ocorrências de espécie ameaçada nacional em célula | 168 | **0** |
| Ocorrências em célula com categoria do registro DD / NE / NT / LC | — | 204 / 23.625 / 55 / 13.655 (fora da regra; nunca descritas como "sem risco") |
| Registros de ocorrência alterados | — | **nenhum** (só a forma de exibição muda) |

## 4. O que esta regra NÃO faz

- Não cria categoria nem infere ameaça: só usa categorias publicadas por fontes oficiais.
- Não usa NT, DD ou NE para proteger, nem para afirmar baixo risco.
- Não depende de categoria estadual, que não existe.
- Não exclui registros: limita a precisão exibida.
- Não publica a categoria global da IUCN.

**Ampliar a regra** (por exemplo, incluir NT, DD ou EW, ou outra fonte) exige uma versão 2 registrada, com o impacto medido como na seção 3, antes de aplicar.

## 5. Decisão sobre avaliações infraespecíficas (07/12/2026)

**Mantida** a proteção v1 para as 18 espécies cuja proteção nacional vem só de uma subespécie ou variedade ameaçada (ex.: *Caryocar brasiliense*, pela subsp. *intermedium*, EN; 7 registros públicos afetados), **por precaução**.

A interface e o Assistente dizem que:
- a categoria é do táxon infraespecífico;
- a espécie inteira não é avaliada nem apresentada como ameaçada;
- a restrição da localização é preventiva.

Mudar isso exige uma versão 2 da regra, com o impacto medido.
