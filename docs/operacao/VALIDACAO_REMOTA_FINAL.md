# Validação remota final (só leitura)

Um único comando, **ainda não executado**. Ele precisa de autorização para conectar ao Supabase.

```
node --use-system-ca scripts/auditoria/validacao-remota.mjs <pasta-fora-do-repositorio>/validacao.json
```

Tudo roda em transação **READ ONLY**, só com `SELECT`, `SHOW` e `SET LOCAL`. Nenhuma string de conexão é impressa. Credenciais (do `.env.local`):
- `SUPABASE_DB_URL` (`postgres`), só para metadados, nas partes A e C;
- `BANCO_LEITURA_URL` (`bemtevi_site`), na parte B.

O mesmo comando serve à etapa 0 (antes), à 4 (depois da 14), à 6 (depois da 19) e à 8 (depois da publicação) de `PLANO_OPERACIONAL.md`. Os critérios abaixo são os da etapa 0. Depois da etapa 7, a comparação completa com a origem é feita por `executar-etapa.mjs reconciliar` (Etapa 4/P2).

## O que é verificado e o critério

| Tema | Onde no relatório | Critério na etapa 0 |
|---|---|---|
| Estado das migrações | `A.catalogo.migracoes`, `migracoes_so_remotas` | 1 a 8 com `igual = true`; 9 a 19 `aplicada = false`; nenhuma só no remoto. Nas etapas seguintes: 1 a 14, 1 a 17 e 1 a 19 iguais (`PLANO_OPERACIONAL.md`) |
| Servidor e extensões | `A.inspecao.servidor`, `extensoes` | PostgreSQL 17 (17.11 na Fase 19); PostGIS em `extensions` |
| **P1** atributos do `postgres` | `A.inspecao.papeis` e `papel_atual` | `rolsuper = false`; `rolcreaterole` e `rolbypassrls` = `true` (só a etapa 6A depende disso) |
| **P2** donos e ACL dos schemas | `C.prontidao.p2_schemas`, `p2_usage_postgres_extensions` | `protegido`, `publico` e `supabase_migrations` com dono `postgres`; `postgres` com USAGE e opção de concessão em `extensions` |
| **P3** donos dos objetos | `C.prontidao.p3_donos` | Só `postgres` |
| **P4** registro de migrações | `C.prontidao.p4_registro` | Dono `postgres` |
| **P5** gatilhos de evento do Supabase | `C.prontidao.p5_gatilhos_de_evento` | Registrar. Não bloqueia as etapas 1–8; precisa ser revisto antes da 6A |
| **P6** `createrole_self_grant` | `C.prontidao.p6_createrole_self_grant` | Registrar (a proposta concede explicitamente) |
| **P7** login de papel próprio pelo pooler | `B.identidade` | `usuario = bemtevi_site` (já comprovado na Fase 19) |
| Limites disponíveis | `C.prontidao.limites_disponiveis` | `transaction_timeout` existe (PostgreSQL 17) |
| Pooler e conexão | `C.pooler` | `modo_de_sessao = true` (os 3 `pids` iguais), na porta 5432. Se for `false`, usar a conexão direta ou o modo de sessão antes de qualquer escrita |
| Permissões do papel de leitura | `A.catalogo.privilegios_bemtevi_leitura`, `schemas`, `papeis_do_site` | Sem escrita; nada em `protegido`; sem USAGE em `extensions` depois da 9; `bemtevi_site` sem superusuário e sem `BYPASSRLS`, herdando só `bemtevi_leitura` |
| `anon` e `authenticated` | `A.catalogo.anon_authenticated`, `schemas` | SELECT em 0 objetos; sem USAGE em `publico` |
| RLS | `A.catalogo.rls_protegido` | Todas as tabelas de `protegido` com RLS (19 de 19 na Fase 19) |
| Views e IUCN | `A.catalogo.views_publico`, `B.views_exigidas` | Na etapa 0, `avaliacao_iucn` ausente. Depois da 17: presente e em `publico_sem_select` |
| Negação de acesso | `B.negacao_protegido` | Erro 42501 |
| Contagens de referência | `B.contagens` | As da Fase 19 (`CHECKLIST_EXECUCAO_REMOTA.md`, 2.8): 37.959 ocorrências, 11.415 sem espécie, CC BY 36.158, CC0 1.801, **CC BY-NC 0**, 252 só por município, flora 27.495, fauna 10.464, 60.154 espécies, 18.232 nomes populares, 142 municípios |
| Volume do índice | `C.prontidao.contagens` | Registrar (substitui a estimativa local de 200 mil nomes) |
| Duração prevista das migrações 12 e 14 | `C.prontidao.indice` | `aprovado = true` (Etapa 4, D1): consulta ≤ 7 s; estimativa (× 3,75) ≤ 40 s; estimativa × 2 < 60 s; as três em `indice.condicoes`. Se `false`, **interromper** e rever os limites |
| Latência das consultas principais | `B.rotas` (3 repetições cada) | Status 200 nas rotas que existem com as migrações 1 a 8; anotar os tempos. A busca e o perfil do código novo respondem 500 até as migrações 10–16 (esperado, Fase 19) |
| Consistência das 18 espécies | `B.auditoria` | 0 falhas |

`C.prontidao.indice` executa no Supabase, só lendo, a consulta que a migração 10 transformará no índice, com o corpo de `chave_busca` embutido. O teste `tests/postgres/prontidao.test.mjs` comprova que ela conta exatamente as mesmas linhas que o índice real (673.400 no volume sintético). O fator do critério é 3,75 (Etapa 4, D1): a maior razão medida em condições controladas foi 3,13 (11/12/2026, 3 rodadas, variação abaixo de 3%; `docs/infra/TEMPOS_ETAPA4.json`), com 20% de folga. A constante 6,5 continua só como teto da razão medida pelo teste na máquina local, que pode estar carregada (3,2 a 5,4 em 03/12).
