# supabase/reversao

Scripts de **reversão estrutural** das migrações 9 a 19 (Fase 20.3; a 18 em 04/12/2026). **Não são migrações:** nenhuma ferramenta os aplica sozinha. O executor `scripts/banco/reverter.mjs` (`reverterAte(db, alvo)`) só trabalha com bancos **locais** (PGlite) e não tem caminho para o Supabase.

## Regras

- **Ordem inversa** à da aplicação (18 → 9). Cada lote roda numa transação, junto com a remoção do registro da migração.
- **Grupo atômico 15 + 16 + 17** (`GRUPOS_ATOMICOS`): é revertido inteiro, numa só transação. Não é possível parar dentro do grupo.
- **Nunca apaga dados.** Os scripts recusam-se a rodar (`raise exception`) quando a estrutura a remover contém dados.
- Os blocos recriados são **cópias literais** das migrações anteriores, com o intervalo de linhas citado no próprio script.

## Objetos que não podem ser removidos com segurança

| Migração | Objeto | Comportamento |
|---|---|---|
| 11 | `protegido.regra_nome_popular`, `decisao_regra_nome_popular` | Recusa se houver linhas |
| 12 | `protegido.licenca_do_lote` | Recusa se houver linhas |
| 13 | `protegido.tratamento_nome_popular`, `nome_popular_tratado`, `decisao_tratamento_nome_popular` | Recusa se houver linhas |
| 15 | Restrição `fonte_papel_check` | Recusa se existir fonte com papel `conservacao`: a restrição anterior não a aceitaria |
| 16 | `protegido.avaliacao_nacional_recebida` | Recusa se houver linhas |
| 17 | Leitura de `publico.avaliacao_iucn` | **Não devolve** a leitura: isso publicaria a categoria da IUCN. Só é revertida com a 16 e a 15, e a reversão da 15 remove a view |
| 18 | `protegido.associacao_por_nome_cientifico` | Recusa se houver linhas (depois da carga do CTFB, exportar e decidir antes) |

Depois da carga do bloco C (licenças, regras, tratamentos e listas do MMA), reverter as migrações 11 a 16 exige primeiro exportar e decidir o destino desses dados. Isso não está automatizado.

## Evidência

`tests/banco/fase20-reversao.test.mjs`. Para cada estado de destino (17, 14, 13, 12, 11, 10, 9 e 8), um banco com as 18 migrações e dados sintéticos é revertido e comparado com um banco novo que só tem as migrações até o destino:
- **estrutura idêntica:** colunas, restrições, índices, views, funções, gatilhos, RLS e privilégios (`scripts/banco/estrutura.mjs`);
- **dados de `protegido` inalterados:** MD5 por tabela;
- **registro de migrações igual.**

Um teste de controle mostra que a comparação detecta diferenças, e há testes das guardas com dados reais nas tabelas.
