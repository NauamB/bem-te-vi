# Plano de sincronização das migrações 9 a 16 com o Supabase (Fase 20.2)

**Situação em 02/12/2026.** Na validação remota da Fase 20.1, o Supabase tinha as migrações 1 a 8, com SHA-256 idêntico ao local; as 9 a 16 estavam ausentes. **Nada foi aplicado.** Este plano é só para revisão humana: cada bloco precisa de autorização própria.

Toda a análise abaixo foi feita localmente:
- leitura dos arquivos;
- bancos PGlite **em memória**, descartados ao fim, em `tests/banco/fase20-migracoes.test.mjs`;
- o banco local persistente (`dados/banco-local`) e o Supabase não foram tocados.

> **Atualização da Fase 20.3 (02/12/2026).** As seções 1 a 8 são o plano da Fase 20.2, mantido como registro. O que mudou, e o plano de execução **vigente**, estão na seção 9:
> - a proposta da IUCN virou a migração 17, aplicada num **grupo atômico** com a 15 e a 16;
> - os scripts de reversão existem e foram testados;
> - a ferramenta de publicação do bloco C existe e foi testada.

## 1. Numeração (conferida pelos nomes dos arquivos)

| # | Arquivo |
|---|---|
| 9 | `20261118180000_leitura_sem_schema_extensions` |
| 10 | `20261130120000_indice_de_busca_por_palavras` |
| 11 | `20261130130000_regras_de_nome_popular` |
| 12 | `20261130140000_proveniencia_do_nome_popular` |
| 13 | `20261201120000_tratamento_de_nome_popular` |
| 14 | `20261201130000_nome_popular_efetivo` |
| 15 | `20261201140000_categoria_iucn_publica` |
| 16 | `20261201150000_listas_nacionais_de_ameacadas` |

Os documentos da Fase 19 chamavam a 15 de "14" e a 16 de "15 e 16". Foram corrigidos em 02/12/2026, com a correção indicada no texto.

## 2. O que cada migração cria e altera

**Nenhuma das migrações 9 a 16 insere, altera ou apaga dados** (teste "nenhuma migração de 9 a 16 insere, altera ou apaga dados"). Os dados que elas expõem dependem de cargas separadas; ver a seção 5.

| # | Cria ou altera | Remove e recria | Permissões e segurança |
|---|---|---|---|
| 9 | — | — | `revoke usage on schema extensions from bemtevi_leitura`. Reduz privilégio |
| 10 | Função `protegido.chave_busca`; view materializada `protegido.indice_busca` (com 2 índices); função `protegido.reconstruir_indice_busca`; view `publico.busca_palavra` | `publico.busca` (mesmas colunas) | `revoke all … from public` nos objetos de `protegido`; `select` em `publico.busca` e `publico.busca_palavra` para `bemtevi_leitura` |
| 11 | Tabelas `protegido.regra_nome_popular` e `decisao_regra_nome_popular` (somente inserção, **com RLS**); view `protegido.regra_nome_popular_vigente` | — | Nada em `publico`. `revoke all` na view vigente |
| 12 | Tabela `protegido.licenca_do_lote` (somente inserção, **com RLS**); função `protegido.idioma_iso` | `indice_busca`, `publico.busca`, `publico.busca_palavra`, **`publico.nome_popular`** (ganha colunas de proveniência) | `execute` em `idioma_iso` e `chave_busca` para `bemtevi_leitura`; `select` nas views recriadas |
| 13 | Tabelas `protegido.tratamento_nome_popular`, `nome_popular_tratado` e `decisao_tratamento_nome_popular` (**com RLS**); view vigente; 2 funções de gatilho com seus gatilhos | — | Nada em `publico` |
| 14 | View `protegido.nome_popular_efetivo` | `indice_busca`, `publico.busca`, `publico.busca_palavra`, `publico.nome_popular` (nome efetivo e natureza) | `select` nas views recriadas |
| 15 | Função `protegido.nome_categoria_conservacao`; **view `publico.avaliacao_iucn`** | Restrição `fonte_papel_check` (passa a aceitar `conservacao`) | `execute` na função e **`select` em `publico.avaliacao_iucn` para `bemtevi_leitura`**, o que publica a IUCN |
| 16 | Tabela `protegido.avaliacao_nacional_recebida` (somente inserção, **com RLS**); view `publico.avaliacao_nacional` | — | `select` em `publico.avaliacao_nacional` para `bemtevi_leitura` |

