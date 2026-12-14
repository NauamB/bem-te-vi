# API pública v1

Fase 11.5.1. Oito rotas **GET** em `/api/v1`, só leitura, sem autenticação. Elas servem o site e qualquer
reutilizador dos dados.

| Peça | Arquivo |
|---|---|
| Rotas (só repassam a chamada) | `app/api/v1/**/route.ts` |
| Validação, metadados e erros | `lib/api/v1.ts`, `lib/api/parametros.ts`, `lib/api/resposta.ts` |
| Consultas (só views de `publico`) | `lib/modulos/**` |
| Conexão de leitura (exclusiva do servidor) | `lib/banco/leitura.ts` |

## Garantias

- **Só a camada pública.** A API só lê views de `publico`, com o papel de leitura do site, numa transação
  `READ ONLY` com tempo máximo de 8 s.
  - O banco recusa qualquer acesso a `protegido`.
  - O teste estático `tests/banco/acesso-codigo.test.mjs` impede que o código do site cite esse schema.
- **Nunca coordenada precisa.**
  - Cada registro aparece na célula de 0,1° (cerca de 11 km) que o contém.
  - Registros sensíveis (espécie ameaçada ou listada, generalização ou retenção na fonte) aparecem só no
    município, sem célula, sem data exata e sem link do registro.
- **Só conjuntos de dados aprovados:** a revisão vigente precisa ser "aprovado". Pendentes, suspensos e
  rejeitados não aparecem.
- **Metadados obrigatórios:** toda resposta `200` traz `metadados.natureza` (de `types/informacao.ts`),
  `fontes`, `licencas`, `descricao`, `aviso` e `gerado_em`.
- **Credenciais:**
  - `BANCO_LEITURA_URL` é variável de servidor, nunca `NEXT_PUBLIC_`;
  - a conexão recusa os usuários `postgres`, `service_role`, `supabase_admin` e `authenticator`;
  - o TLS é verificado pela raiz do Supabase.

## Respostas e erros

| Situação | Status | Corpo | `Cache-Control` |
|---|---|---|---|
| Sucesso | 200 | `{ dados, paginacao?, metadados }` | `public, s-maxage=3600, stale-while-revalidate=86400` |
| Parâmetro inválido, desconhecido ou repetido | 400 | `{ erro: { codigo: "parametro_invalido", mensagem, parametro } }` | `no-store` |
| Espécie inexistente | 404 | `{ erro: { codigo: "nao_encontrado", … } }` | `no-store` |
| Banco não configurado ou fora do ar | 503 | `{ erro: { codigo: "banco_indisponivel", … } }` | `no-store` |
| Erro inesperado | 500 | `{ erro: { codigo: "erro_interno", … } }`, sem detalhes internos | `no-store` |
| Outro método HTTP | 405 | — | — |

Os parâmetros são validados **antes** de qualquer consulta. Em 18/11/2026, `BANCO_LEITURA_URL` está configurada
só no `.env.local` local. Em produção (Vercel) ainda não, e lá toda consulta válida responde 503.

## Rotas

