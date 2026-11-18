// Publicador de ocorrências, Cenário B (Fase 11.5.1), testado entre dois bancos PGlite DESCARTÁVEIS em memória:
// origem = banco "local" com um download SINTÉTICO carregado; destino = banco "remoto" só com as referências.
// Nenhuma conexão com o Supabase.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { carregarDownload } from "../../scripts/ingestao/gbif.mjs";
import { destinoPglite, origemPglite, planejar, publicarLote, retratoDestino, sincronizarRevisoes } from "../../scripts/banco/publicar-ocorrencias.mjs";
import { comoPapel, criarBanco, erroDe } from "./apoio.mjs";
import { BY, dwcaSintetico, REGISTROS } from "./dwca-sintetico.mjs";

const CHAVE = "0000000-000000000000500";
const download = (chave) => ({
  chave, doi: `10.15468/dl.${chave.slice(-3)}`, citacao: "[SINTÉTICO] citação", link: `https://teste.invalid/${chave}.zip`,
  tamanho_bytes: 1, sha256: "e".repeat(64), solicitado_em: "2026-11-18T00:00:00Z", baixado_em: "2026-11-18T01:00:00Z",
});
const carregar = (db, chave, registros = REGISTROS, licencas = undefined) =>
  carregarDownload(db, {
    zip: dwcaSintetico(registros, licencas), download: download(chave), loteDef: { descricao: `[SINTÉTICO] ${chave}`, predicado: {} },
    fonteFlora: "teste-sintetico-taxonomia", ufCodigo: "99",
  });
const contar = async (db, sql, params = []) => (await db.query(`select count(*)::int as n from ${sql}`, params)).rows[0].n;
const tamanho = async (db) => Number((await db.query("select pg_database_size(current_database())::bigint as b")).rows[0].b);
async function retrato(db) {
  const tabelas = ["fonte", "lote", "arquivo_original", "conjunto_dados", "revisao_conjunto", "nome_recebido", "especie", "nome_cientifico",
    "ocorrencia_recebida", "lista_referencia", "taxon_sensivel", "ocorrencia", "ocorrencia_municipio"];
  return Object.fromEntries(await Promise.all(tabelas.map(async (t) => [t, await contar(db, `protegido.${t}`)])));
}

describe("publicador — plano do Cenário B", () => {
  let origem;
  let rel;
  before(async () => {
    origem = await criarBanco({ sinteticos: true });
    rel = await carregar(origem, CHAVE);
  });
  after(() => origem?.close());

  test("só o conjunto aprovado (D1); a proteção do lote inteiro vai junto", async () => {
    const plano = await planejar(origemPglite(origem), CHAVE);
    const d1 = (await origem.query("select id from protegido.conjunto_dados where chave_externa = 'D1'")).rows[0].id;
    assert.deepEqual(plano.conjuntosAprovados, [d1]);
    assert.equal(plano.lote, rel.lote);
    assert.equal(plano.loteTaxonomia, rel.lote_taxonomia);
    assert.deepEqual(plano.tabelas.map((t) => t.tabela), [
      "fonte", "lote", "arquivo_original", "conjunto_dados", "revisao_conjunto", "nome_recebido", "especie", "nome_cientifico",
      "ocorrencia_recebida", "lista_referencia", "taxon_sensivel", "ocorrencia", "ocorrencia_municipio",
    ]);
  });

  test("download inexistente ou sem conjunto aprovado: recusado", async () => {
    assert.match(await erroDe(() => planejar(origemPglite(origem), "9999999-999999999999999")), /não está carregado/);
    const outra = await criarBanco({ sinteticos: true });
    try {
      await carregar(outra, "0000000-000000000000501", REGISTROS.filter((r) => r[1] !== "D1"));
      assert.match(await erroDe(() => planejar(origemPglite(outra), "0000000-000000000000501")), /nenhum conjunto aprovado/);
    } finally {
      await outra.close();
    }
  });
});

