// Fases 20.4/20.5: atomicidade do grupo 15 + 16 + 17 com DUAS SESSÕES PostgreSQL simultâneas.
//
// Exige um servidor PostgreSQL REAL, LOCAL e DESCARTÁVEL, com PostGIS, num cluster sem os papéis do projeto
// (papéis são do cluster inteiro), indicado por TESTE_POSTGRES_URL (superusuário, 127.0.0.1/localhost/::1). O teste
// cria um banco próprio e o apaga no fim. Instalação e uso: docs/operacao/POSTGRES_DESCARTAVEL.md.
//
//   node --env-file=<arquivo local fora do repositório> --test --test-concurrency=1 "tests/postgres/*.test.mjs"
//
// Sem TESTE_POSTGRES_URL, os testes são PULADOS (skip), não aprovados. Fica fora de `npm run test:banco`.
// Sessão A aplica; sessão B (outra conexão) observa. Os cinco requisitos da Fase 20.5 estão marcados [R1]…[R5].
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { comparar, estrutura } from "../../scripts/banco/estrutura.mjs";
import { carregarListas } from "../../scripts/ingestao/mma-ameacadas.mjs";
import { abrirCluster, comoPGlite, conectar, prepararComoSupabase, pular } from "./apoio.mjs";

const GRUPO = ["20261201140000", "20261201150000", "20261202120000"];
const PAPEIS_PUBLICOS = ["bemtevi_leitura", "bemtevi_site", "anon", "authenticated"];

// Lista nacional SINTÉTICA (mesmo formato dos CSVs do MMA): um nome aceito, um sinônimo e um nome sem correspondência.
const CSV = [
  "Nº;#;Família;Espécie ou Subespécie/Variedade;Categoria de Risco",
  "1; ;Sinteticaceae;Sinteticus communis;VU",
  "2; ;Sinteticaceae;Sinteticus vetus;EN",
  "3; ;Sinteticaceae;Sinteticus inexistens;CR",
].join("\r\n");
const bytes = Buffer.from(CSV, "latin1");
const manifestoMma = {
  fonte: { codigo: "teste-sintetico-mma", nome: "[SINTÉTICO] Lista", url: "https://teste.invalid/mma", papel: "conservacao" },
  licenca: "CC-BY-4.0", licenca_evidencia: "[SINTÉTICO]", citacao: "[SINTÉTICO]", obtido_em: "2026-12-01T00:00:00Z",
  arquivos: [{ nome: "[SINTÉTICO] flora", papel: "lista", grupo: "flora", url: "https://teste.invalid/f.csv", caminho_local: "flora.csv", tamanho_bytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"), last_modified_servidor: "teste", colunas: { linha: 0, nova_inclusao: 1, familia: 2, nome: 3, categoria: 4 },
    ato_normativo: "[SINTÉTICO] Portaria", ato_publicado_em: "2026-01-02" }],
};

