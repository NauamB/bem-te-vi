// Fases 20.2 e 20.3: dependências entre as migrações 9 a 17, grupo atômico, compatibilidade das views públicas, objetos exigidos pelo código
// e a migração 17 (MMA sem publicar a IUCN).
// Tudo em bancos PGlite EM MEMÓRIA, descartados no fim; nada acessa o banco local persistente nem o Supabase.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import { GRUPOS_ATOMICOS, listarMigracoes, planejarLotes } from "../../scripts/banco/local.mjs";
import { criarBanco } from "./apoio.mjs";

// A antiga proposta é agora a migração 17 (Fase 20.3), aplicada no grupo atômico 15 + 16 + 17.
const todas = await listarMigracoes();
const numero = (prefixo) => todas.findIndex((m) => m.nome.startsWith(prefixo)) + 1;

// Banco novo com os papéis do Supabase emulados e as migrações escolhidas (índices de 1 a 16), na ordem.
async function bancoCom(indices) {
  const db = await PGlite.create({ extensions: { postgis } });
  await db.exec("create role anon nologin; create role authenticated nologin;");
  const falhas = [];
  for (const i of indices) {
    try {
      await db.transaction((tx) => tx.exec(todas[i - 1].sql));
    } catch (e) {
      falhas.push({ migracao: i, erro: e.message });
    }
  }
  return { db, falhas };
}
const ate = (n) => Array.from({ length: n }, (_, i) => i + 1);
const colunasPublicas = async (db) =>
  (await db.query("select table_name || '.' || column_name as c from information_schema.columns where table_schema = 'publico' order by 1")).rows.map((r) => r.c);

describe("numeração e conteúdo das migrações 9 a 17", () => {
  test("a numeração é a dos nomes dos arquivos (14 = nome_popular_efetivo, 15 = IUCN, 16 = MMA, 17 = IUCN sem leitura, 18 = associação por nome, 19 = referência da fauna e divulgação)", () => {
    assert.equal(todas.length, 19);
    assert.deepEqual(
      [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19].map((i) => todas[i - 1].nome.replace(/^\d{14}_|\.sql$/g, "")),
      ["leitura_sem_schema_extensions", "indice_de_busca_por_palavras", "regras_de_nome_popular", "proveniencia_do_nome_popular",
        "tratamento_de_nome_popular", "nome_popular_efetivo", "categoria_iucn_publica", "listas_nacionais_de_ameacadas", "avaliacao_iucn_sem_leitura_publica",
        "nome_popular_associado_por_nome_cientifico", "referencia_fauna_e_divulgacao"],
    );
    assert.equal(numero("20261201140000"), 15);
  });

  test("nenhuma migração de 9 a 18 insere, altera ou apaga dados", () => {
    for (const m of todas.slice(8)) assert.doesNotMatch(m.sql, /^\s*(insert|update|delete|truncate)\b/im, m.nome);
  });
});

describe("dependências diretas (omitindo uma migração de cada vez)", () => {
  // Para cada migração omitida, as que falham por causa DIRETA dela (o erro cita um objeto que ela cria).
  const casos = [
    [9, {}],
    [10, { 11: /chave_busca/, 12: /chave_busca/, 13: /chave_busca/ }],
    [11, { 12: /regra_nome_popular_vigente/, 14: /regra_nome_popular_vigente/ }],
    [12, { 14: /licenca_do_lote/, 16: /licenca_do_lote/ }],
    [13, { 14: /tratamento_nome_popular_vigente/ }],
    [14, {}],
    [15, { 16: /nome_categoria_conservacao/, 17: /avaliacao_iucn/ }],
    [16, {}],
    [17, {}],
  ];
  for (const [omitida, esperadas] of casos) {
    test(`sem a ${omitida}: ${Object.keys(esperadas).length ? `falham ${Object.keys(esperadas).join(", ")}` : "todas as outras aplicam"}`, async () => {
      const { db, falhas } = await bancoCom(ate(17).filter((i) => i !== omitida));
      await db.close();
      const diretas = falhas.filter((f) => esperadas[f.migracao]?.test(f.erro)).map((f) => f.migracao);
      assert.deepEqual(diretas, Object.keys(esperadas).map(Number), JSON.stringify(falhas));
      if (!Object.keys(esperadas).length) assert.deepEqual(falhas, []);
    });
  }
});

