-- REVERSÃO de 20261130120000_indice_de_busca_por_palavras (Fase 20.3). NÃO é migração: nenhuma ferramenta aplica esta pasta automaticamente.
-- Desfaz só a estrutura criada pela migração; recusa-se a rodar se isso apagar dados. Testada em
-- tests/banco/fase20-reversao.test.mjs (estado anterior recuperado: estrutura idêntica, dados preservados).
-- Executar na ordem inversa (16 → 9), cada uma numa transação, junto com a remoção do registro da migração.

drop view publico.busca_palavra;
drop view publico.busca;
drop function protegido.reconstruir_indice_busca();
drop materialized view protegido.indice_busca;
drop function protegido.chave_busca(text);

-- publico.busca da migração 20261116200000 (linhas 156–167, copiadas sem alteração):
create view publico.busca as
select n.especie_id, n.nome_busca as chave, n.nome_canonico as texto,
       case when n.status = 'aceito' then 'cientifico' else 'sinonimo' end as tipo
from protegido.nome_cientifico n
where n.especie_id is not null and n.nome_busca is not null
union
select n.especie_id, p.nome_busca, p.nome, 'popular'
from protegido.nome_popular_recebido p
join protegido.nome_cientifico n on n.lote_id = p.lote_id and n.taxon_id = p.taxon_id
where n.especie_id is not null;
comment on view publico.busca is 'Chaves de busca (sem repetição) por nome científico, sinônimo ou nome popular, ligadas à espécie.';
grant select on publico.busca to bemtevi_leitura;