describe("publicador — publicação entre bancos descartáveis", () => {
  let origem;
  let destino;
  let rel;
  let resultado;
  before(async () => {
    origem = await criarBanco({ sinteticos: true });
    destino = await criarBanco({ sinteticos: true });
    rel = await carregar(origem, CHAVE);
    resultado = await publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE);
  });
  after(async () => {
    await origem?.close();
    await destino?.close();
  });

  test("publica só os registros do conjunto aprovado, inclusive os rejeitados dele, com os mesmos ids", async () => {
    assert.equal(resultado.tabelas.ocorrencia.linhas, 5, "P1, P2, P3, A2 e A3");
    assert.equal(resultado.tabelas.ocorrencia_recebida.linhas, 8, "os 5 aceitos e os 3 rejeitados de D1 (R1, R2, R5)");
    const ids = (db) => db.query("select id, id_externo, recebida_id from protegido.ocorrencia where lote_id = $1 order by id", [rel.lote]).then((r) => r.rows);
    assert.deepEqual(await ids(destino), await ids(origem).then((l) => l.filter((o) => ["P1", "P2", "P3", "A2", "A3"].includes(o.id_externo))));
    const rejeitados = (await destino.query("select gbif_id from protegido.ocorrencia_recebida where lote_id = $1 and motivo_rejeicao is not null order by 1", [rel.lote])).rows;
    assert.deepEqual(rejeitados.map((r) => r.gbif_id), ["R1", "R2", "R5"]);
  });

  test("conjuntos pendentes (D2, D3, D4) e seus registros não vão para o destino", async () => {
    assert.equal(await contar(destino, "protegido.conjunto_dados where chave_externa in ('D2', 'D3', 'D4')"), 0);
    assert.equal(await contar(destino, "protegido.ocorrencia_recebida where gbif_id in ('A1', 'X1', 'R4')"), 0);
    assert.ok(await contar(origem, "protegido.ocorrencia_recebida where gbif_id in ('A1', 'X1', 'R4')") === 3, "a origem continua com tudo");
  });

  test("camada pública do destino idêntica à da origem; espécie ameaçada só por município", async () => {
    const publico = (db) => comoPapel(db, "bemtevi_leitura",
      `select id, protecao, municipio_codigo, celula_x10, celula_y10, licenca_efetiva from publico.ocorrencia_celula where lote_id = ${rel.lote} order by id`).then((r) => r.rows);
    assert.deepEqual(await publico(destino), await publico(origem));
    const a2 = await comoPapel(destino, "bemtevi_leitura", "select protecao, celula_x10 from publico.ocorrencia_celula where especie = 'Animalis ameacadus'");
    assert.deepEqual(a2.rows, [{ protecao: "municipio", celula_x10: null }]);
    assert.equal(resultado.camada_publica.linhas, 5);
  });

  test("sequências ajustadas: novos ids no destino continuam depois dos publicados", async () => {
    for (const t of ["lote", "ocorrencia", "ocorrencia_recebida", "revisao_conjunto"]) {
      const { rows } = await destino.query(`select nextval(pg_get_serial_sequence('protegido.${t}', 'id')) > (select max(id) from protegido.${t}) as ok`);
      assert.equal(rows[0].ok, true, t);
    }
  });

  test("repetir a publicação não duplica nada: sem conjuntos aprovados novos, nada é gravado (idempotente)", async () => {
    const antes = await retrato(destino);
    const r = await publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE);
    assert.equal(r.nada_a_publicar, true);
    assert.deepEqual(await retrato(destino), antes);
  });

  test("segundo download com o mesmo conjunto aprovado: linhas compartilhadas conferidas, só o novo é copiado", async () => {
    const chave2 = "0000000-000000000000502";
    const novos = [["N1", "D1", "Plantae", "Sinteticus communis", "", "Sinteticus communis", "0.45", "0.45", "2022", BY, {}]];
    await carregar(origem, chave2, novos, { D1: BY });
    const r = await publicarLote(origemPglite(origem), destinoPglite(destino), chave2);
    assert.equal(r.tabelas.conjunto_dados.copiadas_agora, 0, "D1 já estava publicado e idêntico");
    assert.equal(r.tabelas.ocorrencia.linhas, 1);
    assert.equal(await contar(destino, "protegido.ocorrencia where id_externo = 'N1'"), 1);
  });
});