| Rota | Parâmetros | Devolve | Natureza |
|---|---|---|---|
| `GET /api/v1/especies` | `q` (obrigatório, mínimo 3 letras depois da normalização; busca pelo início de qualquer palavra do nome, sem acento nem maiúsculas, com hífen, espaço, sublinhado, barra e ponto equivalentes; ordem: correspondência exata, início do nome, início de outra palavra; depois o tipo do nome encontrado (científico aceito, popular, sinônimo); depois espécies com registro público antes das sem registro (presença, nunca quantidade); depois nome científico), `grupo` (`flora`, `fauna`, `fungos`, `outros`), `limite` (1–50, padrão 20), `apos` (cursor) | espécies com o nome encontrado (científico, sinônimo ou popular), `correspondencia` (`exata`, `inicio` ou `palavra`), autoria do nome aceito (distingue homônimos), grupo, família (como recebida; "NA" é campo sem valor na referência), `sensivel` e registros públicos; `nome_popular` (um nome popular documentado da espécie, português primeiro, com `idioma`, `fonte` e `licenca`, ou `null`: só da associação registrada em `publico.nome_popular`, nunca por semelhança); `total` de espécies encontradas (só na primeira página; `null` nas seguintes); `nomes_populares_por_grupo` (espécies com nome popular no índice, por grupo; só quando nada é encontrado ou há filtro de grupo) | tratado, derivado |
| `GET /api/v1/especies/{id}` | — | classificação, nomes científicos e populares (cada nome popular com `idioma_iso`, `nome_recebido`, `natureza` (`original` ou `tratado`), `tratamento` (`null` para nome original; para nome tratado: tipos, espécime-testemunho, anotação linguística, idioma e região recebidos, justificativa, fonte documental, link e data da decisão) e `proveniencia`: lote, fonte, versão, licença, citação, `taxon_id_fonte` e `metodo_associacao` (`taxon_id_aceito`, `taxon_id_sinonimo` ou `taxon_id_infraespecifico`, pelo taxonID da própria referência; `binomio_identico_aceito_unico`, nomes do Catálogo Taxonômico da Fauna do Brasil associados pelo nome científico idêntico, migração 18); nomes com regra de exclusão aprovada não aparecem; com tratamento aprovado, `nome`, `idioma` e `regiao_do_nome` são os tratados e o original fica em `nome_recebido`), distribuição, perfil, `conservacao` (`fontes_carregadas`; `global`: categoria da IUCN atribuída pelo GBIF, uma linha por categoria com `registros` e `concordancia`, ano e identificador da avaliação nulos; `nacional`: listas oficiais do MMA de 2026 com `ato_normativo`, `ato_publicado_em`, `taxon_avaliado` e `metodo_associacao`) e a referência taxonômica (Flora e Funga ou GBIF Backbone, provisória), com aviso para espécie sensível | original, tratado, derivado |
| `GET /api/v1/ocorrencias` | `especie`, `grupo`, `municipio` (código IBGE de 7 dígitos), `ano_de`, `ano_ate`, `conjunto`, `limite` (1–100, padrão 50), `apos` | registros públicos: espécie, nome recebido, ano, data (não sensíveis), município, `protecao`, célula (`id` e limites em graus), licença, conjunto e link de origem (não sensíveis) | tratado, derivado |
| `GET /api/v1/distribuicao/celulas` | mesmos filtros de ocorrências | GeoJSON com uma feição por célula de 0,1° (registros e espécies) e `registros_so_por_municipio` | derivado |
| `GET /api/v1/distribuicao/municipios` | mesmos filtros | contagem por município, inclusive dos sensíveis, e `registros_sem_municipio` | derivado |
| `GET /api/v1/territorio/municipios` | — | GeoJSON da malha municipal simplificada (0,005°), só para desenho | derivado |
| `GET /api/v1/indicadores` | — | totais da camada pública: registros, espécies, municípios, conjuntos, por grupo, por licença e anos; `por_ano` (ano do evento × grupo) e `registros_sem_ano` | derivado |
| `GET /api/v1/fontes` | — | conjuntos aprovados (publicador, licença confirmada, citação, registros públicos), fontes e downloads (DOI) | original |

**Paginação:** o cursor `apos` é opaco. Para obter a página seguinte, envie o valor de
`paginacao.proximo`; quando ele vier `null`, não há mais páginas.

**Exemplo:**

```
GET /api/v1/ocorrencias?especie=123&limite=2
→ 200 { "dados": { "ocorrencias": [ { "id": 4, "protecao": "celula_0_1_grau",
         "celula": { "id": "-561_-154", "limites": [-56.1, -15.4, -56, -15.3] }, "licenca": "CC-BY-4.0", … } ] },
        "paginacao": { "limite": 2, "proximo": "…" },
        "metadados": { "natureza": ["normalizado", "derivado"], "fontes": [ … ], "licencas": ["CC-BY-4.0"], … } }
```

### Campos da Etapa 3 (07/12/2026; dependem da migração 19)

Acrescentados sem mudar os campos anteriores. Onde a migração 19 (`20261207120000_referencia_fauna_e_divulgacao.sql`) não existe (hoje, o Supabase), `classificacao_vigente` e `substituicao` saem `null`, e `distribuicao_declarada` e `protecao` saem vazias: a API confere a view uma vez e não as consulta.

