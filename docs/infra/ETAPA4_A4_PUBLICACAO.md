# Etapa 4 — A4: publicação dos dados no Supabase

**Data:** 14/12/2026. **Natureza:** registro de execução. **Autorização:** A4, com o escopo do recorte `ligados`: 79.044 inserções, 18 alterações, limite de 240 s, sem candidatas pendentes e sem IUCN.

**Situação final:** **A4 concluído.**
- A publicação foi executada e conferida tabela a tabela.
- A primeira reconciliação deu falso positivo de collation. Com a correção autorizada (seção 4.1), a nova reconciliação deu **`completa: true`**.
- **R8** aprovado (seção 6) e **R8b** aprovado (seção 7).

Evidências na pasta de trabalho (EFS, fora do repositório):
- `r\r7\` (`plano.json`, `revisao.sql`, `relatorio.json`);
- `r\r7-reconciliacao\` e `r\r7-reconciliacao-2\` (`reconciliacao.json`);
- `r\r8.json`;
- `b2\final.dump.gpg` e `b2\final.dump.sha256`.

---

## 1. Estado antes da publicação

| Item | Valor |
|---|---|
| Migrações registradas | 19, todas com SHA-256 igual (`r\r5.json`) |
| Tamanho do banco | 340.784.819 bytes (325 MB) |
| Consultas longas do site | 0 |
| Trava `EXECUCAO_REMOTA_LIBERADA` | `false` |

## 2. Simulação (sem gravação)

- **Comando:** `executar-etapa.mjs simular publicacao r\r7 --lote10 ligados`.
- **Origem:** cópia temporária do banco local, dentro da pasta EFS; leitura no Supabase. Duração: 30 s.
- **Plano:** 1 transação, token `0125d3a843dc1a91bf036f089b0e71ddb81dbf8da5981009e0b5dd3526863a8f`.
- **Recorte do lote 10 (nomes do CTFB):** `ligados`, com 15.324 táxons. Nenhum lote da origem ficou fora do escopo.
- **Conferência do escopo:**
  - **inserções:** a soma das 22 tabelas dá **79.044**, igual ao previsto;
  - **alterações:** 16 em `nome_cientifico` e 2 em `especie`, total **18**, igual ao previsto;
  - **IUCN:** nenhuma tabela IUCN no plano (0 menções). O publicador recusa por código tabelas com `iucn`, `ocorrencia`, `conjunto_dados` e `revisao_conjunto`, e confere antes e depois que `publico.avaliacao_iucn` não tem leitura pública;
  - **candidatas pendentes:** nenhuma tabela ou menção no plano.

## 3. Execução

- **Abertura e fechamento da janela:**
  - trava em `true` só durante a execução; voltou a `false` num bloco `finally`, e o `git diff` do adaptador ficou vazio;
  - `SUPABASE_PUBLICACAO_URL` existiu só no ambiente do processo; nada gravado no `.env.local`.
- **Resultado:** status 0, `executado_em` 2026-12-14T18:08:25Z. Duração total, com conexão e cópia da origem: **70,1 s**, abaixo dos 240 s da transação.
- **Quantidades efetivas:** **79.044 inseridas** e **18 atualizadas**. Em todas as tabelas, `antes + inseridas = depois`.

| Tabela | Antes | Inseridas | Depois |
|---|---:|---:|---:|
| fonte | 4 | 2 | 6 |
| lote | 5 | 7 | 12 |
| arquivo_original | 5 | 7 | 12 |
| licenca_do_lote | 0 | 8 | 8 |
| avaliacao_nacional_recebida | 0 | 5.034 | 5.034 |
| nome_recebido | 168.445 | 17.601 | 186.046 |
| nome_popular_recebido | 19.017 | 3.589 | 22.606 |
| regra_nome_popular | 0 | 1 | 1 |
| decisao_regra_nome_popular | 0 | 1 | 1 |
| tratamento_nome_popular | 0 | 3 | 3 |
| nome_popular_tratado | 0 | 3 | 3 |
| decisao_tratamento_nome_popular | 0 | 3 | 3 |
| especie | 60.154 | 10.056 | 70.210 |
| nome_cientifico | 168.445 | 13.874 | 182.319 |
| associacao_por_nome_cientifico | 0 | 1.890 | 1.890 |
| correspondencia_taxonomica | 0 | 11.900 | 11.900 |
| distribuicao_declarada | 0 | 11.207 | 11.207 |
| atualizacao_referencia | 0 | 19 | 19 |
| especie_substituida | 0 | 6 | 6 |
| regra_divulgacao | 0 | 2 | 2 |
| lista_referencia | 2 | 4 | 6 |
| taxon_sensivel | 143 | 3.827 | 3.970 |
| **Total inserido** | | **79.044** | |
| nome_cientifico (alteração) | | 16 atualizadas | 182.319 |
| especie (alteração) | | 2 atualizadas | 70.210 |

Conferências finais dentro da transação:
- **Marcas nacionais gravadas:** 3.827.
- **IUCN:** `iucn_publica: false`.
- **Tamanho:** de 340.784.819 para **427.325.107 bytes** (408 MiB). O limite do publicador é de 450.000.000 bytes.

## 4. Reconciliação

- **Comando:** `executar-etapa.mjs reconciliar r\r7-reconciliacao --lote10 ligados`, só leitura nos dois lados.
- **Tabelas:** as 24 verificações (22 tabelas e os 2 grupos de alterações) estão com linhas e MD5 iguais entre origem e destino, e `faltam: 0`.
- **Views:**

| View | Origem | Destino | `igual` |
|---|---:|---:|---|
| publico.nome_popular | 21.526 | 21.526 | **false** |
| publico.busca | 182.094 | 182.094 | **false** |
| publico.classificacao_vigente | 70.210 | 70.210 | **false** |
| publico.distribuicao_declarada | 11.207 | 11.207 | true |
| publico.protecao_especie | 3.970 | 3.970 | true |
| publico.especie_substituida | 6 | 6 | true |
| publico.avaliacao_nacional | 3.833 | 3.833 | true |

Resultado: `completa: false`.

**Diagnóstico (só leitura):**
- **Como a reconciliação compara views:** `md5(string_agg(to_jsonb(v)::text, E'\n' order by …))`. O `order by` de texto segue a collation do banco: a origem (PGlite) usa `C` e o Supabase usa `en_US.UTF-8`. Quando o texto tem maiúsculas, acentos ou pontuação, as duas ordenações diferem, e o MD5 muda mesmo com o conteúdo idêntico.
- **Teste:** comparei as três views linha a linha, com as linhas ordenadas no Node (ordem independente de collation). Nas três, o MD5 é igual e não há nenhuma linha só na origem nem só no destino.
- **Conclusão:** os dados publicados e as views calculadas a partir deles são idênticos aos da origem. A divergência é um **falso positivo do método de conferência**.
- **Correção:** usar `order by t.j collate "C"` na comparação de views de `reconciliarPublicacao`. Aplicada depois de autorizada (4.1).

### 4.1 Correção e nova reconciliação

- **Código:** em `scripts/banco/publicar-dados.mjs`, a consulta de comparação de views passou a usar `string_agg(t.j, E'\n' order by t.j collate "C")`.
  - A consulta é a mesma para as sete views: vale para as três divergentes e para as quatro que já batiam.
  - Mudou só a ordem da concatenação. Nada que grava foi alterado.
- **Testes afetados**, rodados porque o código mudou: `tests/banco/etapa4-publicacao.test.mjs` e `tests/banco/fase20-adaptador.test.mjs`, com **31/31 aprovados**.
- **Nova reconciliação** (só leitura nos dois lados, `r\r7-reconciliacao-2`): 24/24 tabelas iguais e 7/7 views iguais, inclusive `nome_popular` (21.526), `busca` (182.094) e `classificacao_vigente` (70.210). Resultado: **`completa: true`**. A publicação não foi repetida.

## 5. Situação da produção

- O site em produção (commit `1203400`) responde 200 nas rotas `/`, busca por `onça-pintada`, perfil 5096, distribuição por municípios e fontes, todas em menos de 0,4 s.
- O site ainda não exibe a busca, a ficha e o mapa novos: isso depende do deploy (A5).

## 6. R8: validação completa

**Aprovado.** `validacao-remota.mjs` → `r\r8.json`, só leitura, com o código local.

| Critério | Resultado |
|---|---|
| Migrações | 19 com SHA-256 igual; nenhuma só no remoto |
| Rotas da API | 11/11 em 200: busca `tabebuia`, `cactus`, `pequi` e `Haasica`; perfil 5096; distribuição por municípios, por células e por espécie; ocorrências; território; fontes |
| "Só por município" | **420**, como esperado (antes 252) |
| Nomes populares públicos | **21.526**, como esperado (antes 18.232) |
| Espécies por referência | CTFB 10.010; Flora e Funga do Brasil 58.006; GBIF taxonomia 2.194 |
| Fontes | `ctfb` com termos de uso registrados; `flora-funga-brasil`, `gbif` e `gbif-taxonomia` |
| Ocorrências públicas | 37.959, sem mudança: a publicação não toca ocorrências |
| IUCN | `avaliacao_iucn` sem leitura pública (única view de `publico` sem `SELECT`) |
| Papel do site | `bemtevi_site` em sessão somente leitura, sem escrita em nenhum objeto, sem `BYPASSRLS`, recusado em `protegido` (42501) |
| `anon` / `authenticated` | 0 objetos com leitura |
| RLS | 32/32 tabelas de `protegido` |
| Auditoria da amostra | 18 itens, 0 erros |
| Índice de busca | 396.690 linhas em 6.407 ms: as três condições do D1 cumpridas |
| Tamanho | 352 MB na medição do R8 (427 MB logo depois da transação; a diferença é espaço liberado pelo PostgreSQL depois da reconstrução do índice) |

**Busca `onça-pintada` → *Panthera onca*:**
- `GET /api/v1/especies?q=onça-pintada`: status 200 e **um único resultado**, *Panthera onca* (Linnaeus, 1758), id 63133, Felidae, fauna, sensível.
- A busca encontrou "Onça-pintada" como nome popular, por correspondência exata (`tipo_encontrado: popular`, `correspondencia: exata`), com origem do nome no CTFB v1.59.
- **Procedência taxonômica:** a classificação vigente é a do CTFB (Catálogo Taxonômico da Fauna do Brasil, JBRJ), versão v1.59. O nome está aceito, no ranque de espécie, com a classificação Animalia › Chordata › Mammalia › Carnivora › Felidae › *Panthera*. Licença CC-BY-4.0, DOI 10.15468/c4cauy, termos conferidos em 04/12/2026.
- **Procedência do nome popular:** "Onça-pintada", em pt, é dado **original**, sem tratamento, igual ao nome recebido. Vem do lote 10 (CTFB v1.59), com licença CC-BY-4.0 e citação "Brazilian Zoology Group (2026). Catálogo Taxonômico da Fauna do Brasil. Version 1.59…". O perfil lista 7 nomes populares, entre eles "Onça-verdadeira", com a mesma procedência.

## 7. R8b: backup final cifrado

**Aprovado.**
- **Geração:** `pg_dump --format=custom` dos schemas `protegido`, `publico` e `supabase_migrations`, cifrado no fluxo (`gpg --symmetric --cipher-algo AES256 --no-symkey-cache`). O dump nunca existiu em claro no disco.
- **Arquivo:** `b2\final.dump.gpg`, com **32.036.740 bytes**. SHA-256 do arquivo cifrado: `2b10292bdcca2389e637cba7e7f93041baba4cf2c454215febc90d8237c969dc`.
- **Integridade:** o SHA-256 do dump em claro, calculado no fluxo do `pg_dump`, é `a202e9e1ef2ce9448185ea97ef7bf6af1a5d96609ea6dddaf90333835b777e23`. A **decifração integral** do arquivo, com a frase do gerenciador e sem cache, terminou com status 0 e deu **o mesmo SHA-256**.
- **Legibilidade:** o `pg_restore --list` leu **418 entradas** no índice. O backup de antes das migrações tinha 238.
- **Segredos:**
  - frase-senha digitada só no Pinentry;
  - senha do banco só no ambiente do processo;
  - nenhum segredo em arquivo, relatório ou log;
  - cache do `gpg-agent` apagado no fim.
- **Backups anteriores:** mantidos (`bemtevi.dump.gpg`, `bemtevi.dump.gpg.invalido` e `b1.tar.gpg`).

## 8. Ressalvas e pendências

1. **Incidente de codificação, corrigido.** Para mudar a trava na execução do A4, usei `Get-Content`/`Set-Content` do PowerShell 5.1. O arquivo `scripts/banco/adaptador-remoto.mjs` foi lido como ANSI e regravado como UTF-8 com BOM, o que corrompeu os acentos de comentários, mensagens e textos.
   - O arquivo **não é versionado** (`??`). Por isso o "`git diff` vazio" citado nos relatórios do A3 e do A4 não servia de prova. No A3, a troca foi feita com `sed`, que não altera os bytes, e não houve dano.
   - **Efeito nos dados:** nenhum. O token do A4 veio da simulação, feita antes da corrupção; a execução só confere o SHA-256 do texto já gravado; quem gravou foi `publicar-dados.mjs`, que não foi afetado; e a reconciliação confirmou os dados.
   - **Correção:** inversão exata (UTF-8 → bytes Windows-1252), conferida como UTF-8 válido, sem BOM e sem acentos corrompidos. Os testes deram 31/31, inclusive os 2 que tinham falhado por causa disso.
   - A cópia corrompida ficou em `tmp\adaptador-remoto.corrompido.mjs`, na pasta de trabalho.
   - **Regra para as próximas janelas:** mudar a trava só com `sed`, no Git Bash.
2. **Tamanho:** 352 MB no R8, com pico de 427 MB durante a transação. Uma carga nova precisa caber, inclusive no pico, abaixo dos 500 MB do plano Free.
3. **Nome popular exibido na busca:** o resultado de `onça-pintada` mostra "Onça-pintada" como nome encontrado, mas "Canguçu" como nome popular principal (`nome_popular`). É uma questão de exibição, para avaliar depois; não afeta os dados nem a procedência.
4. **Pendências S1 e S2** (`ROTEIRO_FINAL_PUBLICACAO.md`, seção 7) continuam adiadas.
5. **A5** (commit, push e deploy) depende de nova autorização. O site em produção (`1203400`) já lê os dados novos, mas a nova interface (busca, ficha, mapa e Assistente) só entra com o deploy.