describe("publicador — falhas desfazem tudo", () => {
  let origem;
  before(async () => {
    origem = await criarBanco({ sinteticos: true });
    await carregar(origem, CHAVE);
  });
  after(() => origem?.close());

  const comDestino = async (fn) => {
    const destino = await criarBanco({ sinteticos: true });
    try {
      const antes = await retrato(destino);
      await fn(destino);
      assert.deepEqual(await retrato(destino), antes, "o destino ficou exatamente como antes");
    } finally {
      await destino.close();
    }
  };

  test("erro no meio da cópia (interrupção): transação desfeita", () =>
    comDestino(async (destino) => {
      const erro = await erroDe(() => publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE, {
        aoCopiar: async (tabela) => { if (tabela === "ocorrencia") throw new Error("interrompido"); },
      }));
      assert.match(erro, /interrompido/);
    }));

  test("conteúdo divergente depois da cópia (MD5): transação desfeita", () =>
    comDestino(async (destino) => {
      const erro = await erroDe(() => publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE, {
        aoCopiar: async (tabela, tx) => { if (tabela === "ocorrencia") await tx.consultar("update protegido.ocorrencia set ano = 1999 where id = (select max(id) from protegido.ocorrencia)"); },
      }));
      assert.match(erro, /protegido\.ocorrencia: destino difere da origem/);
    }));

  test("migrações diferentes: recusado antes de gravar", () =>
    comDestino(async (destino) => {
      await destino.exec("delete from bemtevi_local.migracao where nome = (select max(nome) from bemtevi_local.migracao)");
      assert.match(await erroDe(() => publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE)), /migrações diferentes/);
    }));

  test("referência diferente no destino (município): recusado antes de gravar", () =>
    comDestino(async (destino) => {
      await destino.exec("update protegido.municipio set nome = '[SINTÉTICO] outro nome' where codigo_ibge = '9900001'");
      assert.match(await erroDe(() => publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE)), /dependência protegido\.municipio difere/);
    }));

  test("espaço: estimativa acima do limite é recusada antes de gravar", () =>
    comDestino(async (destino) => {
      const limiteBytes = (await tamanho(destino)) + 1;
      assert.match(await erroDe(() => publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE, { limiteBytes })), /espaço insuficiente/);
    }));

  test("espaço: crescimento real acima do limite dentro da transação é desfeito", () =>
    comDestino(async (destino) => {
      const limiteBytes = (await tamanho(destino)) + 2e6;
      const erro = await erroDe(() => publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE, {
        limiteBytes, fatorEstimativa: 0,
        aoCopiar: async (tabela, tx) => {
          if (tabela === "ocorrencia_municipio") await tx.consultar("create temporary table enchimento on commit drop as select repeat('x', 1000) as x from generate_series(1, 20000)");
        },
      }));
      assert.match(erro, /limite de \d+ MB ultrapassado/);
    }));
});

// ---------------------------------------------------------------------------------------------
// Passo 0 da integração: ensaio, trava de sincronia e publicação complementar
// ---------------------------------------------------------------------------------------------
const revisar = (db, chave, tipo, licenca, decisao) =>
  db.query(
    `insert into protegido.revisao_conjunto (conjunto_id, revisor, tipo, licenca_confirmada, condicoes_de_uso, atribuicao_exigida, decisao, justificativa)
     select id, '[SINTÉTICO] revisor', $2, $3, '[SINTÉTICO] termos lidos', '[SINTÉTICO] crédito', $4, '[SINTÉTICO] teste'
     from protegido.conjunto_dados where chave_externa = $1`,
    [chave, tipo, licenca, decisao],
  );

