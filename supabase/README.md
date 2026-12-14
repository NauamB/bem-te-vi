# Banco de dados do Bem-te-vi

PostgreSQL + PostGIS. Modelo e decisões: `docs/arquitetura/ADR-0001-arquitetura-do-piloto.md`.

**Situação (09/12/2026; estado remoto = último conhecido, de 02/12, não reconferido):**
- **Supabase** (`bem-te-vi`, Free, `sa-east-1`):
  - migrações 1 a 8 aplicadas; **9 a 19 não aplicadas** (o código atual exige 1 a 17 para a busca e o perfil);
  - referências (malha municipal do IBGE 2025, Flora e Funga do Brasil v393.433) e ocorrências de 18/11/2026 (Cenário B,
    só conjuntos aprovados): 119 conjuntos, 37.959 registros públicos (flora 27.495, fauna 10.464); 268 MB de 500 MB;
  - papel de login do site `bemtevi_site` (só herda `bemtevi_leitura`, somente leitura).
- **Banco local:** arquivo completo (originais, rejeitados e pendentes), com as migrações 1 a 19 e os lotes 1 a 12.
- **Preparação da atualização remota (Etapa 4, só local):** sequência 9 → 19 e publicação do bloco C ensaiadas no
  PostgreSQL descartável; plano em `docs/operacao/PLANO_OPERACIONAL.md`; relatório em
  `docs/infra/ETAPA4_PREPARACAO_LOCAL.md`. Nada remoto autorizado.
- **Publicação:** escrita remota bloqueada no código (`EXECUCAO_REMOTA_LIBERADA = false` no adaptador;
  `PUBLICACAO_REMOTA_LIBERADA = false` no publicador de ocorrências).

## Estrutura

| Schema | Conteúdo | Quem acessa |
|---|---|---|
| `protegido` | Todas as tabelas, inclusive coordenadas precisas e originais verbatim | Só o dono (ingestão). RLS sem políticas em todas as tabelas |
| `publico` | Só views, **sem coordenada precisa** | Papel `bemtevi_leitura` (site) |

Principais tabelas de `protegido`:

| Grupo | Tabelas |
|---|---|
| Proveniência | `fonte`, `conjunto_dados`, `lote`, `arquivo_original`, `revisao_conjunto` |
| Dado original | `ocorrencia_recebida` (inclusive os registros rejeitados), `nome_recebido` |
| Taxonomia | `especie`, `nome_cientifico` (aceitos e sinônimos) |
| Território | `uf`, `municipio` (código IBGE de 7 dígitos, SIRGAS 2000) |
| Ocorrências | `ocorrencia` (ponto preciso), `ocorrencia_municipio` (derivado) |
| Proteção | `lista_referencia`, `taxon_sensivel`, `politica_protecao` |

Views de `publico` (13): `busca`, `conjunto_dados`, `distribuicao`, `especie`, `fonte`, `lote`, `municipio`, `municipio_mapa`, `nome_cientifico`, `nome_popular`, `ocorrencia`, `ocorrencia_celula`, `perfil`.

**Proteção de coordenadas (estado atual):**
- **toda** ocorrência pública aparece como a célula de 0,1° (cerca de 11 km) que a contém;
- espécies da lista de sensíveis e registros generalizados ou retidos na fonte aparecem só com o município, sem link para o registro individual;
- só entram conjuntos de dados cuja revisão mais recente é "aprovado";
- maior precisão só depois da validação da política, e por nova migração.

## Executar localmente

Não há Docker, servidor PostgreSQL nem conta externa envolvidos. Os testes usam o **PGlite** (`@electric-sql/pglite` com `@electric-sql/pglite-postgis`): PostgreSQL 18.6 com PostGIS 3.6.2, compilado para WebAssembly e rodando em memória.

```bash
npm ci
npm run territorio:baixar   # baixa a malha oficial do IBGE e confere o SHA-256 (necessário para os testes de território)
npm run test:banco          # testes em bancos novos, em memória
```

O `test:banco` cria bancos vazios em memória, emula os papéis `anon` e `authenticated` do Supabase e aplica todas as migrações. Depois roda:
- os testes de migração, integridade, permissões e proteção, com os **dados sintéticos** de `tests/banco/fixtures/sinteticos.sql`;
- os testes de território, com a **malha oficial** baixada.

Os bancos são descartados no fim. A CI roda os mesmos comandos.

### Banco local persistente

```bash
npm run banco:local           # cria ou atualiza dados/banco-local/ (migrações pendentes) e mostra o estado
npm run territorio:carregar   # carrega a malha do IBGE no banco local (uma vez; repetir não duplica)
```

- `dados/banco-local/` e `dados/originais/` são ignorados pelo Git.
- Cada migração aplicada fica registrada, com SHA-256, em `bemtevi_local.migracao`. Uma migração editada depois de aplicada é recusada.

