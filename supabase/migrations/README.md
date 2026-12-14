# supabase/migrations

Migrações SQL versionadas do banco do Bem-te-vi (PostgreSQL + PostGIS), aplicadas em ordem pelo nome (`AAAAMMDDHHMMSS_descricao.sql`, formato aceito pela CLI do Supabase).

| Migração | Conteúdo |
|---|---|
| `20261116180000_fundacao_modelo_de_dados.sql` | PostGIS, schemas `protegido` e `publico`, tabelas de proveniência, originais, taxonomia, território, ocorrências e proteção; restrições, índices, imutabilidade e RLS |
| `20261116180100_camada_publica_e_papel_de_leitura.sql` | Views públicas com generalização conservadora (células de 0,1°; sensíveis só por município) e papel `bemtevi_leitura` |
| `20261116190000_relatorio_do_lote.sql` | Coluna `relatorio` (resultado das validações) no lote e na view pública de lotes |
| `20261116200000_taxonomia_multigrupo_e_busca.sql` | Classificação da espécie, nomes populares, distribuição e perfil da referência; busca por nome científico ou popular; aviso público por fonte |
| `20261116210000_ocorrencias_gbif.sql` | Campos das ocorrências do GBIF; grupo, base do registro, incerteza e data na camada pública |
| `20261116220000_protecao_iucn_do_registro.sql` | Categoria IUCN CR/EN/VU do próprio registro também protege a ocorrência (só município), com ou sem conciliação taxonômica |
| `20261117120000_suspensao_de_revisao_do_conjunto.sql` | Revisão `pendente` sem licença confirmada, para a carga suspender uma aprovação que deixou de cobrir os registros do conjunto |
| `20261118120000_views_geograficas_da_api.sql` | Views da API pública: `ocorrencia_celula` (célula de 0,1° como inteiros, sem geometria) e `municipio_mapa` (malha simplificada em GeoJSON) |
| `20261118180000_leitura_sem_schema_extensions.sql` | Retira de `bemtevi_leitura` o `USAGE` no schema `extensions` (no Supabase, ali fica `pg_stat_statements`). Só revoga; nenhuma concessão nova |
| `20261130120000_indice_de_busca_por_palavras.sql` | Chave de busca normalizada (`chave_busca`) e índice derivado por início de palavra (`protegido.indice_busca`, `publico.busca_palavra`) |
| `20261130130000_regras_de_nome_popular.sql` | Regras de exclusão pública de nomes populares e decisões humanas sobre elas |
| `20261130140000_proveniencia_do_nome_popular.sql` | Licença do lote, idioma ISO e proveniência em `publico.nome_popular`; nomes excluídos por regra saem da view e da busca |
| `20261201120000_tratamento_de_nome_popular.sql` | Tratamentos de nomes populares, nomes tratados e decisões humanas (somente inserção, no máximo um tratamento em vigor por original). Não muda views públicas |
| `20261201130000_nome_popular_efetivo.sql` | Nome efetivo (tratado, se houver tratamento em vigor; senão o original) em `publico.nome_popular` e no índice de busca, com natureza, original e tratamento na proveniência |
| `20261201140000_categoria_iucn_publica.sql` | Categoria GLOBAL da Lista Vermelha da IUCN (atribuída pelo GBIF aos registros publicados) em `publico.avaliacao_iucn`, com divergências visíveis; nomes das categorias; papel de fonte `conservacao` |
| `20261201150000_listas_nacionais_de_ameacadas.sql` | Listas nacionais oficiais de 2026 (MMA): linhas originais em `protegido.avaliacao_nacional_recebida` e associação às espécies por nome exato em `publico.avaliacao_nacional` |
| `20261202120000_avaliacao_iucn_sem_leitura_publica.sql` | Retira de `bemtevi_leitura` a leitura de `publico.avaliacao_iucn` (licença da IUCN pendente). **Grupo atômico** com a 15 e a 16 (`GRUPOS_ATOMICOS` em `scripts/banco/local.mjs`): as pendentes do grupo são aplicadas numa única transação |
| `20261204120000_nome_popular_associado_por_nome_cientifico.sql` | Associação de um táxon de outra fonte (CTFB) a uma espécie existente pelo nome científico (`protegido.associacao_por_nome_cientifico`, somente inserção, critério `binomio_identico_aceito_unico` e evidência dos dois lados); nomes populares associados no índice de busca e em `publico.nome_popular` (mesmas colunas; novo valor de `metodo_associacao`); `idioma_iso` reconhece os rótulos do CTFB (Portuguese, English…) |
| `20261207120000_referencia_fauna_e_divulgacao.sql` | **Só no banco local (Etapa 2.2, 07/12/2026).** CTFB como referência da fauna: correspondências (`correspondencia_taxonomica`, efetiva só por critério exato; candidata sem efeito), distribuição declarada (`distribuicao_declarada`, nunca ocorrência), registro de atualização de versão (`atualizacao_referencia`, `especie_substituida`) e regra formal de divulgação geográfica (`regra_divulgacao`); nomes populares ligados pelo taxonID da mesma fonte em qualquer lote dela; views `classificacao_vigente`, `distribuicao_declarada`, `protecao_especie` (sem a categoria da IUCN) e `especie_substituida`. Reversão em `supabase/reversao/20261207120000.reverter.sql` |

Regras:
- **Uma migração por mudança.** Migração já aplicada não é editada: a correção vem numa migração nova.
- **Toda tabela com RLS habilitado.** Sem políticas, nenhum papel que não seja o dono enxerga linhas. O acesso público é só pelas views de `publico`.
- **Toda tabela declara a sua natureza** no comentário: dado original, tratado, derivado, proveniência ou decisão humana. Um teste confere isso.
- **Tabelas de originais, arquivos e revisões são somente inserção:** um gatilho recusa `UPDATE` e `DELETE`.
- **Nenhum dado científico, de demonstração ou sintético dentro de migrações.** Um teste confere isso. Os dados sintéticos de teste ficam em `tests/banco/fixtures/` e só existem no banco em memória dos testes.
- **Compatibilidade:** PostgreSQL 15 ou superior (Supabase) e PGlite (PostgreSQL 18, usado nos testes). Não usar recursos exclusivos do PostgreSQL 18.

Como executar e como aplicar no Supabase: ver `supabase/README.md`.