describe("publicador — modo de ensaio", () => {
  let origem;
  let destino;
  before(async () => {
    origem = await criarBanco({ sinteticos: true });
    destino = await criarBanco({ sinteticos: true });
    await carregar(origem, CHAVE);
  });
  after(async () => {
    await origem?.close();
    await destino?.close();
  });

  // Valores das sequências de protegido, conferidos um a um (além do retrato, que também os inclui).
  const sequencias = async () =>
    (await destino.query("select sequencename as s, coalesce(last_value, 0)::text as v from pg_sequences where schemaname = 'protegido' order by 1")).rows;

  test("ensaio executa e confere tudo, desfaz a transação e o destino fica idêntico: contagens, campos das ocorrências e valores das sequências", async () => {
    const seqAntes = await sequencias();
    const antes = await retratoDestino(destinoPglite(destino));
    const r = await publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE, { ensaio: true });
    assert.deepEqual([r.ensaio, r.destino_inalterado, r.tabelas.ocorrencia.linhas, r.camada_publica.linhas], [true, true, 5, 5]);
    assert.equal(await retratoDestino(destinoPglite(destino)), antes);
    assert.deepEqual(await sequencias(), seqAntes, "o ensaio não chama nextval nem setval: COPY com ids explícitos e ajuste pulado");
    assert.equal(await contar(destino, "protegido.ocorrencia where id_externo = 'P1'"), 0);
  });

  test("ensaio repetido não deixa efeito persistente", async () => {
    const [seqAntes, antes] = [await sequencias(), await retratoDestino(destinoPglite(destino))];
    for (let i = 0; i < 2; i++) await publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE, { ensaio: true });
    assert.deepEqual(await sequencias(), seqAntes);
    assert.equal(await retratoDestino(destinoPglite(destino)), antes);
  });

  test("falha durante a transação do ensaio: erro informado e destino inalterado", async () => {
    const antes = await retratoDestino(destinoPglite(destino));
    const erro = await erroDe(() => publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE, {
      ensaio: true, aoCopiar: async (tabela) => { if (tabela === "ocorrencia") throw new Error("falha simulada no ensaio"); },
    }));
    assert.match(erro, /falha simulada no ensaio/);
    assert.equal(await retratoDestino(destinoPglite(destino)), antes);
  });

  test("a comparação do ensaio inclui as sequências: um avanço que o ROLLBACK não desfaz é detectado e o ensaio falha", async () => {
    // nextval é não transacional no PostgreSQL: sobrevive ao rollback. O ensaio precisa acusar isso, não ignorar.
    const erro = await erroDe(() => publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE, {
      ensaio: true, aoCopiar: async (tabela, tx) => { if (tabela === "ocorrencia") await tx.consultar("select nextval(pg_get_serial_sequence('protegido.ocorrencia', 'id'))"); },
    }));
    assert.match(erro, /ensaio: o destino mudou depois do rollback/);
    assert.equal(await contar(destino, "protegido.ocorrencia where id_externo = 'P1'"), 0, "os dados foram desfeitos; só a sequência avançou");
  });

  test("depois do ensaio, a publicação real funciona e grava", async () => {
    const r = await publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE);
    assert.equal(r.ensaio, false);
    assert.equal(await contar(destino, "protegido.ocorrencia where id_externo = 'P1'"), 1);
  });
});

// pg_sequences.last_value vem NULL sem SELECT/USAGE na sequência. O PGlite aplica as permissões de papéis comuns
// (SET ROLE), então dá para provar localmente que o retrato falha em vez de comparar NULL com NULL.
describe("publicador — leitura das sequências no retrato do destino", () => {
  const PAPEL = "teste_retrato_sequencias"; // NOLOGIN, sem senha, só neste banco descartável em memória
  let origem;
  let destino;
  let alvo; // sequência já chamada no destino (valor não nulo para o dono), da qual o papel perderá a permissão
  before(async () => {
    origem = await criarBanco({ sinteticos: true });
    destino = await criarBanco({ sinteticos: true });
    await carregar(origem, CHAVE);
    alvo = (await destino.query("select sequencename as s from pg_sequences where schemaname = 'protegido' and last_value is not null order by 1 limit 1")).rows[0].s;
    // Lê tudo o que as pré-condições leem (tabelas sem filtro de RLS e o registro de migrações); só a sequência varia.
    await destino.exec(`create role ${PAPEL} nologin bypassrls;
      grant usage on schema protegido, bemtevi_local to ${PAPEL};
      grant select on all tables in schema protegido, bemtevi_local to ${PAPEL};`);
  });
  after(async () => {
    await origem?.close();
    await destino?.close();
  });
  const comoPapelSemPermissao = async (fn) => {
    await destino.exec(`set role ${PAPEL}`);
    try {
      return await fn();
    } finally {
      await destino.exec("reset role");
    }
  };

  test("leitura normal: todas as sequências de protegido entram no retrato, com valor ou 'nunca_chamada', nunca zero", async () => {
    const nomes = (await destino.query(
      "select c.relname as s from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'protegido' and c.relkind = 'S' order by 1")).rows.map((r) => r.s);
    const itens = JSON.parse(await retratoDestino(destinoPglite(destino))).sequencias.split(",");
    assert.ok(nomes.length > 0 && alvo);
    assert.deepEqual(itens.map((i) => i.split("=")[0]), nomes);
    for (const i of itens) assert.match(i, /=([1-9]\d*|nunca_chamada)$/);
  });

  test("papel sem superusuário lê o mesmo retrato do dono com SELECT ou só com USAGE nas sequências", async () => {
    const doDono = await retratoDestino(destinoPglite(destino));
    await destino.exec(`grant select on all sequences in schema protegido to ${PAPEL}`);
    assert.equal(await comoPapelSemPermissao(() => retratoDestino(destinoPglite(destino))), doDono);
    await destino.exec(`revoke select on all sequences in schema protegido from ${PAPEL}; grant usage on all sequences in schema protegido to ${PAPEL}`);
    assert.equal(await comoPapelSemPermissao(() => retratoDestino(destinoPglite(destino))), doDono);
  });

  test("sem permissão em uma sequência: o retrato falha e nomeia só essa sequência", async () => {
    await destino.exec(`revoke all on sequence protegido.${alvo} from ${PAPEL}`);
    const erro = await erroDe(() => comoPapelSemPermissao(() => retratoDestino(destinoPglite(destino))));
    assert.equal(erro, `retrato do destino: sem permissão SELECT ou USAGE para ler as sequências ${alvo}; o ensaio não pode conferi-las`);
  });

  test("a falha não é mascarada por COALESCE: o NULL que o PostgreSQL devolve sem permissão viraria zero", async () => {
    const consulta = `select last_value::text as v, coalesce(last_value, 0)::text as com_coalesce,
      has_sequence_privilege('protegido.${alvo}', 'SELECT, USAGE') as legivel from pg_sequences where schemaname = 'protegido' and sequencename = '${alvo}'`;
    const dono = (await destino.query(consulta)).rows[0];
    const papel = await comoPapelSemPermissao(async () => (await destino.query(consulta)).rows[0]);
    assert.equal(dono.legivel, true);
    assert.notEqual(dono.v, null);
    assert.deepEqual(papel, { v: null, com_coalesce: "0", legivel: false }, "a consulta antiga teria registrado '=0' sem acusar nada");
    assert.match(await erroDe(() => comoPapelSemPermissao(() => retratoDestino(destinoPglite(destino)))), /sem permissão SELECT ou USAGE/);
  });

  test("ensaio com a conexão sem permissão falha antes de gravar e não deixa efeito persistente", async () => {
    const antes = await retratoDestino(destinoPglite(destino));
    const erro = await erroDe(() => comoPapelSemPermissao(() => publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE, { ensaio: true })));
    assert.match(erro, new RegExp(`sem permissão SELECT ou USAGE para ler as sequências ${alvo}`));
    assert.equal(await retratoDestino(destinoPglite(destino)), antes);
    assert.equal(await contar(destino, "protegido.ocorrencia where id_externo = 'P1'"), 0);
  });
});