describe("compatibilidade e objetos exigidos pelo código", () => {
  test("nenhuma coluna pública que existe com 1 a 8 (estado do Supabase) some com 1 a 17", async () => {
    const antes = await bancoCom(ate(8));
    const depois = await bancoCom(ate(17));
    const a = await colunasPublicas(antes.db);
    const d = new Set(await colunasPublicas(depois.db));
    await antes.db.close();
    await depois.db.close();
    assert.deepEqual(a.filter((c) => !d.has(c)), []);
  });

  test("busca exige a 10; nome_popular do perfil, a 12 e a 14; avaliacao_nacional, a 16 (que exige a 15)", async () => {
    const existe = async (db, objeto) => (await db.query("select to_regclass($1) is not null as e", [objeto])).rows[0].e;
    const coluna = async (db, tabela, col) =>
      (await db.query("select count(*)::int as n from information_schema.columns where table_schema = 'publico' and table_name = $1 and column_name = $2", [tabela, col])).rows[0].n === 1;
    const oito = await bancoCom(ate(8));
    assert.equal(await existe(oito.db, "publico.busca_palavra"), false);
    assert.equal(await coluna(oito.db, "nome_popular", "idioma_iso"), false);
    await oito.db.close();
    const quatorze = await bancoCom(ate(14));
    assert.equal(await existe(quatorze.db, "publico.busca_palavra"), true);
    assert.equal(await coluna(quatorze.db, "nome_popular", "idioma_iso"), true);
    assert.equal(await coluna(quatorze.db, "nome_popular", "natureza"), true);
    assert.equal(await existe(quatorze.db, "publico.avaliacao_nacional"), false);
    await quatorze.db.close();
  });
});

describe("grupo atômico 15 + 16 + 17 (Fase 20.3): nenhum estado confirmado com a IUCN legível", () => {
  const prefixos = ["20261201140000", "20261201150000", "20261202120000"];
  const nomesDo = (lote) => lote.map((m) => m.nome.slice(0, 14));

  test("o planejador junta as pendentes do grupo num lote; as demais vão sozinhas, na ordem", () => {
    const lotes = planejarLotes(todas, () => false);
    assert.equal(lotes.length, 17);
    assert.deepEqual(nomesDo(lotes.at(-3)), prefixos);
    assert.deepEqual(nomesDo(lotes.at(-2)), ["20261204120000"]);
    assert.deepEqual(nomesDo(lotes.at(-1)), ["20261207120000"]);
    assert.ok([...lotes.slice(0, -3), ...lotes.slice(-2)].every((l) => l.length === 1));
    // Banco local antes da Fase 20.3 (1 a 16 aplicadas): a 17 vai sozinha, depois a 18 e a 19.
    assert.deepEqual(planejarLotes(todas, (m) => m.nome < "20261202").map(nomesDo), [["20261202120000"], ["20261204120000"], ["20261207120000"]]);
    // Supabase de hoje (1 a 8): 9 a 14 uma a uma, depois o grupo inteiro numa transação e, por fim, a 18 e a 19.
    assert.deepEqual(planejarLotes(todas, (m) => m.nome < "20261118180000").map((l) => l.length), [1, 1, 1, 1, 1, 1, 3, 1, 1]);
  });

  test("grupo incompleto na lista de arquivos é recusado (não se aplica a 15 sem a 17)", () => {
    assert.throws(() => planejarLotes(todas.filter((m) => !m.nome.startsWith("20261202120000")), () => false), /grupo atômico incompleto/);
  });

  test("falha dentro do grupo desfaz o grupo inteiro: nem a view da IUCN nem a nacional ficam no banco", async () => {
    const { db } = await bancoCom(ate(14));
    const lote = todas.filter((m) => prefixos.some((p) => m.nome.startsWith(p))).map((m, i) => (i === 2 ? { ...m, sql: "select 1/0" } : m));
    await assert.rejects(db.transaction(async (tx) => {
      for (const m of lote) await tx.exec(m.sql);
    }), /division by zero/);
    const { rows } = await db.query("select to_regclass('publico.avaliacao_iucn') as iucn, to_regclass('publico.avaliacao_nacional') as nacional");
    await db.close();
    assert.deepEqual(rows, [{ iucn: null, nacional: null }]);
  });

  test("aplicação pelo planejador: depois de CADA commit, publico.avaliacao_iucn não existe ou não é legível", async () => {
    const db = await PGlite.create({ extensions: { postgis } });
    await db.exec("create role anon nologin; create role authenticated nologin;");
    const estados = [];
    for (const lote of planejarLotes(todas, () => false)) {
      await db.transaction(async (tx) => {
        for (const m of lote) await tx.exec(m.sql);
      });
      const [r] = (await db.query(`select to_regclass('publico.avaliacao_iucn') is not null as existe,
        coalesce(has_table_privilege('bemtevi_leitura', to_regclass('publico.avaliacao_iucn'), 'SELECT'), false) as legivel`)).rows;
      estados.push(r);
    }
    await db.close();
    assert.ok(estados.every((e) => !e.legivel), JSON.stringify(estados));
    assert.ok(estados.at(-1).existe);
  });

  test("aplicarMigracoes (banco local e testes) usa o mesmo planejador: banco novo termina com a IUCN sem leitura", async () => {
    const db = await criarBanco();
    const { rows } = await db.query("select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as legivel, count(*)::int as n from bemtevi_local.migracao");
    await db.close();
    assert.deepEqual(rows, [{ legivel: false, n: 19 }]);
  });
});