**Operações destrutivas:** só remoção e recriação de views e da view materializada, na mesma transação, e a troca de uma restrição CHECK por outra mais ampla. Nenhuma tabela ou coluna com dados é removida.

**Compatibilidade:** todas as colunas públicas que existem com 1 a 8 continuam existindo com 1 a 16 (teste "nenhuma coluna pública … some"). O código antigo continua funcionando depois das migrações.

## 3. Mapa de dependências

Obtido aplicando 9 a 16 com **uma migração omitida por vez** e registrando qual falha por causa direta dela (teste "dependências diretas"):

```
1–8 (Supabase hoje)
 ├─ 9   (independente)
 ├─ 10 ─┬─ 11 ─┐
 │      ├─ 12 ◄┘ (12 usa chave_busca da 10 e regra_nome_popular_vigente da 11)
 │      └─ 13
 │           14 ◄─ 11, 12, 13   (regra vigente, licenca_do_lote, tratamento vigente)
 └─ 15 (só 1–8)
      16 ◄─ 12 (licenca_do_lote), 15 (nome_categoria_conservacao)
```

| Omitida | Falham por causa direta |
|---|---|
| 9 | nenhuma |
| 10 | 11, 12, 13 (`chave_busca`) |
| 11 | 12, 14 (`regra_nome_popular_vigente`) |
| 12 | 14, 16 (`licenca_do_lote`) |
| 13 | 14 (`tratamento_nome_popular_vigente`) |
| 14 | nenhuma |
| 15 | 16 (`nome_categoria_conservacao`) |
| 16 | nenhuma |

**Exigido pelo código atual:**

| Código | Objeto | Migração |
|---|---|---|
| Busca | `publico.busca_palavra` | 10, recriada na 14 |
| Perfil | `publico.nome_popular` com `idioma_iso`, natureza e proveniência | 12 e 14 |
| Perfil | `publico.avaliacao_nacional`, consultada sempre | 16, que exige a 15 |
| Perfil | `publico.avaliacao_iucn` | 15. Só com `PUBLICAR_CATEGORIA_IUCN=sim` |

O perfil do código atual só funciona no remoto depois da 16, e portanto da 15.

## 4. IUCN × MMA

**Problema:** a 16 (MMA) precisa de dois objetos da 15: a função `nome_categoria_conservacao` e o papel `conservacao`. A 15 também cria `publico.avaliacao_iucn` e dá leitura a `bemtevi_leitura`. Desligar `PUBLICAR_CATEGORIA_IUCN` **não basta**: a view continuaria legível pelo papel do site, ou seja, publicada no banco. A 15 não insere dados; ela expõe a coluna `iucn_red_list_category` de `protegido.ocorrencia_recebida`, que está no Supabase desde a migração 6, sem leitura pública.

**Alternativas:**

| | Como | Avaliação |
|---|---|---|
| **A (recomendada)** | Aplicar 15 e 16 e, em seguida, a proposta `supabase/propostas/20261202120000_avaliacao_iucn_sem_leitura_publica.sql` (`revoke select on publico.avaliacao_iucn from bemtevi_leitura`) | Testada. Ver a lista abaixo |
| B | Reescrever a 15 em duas (base de conservação × view da IUCN) | **Inviável sem quebrar a regra do projeto:** a 15 já está aplicada no banco local, e `local.mjs` recusa migração alterada. Exigiria reconstruir o banco local |
| C | Não aplicar 15 nem 16 e tornar o código tolerante à falta de `avaliacao_nacional` | Muda o comportamento do perfil. Adia as listas do MMA |

**O que os testes demonstram para a alternativa A** (`tests/banco/fase20-migracoes.test.mjs`, bloco "proposta"):
- `bemtevi_leitura` (e quem o herda, como `bemtevi_site`), `anon` e `authenticated` **não** leem `publico.avaliacao_iucn`. A consulta como `bemtevi_leitura` recebe `permission denied`.
- Nenhuma view legível pelo papel de leitura tem coluna de categoria da IUCN.
- `publico.avaliacao_nacional` depende de `nome_categoria_conservacao` e de `licenca_do_lote`, **não** de `avaliacao_iucn`, e continua legível. O papel `conservacao` é aceito.
- Todas as tabelas de `protegido` têm RLS. `bemtevi_leitura` não tem privilégio de escrita em nada, não lê `protegido` e lê todas as views de `publico`, menos `avaliacao_iucn`.
- Busca e perfil respondem 200 com a IUCN desligada. A espécie sensível não aparece em células.
- Com `PUBLICAR_CATEGORIA_IUCN=sim` sem migração que conceda a leitura, o perfil **falha** em vez de publicar.

