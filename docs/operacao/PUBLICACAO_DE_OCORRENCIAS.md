# Publicação de ocorrências no Supabase (Cenário B)

Fase 11.5.1, passo 0 da integração. O script é `scripts/banco/publicar-ocorrencias.mjs`, e os testes estão em
`tests/banco/publicacao.test.mjs` e `tests/banco/sincronizacao.test.mjs`.

## Princípio

O **banco local** (PGlite em `dados/banco-local/`) é o arquivo completo: originais, rejeitados, pendentes de
revisão e todo o histórico. O **Supabase** recebe só os registros dos **conjuntos de dados aprovados**, com as
referências e a proteção necessárias à camada pública.

Toda escrita no Supabase passa por este script, numa transação única, com verificação de conteúdo.

> **Bloqueio:** `publicar` e `sincronizar` (inclusive `--ensaio`) ficam bloqueados por
> `PUBLICACAO_REMOTA_LIBERADA = false` e exigem `--confirmar`. Liberar exige autorização expressa e uma alteração
> revisada do arquivo.

## Comandos

```bash
# só leitura na origem; não conecta ao Supabase
node --use-system-ca scripts/banco/publicar-ocorrencias.mjs plano 0010860-261110092616502

# só leitura no Supabase: migrações, sincronia de revisões, tamanho
node --use-system-ca scripts/banco/publicar-ocorrencias.mjs diagnostico

# escrita no Supabase (bloqueadas)
node --use-system-ca scripts/banco/publicar-ocorrencias.mjs publicar <download> --ensaio --confirmar <download>
node --use-system-ca scripts/banco/publicar-ocorrencias.mjs publicar <download> --confirmar <download>
node --use-system-ca scripts/banco/publicar-ocorrencias.mjs sincronizar --ensaio --confirmar sincronizar
node --use-system-ca scripts/banco/publicar-ocorrencias.mjs sincronizar --confirmar sincronizar
```

**Conexões:**
- **Origem:** o banco local, aberto **sem aplicar migrações**, numa transação `READ ONLY` do começo ao fim.
  `--dados <pasta>` usa outra pasta, por exemplo uma cópia.
- **Destino:** `SUPABASE_DB_URL`, o pooler de sessão com o usuário administrador, lida do `.env.local`. TLS
  verificado pela raiz do Supabase (`prod-ca-2021.crt`, fora do Git).
- **Ctrl+C** encerra a conexão, e o servidor desfaz a transação em andamento.

## Publicação (`publicar`)

**Pré-condições, só leitura. Qualquer falha interrompe sem gravar:**
1. migrações idênticas na origem e no destino (nome e SHA-256);
2. **revisões sincronizadas**: o destino não pode estar atrás da origem; se estiver, rode `sincronizar` antes;
3. dependências já presentes e idênticas (MD5): nomes científicos, espécies e municípios referenciados;
4. espaço: tamanho atual + estimativa (bytes das linhas × 1,4) até 450 MB.

**O que é copiado de um download:**
- fonte, lote e arquivo;
- conjuntos aprovados e suas revisões;
- para a fauna, o lote de taxonomia do GBIF;
- registros recebidos dos conjuntos aprovados. Os rejeitados desses conjuntos também vão, para rastreabilidade,
  mas não geram ocorrência e nunca aparecem na camada pública;
- a proteção do lote inteiro (lista IUCN e espécies sensíveis);
- ocorrências tratadas e seus municípios.

**Lote já publicado → publicação complementar.** Copia só os conjuntos aprovados depois, por exemplo numa
revisão humana; o restante do lote precisa estar idêntico. Sem novidades, devolve `nada_a_publicar` e não grava
nada.

**Uma transação:**
- contagem e MD5 por tabela, origem × destino;
- camada pública do lote idêntica nos dois lados;
- revisão vigente "aprovado" para todos os conjuntos publicados;
- tamanho dentro do limite;
- ajuste das sequências como último passo.

Os identificadores são preservados (COPY com os ids da origem).

## Ensaio (`--ensaio`)

Executa a publicação ou a sincronização inteira, com todas as conferências, e **desfaz a transação** no fim.

Depois compara o retrato do destino antes e depois. O retrato inclui:
- contagem de todas as tabelas envolvidas;
- MD5 dos campos mutáveis das ocorrências;
- valores das sequências.

Qualquer diferença é erro. As sequências não voltam com o rollback no PostgreSQL; por isso o ajuste delas é o
último passo e o ensaio não o executa. O ensaio também não chama `nextval`: o COPY grava os ids da origem. A
comparação das sequências serve de detector: se algo avançar uma sequência durante o ensaio, o rollback não desfaz
esse avanço, o retrato diverge e o ensaio falha com "o destino mudou depois do rollback".

Para ler as sequências, a conexão precisa de `SELECT` ou `USAGE` em cada uma delas. Sem isso, o PostgreSQL devolve
`last_value` NULL em `pg_sequences`, e a comparação não veria mudança alguma. Por isso o retrato confere a permissão
com `has_sequence_privilege` e falha, nomeando as sequências ilegíveis, antes de qualquer gravação. Também falha se
não houver sequência alguma em `protegido`. Uma sequência nunca chamada aparece como `nunca_chamada`, nunca como
zero.

O ensaio também **grava no Supabase** (e desfaz), então exige a mesma
autorização da publicação.

## Sincronização de revisões (`sincronizar`)

Mantém o Supabase fiel às decisões tomadas no banco local **para os conjuntos já publicados**:

