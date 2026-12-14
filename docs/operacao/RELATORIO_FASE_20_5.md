# Fase 20.5 — PostgreSQL descartável, atomicidade e adaptador (03/12/2026)

Fase **exclusivamente local**. Nenhum acesso ao Supabase, a banco remoto, ao GitHub, à Vercel ou à API Gemini; nenhum commit, push ou deploy; o banco local persistente (`dados/banco-local`, última modificação em 02/12/2026 16:34) não foi aberto. `EXECUCAO_REMOTA_LIBERADA` continua `false`.

## Ambiente

PostgreSQL 17.11 + PostGIS 3.6.2, binários portáteis em `%LOCALAPPDATA%\bemtevi-pg-teste\`, só em `127.0.0.1:54329`, SCRAM, TLS com CA local, fuso `America/Cuiaba`. Detalhes, hashes e limpeza: `POSTGRES_DESCARTAVEL.md`.

## Resultados

| Suíte | Aprovados | Falhas | Pulados | `todo` |
|---|---|---|---|---|
| `tests/postgres/atomicidade-15-17.test.mjs` (duas sessões) | 3 | 0 | 0 | 0 |
| `tests/postgres/adaptador-real.test.mjs` (driver real) | 13 | 0 | 0 | 0 |
| `tests/postgres/backup-real.test.mjs` | 7 | 0 | 0 | 0 |
| `npm run test:banco` (PGlite, banco e API) | 477 de 480 | 0 | 0 | 3 (pré-existentes, Fase 12.1.5) |
| `npx tsc --noEmit`, `npm run lint` | sem erros | — | — | — |
| `npm run test:e2e` (build + Playwright, variáveis de serviços externos vazias) | 155 | 0 | 0 | — |

### Atomicidade do grupo 15 + 16 + 17

| Requisito | Resultado |
|---|---|
| R1. Antes do COMMIT, a sessão externa não vê nem lê a IUCN (também com o papel de leitura), depois de cada uma das três migrações | Aprovado |
| R2. Depois do COMMIT, `bemtevi_leitura`, `bemtevi_site`, `anon` e `authenticated` sem privilégio e com leitura recusada (`permission denied`) | Aprovado |
| R3. A view nacional, lida por `bemtevi_site` com lista **sintética** carregada pela ferramenta do projeto: nome aceito e sinônimo associados, nome inexistente não associado, licença e portaria corretas; tabela de origem protegida | Aprovado |
| R4. Falha proposital no meio (depois da 15 e da 16 registradas) e depois das três: estrutura idêntica à anterior (comparação completa), restrição de `fonte` intacta | Aprovado |
| R5. Nenhum registro parcial do grupo, nem durante nem depois da falha; depois do COMMIT, as três de uma vez | Aprovado |

## Achados e correções

1. **Publicação do bloco C falharia no Supabase.** O postgres.js serializava de novo o `JSON.stringify(...)` passado para `$1::jsonb` (o banco recebia uma string, não um array: `cannot call jsonb_populate_recordset on a non-array`). O PGlite não tem esse comportamento, por isso os testes da Fase 20.4 passavam. Corrigido no driver (`TIPO_JSON` em `adaptador-remoto.mjs`).
2. **A checagem do servidor podia ser enganada.** `?host=` (ou `?port=`) na URL substitui o servidor no postgres.js, mas o adaptador conferia só o endereço. O TLS fixado na raiz do Supabase impediria o envio da senha, mas a URL passava pela checagem. Corrigido: URL com parâmetros ou com vários servidores é recusada.
3. **Conferências dependiam do fuso da sessão.** `to_jsonb` escreve `timestamptz` no fuso da sessão; origem e destino em fusos diferentes dariam MD5 e conflitos falsos. Hoje os dois lados são UTC por padrão; agora isso é **exigido** (publicação, exportação e restauração recusam outro fuso).
4. **Restauração** passou a conferir o formato do manifesto e o SHA-256 de `estrutura.json`.
5. **Janela de bloqueio do grupo 15–17** (não é defeito): `ALTER TABLE protegido.fonte` faz leituras de `publico.fonte` e `publico.especie` esperarem o COMMIT. Registrado no checklist (item 0.4), com a recomendação de `lock_timeout` pendente de decisão.

Novo `driverLocal` (mesmo núcleo do driver do Supabase, `remoto: false`): só loopback e sem parâmetros na URL; depois de conectar, recusa servidor fora de loopback (túnel) ou com papéis do Supabase.

## Limitações

- Separação efetiva de privilégios e de credenciais para as operações de dono não existe (`PRIVILEGIOS_E_CREDENCIAIS.md`); depende de mudança remota não autorizada.
- PostGIS local 3.6.2 × 3.3.7 no Supabase; cluster sem pooler (Supavisor), sem papéis nem configurações do Supabase. O TLS testado usa CA local, não a raiz do Supabase.
- O `driverSupabase` em si (TLS com a raiz do Supabase, pooler) não foi exercitado contra o servidor real, por proibição desta fase.
- `npm run test:postgres` só executa com `TESTE_POSTGRES_URL` no ambiente; sem ela, os testes aparecem como pulados.