**Janela entre a 15 e a proposta:** `scripts/banco/remoto.mjs migrar` aplica cada arquivo numa transação. Entre o fim da 15 e o fim da proposta, `publico.avaliacao_iucn` fica legível por `bemtevi_leitura`.
- A Fase 20.1 confirmou que `anon` e `authenticated` **não têm `USAGE` em `publico`**. Só os membros de `bemtevi_leitura` (o papel do site) leriam nesse intervalo, e o site não consulta a view.
- Para eliminar a janela, a 15, a 16 e a proposta precisariam rodar numa única transação. O `migrar` atual não faz isso; seria uma mudança de ferramenta, a autorizar.

## 5. Dados que as migrações expõem, mas não carregam

Estes dados existem **só no banco local**. Nenhuma ferramenta os publica hoje: `publicar.mjs` só publica referências em tabelas vazias.

| Dado | Tabela | Efeito no site enquanto faltar |
|---|---|---|
| Licença dos lotes | `licenca_do_lote` | `nome_popular` sem licença. O Assistente retém os nomes (barreira da Fase 17.1) |
| Regras de exclusão de nomes | `regra_nome_popular` e decisões | Continuam visíveis os 69 nomes que seriam excluídos (situação atual do remoto, sem regressão) |
| Tratamentos de nomes | `tratamento_nome_popular`, `nome_popular_tratado` e decisões | Nomes aparecem como recebidos (situação atual) |
| Listas do MMA | fonte `mma-especies-ameacadas`, lotes 6 a 9, `avaliacao_nacional_recebida` | `avaliacao_nacional` vazia. **Corrigido nesta fase:** o perfil passa a dizer "listas nacionais não carregadas" em vez de "não consta" (`fontes_carregadas.nacional` deriva de lote com papel `conservacao`) |
| Índice de busca | `protegido.reconstruir_indice_busca()` | Recriado com dados pelas próprias migrações 10, 12 e 14. Precisa ser refeito depois de cada carga de nomes |

## 6. Sequência proposta

| Bloco | Migrações | Classificação | Pré-condições | Verificação depois (só leitura) |
|---|---|---|---|---|
| **0** | — | — | Autorização escrita; senha administrativa nova; rede que permita PostgreSQL com TLS; backup do Supabase (exportação do schema e das views de `publico`); `npm run test:banco` verde; validação remota de base (Fase 20.1) recente | — |
| **A** | 9 → 10 → 11 → 12 → 13 → 14 | **Seguro para publicação:** só estrutura; nenhum dado novo exposto além da proveniência pública dos nomes | Bloco 0 | Repetir `validacao-remota.mjs`: migrações 1 a 14 com SHA-256 igual; `busca_palavra` e as colunas novas de `nome_popular` presentes; contagens iguais às da Fase 20.1; busca com status 200; `bemtevi_leitura` sem USAGE em `extensions` e sem nenhum privilégio novo além de SELECT |
| **B** | 15 → 16 → proposta (promovida a migração, com o mesmo nome) | **Bloqueado** até decidir a alternativa A da seção 4 | Bloco A verificado; decisão escrita; proposta copiada para `supabase/migrations/` e `test:banco` verde | `has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') = false`; `avaliacao_nacional` legível e vazia; perfil com status 200 dizendo "listas nacionais não carregadas" |
| **C** | Cargas de dados da seção 5 | **Bloqueado:** exige ferramenta de publicação nova (inexistente), revisada e testada | Blocos A e B verificados | Contagens remotas iguais às locais: 18.163 nomes populares, lotes 6 a 9, associações nacionais; auditoria `consistencia.mjs` com 0 falhas nas 18 espécies |
| **D** | Push e deploy do código | Bloqueado até A e B (o código atual exige 10 a 16) | Blocos A e B; C recomendado | Validação remota e site publicado |

