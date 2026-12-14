# Resultado da validação remota (Fase 20.1)

## Execução de 02/12/2026, com a nova rede: concluída

**Parecer: INCONCLUSIVO.**
- O banco remoto está íntegro e coincide com o local em tudo o que pôde ser comparado. Os critérios 1, 2, 3 e 6 foram atendidos; o 5, por amostragem.
- O critério 4, a auditoria completa, **não pôde ser executado**: o perfil e a busca dependem de migrações ainda não aplicadas.
- O código atual, publicado contra esse banco, **quebraria a busca e o perfil** (HTTP 500).

Nada foi escrito, migrado ou alterado no Supabase.

### Segurança, antes de conectar
- `SUPABASE_DB_URL` está preenchida e é válida: usuário administrativo, porta 5432. `BANCO_LEITURA_URL` é do papel `bemtevi_site`, porta 6543, com senha distinta da administrativa.
- `.env.local` é ignorado pelo Git, não é rastreado e não tem histórico.
- Em 236 arquivos versionados ou versionáveis: nenhuma senha atual, nenhuma URL com senha, nenhuma chave. A senha antiga, por valor, não foi verificada porque `.env.local.txt` não foi lido, mas o padrão genérico de URL com senha não encontrou nada.
- Revisão do código: a credencial administrativa entra só em `inspecionar()` e na leitura do catálogo, dentro de `BEGIN READ ONLY`, sem `SET ROLE` e sem escrita. Os dados passam pelo papel do site.

### Conexões
- TLS do PostgreSQL concluído e certificado validado pela raiz do Supabase (TLS 1.3) nas portas **5432** e **6543**.
- As duas conexões autenticaram. O papel do site entrou como `bemtevi_site` com `transaction_read_only = on`.

### Migrações (registro `supabase_migrations.schema_migrations` × arquivos locais)

| Situação | Migrações |
|---|---|
| Aplicadas, **SHA-256 idêntico ao local** | 1 a 8: `20261116180000` a `20261118120000` |
| **Ausentes** | 9 `20261118180000_leitura_sem_schema_extensions`, 10 `20261130120000_indice_de_busca_por_palavras`, 11 `20261130130000_regras_de_nome_popular`, 12 `20261130140000_proveniencia_do_nome_popular`, 13 `20261201120000_tratamento_de_nome_popular`, 14 `20261201130000_nome_popular_efetivo`, 15 `20261201140000_categoria_iucn_publica`, 16 `20261201150000_listas_nacionais_de_ameacadas` |
| Só no remoto | nenhuma |

### Schemas, objetos e permissões
- **Servidor:** PostgreSQL 17.11, PostGIS 3.3.7 (schema `extensions`), 268 MB, nenhum bucket de armazenamento.
- **Objetos:** `protegido` com 19 tabelas, todas com RLS; `publico` com 13 views, as mesmas listadas em `supabase/README.md`.
- **`bemtevi_leitura`:** SELECT nas 13 views de `publico`, nenhum privilégio de escrita, nenhum acesso a `protegido`, sem CREATE em nenhum schema.
- **`bemtevi_site`:** pode entrar (login), não é superusuário, não ignora RLS e só herda `bemtevi_leitura`. `SELECT` em `protegido.especie` foi **negado** (42501), como esperado.
- **`anon` e `authenticated`:** SELECT em 0 objetos.
- **Esperado, pela migração 9 ausente:** `bemtevi_leitura`, `bemtevi_site`, `anon` e `authenticated` ainda têm `USAGE` no schema `extensions`. A migração 9 revoga isso para `bemtevi_leitura`.

### Views exigidas pelo código atual
Numeração conferida pelos nomes dos arquivos em 02/12/2026.

- **Faltam no remoto:**
  - `publico.busca_palavra` (migração 10, `20261130120000`);
  - `publico.avaliacao_iucn` (migração **15**, `20261201140000_categoria_iucn_publica`, que **não** deve ser aplicada sem decisão sobre a licença);
  - `publico.avaliacao_nacional` (migração **16**, `20261201150000`).
- `publico.nome_popular` existe, mas só com `especie_id, nome, idioma, regiao_do_nome`. As colunas de proveniência, natureza e tratamento vêm das migrações 12 (`20261130140000`) e **14** (`20261201130000_nome_popular_efetivo`), que dependem da 11 e da 13.

