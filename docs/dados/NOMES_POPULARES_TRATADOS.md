# Nomes populares tratados

**Situação (01/12/2026):** implementado e aplicado **só no banco local**. O Supabase ainda não recebeu as migrações 9 a 14 nem os arquivos de regras e tratamentos.

## O que é

O registro original (`protegido.nome_popular_recebido`) nunca muda. Um **tratamento** é uma proposta ligada a um registro original, com tipo, justificativa e fonte documental. O nome resultante fica em `protegido.nome_popular_tratado`, e a decisão humana fica em `protegido.decisao_tratamento_nome_popular`. As três tabelas são somente inserção.

A camada pública mostra o **nome efetivo**:

- o nome tratado, quando há tratamento aprovado em vigor;
- o original, nos demais casos.

O original continua em `nome_recebido`, e o tratamento aparece na proveniência. A ordem de precedência é: regra de exclusão em vigor, depois tratamento em vigor, depois o original.

| Objeto | Natureza | Função |
|---|---|---|
| `protegido.tratamento_nome_popular` | dado tratado | proposta: registro original, tipos, justificativa, fonte documental, link, quem propôs e quando |
| `protegido.nome_popular_tratado` | dado tratado | nome tratado; idioma e região tratados (nulo = os do original); espécime-testemunho; anotação linguística |
| `protegido.decisao_tratamento_nome_popular` | decisão humana | aprovada, rejeitada ou revogada; a última decisão vale |
| `protegido.tratamento_nome_popular_vigente` | view | tratamentos cuja última decisão é "aprovada" |
| `protegido.nome_popular_efetivo` | view | nome efetivo de cada registro, com o original ao lado |
| `publico.nome_popular` | view pública | nome efetivo, `natureza` (`original` ou `tratado`), original e tratamento |

**Tipos de tratamento:**

- `separacao_de_citacao`
- `separacao_de_anotacao_linguistica`
- `correcao_ortografica`
- `correcao_de_idioma`
- `correcao_de_regiao`

**Gatilhos garantem que:**

- cada campo tratado exige o tipo correspondente;
- nomes tratados só podem ser acrescentados antes da primeira decisão;
- não se decide tratamento sem nome tratado;
- um registro original tem no máximo um tratamento em vigor;
- só um tratamento em vigor pode ser revogado;
- nenhuma decisão tem data anterior à última.

## Tratamentos aprovados

| Registro (local) | Original | Publicado | Separado para a proveniência | Fonte |
|---|---|---|---|---|
| 10031 | `num-chí-(dialeto-ticuna)` | `num-chí` | anotação linguística `dialeto-ticuna` | Londoño & Clark (2002), *Novon* 12(1): 64–76 |
| 17105 | `Mororó (B. Pickel 221)` | `Mororó` | espécime-testemunho `B. Pickel 221` | Santos et al. (2022), *Phytotaxa* 576(3): 289–296 |
| 17893 | `Pé-de-cabra (L.A. Mattos-Silva et al. 505)` | `Pé-de-cabra` | espécime-testemunho `L.A. Mattos-Silva et al. 505` | Santos et al. (2022), *Phytotaxa* 568(2): 213–220 |

Os trechos de nome popular das três obras foram conferidos em 01/12/2026 (Plazi e archive.org) e estão transcritos em `fonte_documental`.

O **4499** (`camarã0`) não tem tratamento nem exclusão e segue publicado como recebido, até haver decisão específica.

No **10031**, idioma (ESPANHOL) e região (Brasil e Colômbia) continuam os informados pela fonte. A obra indica que "num-chí" é ticuna, mas a correção de idioma (`correcao_de_idioma`) não foi aprovada.

## Como aplicar, auditar e reverter

```
node scripts/banco/tratamentos-nome-popular.mjs
```

O script lê `dados/referencias/tratamentos-nome-popular.json` e grava no banco local. Ele:

- confere cada original pela fonte, versão, taxonID, nome, idioma, região e id;
- recusa tudo se algo divergir;
- não grava de novo o que já está gravado;
- recusa um tratamento já gravado com conteúdo diferente;
- refaz o índice de busca.

**Reverter:** acrescente ao tratamento uma decisão `{"situacao": "revogada", ...}` com data posterior e rode o script. O original volta à camada pública e à busca, e o histórico continua completo.

**Corrigir:** revogue o tratamento e proponha outro, com outra `proposta_em`.

**Auditoria:**

```sql
select t.id, p.id as registro, p.nome as original, nt.nome as tratado, t.tipos, t.fonte_documental,
       t.proposta_por, t.proposta_em, d.situacao, d.decidido_por, d.decidido_em, d.justificativa
from protegido.tratamento_nome_popular t
join protegido.nome_popular_recebido p on p.id = t.nome_popular_id
join protegido.nome_popular_tratado nt on nt.tratamento_id = t.id
join protegido.decisao_tratamento_nome_popular d on d.tratamento_id = t.id
order by t.id, d.decidido_em, d.id;
```

## Fora desta etapa

- Divisão de nomes em lista: o tipo não existe, e a aprovação de um tratamento com mais de um nome é recusada.
- Agregação das 258 repetições com região ou idioma diferentes.
- Integração do CTFB.
- Publicação no Supabase: migrações 9 a 14, licença do lote, regras e tratamentos (o mesmo arquivo e o mesmo script, adaptado ao remoto), e depois `reconstruir_indice_busca()`. O publicador atual não copia essas tabelas.