**Fora desta sequência,** cada uma com decisão própria:
- migração nova para "Pouco Preocupante" (pendência 1);
- termos de uso do GBIF Backbone (pendência 2);
- concessão de leitura da IUCN, só depois da licença.

## 7. Critérios de interrupção e reversão

- **Interromper imediatamente:**
  - qualquer erro de migração (o `migrar` para sozinho, e a migração com erro é desfeita);
  - SHA-256 remoto diferente do local;
  - contagem diferente da Fase 20.1;
  - `bemtevi_leitura` com privilégio novo além de SELECT em `publico`;
  - `avaliacao_iucn` legível ao fim do bloco B;
  - rota com status 500 que não existia.
- **Reversão:** não há migrações de reversão, e cada migração já aplicada fica registrada. Como nenhuma das 9 a 16 altera dados, a reversão de cada bloco é estrutural:
  - **9:** devolver o `usage` em `extensions` a `bemtevi_leitura`;
  - **10 a 14:** remover os objetos novos e recriar `publico.busca` e `publico.nome_popular` com as definições das migrações 1 a 8;
  - **15 e 16:** remover as views e a tabela novas, e restaurar `fonte_papel_check`;
  - em todos os casos, remover o registro em `supabase_migrations.schema_migrations`.

  **Esses scripts de reversão não existem.** Precisam ser escritos e testados localmente, aplicando e revertendo sobre um banco 1 a 8 em memória, antes de autorizar o bloco A.

## 8. Testes

`tests/banco/fase20-migracoes.test.mjs`, além da suíte inteira (`npm run test:banco`):
- numeração e ausência de comandos de dados;
- mapa de dependências por omissão;
- compatibilidade das colunas públicas;
- objetos exigidos pelo código;
- proposta da IUCN: privilégios, colunas, `pg_depend`, RLS, busca, perfil, espécie sensível e lista nacional não carregada.

## 9. Fase 20.3: estado atual e plano de execução vigente

### 9.1 IUCN sem janela de exposição (grupo atômico)

**Decisão humana:** a IUCN não terá leitura pública enquanto a autorização de publicação não for confirmada.

**Mecanismo:**
- A proposta virou a migração **17** (`20261202120000_avaliacao_iucn_sem_leitura_publica`), em `supabase/migrations/`.
- `GRUPOS_ATOMICOS` (`scripts/banco/local.mjs`) declara 15 + 16 + 17 como grupo. `planejarLotes` junta as pendentes do grupo num único lote, aplicado **numa só transação**, tanto pelo banco local (`aplicarMigracoes`) quanto pelo `scripts/banco/remoto.mjs migrar`, que segue não executado.
- Um grupo incompleto na lista de arquivos é recusado.
- A migração 15 **não foi alterada**.

**Por que não há janela:** DDL é transacional no PostgreSQL. A view criada e liberada pela 15 só se torna visível para outras sessões no `commit`, e nesse momento a 17 já retirou a leitura. Uma falha em qualquer ponto desfaz o grupo inteiro.

**Evidência** (`tests/banco/fase20-migracoes.test.mjs`):
- o planejador produz 9 a 14 uma a uma e depois o grupo;
- um grupo incompleto é recusado;
- uma falha dentro do grupo deixa o banco sem `avaliacao_iucn` e sem `avaliacao_nacional`;
- depois de **cada** commit, a view não existe ou não é legível;
- um banco novo termina com 17 migrações e a IUCN sem leitura.

**Limitação:** o PGlite tem uma única conexão. A invisibilidade para outra sessão antes do commit vem da semântica transacional do PostgreSQL e não foi observada com duas conexões simultâneas. O que foi demonstrado é que nenhum estado confirmado expõe a view.

**Efeito local:** o banco local persistente (`dados/banco-local`, com 16 migrações) **não foi alterado**. Na próxima execução de `npm run banco:local`, a 17 será aplicada sozinha (a 15 e a 16 já estão lá) e o perfil local com `PUBLICAR_CATEGORIA_IUCN=sim` passará a falhar em vez de mostrar a categoria, como decidido.

### 9.2 Reversão