describe("publicador — revisões e publicação complementar", () => {
  let origem;
  let destino;
  before(async () => {
    origem = await criarBanco({ sinteticos: true });
    destino = await criarBanco({ sinteticos: true });
    await carregar(origem, CHAVE);
    await publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE);
  });
  after(async () => {
    await origem?.close();
    await destino?.close();
  });

  test("revisão nova na origem para conjunto publicado: a publicação é recusada até sincronizar", async () => {
    await revisar(origem, "D1", "humana", "CC-BY-4.0", "aprovado");
    const antes = await retrato(destino);
    assert.match(await erroDe(() => publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE)), /revisões fora de sincronia/);
    assert.deepEqual(await retrato(destino), antes);
    await sincronizarRevisoes(origemPglite(origem), destinoPglite(destino));
  });

  test("conjunto aprovado depois (revisão humana): sincronização aponta a pendência e a publicação complementar copia só ele", async () => {
    await revisar(origem, "D3", "humana", "CC-BY-4.0", "aprovado");
    const s = await sincronizarRevisoes(origemPglite(origem), destinoPglite(destino));
    assert.deepEqual(s.pendentes_de_publicacao, [{ download: CHAVE, conjuntos: 1 }]);
    const d3 = (await origem.query("select id from protegido.conjunto_dados where chave_externa = 'D3'")).rows[0].id;
    const ensaio = await publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE, { ensaio: true });
    assert.deepEqual([ensaio.complementar, ensaio.conjuntos_publicados_agora, ensaio.destino_inalterado], [true, [d3], true]);
    const r = await publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE);
    assert.deepEqual([r.complementar, r.tabelas.ocorrencia_recebida.copiadas_agora, r.tabelas.lote.copiadas_agora], [true, 1, 0]);
    assert.equal(await contar(destino, "protegido.ocorrencia where id_externo = 'X1'"), 1);
    const publicos = (await comoPapel(destino, "bemtevi_leitura", "select count(*)::int as n from publico.ocorrencia_celula where nome_recebido = 'Sinteticus communis' and conjunto = '[SINTÉTICO] Conjunto D3'")).rows[0].n;
    assert.equal(publicos, 1);
    assert.equal((await publicarLote(origemPglite(origem), destinoPglite(destino), CHAVE)).nada_a_publicar, true);
  });
});