| Mudança na origem | Efeito no Supabase |
|---|---|
| Suspensão automática (carga nova trouxe registros incompatíveis) | revisão "pendente" copiada; o conjunto some da camada pública |
| Rejeição humana | revisão "rejeitado" copiada; o conjunto some da camada pública |
| Aprovação humana (inclusive nova licença confirmada, por exemplo CC BY-NC) | revisão copiada; o conjunto volta ou permanece, com a licença confirmada |
| Licença efetiva de registros alterada | `ocorrencia.licenca_efetiva` atualizada |
| Registro revogado na fonte (`removido_na_fonte`) | campo atualizado; o registro some da camada pública |
| Generalização ou retenção pela fonte (`generalizada_na_fonte`) | campo atualizado; o registro passa a aparecer só no município |

**Garantias:**
- **Transacional:** tudo ou nada.
- **Idempotente:** sem diferenças, não abre transação nem grava.
- **Auditável:** as revisões são copiadas com o mesmo id, revisor, data e justificativa, e o histórico é somente
  inserção. O relatório traz o antes e o depois de cada conjunto alterado (decisão, licença e registros públicos).
- **Conferência na mesma transação:** destino sincronizado, revisão vigente igual à da origem e nenhum conjunto
  não aprovado com registro público.
- **Para sem gravar** diante de qualquer divergência que não seja "a origem avançou": revisão do destino ausente na
  origem, revisão já publicada alterada, conjunto ou ocorrência só no destino.

**Conjuntos aprovados depois** que ainda não têm registros no destino aparecem em `pendentes_de_publicacao`;
publique-os com `publicar <download>` (modo complementar).

**Quando rodar:** depois de toda carga nova no banco local e de toda revisão (`npm run gbif -- revisar`), **antes**
de qualquer nova publicação. A publicação recusa o destino desatualizado.

## Migração 8 — `20261118120000_views_geograficas_da_api.sql`

- **`publico.ocorrencia_celula`:** as mesmas linhas de `publico.ocorrencia`, sem geometria, com a célula de 0,1°
  como dois inteiros (canto sudoeste × 10). Sensíveis ficam sem célula.
- **`publico.municipio_mapa`:** malha municipal simplificada (0,005°), em GeoJSON, sem `crs`.

As duas são só views, sem dados, com permissão de leitura só para `bemtevi_leitura`.

**Situação em 17/11/2026:** está no repositório, mas **não foi aplicada** nem no banco local persistente nem no
Supabase. Ela tem de entrar **nos dois** antes da publicação, porque o publicador exige migrações idênticas.

## Sequência operacional da integração

Cada passo remoto exige autorização expressa e rede que não bloqueie TLS na porta 5432.

| # | Passo | Comando | Validação |
|---|---|---|---|
| 1 | Inspeção remota | `npm run banco:remoto -- inspecionar` e `publicar-ocorrencias.mjs diagnostico` | TLS ok; migrações 1–7; **tamanho atual**; 0 ocorrências e 0 conjuntos |
| 2 | Migração 8 no banco local e no Supabase | `npm run banco:local`; `npm run banco:remoto -- migrar` | `npm run banco:remoto -- validar` sem diferenças; `diagnostico` com migrações iguais |
| 3 | Ensaio e publicação da flora | `publicar 0010860-261110092616502 --ensaio …` e depois sem `--ensaio` | `destino_inalterado` no ensaio; 27.495 ocorrências públicas do lote; `validar`; tamanho |
| 4 | Ensaio e publicação da fauna | idem com `0010861-261110092616502` | 10.464 ocorrências públicas; 37.959 no total; tamanho |
| 5 | Papel de login do site | SQL no Supabase: `create role bemtevi_site login password '<gerada localmente>' in role bemtevi_leitura;` e `alter role bemtevi_site set default_transaction_read_only = on; set statement_timeout = '8s'; set search_path = publico;` | conectado como `bemtevi_site`: lê `publico`; negado em `protegido`, `auth` e `storage`; não escreve |
| 6 | Conferência das views como o papel do site | consultas de `tests/banco/api.test.mjs` sobre o Supabase | 37.959 registros; nenhuma coordenada precisa; sensíveis só por município |
| 7 | Variável na Vercel | `BANCO_LEITURA_URL` = pooler em modo transação (porta 6543), usuário `bemtevi_site.<ref>`; reimplantar | `/api/v1/indicadores` responde 200 |
| 8 | Testes reais | todas as rotas `/api/v1`, busca no explorador, indicadores na página inicial | metadados, licenças e ausência de coordenadas |

**Espaço:**
- **Último tamanho medido no Supabase:** 186 MB (17/11/2026, depois da migração 7). Medir de novo no passo 1.
- **Estimativa da publicação:** cerca de 51 MB (flora) + 17 MB (fauna). Comando `plano` sobre o banco local de
  17/11/2026.
- **Resultado esperado:** ~254 MB de 500 MB.

## Riscos

| Risco | Mitigação |
|---|---|
| Aprovação antiga continuar valendo no Supabase depois de suspensão ou rejeição local | `sincronizar` depois de cada carga ou revisão; `publicar` recusa destino desatualizado |
| Adaptador remoto ainda não exercitado contra o Supabase | ensaio remoto (passo 3) antes da publicação real |
| Limite de 500 MB do plano Free | verificação antes e dentro da transação (limite de 450 MB) |
| Rede institucional derrubando TLS (porta 5432) | executar de outra rede; a verificação TLS nunca é desligada |
| Senha do papel do site | gerada localmente, guardada só no `.env.local` e na Vercel; nunca no repositório nem em migração |
| Revogação de registro na fonte | representada por `removido_na_fonte` (o original nunca é apagado) e levada por `sincronizar` |
