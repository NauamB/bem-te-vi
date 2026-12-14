# Pendências de banco (Fase 19)

Nenhuma migração foi criada nem executada nesta fase. Cada item precisa de autorização.

| # | Pendência | Proposta | Por que não foi feita | Depende de |
|---|---|---|---|---|
| 1 | **Nome de LC no banco.** `protegido.nome_categoria_conservacao` (migração 20261201140000) devolve "Menos Preocupante" | Migração nova que recrie a função com `when 'LC' then 'Pouco Preocupante'` e atualize o teste "nomes das categorias" de `tests/banco/conservacao.test.mjs` | Migrações proibidas nesta fase. A interface e a API já usam "Pouco Preocupante" (`NOME_CATEGORIA`) | Autorização |
| 2 | **Termos do GBIF Backbone.** `protegido.fonte` (`gbif-taxonomia`) com `termos_de_uso` nulo | Registrar "CC-BY-4.0. GBIF Secretariat. GBIF Backbone Taxonomy. DOI 10.15468/39omei (licença conferida na API do GBIF em 02/12/2026)" por migração de dados ou script de carga. Com isso, a classificação da fauna passa a poder ir ao Assistente | Alteração de dados | Autorização. Avaliar também a troca pelo COL XR, já que o Backbone está descontinuado |
| 3 | **IUCN.** A migração **15** (`20261201140000_categoria_iucn_publica`; antes chamada de 14 por engano) publica `publico.avaliacao_iucn`. A 16 (MMA) depende dela | Não aplicar no Supabase enquanto a licença não for resolvida. O site funciona sem ela (`PUBLICAR_CATEGORIA_IUCN` desligado, Fase 19) | Conflito entre o CC BY do GBIF e os termos da IUCN | Manifestação escrita da IUCN ou decisão de não publicar |
| 4 | **Migrações 9 a 16 ausentes no Supabase,** segundo `supabase/README.md` | ~~Aplicar 9 a 13, 15 e 16~~ (numeração errada). Sequência corrigida em `PLANO_MIGRACOES.md`. A Fase 20.1 confirmou 1 a 8 aplicadas e 9 a 16 ausentes | Acesso remoto proibido | Autorização (Fase 20) |
| 5 | **Contagens por espécie.** As colunas `ocorrencias` e `municipios` de `publico.especie` são subconsultas correlacionadas (cerca de 100 ms por espécie no banco local) | View materializada `protegido.contagem_por_especie`, atualizada pelo publicador, ou view com junção agregada | Migração | Medição no Supabase antes e depois |
| 6 | **Índice por nome da espécie** | `create index on protegido.especie (nome)` | Ganho pequeno localmente (cerca de 5 ms) | Medição no Supabase |
| 7 | **Revisão vigente sem estatística útil:** o planejador parte dos conjuntos aprovados | Materializar os conjuntos aprovados, ou criar índice parcial | Migração | Medição |
| 8 | **CC BY-NC.** 174 conjuntos (92.493 registros) sem revisão | Revisão humana, conjunto a conjunto | Decisão humana | Revisor |
| 9 | **Nomes populares da fauna (CTFB)** | Ver `docs/dados/NOMES_POPULARES_FAUNA.md` | Importação exige confirmar os termos do portal | Autorização |

**Atualização em 02/12/2026 (Fase 20.2):**
- **Pendência 3:** proposta `supabase/propostas/20261202120000_avaliacao_iucn_sem_leitura_publica.sql`, não aplicada. Permite aplicar a 16 (MMA), que depende da 15, sem dar leitura pública à IUCN.
- **Pendência 4:** sequência, dependências, riscos e reversão em `PLANO_MIGRACOES.md`.
- **Pendência nova (10):** não há ferramenta para publicar os dados que as migrações 12 a 16 expõem: licenças de lote, regras e tratamentos de nomes, listas do MMA. Ver `PLANO_MIGRACOES.md`, seção 5.
- **Pendência nova (11):** scripts de reversão das migrações 9 a 16, a escrever e testar antes do bloco A.

**Atualização em 02/12/2026 (Fase 20.3):**
- **Pendência 3 (IUCN):** a proposta virou a migração 17, aplicada no grupo atômico 15 + 16 + 17 numa só transação, sem janela de exposição. Leitura pública só com migração futura, depois da autorização.
- **Pendência 10 (ferramenta do bloco C):** `scripts/banco/publicar-dados.mjs`, testada localmente. Falta o adaptador remoto.
- **Pendência 11 (reversão):** `supabase/reversao/` e `scripts/banco/reverter.mjs`, testados localmente. Falta o executor remoto.
- Detalhes em `PLANO_MIGRACOES.md`, seção 9.
