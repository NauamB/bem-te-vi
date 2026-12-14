# Roteiro de validação remota do Supabase, somente leitura (Fase 19)

**Este roteiro NÃO foi executado.** Nenhuma conexão remota foi feita nas Fases 12 a 19. Ele só pode ser executado depois de **autorização explícita**. Também não inclui migração, carga, publicação, commit, push nem deploy: cada um desses passos exige autorização própria.

## 0. O que se espera encontrar (segundo os registros locais, não verificados)

`supabase/README.md` registra:
- migrações **1 a 8 aplicadas**;
- a **9** (`leitura_sem_schema_extensions`) ainda não aplicada;
- dados publicados em 18/11/2026 (Cenário B).

O código atual depende de views das migrações **10 a 16**, que, por esse registro, **não existem no Supabase**. A Fase 20.1 confirmou isso; ver `VALIDACAO_REMOTA_RESULTADO.md`. Numeração conferida pelos nomes dos arquivos em 02/12/2026:

| View | Migração | Usada por |
|---|---|---|
| `publico.busca_palavra` | 10 | busca de espécies |
| `publico.nome_popular` efetivo (natureza, tratamento, proveniência) | 12 e 14, que dependem da 11 e da 13 | perfil |
| `publico.avaliacao_iucn` | 15 (`20261201140000_categoria_iucn_publica`) | perfil, só com `PUBLICAR_CATEGORIA_IUCN=sim`. Licença pendente |
| `publico.avaliacao_nacional` | 16 (`20261201150000`), que depende da 15 | perfil |

**Consequência:** o código atual, publicado sem essas migrações, quebraria a busca e o perfil no site. Lembre que **o push dispara deploy automático na Vercel**.

## 1. Variáveis necessárias

No `.env.local`, nunca no Git:
- `SUPABASE_DB_URL`: pooler de sessão, usado por `scripts/banco/remoto.mjs` para inspecionar o schema. Somente leitura, em transação `READ ONLY`.
- `BANCO_LEITURA_URL`: papel de login do site (membro de `bemtevi_leitura`), usado pelas rotas e pela auditoria. O código recusa usuários administradores.
- `prod-ca-2021.crt` na raiz, com SHA-256 conferido pelo script.
- **Não usar** `SUPABASE_SECRET_KEY`.

## 2. Inspeção do schema (só leitura)

`node --use-system-ca scripts/banco/remoto.mjs inspecionar`, que já existe e roda em transação READ ONLY.

**Consultas a executar:**
- `select nome, sha256 from supabase_migrations…` (ou a tabela de controle usada na aplicação de 18/11), para comparar com `listarMigracoes()` local: nome e SHA-256 de cada migração;
- `select table_name from information_schema.views where table_schema = 'publico'`, para saber quais views existem;
- `select grantee, privilege_type, table_name from information_schema.role_table_grants where grantee = 'bemtevi_leitura'`, para confirmar só `SELECT` em `publico`;
- `select has_schema_privilege('bemtevi_leitura', 'protegido', 'USAGE')`, que deve ser `false`.

## 3. Comparação de dados com o banco local

Todas as consultas rodam como `bemtevi_leitura`, em transação READ ONLY.

| Dado | Consulta | Banco local em 02/12/2026 | Critério |
|---|---|---|---|
| Ocorrências públicas | `select count(*) from publico.ocorrencia_celula` | 37.959 | Igual, salvo carga nova documentada |
| Sem espécie (nome não conciliado) | `… where especie_id is null` | 11.415 | Igual |
| Por licença | `select licenca_efetiva, count(*) … group by 1` | CC BY 4.0: 36.158; CC0: 1.801; CC BY-NC: 0 | Igual; **CC BY-NC = 0** |
| Só por município (sensíveis e generalizados) | `… where protecao = 'municipio'` | 252 | Igual |
| Espécies | `select count(*) from protegido.especie`, via `remoto.mjs` | 60.154 (57.960 Flora e Funga + 2.194 GBIF) | Igual |
| Conjuntos aprovados | `revisao_vigente`, via `remoto.mjs` | 119 (102 CC BY + 17 CC0) | Igual |
| Fontes e lotes | `select * from publico.fonte`, `publico.lote` | 5 fontes, 9 lotes (lotes 6 a 9 do MMA só locais) | Lotes 1 a 5 iguais |

## 4. Endpoints a verificar

Com `next start` local apontando para `BANCO_LEITURA_URL` remoto, ou no site publicado, só com `GET`:
- `/api/v1/especies?q=tabebuia`, `?q=cactus`, `?q=pequi`, `?q=Haasica`: status 200, mesma ordem e contagens do banco local, e **tempo medido** (3 repetições).
- `/api/v1/especies/{id}` para a amostra da auditoria (18 espécies):
  - 2777, 40412, 59378, 18302 (sensíveis);
  - 5096, 58552 (mais registros);
  - 24271, 24213 (fungos);
  - 4071, 8876 (DD global);
  - 22992, 52731 (nomes tratados);
  - 2371, 33727, 33775 (flora);
  - 58028, 59568 (homônimos);
  - 58299 (*Haasica balzani*).

  Os ids devem ser conferidos no remoto pelo nome antes do uso.
- `/api/v1/distribuicao/municipios`, `/celulas`, `/ocorrencias?especie=…`, `/territorio/municipios`, `/fontes`.
- `POST /api/assistente` **sem** `GEMINI_API_KEY`: deve responder por regras.

## 5. Auditoria automática

`scripts/auditoria/consistencia.mjs` recebe uma função de consulta. Para o remoto, ela deve ser equivalente à de `lib/banco/leitura.ts`: mesmo papel de leitura, TLS verificado e transação READ ONLY. A de `leitura.ts` importa `server-only` e só roda dentro do Next, então a ponte para o script precisa ser escrita e revisada antes da autorização. A auditoria roda as mesmas 259 verificações feitas no banco local:
- busca, perfil, mapa e lista de registros;
- espécie sensível;
- licenças;
- nomes de categoria;
- contagem enviada ao Assistente.

**Na execução local de 02/12/2026: 259 verificações, 0 falhas.**

## 6. Critérios de aprovação

1. As migrações aplicadas no remoto têm o mesmo SHA-256 das locais. A lista de pendentes está documentada.
2. `bemtevi_leitura` só tem `SELECT` em `publico` e não acessa `protegido`.
3. As contagens da seção 3 batem e o total de CC BY-NC é 0.
4. A auditoria automática tem 0 falhas na amostra.
5. Nenhuma resposta traz coordenada exata, localidade ou link de registro sensível. O teste `tests/banco/api.test.mjs` cobre isso para o banco sintético; repetir por amostragem.
6. Os tempos ficam registrados, sem meta imposta antes da primeira medição.

## 7. Ordem sugerida para a Fase 20

Cada passo depende de autorização:
1. Rodar este roteiro (só leitura).
2. ~~Aplicar as migrações 9 a 13, 15 e 16. A 14 só com decisão sobre a IUCN.~~ **Numeração errada (corrigida em 02/12/2026):** a 14 é `nome_popular_efetivo`, a 15 é a da IUCN e a 16 (MMA) depende da 15. A sequência corrigida está em `PLANO_MIGRACOES.md`.
3. Publicar os lotes do MMA e as regras e tratamentos de nomes populares.
4. Repetir o roteiro.
5. Só então fazer o push e o deploy.