Os scripts estão em `supabase/reversao/` e o executor local em `scripts/banco/reverter.mjs`. Ver `supabase/reversao/README.md`.
- Testados para cada estado de destino, do 14 ao 8: estrutura idêntica e dados preservados.
- Recusam-se a remover estrutura com dados.
- Não devolvem a leitura da IUCN.
- **Não há executor remoto:** reverter no Supabase exigirá autorização e um adaptador revisado.

### 9.3 Publicação do bloco C

`scripts/banco/publicar-dados.mjs` (`planejarPublicacao`, `publicarDados`) recebe as conexões de origem e destino e **não se conecta a nada**. Não há caminho remoto.

**O que ele faz:**
- **Tabelas:** fonte e lotes do MMA, arquivo original, licenças dos lotes, linhas das listas, regras e tratamentos de nomes, nessa ordem. Nada da IUCN, de ocorrências nem de revisão de conjuntos.
- **Pré-condições:** destino com as estruturas das migrações; `avaliacao_iucn` sem leitura pública.
- **Validações antes de gravar:**
  - licenças só CC0 e CC BY 4.0, com evidência (CC BY-NC e "outra" interrompem);
  - SHA-256 do lote, do arquivo e do manifesto do MMA coincidem;
  - referências existem (lotes, nomes populares recebidos).
- **Gravação:** idempotente (linha igual é ignorada; linha diferente interrompe, nunca sobrescreve), numa única transação, com identificadores preservados e sequências ajustadas.
- **Conferência:** contagens antes e depois e MD5 origem × destino.
- **Fim:** reconstrói o índice de busca.

**Evidência** (`tests/banco/fase20-publicacao.test.mjs`, 11 testes), em bancos isolados com dados sintéticos:
- a publicação completa reproduz no destino os mesmos nomes efetivos, a mesma lista nacional e a mesma busca da origem;
- o perfil passa de "listas não carregadas" para a categoria com fonte e licença;
- a segunda execução não grava nada;
- interrompem sem gravar: conflito, CC BY-NC, IUCN legível, SHA-256 divergente e referência ausente;
- uma falha no meio desfaz tudo;
- a auditoria do percurso público fica sem falhas depois da publicação.

**Para o Supabase, ainda falta:**
- um adaptador de conexão (postgres.js) com a mesma interface;
- fixar `TimeZone = UTC` nas duas sessões, porque as datas entram no MD5;
- revisão humana e autorização.

**Dados reais que seriam publicados**, segundo o banco local (só leitura, 02/12/2026):
- licenças dos lotes 2 e 6 a 9, todas CC BY 4.0;
- 1 regra e 1 decisão;
- 3 tratamentos, 3 nomes tratados e 3 decisões;
- fonte do MMA, lotes 6 a 9, 4 arquivos originais e 5.034 linhas das listas.

### 9.4 Plano de execução vigente (nada autorizado no Supabase)

| Passo | O quê | Situação |
|---|---|---|
| 0 | Pré-condições: autorização escrita; rede com PostgreSQL e TLS; senha nova; validação remota recente (`validacao-remota.mjs`); `test:banco` e `test:e2e` verdes | Testes verdes em 02/12/2026 |
| A | `migrar`: 9 → 14, uma por transação | **Não autorizado** |
| B | `migrar`: grupo 15 + 16 + 17 numa única transação | **Não autorizado.** Pronto do ponto de vista técnico |
| C | Publicação do bloco C, com adaptador remoto a escrever e revisar | **Não autorizado.** Ferramenta testada localmente |
| D | Push e deploy | Só depois de A e B |

**Verificação depois de cada passo:**
- `validacao-remota.mjs` (só leitura): SHA-256 das migrações, contagens, privilégios;
- `has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') = false`;
- rotas de busca e perfil com status 200;
- auditoria das 18 espécies.

**Interromper** nas condições da seção 7.

**Reverter** com os scripts da seção 9.2, que ainda precisam de um executor remoto autorizado.

## 10. Fase 20.4: preparação final (02/12/2026, só local)