**Correção de documentos anteriores.** `VALIDACAO_REMOTA.md`, `PENDENCIAS_BANCO.md` e `AUDITORIA_LICENCAS.md` (Fase 19) chamam a migração da IUCN de "14" e a das listas do MMA de "15 e 16". O certo é **IUCN = 15** e **MMA = 16**. A 14 é `nome_popular_efetivo`. A instrução "aplicar 9 a 13, 15 e 16; a 14 só com decisão sobre a IUCN" está **errada**: seguida ao pé da letra, aplicaria a IUCN e deixaria de fora os nomes populares efetivos.

**Dependência.** A migração 16 (MMA) usa `protegido.nome_categoria_conservacao` e o papel de fonte `conservacao`, ambos criados na 15, que também cria `publico.avaliacao_iucn`. Não é possível aplicar a 16 sem a 15. Publicar as listas do MMA sem expor a categoria IUCN exige uma decisão:
- aplicar a 15 e manter `PUBLICAR_CATEGORIA_IUCN` desligado. A view existiria, legível pelo papel do site, mas o site não a consulta;
- ou criar uma migração nova que separe a função e o papel da view da IUCN.

### Contagens (papel do site) × banco local

| Dado | Remoto | Local | Situação |
|---|---|---|---|
| Ocorrências públicas | 37.959 | 37.959 | igual |
| Sem espécie | 11.415 | 11.415 | igual |
| Por licença | CC BY 36.158; CC0 1.801; **CC BY-NC 0** | igual | igual |
| Só por município | 252 | 252 | igual |
| Por grupo | flora 27.495; fauna 10.464 | igual ao `supabase/README.md` | igual |
| Espécies | Flora e Funga 57.960; GBIF 2.194 | igual | igual |
| Conjuntos publicados | CC BY 102; CC0 17 | igual | igual |
| Municípios na malha | 142 | 142 | igual |
| Lotes | 1 a 5: mesmas versões e DOIs | 1 a 9 | igual. Os lotes 6 a 9 (MMA) só existem no local |
| Fontes | 4 | 5 (inclui o MMA) | esperado |
| Nomes populares | 18.232 | 18.163 | **esperado:** a diferença de 69 vem das regras de exclusão e dos tratamentos (migrações 11 a 14) |

### Rotas da API (funções de `lib/api/v1.ts` com o papel do site, 3 repetições)

Os tempos incluem a latência da rede até São Paulo.

| Rota | Status | Tempo (ms) |
|---|---|---|
| `/api/v1/especies?q=tabebuia`, `cactus`, `pequi`, `Haasica` | **500**: `relation "publico.busca_palavra" does not exist` | 267–403 |
| `/api/v1/especies/5096` | **500**: `column "idioma_iso" does not exist` | 692–1.011 |
| `/api/v1/distribuicao/municipios` | 200 | 863–1.298 |
| `/api/v1/distribuicao/celulas` | 200 | 1.248–1.892 |
| `/api/v1/distribuicao/municipios?especie=5096` | 200 | 725–821 |
| `/api/v1/ocorrencias?especie=5096` | 200 | 793–825 |
| `/api/v1/territorio/municipios` | 200 | 956–1.624 |
| `/api/v1/fontes` | 200 | 682–1.054 |

Os 500 são **incompatibilidade entre o código e o schema**, por migrações ausentes. Não são falha de conexão nem do banco.

### Amostra de 18 espécies
- **Ids conferidos pelo nome:** os 18 batem com o local, inclusive os 4 sensíveis e os dois homônimos *Acestrorhynchus microlepis*.
- **Auditoria completa (`consistencia.mjs`):** não executada. Ela começa pelo perfil, que responde 500.
- **Comparação parcial, só leitura,** pelas rotas que funcionam (municípios, células e lista de registros), feita por script temporário fora do projeto:
  - **0 divergências** entre local e remoto: mesmos ids de registro, municípios, células e licenças;
  - **0 inconsistências** no remoto: a soma por município, a soma por célula e a lista de registros coincidem;
  - **proteção respeitada:** os registros só por município não têm link, data exata nem célula.