| Rota | Campo | Conteúdo |
|---|---|---|
| `/api/v1/especies` | `origem_nome` | `{ fonte, versao }`: fonte do nome popular encontrado ou referência da espécie (nome científico e sinônimo) |
| `/api/v1/especies/{id}` | `especie.classificacao_vigente` | classificação a mostrar: nome, autoria, reino a gênero, `referencia` (`ctfb`, `flora-funga-brasil` ou `gbif-taxonomia`), versão, `taxon_id`, `provisoria` (GBIF sem correspondência exata no CTFB), `familia_na_referencia_anterior` |
| | `especie.distribuicao_declarada` | `[{ uf, estabelecimento, natureza: "declarada", fonte, fonte_nome, versao_fonte, licenca }]`: declaração do catálogo, **nunca** registro (não entra nas contagens nem no mapa) |
| | `especie.protecao` | `[{ escopo, categoria_nacional, fonte, versao_fonte, ato_normativo, data_ato, regra_versao, nivel_divulgacao }]`: motivo da divulgação só por município. Escopo `global` **sem categoria** (IUCN não redistribuída) |
| | `especie.substituicao` | `{ substituta_id, substituta_nome, fonte, fonte_nome, versao_fonte }` quando o nome aceito passou a sinônimo numa versão nova da referência; senão `null` |

## Dependências no banco

- **Migração 8** (`20261118120000_views_geograficas_da_api.sql`): views `publico.ocorrencia_celula` e
  `publico.municipio_mapa`. As rotas de ocorrências, células, municípios, malha, indicadores e fontes dependem
  delas. **Aplicada** no banco local e no Supabase em 18/11/2026.
- **Migração 9** (`20261118180000_leitura_sem_schema_extensions.sql`): retira de `bemtevi_leitura` o `USAGE` no
  schema `extensions`. Nenhuma rota depende dele. Aplicada no banco local em 23/11/2026; no Supabase, pendente
  (ver `docs/operacao/PUBLICACAO_DE_OCORRENCIAS.md`).
- **Papel de login do site:** `bemtevi_site`, membro de `bemtevi_leitura` (só herda; sem concessão direta).
  **Criado** em 18/11/2026; ver `docs/operacao/PUBLICACAO_DE_OCORRENCIAS.md`.
- **Pooler em modo transação (porta 6543):** toda consulta roda em `sql.begin("read only", …)`, dentro de
  `consultarPublico`. Consultas soltas enfileiradas na mesma conexão travam no pooler. Não crie outro caminho de
  acesso ao banco.

## Situação com os dados reais (18/11/2026)

Servidor local ligado ao Supabase pela `BANCO_LEITURA_URL`; as 8 rotas responderam com dados reais
(35 de 35 verificações).
- **Totais:** 37.959 registros públicos, 5.346 espécies, 137 municípios com registros, 119 conjuntos.
- **Grupos:** flora 27.495 registros e fauna 10.464.
- **Proteção:** 252 registros só por município (sensíveis); 1.830 células de 0,1°.
- **Tempos:** as rotas de distribuição e malha levam de 0,9 a 1,5 s sem cache; com cache, a CDN responde por 1 h.

## Limitações conhecidas dos dados

- **Nomes populares da fauna:** a referência taxonômica da fauna (taxonomia do GBIF, lote 5) não traz nomes
  populares.
  - A busca por nome popular cobre hoje só flora (7.640 espécies) e fungos (86), vindos da Flora e Funga do
    Brasil.
  - Espécies de fauna são encontradas pelo nome científico (ex.: "Astyanax"). Uma busca como "onça" volta vazia
    porque esse nome não existe na base, não porque a espécie não ocorra em Mato Grosso.
- **Espécie não conciliada:** 11.415 registros públicos (cerca de 30%) não estão ligados a uma espécie da
  referência. Eles contam no total de registros, mas não nas contagens de espécies (`registros_sem_especie` em
  `/api/v1/indicadores`).
- **Ausência de registro não é ausência da espécie:** só entram registros de conjuntos de dados aprovados.

## Testes

- `tests/banco/api.test.mjs`: as 8 rotas sobre dados sintéticos, lidas como `bemtevi_leitura`. Cobre:
  - metadados;
  - só conjuntos aprovados;
  - ausência de coordenadas;
  - paginação e filtros;
  - erros 400, 404, 503 e 500.
- `tests/banco/acesso-codigo.test.mjs`: regras de acesso ao banco conferidas no código.
- `tests/e2e/api.spec.ts`: o servidor Next.js sem banco (400, 503, 405, 404 e cabeçalhos).
