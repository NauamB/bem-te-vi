-- Bem-te-vi — Fase 20.3: categoria da IUCN sem leitura pública (migração 17).
--
-- A migração 16 (20261201150000_listas_nacionais_de_ameacadas, listas do MMA) depende de dois objetos criados pela 15
-- (20261201140000_categoria_iucn_publica): a função protegido.nome_categoria_conservacao e o papel 'conservacao' de
-- protegido.fonte. A 15 também cria publico.avaliacao_iucn com leitura para bemtevi_leitura, o que publicaria a
-- categoria da IUCN, cuja licença de redistribuição está pendente. A 15 já está aplicada no banco local e não muda.
--
-- 15, 16 e esta 17 formam um GRUPO ATÔMICO (GRUPOS_ATOMICOS em scripts/banco/local.mjs): as pendentes do grupo são
-- aplicadas numa única transação, local e remotamente. Como DDL é transacional no PostgreSQL, nenhuma outra sessão
-- chega a ver a view com leitura pública, e uma falha desfaz o grupo inteiro.
--
-- Efeito: publico.avaliacao_iucn continua existindo, mas só o dono a lê. bemtevi_leitura, quem o herda
-- (bemtevi_site), anon e authenticated não leem. Nenhum dado é inserido, alterado ou removido. Publicar a categoria
-- exigirá migração própria, depois da decisão sobre a licença; até lá, PUBLICAR_CATEGORIA_IUCN=sim faz o perfil falhar
-- em vez de publicar. Testes: tests/banco/fase20-migracoes.test.mjs e tests/banco/fase20-reversao.test.mjs.

revoke select on publico.avaliacao_iucn from bemtevi_leitura;

comment on view publico.avaliacao_iucn is 'NÃO PUBLICADA (sem leitura para bemtevi_leitura) enquanto a licença de redistribuição da IUCN estiver pendente. Categoria GLOBAL da Lista Vermelha da IUCN por espécie, como o GBIF a atribuiu aos registros publicados (conjuntos aprovados). Uma linha por categoria encontrada, com a contagem; concordancia = divergente quando há mais de uma. Ano, identificador da avaliação e versão da lista não são informados pelo registro (nulos). NE = não avaliada; ameaçada = CR, EN ou VU.';