- **Adaptador de escrita:** `scripts/banco/adaptador-remoto.mjs`.
  - Uma credencial por função: `SUPABASE_MIGRACAO_URL`, `SUPABASE_REVERSAO_URL`, `SUPABASE_PUBLICACAO_URL`, `SUPABASE_BACKUP_URL` e `BANCO_LEITURA_URL`. As de dono recusam o papel do site, e a de validação recusa administrador.
  - TLS verificado; transações explícitas com `set local time zone 'UTC'` e tempo máximo.
  - Guarda por função: só os comandos previstos passam.
  - Simulação gera o texto de revisão com o SHA-256; a execução exige esse SHA-256 e recusa plano ou banco que mudou.
  - Trava `EXECUCAO_REMOTA_LIBERADA = false`. A linha de comando só simula.
  - **Não executado contra o Supabase.**
  - Testes: `tests/banco/fase20-adaptador.test.mjs`, com driver PGlite.
- **Atomicidade com duas sessões:** `tests/postgres/atomicidade-15-17.test.mjs`, que exige PostgreSQL real e descartável (`TESTE_POSTGRES_URL`). **Não executado:** não há PostgreSQL, Docker nem WSL nesta máquina. O requisito **não** está aprovado e bloqueia o passo B (`CHECKLIST_EXECUCAO_REMOTA.md`, item 0.3).
- **Backup e recuperação:** `scripts/banco/backup.mjs` e `BACKUP_E_RECUPERACAO.md`. Testes: `tests/banco/fase20-backup.test.mjs`, mais um ensaio sobre cópia do banco local.
- **Pré-validação:** `CHECKLIST_EXECUCAO_REMOTA.md`.

> Atualização da Fase 20.5: o teste de atomicidade com duas sessões foi executado e **aprovado** num PostgreSQL 17.11 local e descartável (`RELATORIO_FASE_20_5.md`).

## 11. Fase 20.6: sequência operacional vigente (03/12/2026, só local)

A sequência detalhada, etapa por etapa, com pré-condições, credenciais, comandos, critérios de interrupção, recuperação e evidências, está em **`PLANO_OPERACIONAL.md`**. Ela substitui a tabela 9.4 como referência de execução. Nada foi autorizado.

- **Bloqueios e limites:** `BLOQUEIOS_E_TEMPOS.md`.
  - Mapa medido de 9 a 17.
  - As migrações 12 e 14 indisponibilizam a busca por ~10 s.
  - O grupo 15–17 trava `fonte` por ~11 ms.
  - Limites do adaptador justificados e testados.
- **Privilégios:** `PRIVILEGIOS_E_CREDENCIAIS.md`.
  - Matriz por operação.
  - Proposta de papéis mínimos `supabase/propostas/papeis-minimos.sql`, testada localmente com um dono não superusuário, a aplicar **depois** das migrações 9 a 17.

## 12. Migração 18 e carga do CTFB (04/12/2026, só local)

**Migração 18:** `20261204120000_nome_popular_associado_por_nome_cientifico`. Nomes populares da fauna pelo Catálogo Taxonômico da Fauna do Brasil (CTFB). Detalhes da fonte e do critério em `docs/dados/NOMES_POPULARES_FAUNA.md`.

| Aspecto | Situação |
|---|---|
| Cria | `protegido.associacao_por_nome_cientifico` (somente inserção, RLS, sem acesso público) |
| Remove e recria | `protegido.indice_busca`, `publico.busca`, `publico.busca_palavra`, `publico.nome_popular` (mesmas colunas, na mesma ordem) |
| Altera | `protegido.idioma_iso` (`create or replace`; só acrescenta rótulos; privilégios preservados) |
| Insere dados | Não (teste "nenhuma migração de 9 a 18 insere, altera ou apaga dados") |
| Depende de | 10 (`chave_busca`, `reconstruir_indice_busca`), 11 (`regra_nome_popular_vigente`), 12 (`idioma_iso`, `licenca_do_lote`) e 14 (`nome_popular_efetivo`). Vem depois do grupo 15–17, sozinha, numa transação |
| Código do site | **Não é exigida.** Nenhum objeto novo é lido pelo código; sem a 18, a fauna só fica sem nomes populares. Com 1 a 17 o site funciona |
| Bloqueio | Como a 14: recria o índice e `publico.nome_popular`, o que mantém AccessExclusive durante o `REFRESH`. No volume do Supabase, estimar a mesma janela de ~10 s da 14 (`BLOQUEIOS_E_TEMPOS.md`); medir antes de executar |
| Reversão | `supabase/reversao/20261204120000.reverter.sql`, testada (estado 17 idêntico, dados preservados). Recusa se a associação tiver linhas |