### Repetir a importação da malha do IBGE

1. O manifesto versionado `dados/referencias/ibge-malha-municipal-2025.json` registra a origem de cada arquivo:
   - URL oficial;
   - tamanho e SHA-256;
   - `Last-Modified` do servidor;
   - data de obtenção;
   - condições de uso conhecidas.
2. `npm run territorio:baixar` baixa os ZIPs para `dados/originais/ibge/malha-municipal-2025/` e confere tamanho e SHA-256. **Se o IBGE republicar o arquivo, o hash diverge e o processo para.** Nesse caso, a nova versão exige revisão e manifesto novo; não se atualiza o hash às cegas.
3. `npm run territorio:carregar` valida antes de gravar e grava num único lote, que é desfeito por inteiro se algo falhar:
   - **atributos:** 142 registros, sem apagados; códigos de 7 dígitos iniciados por 51 e únicos; nome, UF e área presentes; anéis fechados; `.prj` em SIRGAS 2000; `.cpg` em UTF-8;
   - **geometrias:** montadas no PostGIS com `ST_BuildArea`, sem nenhuma correção; precisam ser válidas e estar em EPSG:4674;
   - **áreas:** cada município confere com o `AREA_KM2` oficial (tolerância de 0,5%);
   - **cobertura:** soma das áreas = área da união = área da UF (tolerância de 1 km²), e nenhum município com ponto interno fora da UF.
4. O lote registra fonte, edição, os dois arquivos com SHA-256 e o relatório da validação (`protegido.lote.relatorio`).

**Limitações do PGlite:**
- não tem `ST_AsMVT`, porque o build não inclui `protobuf-c`. O piloto usa GeoJSON de células (ADR-0001, seção 13.2);
- `ST_Difference` e `ST_Intersection` entre multipolígonos muito grandes **devolvem zero linhas sem erro**. Por isso as validações usam áreas e exigem exatamente uma linha por consulta (ADR-0001, seção 13.3).


## Fontes e comandos da Fase 11.3

```bash
npm run taxonomia:baixar          # Flora e Funga (DwC-A versionado do IPT do JBRJ; confere SHA-256)
npm run taxonomia:carregar        # nomes, sinônimos, espécies, nomes populares, distribuição em MT e perfil
npm run gbif -- avaliar flora     # contagens prévias na API pública (também: fauna)
npm run gbif -- solicitar flora   # pede o download oficial (exige GBIF_USUARIO e GBIF_SENHA no .env.local)
npm run gbif -- situacao <chave>  # acompanha o pedido; mostra o DOI
npm run gbif -- baixar <chave>    # baixa o ZIP e registra SHA-256 e DOI em dados/referencias/gbif-downloads.json
npm run gbif -- carregar <chave>  # valida, concilia e carrega no banco local
npm run gbif -- pendentes         # conjuntos de dados aguardando revisão humana (CC BY-NC ou termos adicionais)
npm run gbif -- revisar --conjunto <datasetKey> --decisao aprovado --revisor "<nome>" --licenca CC-BY-NC-4.0   --condicoes "<termos lidos>" --atribuicao "<crédito exigido>" --justificativa "<motivo>"
npm run banco:remoto -- inspecionar   # Supabase: só leitura (exige SUPABASE_DB_URL no .env.local)
```

Os comandos que acessam a rede usam `--use-system-ca`, para confiar nos certificados do sistema operacional (redes com inspeção TLS institucional). A verificação TLS **nunca** é desligada.

## Aplicar no Supabase

As migrações são aplicadas pelas ferramentas do projeto, nunca pelo painel. A credencial administrativa
(`SUPABASE_DB_URL`) fica só no `.env.local` da máquina do proprietário.

```bash
npm run banco:remoto -- inspecionar   # só leitura: versão, extensões, migrações registradas, tamanho
npm run banco:remoto -- migrar        # aplica, em ordem e cada uma numa transação, as migrações ainda não registradas
npm run banco:remoto -- validar       # só leitura: estrutura remota × migrações locais e testes de permissão
```

- **Publicação das ocorrências, sincronização de revisões, papel de login do site e variável da Vercel:** a
  sequência completa, com validações, está em `docs/operacao/PUBLICACAO_DE_OCORRENCIAS.md`.
- **Papel do site:** o site usa um papel de login próprio (`bemtevi_site`), membro de `bemtevi_leitura`.
  `bemtevi_leitura` continua sem login.
- **Data API:** `protegido` e `publico` **não** devem estar expostos na Data API (Configurações → API →
  *Exposed schemas*).

A chave secreta do Supabase (`service_role` / `sb_secret_…`) não é usada pelo site.
