# Candidatos à exclusão de nomes populares

**Situação (01/12/2026):** a exclusão de `desconhecido` (seção 1) foi **aprovada** e registrada em `dados/referencias/regras-nome-popular.json`. Na seção 2, nenhum registro foi excluído: 10031, 17105 e 17893 receberam **tratamento aprovado** ("num-chí", "Mororó" e "Pé-de-cabra"), registrado em `dados/referencias/tratamentos-nome-popular.json` (ver `docs/dados/NOMES_POPULARES_TRATADOS.md`). O 4499 (`camarã0`) segue **sem decisão**, publicado como recebido. Tudo isso foi aplicado só no banco local.

Auditoria feita em 30/11/2026 sobre o banco local, com os 19.017 registros de `protegido.nome_popular_recebido` (lote 2, Flora e Funga do Brasil v393.433). Desses registros, 18.232 nomes aparecem na camada pública, contados depois de remover repetições por espécie. Os 53 registros sem espécie associada já não aparecem.

A exclusão nunca apaga nem altera o registro original. Ela só tira o nome da view pública (`publico.nome_popular`) e da busca. Cada exclusão é uma regra em `protegido.regra_nome_popular` e só vale depois de uma decisão "aprovada" em `protegido.decisao_regra_nome_popular`. Depois de aprovar, é preciso rodar `select protegido.reconstruir_indice_busca()`.

Os identificadores de registro abaixo são os do banco local. A publicação para o Supabase preserva os identificadores.

## 1. Inválido evidente: proposta de exclusão

| Regra proposta | Registros | Espécies | Evidência |
|---|---|---|---|
| chave `desconhecido` | 69 | 69 | Valor marcador ("nome não conhecido"), não é nome popular. Todos em português. É o 4º nome mais repetido da base e não identifica nenhuma espécie. |

Outros marcadores procurados e **não encontrados**: "desconhecida", "sem nome", "não informado", "não identificado", "indeterminado", "ignorado", "nenhum", "nome popular", "nome vulgar", "n/a", "na", "unknown", "none", "nd", "sem nome popular", "não conhecido", "sp", "planta", "árvore".

## 2. Possivelmente inválido: decisão caso a caso

Em todos estes registros, parte do texto é um nome legítimo. A alternativa à exclusão é um **tratamento**: separar o nome da anotação, com vínculo ao original. Implementado em 01/12/2026 (migrações 20261201120000 e 20261201130000).

| Registro | Nome recebido | Espécie | Idioma / região | Evidência | Alternativas |
|---|---|---|---|---|---|
| 17105 | Mororó (B. Pickel 221) | *Bauhinia andrade-limae* | PORTUGUES / Nordeste | Citação de material de herbário (coletor e número) dentro do nome | excluir o registro (`citacao_de_material`) ou tratar como "Mororó" |
| 17893 | Pé-de-cabra (L.A. Mattos-Silva et al. 505) | *Bauhinia arleneae* | PORTUGUES / Bahia | Idem | excluir (`citacao_de_material`) ou tratar como "Pé-de-cabra" |
| 4499 | camarã0 | *Pachystachys lutea* | PORTUGUES | Dígito zero no lugar de "o". Provável erro de digitação de "camarão", mas isso não está confirmado. | excluir (`erro_de_digitacao`) ou manter |
| 10031 | num-chí-(dialeto-ticuna) | *Guadua macrospiculata* | ESPANHOL / Brasil e Colômbia | Anotação de língua dentro do nome | excluir (`anotacao_no_nome`) ou tratar como "num-chí" |

## 3. Precisam de tratamento, não de exclusão

São 8 registros com **vários nomes separados por vírgula**: 935, 1721, 1722, 4561, 5393, 5725, 7855 (sem espécie) e 12172. Por exemplo, "white-sweet-clover,-white-melilot,-hubam-clover" (*Melilotus albus*) e "moena amarilla, moena branca" (*Nectandra acuminata*). Cada parte é um nome legítimo. A divisão é dado tratado e fica para a etapa em que esse tratamento for implementado, junto com o CTFB, que tem o mesmo padrão.

## 4. Legítimos: manter

| Grupo | Registros | Exemplos | Motivo para manter |
|---|---|---|---|
| Igual ao nome científico | 18 | "rosa-canina" (*Rosa canina*), "acácia-mangium", "tribulus-terrestris" | São nomes populares em uso, derivados do científico, comuns em plantas ornamentais e cultivadas |
| Igual ao gênero | 306 | "ingá" (*Inga* spp.), "sorghum", "matricária" | O gênero é o nome popular corrente (ingá, por exemplo) |
| Começa pelo gênero | 371 | "ingá-preta", "sálvia-vermelha" | São variantes regionais documentadas |
| Genéricos repetidos | — | "flor de cera" (164 espécies), "eucalipto" (124), "cactus" (96), "taquara" (54), "orquídea" (50) | Nomes populares legítimos, embora pouco específicos |
| Curto | 1 | "té" (*Camellia sinensis*, ESPANHOL) | É "chá" em espanhol: nome legítimo |

## Como aprovar

Responda com a decisão de cada linha das seções 1 e 2: aprovar, rejeitar ou adiar. O registro das regras e das decisões é feito depois, numa etapa própria, e roda primeiro no banco local.
