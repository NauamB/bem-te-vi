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

Os parâmetros são validados **antes** de qualquer consulta. Hoje, sem `BANCO_LEITURA_URL` em produção, toda
consulta válida responde 503.

## Rotas

| Rota | Parâmetros | Devolve | Natureza |
|---|---|---|---|
| `GET /api/v1/especies` | `q` (obrigatório, mínimo 3 letras; busca por início do nome, sem acento nem maiúsculas), `grupo` (`flora`, `fauna`, `fungos`, `outros`), `limite` (1–50, padrão 20), `apos` (cursor) | espécies com o nome encontrado (científico, sinônimo ou popular), grupo, família, `sensivel` e registros públicos | tratado, derivado |
| `GET /api/v1/especies/{id}` | — | classificação, nomes científicos e populares, distribuição, perfil e a referência taxonômica (Flora e Funga ou GBIF Backbone, provisória), com aviso para espécie sensível | original, tratado, derivado |
| `GET /api/v1/ocorrencias` | `especie`, `grupo`, `municipio` (código IBGE de 7 dígitos), `ano_de`, `ano_ate`, `conjunto`, `limite` (1–100, padrão 50), `apos` | registros públicos: espécie, nome recebido, ano, data (não sensíveis), município, `protecao`, célula (`id` e limites em graus), licença, conjunto e link de origem (não sensíveis) | tratado, derivado |
| `GET /api/v1/distribuicao/celulas` | mesmos filtros de ocorrências | GeoJSON com uma feição por célula de 0,1° (registros e espécies) e `registros_so_por_municipio` | derivado |
| `GET /api/v1/distribuicao/municipios` | mesmos filtros | contagem por município, inclusive dos sensíveis, e `registros_sem_municipio` | derivado |
| `GET /api/v1/territorio/municipios` | — | GeoJSON da malha municipal simplificada (0,005°), só para desenho | derivado |
| `GET /api/v1/indicadores` | — | totais da camada pública: registros, espécies, municípios, conjuntos, por grupo, por licença e anos | derivado |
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

## Dependências no banco

- **Migração 8** (`20261118120000_views_geograficas_da_api.sql`): views `publico.ocorrencia_celula` e
  `publico.municipio_mapa`. **Sem ela, as rotas de ocorrências, células, municípios, malha, indicadores e fontes
  falham.**
- **Papel de login do site:** membro de `bemtevi_leitura`. Ainda não existe; ver
  `docs/operacao/PUBLICACAO_DE_OCORRENCIAS.md`.

## Testes

- `tests/banco/api.test.mjs`: as 8 rotas sobre dados sintéticos, lidas como `bemtevi_leitura`. Cobre:
  - metadados;
  - só conjuntos aprovados;
  - ausência de coordenadas;
  - paginação e filtros;
  - erros 400, 404, 503 e 500.
- `tests/banco/acesso-codigo.test.mjs`: regras de acesso ao banco conferidas no código.
- `tests/e2e/api.spec.ts`: o servidor Next.js sem banco (400, 503, 405, 404 e cabeçalhos).