describe("grupo 15 + 16 + 17 com duas sessões (PostgreSQL real)", { skip: pular }, () => {
  let cluster;
  let a; // sessão que aplica
  let b; // sessão externa que observa
  let grupo;
  let estruturaAntes;
  let registroAntes;

  const registradas = async (sessao) => (await sessao`select version from supabase_migrations.schema_migrations order by 1`).map((r) => r.version);
  const estruturaDe = async (sessao) => {
    const e = await estrutura((s) => sessao.unsafe(s));
    await sessao.unsafe("reset search_path");
    return e;
  };
  // O que a sessão externa enxerga de cada objeto criado pelo grupo.
  const objetosDoGrupo = async () => (await b`select
      to_regclass('publico.avaliacao_iucn') is not null as iucn,
      to_regclass('publico.avaliacao_nacional') is not null as nacional,
      to_regclass('protegido.avaliacao_nacional_recebida') is not null as tabela_nacional,
      to_regprocedure('protegido.nome_categoria_conservacao(text)') is not null as funcao`)[0];
  const NADA = { iucn: false, nacional: false, tabela_nacional: false, funcao: false };
  // A 15 altera protegido.fonte (restrição de papel): o ALTER TABLE mantém ACCESS EXCLUSIVE até o fim da transação.
  // Quem lê fonte (publico.fonte, publico.especie, a definição da restrição) ESPERA o COMMIT ou o ROLLBACK: nunca vê
  // um estado intermediário. Com lock_timeout curto, a espera aparece como erro em vez de travar o teste.
  const esperaOFim = (sql) => assert.rejects(b.begin(async (tx) => {
    await tx.unsafe("set local lock_timeout = '300ms'");
    await tx.unsafe(sql);
  }), /lock timeout/, sql);
  const papelConservacao = async () => (await b`select pg_get_constraintdef(oid) like '%conservacao%' as c from pg_constraint where conname = 'fonte_papel_check'`)[0].c;
  // [R1] e [R5]: a sessão externa não vê nem lê nada do grupo, nem com o papel de leitura, nem registro parcial.
  const nadaVisivelParaB = async (contexto) => {
    assert.deepEqual(await objetosDoGrupo(), NADA, `${contexto}: objetos do grupo visíveis para a sessão externa`);
    await assert.rejects(b`select 1 from publico.avaliacao_iucn limit 1`, /does not exist/, `${contexto}: IUCN legível`);
    await assert.rejects(b.begin(async (tx) => {
      await tx.unsafe("set local role bemtevi_leitura");
      await tx.unsafe("select 1 from publico.avaliacao_iucn limit 1");
    }), /does not exist/, `${contexto}: IUCN legível pelo papel de leitura`);
    assert.deepEqual(await registradas(b), registroAntes, `${contexto}: registro parcial do grupo visível`);
  };
  const duranteATransacao = async (contexto) => {
    await nadaVisivelParaB(contexto);
    for (const s of ["select count(*) from publico.fonte", "select count(*) from publico.especie",
      "select pg_get_constraintdef(oid) from pg_constraint where conname = 'fonte_papel_check'"]) await esperaOFim(s);
  };

  before(async () => {
    cluster = await abrirCluster();
    const { url } = await cluster.criarBanco("bemtevi_atomicidade");
    a = conectar(url);
    // Nenhuma espera da sessão externa passa de 10 s: um bloqueio inesperado falha o teste em vez de travá-lo.
    b = conectar(url, { connection: { lock_timeout: "10s" } });
    const todas = await prepararComoSupabase(a, { ate: GRUPO[0], sinteticos: true });
    grupo = todas.filter((m) => GRUPO.some((p) => m.nome.startsWith(p)));
    assert.equal(grupo.length, 3);
    // O papel de login do site, como no Supabase: só herda bemtevi_leitura.
    await a.unsafe("create role bemtevi_site nologin in role bemtevi_leitura");
    // Espécie SINTÉTICA na referência de flora, para a lista nacional sintética se associar a ela.
    await a`update protegido.especie set reino = 'Plantae' where nome = 'Sinteticus communis'`;
    registroAntes = await registradas(b);
    assert.equal(registroAntes.length, 14);
    estruturaAntes = await estruturaDe(b);
    // Sessões distintas de verdade (dois processos do servidor).
    assert.notEqual((await a`select pg_backend_pid() as p`)[0].p, (await b`select pg_backend_pid() as p`)[0].p);
  });
  after(async () => {
    await a?.end();
    await b?.end();
    await cluster?.encerrar();
  });

  const aplicar = async (tx, m) => {
    await tx.unsafe(m.sql);
    await tx`insert into supabase_migrations.schema_migrations (version, name, statements) values (${m.nome.slice(0, 14)}, ${m.nome.slice(15, -4)}, ${[m.sql]})`;
  };

  for (const [onde, quantas] of [["no meio do grupo (15 e 16 aplicadas e registradas)", 2], ["depois das três, antes do COMMIT", 3]]) {
    test(`[R4][R5] falha proposital ${onde}: ROLLBACK integral, nada visível nem registrado`, async () => {
      await assert.rejects(a.begin(async (tx) => {
        for (const m of grupo.slice(0, quantas)) await aplicar(tx, m);
        await duranteATransacao("antes da falha");
        await tx.unsafe("select 1/0");
        await aplicar(tx, grupo[quantas] ?? grupo[2]); // não chega a rodar
      }), /division by zero/);
      await nadaVisivelParaB("depois do ROLLBACK");
      assert.equal(await papelConservacao(), false);
      assert.deepEqual(comparar(estruturaAntes, await estruturaDe(b)), {}, "a estrutura voltou exatamente ao estado anterior");
    });
  }

  test("[R1] antes do COMMIT a sessão externa não vê nem lê a IUCN; [R2] depois, o papel do site continua sem acesso; [R3] a nacional funciona", async () => {
    await a.begin(async (tx) => {
      for (const [i, m] of grupo.entries()) {
        await aplicar(tx, m);
        await duranteATransacao(`depois de ${i + 1} de 3, antes do COMMIT`);
      }
      // A sessão que aplica já enxerga o grupo inteiro (prova de que a sessão externa olhou durante a aplicação).
      assert.equal((await tx`select to_regclass('publico.avaliacao_iucn') is not null as e`)[0].e, true);
    });

    // [R5] Depois do COMMIT: o grupo inteiro registrado, de uma vez.
    assert.deepEqual(await registradas(b), [...registroAntes, ...GRUPO]);
    assert.deepEqual(await objetosDoGrupo(), { iucn: true, nacional: true, tabela_nacional: true, funcao: true });
    assert.equal(await papelConservacao(), true);

    // [R2] Nenhum papel público lê a IUCN: privilégio ausente e leitura recusada (bemtevi_site é o papel de login do site).
    for (const papel of PAPEIS_PUBLICOS) {
      assert.equal((await b`select has_table_privilege(${papel}, 'publico.avaliacao_iucn', 'SELECT') as l`)[0].l, false, papel);
      await assert.rejects(b.begin(async (tx) => {
        await tx.unsafe(`set local role ${papel}`);
        await tx.unsafe("select 1 from publico.avaliacao_iucn limit 1");
      }), /permission denied/, papel);
    }

    // [R3] A view nacional, lida pelo papel do site, com uma lista SINTÉTICA carregada pela ferramenta do projeto.
    await carregarListas(comoPGlite(a), { manifesto: manifestoMma, arquivos: { "flora.csv": bytes } });
    const linhas = await b.begin(async (tx) => {
      await tx.unsafe("set local role bemtevi_site");
      return tx.unsafe(`select e.nome as especie, v.categoria, v.ameacada, v.metodo_associacao, v.taxon_avaliado, v.licenca, v.ato_normativo, v.linha_original
        from publico.avaliacao_nacional v join publico.especie e on e.id = v.especie_id order by v.linha_original`);
    });
    assert.deepEqual(linhas.map((r) => ({ ...r })), [
      { especie: "Sinteticus communis", categoria: "VU", ameacada: true, metodo_associacao: "nome_exato_aceito", taxon_avaliado: "Sinteticus communis", licenca: "CC-BY-4.0", ato_normativo: "[SINTÉTICO] Portaria", linha_original: 1 },
      { especie: "Sinteticus communis", categoria: "EN", ameacada: true, metodo_associacao: "nome_exato_sinonimo", taxon_avaliado: "Sinteticus vetus", licenca: "CC-BY-4.0", ato_normativo: "[SINTÉTICO] Portaria", linha_original: 2 },
    ]);
    // A tabela de origem continua protegida.
    await assert.rejects(b.begin(async (tx) => {
      await tx.unsafe("set local role bemtevi_site");
      await tx.unsafe("select 1 from protegido.avaliacao_nacional_recebida limit 1");
    }), /permission denied/);
  });
});