**Aplicação local (04/12/2026).** O banco local persistente passou de 16 para 18 migrações: a 17, que já estava prevista para a próxima abertura, e a 18, aplicadas por `aplicarMigracoes` ao abrir o banco. Backup antes: `~/Downloads/bem-te-vi-backups/banco-local-20261204-antes-migracoes-17-18-e-ctfb` + `.sha256` (1.166 arquivos conferidos).

**Carga do CTFB no banco local (lote 10, `node scripts/ingestao/ctfb.mjs carregar`):**

| Item | Quantidade |
|---|---|
| Nomes populares recebidos (todos, como vieram) | 52.484 |
| Táxons do CTFB guardados (recorte do manifesto) | 36.255 |
| Espécies de fauna associadas (`binomio_identico_aceito_unico`) | 1.890 de 2.194 |
| … com família divergente (reclassificação; registrado como evidência) | 271 |
| Não associadas: ambíguas / só sinônimo / ausentes do CTFB | 8 / 141 / 155 |
| Espécies que ganharam nome popular | 490 |
| Nomes populares associados (570 em português) | 647 |
| … recebidos como lista num só campo (não divididos) | 82 |

**Bloco C (publicação), ampliado e não autorizado.** Publicar no Supabase exige, além do que está na seção 9: aplicar a 18; criar a fonte `ctfb`, o lote, a licença do lote e o arquivo original; copiar os nomes recebidos e as associações; reconstruir o índice. Volume medido no banco local: 4,5 MB de nomes populares recebidos, 7,6 MB de táxons e 0,4 MB de associações. É possível publicar só os 647 nomes associados (58 kB), mas isso é uma decisão de recorte a registrar. A ferramenta `publicar-dados.mjs` ainda não conhece o CTFB.

## 13. Migração 19 e consolidação da base taxonômica (07/12/2026, só local)

**Migração 19:** `20261207120000_referencia_fauna_e_divulgacao`. CTFB como referência da fauna (recorte MT), distribuição declarada, atualização incremental de versão de referência e regra formal de divulgação geográfica. Relatório: `docs/dados/ETAPA2_2_CONSOLIDACAO.md`.

| Item | Situação |
|---|---|
| Banco local | 19 migrações. Cópia de segurança antes: `~/Downloads/bem-te-vi-backups/banco-local-20261207-etapa22-antes-migracao-19` (+ `.sha256`) |
| Dados locais | lote 11 (CTFB, recorte MT: 10.010 espécies novas, 11.207 declarações BR-MT, 11.900 correspondências efetivas e 135 candidatas); regra de divulgação v1 e sensibilidade pela lista nacional (`scripts/banco/sensibilidade.mjs`) |
| Supabase | **nada aplicado.** A 19 depende da 18; entra depois dela, numa transação própria. A publicação do recorte e da regra exige o bloco C ampliado e autorização |
| Reversão | dados: `scripts/banco/sensibilidade.mjs reverter` e `scripts/ingestao/ctfb-referencia.mjs reverter`; estrutura: `supabase/reversao/20261207120000.reverter.sql` (recusa se houver dados). Testada numa cópia do banco local: retrato idêntico ao de antes da etapa |
| Efeito público | 168 ocorrências de 53 espécies ameaçadas só na lista nacional passam de célula de 0,1° para município (regra v1) |

## 14. Etapa 4 — preparação local (09/12/2026, só local)

O bloco C deixou de depender de ferramenta inexistente: `scripts/banco/publicar-dados.mjs` passou a publicar os lotes 10 a 12, as tabelas da migração 19, a regra v1 e as marcas nacionais, e a alterar (só a partir do estado anterior registrado) os 16 nomes científicos e as 2 espécies que a atualização da Flora e Funga mudou. O recorte do lote 10 é **decisão humana** e a ferramenta recusa planejar sem ele. A sequência 9 → 19 e a publicação foram ensaiadas no PostgreSQL descartável a partir de um banco montado como o Supabase. Os valores da linha **C** da tabela acima (18.163 nomes, lotes 6 a 9) são anteriores aos lotes 10 a 12: os valores esperados atuais estão em `PLANO_OPERACIONAL.md` (etapas 7 e 8) e o relatório em `docs/infra/ETAPA4_PREPARACAO_LOCAL.md`.