### O que não foi verificado, e por quê
1. **Busca e perfil, auditoria completa e fatos do Assistente:** dependem das migrações 10 a 14 e 16, e a 16 depende da 15.
2. **Desempenho da busca no Supabase:** a rota falha antes de consultar.
3. **`POST /api/assistente` e endpoints por HTTP no `next start`:** não executados. O serviço lê o perfil, que falha; as rotas de dados foram testadas pelas mesmas funções do site.
4. **Senha antiga por valor nos arquivos:** só seria possível lendo `.env.local.txt`, o que foi vetado.

## Tentativa anterior (rede antiga, 02/12/2026, por volta de 19:26 UTC)

Na rede anterior, a conexão falhou antes de qualquer consulta, por bloqueio de rede, não por credencial nem por permissão:
- porta 5432: `ECONNRESET` no aperto de mão TLS;
- porta 6543: sem resposta ao pedido de TLS;
- HTTPS funcionava.

Na preparação daquela tentativa, a string administrativa foi exposta na saída de uma ferramenta. A senha foi trocada depois, segundo o usuário.

## Para repetir
`node --use-system-ca scripts/auditoria/validacao-remota.mjs <saida.json>`, fora do projeto. Repetir depois das migrações autorizadas: a auditoria completa e a busca só podem ser validadas então.

## Diagnóstico de conexão de 04/12/2026 (rede atual): falha da rede, não do projeto

Ferramenta nova: `node --use-system-ca scripts/auditoria/diagnostico-conexao.mjs` (camadas DNS → TCP → SSLRequest do PostgreSQL → TLS validado pela raiz do Supabase → `--consulta` opcional, só leitura). Nenhuma credencial impressa; host mascarado. **Nada foi consultado nem escrito no Supabase:** a execução parou antes da autenticação.

| Credencial | Destino | DNS | TCP | SSLRequest | TLS |
|---|---|---|---|---|---|
| `SUPABASE_DB_URL` | pooler, porta 5432 (modo sessão) | ok (3 IPv4) | ok (26 ms) | `S` (o pooler aceita TLS) | **ECONNRESET** 30 ms depois do ClientHello |
| `BANCO_LEITURA_URL` | pooler, porta 6543 (modo transação) | ok | ok (23 ms) | **sem resposta** em 10 s | — |

| Verificação de controle | Resultado |
|---|---|
| HTTPS do projeto (`/auth/v1/health`) | **401** em 0,9 s: o projeto está no ar (401 é o esperado sem chave; projeto pausado não resolve DNS ou responde 5xx) |
| Certificado HTTPS de `supabase.com` e do pooler na porta 443 | Legítimos (Let's Encrypt; Amazon) |
| Certificado HTTPS de `api.gbif.org` nesta rede | Emitido por **"SEMA"**, não por uma autoridade pública: a rede faz inspeção de TLS (proxy) |

**Causa provável:** um equipamento de inspeção da rede local corta o TLS que não é HTTPS nas portas do PostgreSQL. A conexão chega ao pooler (que responde ao SSLRequest), mas o handshake é derrubado (5432) ou o tráfego é descartado (6543). Não é problema de configuração (as mesmas credenciais funcionaram em 02/12/2026 em outra rede), do pooler nem da disponibilidade do projeto.

**Como resolver (sem contornar o bloqueio):**
1. Repetir de uma rede sem inspeção de TLS, como a usada em 02/12/2026: `node --use-system-ca scripts/auditoria/diagnostico-conexao.mjs --consulta`. Todas as camadas devem dar ok e as duas consultas, `somente_leitura: on`.
2. Ou pedir à equipe da rede uma liberação de saída TCP 5432 e 6543 para `*.pooler.supabase.com`, **sem inspeção de TLS** (o cliente valida a raiz do Supabase e recusa certificados de proxy).
3. A produção na Vercel não passa por esta rede: o bloqueio afeta só o acesso a partir desta máquina.

Com a conexão restabelecida, a próxima etapa é a validação remota só leitura (`validacao-remota.mjs`), para atualizar o registro de migrações. O último estado conhecido segue sendo o de 02/12/2026: 1 a 8 aplicadas, 9 em diante ausentes. Agora o local tem **18**.