describe("migração 17: listas do MMA sem publicar a categoria da IUCN", () => {
  let db;
  const comoLeitura = async (sql, p = []) => {
    await db.exec("begin read only; set local role bemtevi_leitura");
    try {
      return (await db.query(sql, p)).rows;
    } finally {
      await db.exec("rollback");
    }
  };
  before(async () => {
    db = await criarBanco({ sinteticos: true });
  });
  after(() => db?.close());

  test("a 17 está em supabase/migrations e no grupo atômico com a 15 e a 16", () => {
    assert.equal(numero("20261202120000"), 17);
    assert.deepEqual(GRUPOS_ATOMICOS, [["20261201140000", "20261201150000", "20261202120000"]]);
  });

  test("avaliacao_iucn sem leitura para bemtevi_leitura (e quem o herda, como bemtevi_site), anon e authenticated", async () => {
    const { rows } = await db.query(
      "select p, has_table_privilege(p, 'publico.avaliacao_iucn', 'SELECT') as pode from unnest(array['bemtevi_leitura','anon','authenticated']) as p",
    );
    assert.deepEqual(rows.map((r) => [r.p, r.pode]), [["bemtevi_leitura", false], ["anon", false], ["authenticated", false]]);
    await assert.rejects(comoLeitura("select * from publico.avaliacao_iucn limit 1"), /permission denied/);
  });

  test("nenhuma view legível pelo papel de leitura traz a categoria da IUCN", async () => {
    // Pelo catálogo (oid), para o privilégio só ser avaliado em objetos de publico.
    const { rows } = await db.query(`
      select c.relname as tabela, a.attname as coluna
      from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'publico' and a.attnum > 0 and not a.attisdropped and has_table_privilege('bemtevi_leitura', c.oid, 'SELECT')
        and (a.attname ilike '%iucn%' or (c.relname <> 'avaliacao_nacional' and a.attname in ('categoria', 'categoria_nome')))`);
    assert.deepEqual(rows, []);
  });

  test("o que a 16 precisa continua disponível: função, papel 'conservacao' e a view nacional legível", async () => {
    const dep = await db.query(`
      select distinct coalesce(p.proname, c2.relname) as objeto
      from pg_depend d
      join pg_rewrite r on r.oid = d.objid
      join pg_class c on c.oid = r.ev_class and c.relname = 'avaliacao_nacional'
      left join pg_proc p on p.oid = d.refobjid
      left join pg_class c2 on c2.oid = d.refobjid
      where coalesce(p.proname, c2.relname) is not null`);
    const objetos = dep.rows.map((r) => r.objeto);
    assert.ok(objetos.includes("nome_categoria_conservacao"), objetos.join(", "));
    assert.ok(objetos.includes("licenca_do_lote"));
    assert.ok(!objetos.includes("avaliacao_iucn"), "a view nacional não depende da view da IUCN");
    assert.deepEqual(await comoLeitura("select count(*)::int as n from publico.avaliacao_nacional"), [{ n: 0 }]);
    // O papel 'conservacao' (da 15), usado pela carga das listas do MMA, é aceito; desfeito em seguida.
    await db.transaction(async (tx) => {
      await tx.query("insert into protegido.fonte (codigo, nome, papel, url) values ('teste-conservacao', '[SINTÉTICO]', 'conservacao', 'https://teste.invalid')");
      await tx.rollback();
    });
    assert.deepEqual((await db.query("select count(*)::int as n from protegido.fonte where codigo = 'teste-conservacao'")).rows, [{ n: 0 }]);
  });

  test("segurança mantida: RLS em todas as tabelas de protegido; leitura só com SELECT em publico; nada em protegido", async () => {
    const [rls] = (await db.query("select count(*)::int as t, count(*) filter (where c.relrowsecurity)::int as com from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'protegido' and c.relkind = 'r'")).rows;
    assert.equal(rls.com, rls.t);
    const { rows } = await db.query(`
      select n.nspname as s, c.relname as o,
             has_table_privilege('bemtevi_leitura', c.oid, 'SELECT') as sel,
             has_table_privilege('bemtevi_leitura', c.oid, 'INSERT') or has_table_privilege('bemtevi_leitura', c.oid, 'UPDATE')
               or has_table_privilege('bemtevi_leitura', c.oid, 'DELETE') as escreve
      from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('protegido', 'publico') and c.relkind in ('r', 'v', 'm')`);
    assert.deepEqual(rows.filter((r) => r.escreve), []);
    assert.deepEqual(rows.filter((r) => r.s === "protegido" && r.sel), []);
    assert.deepEqual(rows.filter((r) => r.s === "publico" && !r.sel).map((r) => r.o), ["avaliacao_iucn"]);
  });

  test("busca e perfil funcionam (IUCN desligada); proteção de espécie sensível mantida; lista nacional não carregada é declarada", async () => {
    const v1 = await import("../../lib/api/v1.ts");
    const consultar = (sql, p) => comoLeitura(sql, p);
    const busca = await v1.rotaEspecies(new URLSearchParams({ q: "sinteticus" }), consultar);
    assert.equal(busca.status, 200);
    const rarus = (await busca.json()).dados.especies.find((e) => e.nome === "Sinteticus rarus");
    assert.equal(rarus.sensivel, true);
    const perfil = await v1.rotaEspecie(String(rarus.id), new URLSearchParams(), consultar);
    assert.equal(perfil.status, 200);
    const c = (await perfil.json()).dados.especie.conservacao;
    assert.deepEqual(c.fontes_carregadas, { global: false, nacional: false, estadual: false, ameacas: false });
    const celulas = await (await v1.rotaCelulas(new URLSearchParams({ especie: String(rarus.id) }), consultar)).json();
    assert.equal(celulas.dados.features.length, 0, "espécie sensível não aparece em células");
    const { situacaoConservacao } = await import("../../lib/assistente/conservacao.ts");
    const [, nacional] = situacaoConservacao(true, c);
    assert.equal(nacional.situacao, "fonte_nao_carregada");
    assert.match(nacional.texto, /não estão carregadas/);
    assert.doesNotMatch(nacional.texto, /não consta/);
  });

  test("com IUCN ligada sem migração que conceda a leitura, o perfil falha em vez de publicar", async () => {
    const v1 = await import("../../lib/api/v1.ts");
    process.env.PUBLICAR_CATEGORIA_IUCN = "sim";
    try {
      const r = await v1.rotaEspecie("1", new URLSearchParams(), (sql, p) => comoLeitura(sql, p));
      assert.notEqual(r.status, 200);
      assert.doesNotMatch(await r.text(), /"categoria":"(LC|NE|EN|VU|CR|NT|DD)"/);
    } finally {
      delete process.env.PUBLICAR_CATEGORIA_IUCN;
    }
  });
});
