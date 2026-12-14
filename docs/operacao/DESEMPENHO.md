# Desempenho das consultas públicas (Fase 19)

**Medições de 02/12/2026, só no banco local:** PGlite 0.5.16, PostgreSQL 18 compilado em WebAssembly, rodando num único processo Node.

São tempos **locais**, de um motor diferente do Supabase (PostgreSQL 15+ nativo, com pooler e rede). **Nada aqui afirma o desempenho do Supabase**, que só pode ser medido com o roteiro de `VALIDACAO_REMOTA.md`.

## Causa da lentidão da busca (de 0,2 a 2,4 s na Fase 18)

**Plano de execução (`EXPLAIN ANALYZE`, termo "tabebuia"):**

| Parte | Tempo |
|---|---|
| Índice de busca (`indice_busca_sufixo_idx`, `text_pattern_ops`), 106 linhas | 3 ms |
| Contagem total das espécies encontradas | 17 ms |
| Junção com `protegido.especie`, sem a coluna de ocorrências | 7 ms |
| Coluna `ocorrencias` de `publico.especie`, **por espécie** | **cerca de 100 ms cada** |

- A coluna `ocorrencias` de `publico.especie` é uma **subconsulta correlacionada**: `select count(*) from publico.ocorrencia po where po.especie_id = e.id`.
- `publico.ocorrencia` junta ocorrência, registro recebido, revisão vigente, nome científico e município.
- Para uma espécie só, o planejador parte dos 119 conjuntos aprovados e percorre as **37.959 ocorrências aprovadas** (plano: `Nested Loop … rows=37959`) para achar as 6 da espécie.
- Na Fase 18, a ordenação passou a usar essa coluna ("com registro antes de sem registro"). Assim ela era calculada para **todas** as espécies encontradas, não só as da página. **Foi uma regressão introduzida na Fase 18.**

**Tempos da busca antes da correção** (limite 20):

| Termo | Espécies | Antes |
|---|---|---|
| tabebuia | 55 | 3.742 ms |
| cactus | 149 | 10.568 ms |

## Correção, sem migração

`lib/modulos/taxonomia/busca.ts`:
- conta os registros **uma única vez**, por agregado de `publico.ocorrencia` restrito às espécies encontradas;
- deixa de usar a coluna da view;
- lê a autoria só para as linhas da página.

| Termo | Espécies | Depois (3 execuções) |
|---|---|---|
| Tabebuia | 55 | 220, 93, 93 ms |
| cactus | 149 | 94, 90, 94 ms |
| capim | 161 | 96, 91, 90 ms |
| flor | 556 | 96, 91, 91 ms |
| Astyanax | 32 | 156, 161, 148 ms |

- **Contagens:** iguais às da coluna da view, com 0 divergências em 20 espécies reais. O teste `tests/banco/fase19-auditoria.test.mjs` confere todas as espécies sintéticas.
- **Proteção contra regressão:** o mesmo teste reprova a volta de `e.ocorrencias` à consulta.

## Demais rotas (banco local, 3 execuções)

| Rota | Tempo |
|---|---|
| `/api/v1/especies?q=cactus` | 134, 96, 93 ms |
| `/api/v1/especies?q=flor&grupo=flora` | 116, 106, 108 ms |
| `/api/v1/especies/5096` (perfil) | 335, 303, 305 ms |
| `/api/v1/distribuicao/municipios` (todas) | 325, 311, 304 ms |
| `/api/v1/distribuicao/celulas` (todas) | 444, 393, 390 ms |
| `/api/v1/distribuicao/municipios?especie=5096` | 129–133 ms |
| `/api/v1/distribuicao/celulas?especie=5096` | 169–171 ms |
| `/api/v1/ocorrencias?especie=5096` | 46–49 ms |
| `/api/v1/territorio/municipios` (malha) | 612–656 ms |
| `/api/v1/fontes` | 53–54 ms |

O perfil (cerca de 300 ms) ainda usa as duas colunas correlacionadas da view (`ocorrencias` e `municipios`), cerca de 100 ms cada, mas é uma espécie por vez.

## Gargalos que continuam (exigem migração, não executada)

1. **Colunas correlacionadas de `publico.especie`.** Uma consulta que leia `ocorrencias` de muitas espécies continua lenta. No banco local, `select grupo, count(*) … from publico.especie group by 1` passou de 9 minutos sem terminar. Propostas:
   - uma view materializada `protegido.contagem_por_especie` (espécie, registros, municípios), atualizada pelo publicador;
   - ou reescrever a view com junção agregada em vez de subconsultas.
2. **Índice de apoio:** `protegido.ocorrencia (nome_cientifico_id)` já existe. O gargalo é o planejador partir de `revisao_vigente` (`distinct on` sem estatística). Uma tabela ou view materializada de conjuntos aprovados ajudaria.
3. **`publico.especie` sem índice por nome.** `where nome = …` faz varredura sequencial de 60 mil linhas (cerca de 5 ms). É barato, mas um índice em `protegido.especie (nome)` evita isso.
4. **Malha municipal:** cerca de 630 ms por chamada. Já é uma requisição por visita (cache no navegador). Um cache HTTP na rota reduziria o custo no servidor.

Cada proposta precisa de medição antes e depois **também no Supabase**.
