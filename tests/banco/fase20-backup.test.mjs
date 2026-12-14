// Fase 20.4: backup lógico e restauração em ambiente isolado (scripts/banco/backup.mjs). Bancos PGlite EM MEMÓRIA e
// pasta temporária; nada aqui acessa o banco local persistente nem o Supabase.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import { criarConexao } from "../../scripts/banco/adaptador-remoto.mjs";
import { exportarBackup, restaurarBackup } from "../../scripts/banco/backup.mjs";
import { carregarListas } from "../../scripts/ingestao/mma-ameacadas.mjs";
import { criarBanco } from "./apoio.mjs";

const CSV = ["Nº;#;Família;Espécie ou Subespécie/Variedade;Categoria de Risco", "1; ;Sintéticaceae;Sinteticus inexistens;VU"].join("\r\n");
const bytes = Buffer.from(CSV, "latin1");
const manifestoMma = {
  fonte: { codigo: "teste-sintetico-mma", nome: "[SINTÉTICO] Lista", url: "https://teste.invalid/mma", papel: "conservacao" },
  licenca: "CC-BY-4.0", licenca_evidencia: "[SINTÉTICO]", citacao: "[SINTÉTICO]", obtido_em: "2026-12-01T00:00:00Z",
  arquivos: [{ nome: "[SINTÉTICO] flora", papel: "lista", grupo: "flora", url: "https://teste.invalid/f.csv", caminho_local: "flora.csv", tamanho_bytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"), last_modified_servidor: "teste", colunas: { linha: 0, nova_inclusao: 1, familia: 2, nome: 3, categoria: 4 },
    ato_normativo: "[SINTÉTICO] Portaria", ato_publicado_em: "2026-01-02" }],
};

// Snapshot de leitura no PGlite, com a mesma forma que o adaptador oferece.
const leituraPGlite = (db) => (fn) =>
  db.transaction(async (tx) => {
    await tx.exec("set transaction isolation level repeatable read, read only");
    return fn(async (s, p = []) => (await tx.query(s, p)).rows);
  });
const driverPGlite = (db) => ({
  remoto: false,
  begin: (modo, fn) => db.transaction(async (tx) => {
    if (modo !== "read write") await tx.exec(`set transaction ${modo}`);
    return fn({ unsafe: async (sql, p) => (p?.length ? (await tx.query(sql, p)).rows : ((await tx.exec(sql)).at(-1)?.rows ?? [])) });
  }),
  encerrar: async () => {},
});

let pasta;
let origem;
before(async () => {
  pasta = await mkdtemp(join(tmpdir(), "bemtevi-backup-"));
  origem = await criarBanco({ sinteticos: true });
  // Dados de todos os tipos que a sincronização envolve: proveniência, licenças, regra, tratamento, lista do MMA.
  await carregarListas(origem, { manifesto: manifestoMma, arquivos: { "flora.csv": bytes } });
  await origem.exec(`
    insert into protegido.licenca_do_lote (lote_id, licenca, evidencia) select id, 'CC-BY-4.0', '[SINTÉTICO]' from protegido.lote where descricao = 'sintetico-taxonomia';
    insert into protegido.regra_nome_popular (alvo, chave, motivo, evidencia, proposta_por) values ('chave', 'sintetico arvore de teste', 'outro', '[SINTÉTICO]', '[SINTÉTICO]');
    insert into protegido.decisao_regra_nome_popular (regra_id, situacao, decidido_por, justificativa) select id, 'aprovada', 'x', 'x' from protegido.regra_nome_popular;
    insert into protegido.tratamento_nome_popular (nome_popular_id, tipos, justificativa, fonte_documental, proposta_por)
      select id, array['correcao_ortografica'], 'x', 'x', 'x' from protegido.nome_popular_recebido order by id limit 1;
    insert into protegido.nome_popular_tratado (tratamento_id, ordem, nome) select id, 1, '[SINTÉTICO] tratada' from protegido.tratamento_nome_popular;
    insert into protegido.decisao_tratamento_nome_popular (tratamento_id, situacao, decidido_por, justificativa) select id, 'aprovada', 'x', 'x' from protegido.tratamento_nome_popular;
    select protegido.reconstruir_indice_busca();`);
  // Valores numéricos que o JSON do JavaScript deformaria (achado do ensaio com o volume real): escala ("1002.0") e
  // precisão acima de 2^53. Cópias de G1 com outro identificador.
  await origem.exec(`
    insert into protegido.ocorrencia_recebida (lote_id, conjunto_id, gbif_id, occurrence_id, scientific_name, verbatim_locality, decimal_latitude, decimal_longitude, license)
      select lote_id, conjunto_id, gbif_id || '-num-' || g, occurrence_id || '-num-' || g, scientific_name, verbatim_locality, decimal_latitude, decimal_longitude, license
      from protegido.ocorrencia_recebida, generate_series(1, 2) g where gbif_id = 'G1';
    insert into protegido.ocorrencia (recebida_id, fonte_codigo, id_externo, conjunto_id, lote_id, nome_recebido, nome_cientifico_id, conciliacao, ano, geom,
                                      licenca_efetiva, generalizada_na_fonte, removido_na_fonte, url_origem, incerteza_m)
      select r.id, o.fonte_codigo, r.gbif_id, o.conjunto_id, o.lote_id, o.nome_recebido, o.nome_cientifico_id, o.conciliacao, o.ano, o.geom,
             o.licenca_efetiva, o.generalizada_na_fonte, o.removido_na_fonte, o.url_origem,
             case when r.gbif_id like '%-1' then 1002.0 else 12345678901234567.125 end
      from protegido.ocorrencia o join protegido.ocorrencia_recebida r on r.gbif_id like 'G1-num-%' where o.id_externo = 'G1';`);
});
after(async () => {
  await origem?.close();
  await rm(pasta, { recursive: true, force: true });
});

describe("backup lógico e restauração isolada", () => {
  let manifesto;
  const dir = () => join(pasta, "completo");

  test("exporta todas as tabelas de protegido com contagem, MD5, SHA-256, migrações e estrutura", async () => {
    manifesto = await exportarBackup(leituraPGlite(origem), dir(), { descricao: "[SINTÉTICO]" });
    const porTabela = Object.fromEntries(manifesto.tabelas.map((t) => [t.tabela, t]));
    for (const t of ["fonte", "lote", "arquivo_original", "licenca_do_lote", "conjunto_dados", "revisao_conjunto", "avaliacao_nacional_recebida", "regra_nome_popular", "tratamento_nome_popular", "ocorrencia", "ocorrencia_recebida"]) {
      assert.ok(porTabela[t], t);
    }
    assert.ok(porTabela.ocorrencia.linhas > 0);
    assert.deepEqual(porTabela.ocorrencia.geometrias, ["geom"]);
    assert.equal(manifesto.migracoes.length, 19);
    assert.match(manifesto.estrutura_sha256, /^[0-9a-f]{64}$/);
    // Proveniência preservada como dado: SHA-256 do arquivo do MMA e licenças.
    const lotes = (await readFile(join(dir(), "lote.ndjson"), "utf8")).split("\n").map((l) => JSON.parse(l));
    assert.ok(lotes.some((l) => l.filtros?.sha256 === manifestoMma.arquivos[0].sha256));
    assert.match(await readFile(join(dir(), "licenca_do_lote.ndjson"), "utf8"), /CC-BY-4\.0/);
  });

  test("restaura num banco novo: contagens, MD5, estrutura, chaves estrangeiras e views públicas iguais", async () => {
    const novo = await PGlite.create({ extensions: { postgis } });
    const r = await restaurarBackup(dir(), novo);
    assert.deepEqual(r.problemas, []);
    assert.equal(r.tabelas, manifesto.tabelas.length);
    assert.ok(r.chaves_estrangeiras > 10);
    // Geometria preservada (SRID e coordenadas) e IUCN continua sem leitura pública.
    const [g] = (await novo.query("select extensions.st_srid(geom) as srid, count(*)::int as n from protegido.ocorrencia group by 1")).rows;
    assert.equal(g.srid, 4674);
    // numeric com escala e com precisão acima da do JavaScript: idênticos, como texto.
    assert.deepEqual(
      (await novo.query("select incerteza_m::text as v from protegido.ocorrencia where incerteza_m is not null order by 1")).rows.map((r) => r.v),
      ["1002.0", "12345678901234567.125"],
    );
    assert.equal((await novo.query("select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as l")).rows[0].l, false);
    // Percurso público íntegro no banco restaurado.
    const { auditar } = await import("../../scripts/auditoria/consistencia.mjs");
    const comoLeitura = async (s, p = []) => {
      await novo.exec("begin read only; set local role bemtevi_leitura");
      try {
        return (await novo.query(s, p)).rows;
      } finally {
        await novo.exec("rollback");
      }
    };
    const ids = (await novo.query("select id::int8 as id from protegido.especie order by id")).rows.map((x) => Number(x.id));
    assert.deepEqual((await auditar(comoLeitura, ids)).filter((x) => !x.ok), []);
    await novo.close();
  });

  test("arquivo de dados alterado: a restauração recusa (SHA-256)", async () => {
    const copia = join(pasta, "alterado");
    await exportarBackup(leituraPGlite(origem), copia);
    const arq = join(copia, "regra_nome_popular.ndjson");
    await writeFile(arq, (await readFile(arq, "utf8")).replace("outro", "marcador_sem_nome"));
    const novo = await PGlite.create({ extensions: { postgis } });
    await assert.rejects(restaurarBackup(copia, novo), /regra_nome_popular\.ndjson: SHA-256 diferente/);
    await novo.close();
  });

  test("estrutura.json alterado ou formato desconhecido: a restauração recusa (Fase 20.5)", async () => {
    for (const [nome, estragar, erro] of [
      ["estrutura", async (d) => writeFile(join(d, "estrutura.json"), `${await readFile(join(d, "estrutura.json"), "utf8")} `), /estrutura\.json: SHA-256 diferente/],
      ["formato", async (d) => {
        const m = JSON.parse(await readFile(join(d, "manifesto.json"), "utf8"));
        await writeFile(join(d, "manifesto.json"), JSON.stringify({ ...m, formato: "bem-te-vi/backup-logico@2" }));
      }, /formato de backup não suportado/],
    ]) {
      const copia = join(pasta, `alterado-${nome}`);
      await exportarBackup(leituraPGlite(origem), copia);
      await estragar(copia);
      const novo = await PGlite.create({ extensions: { postgis } });
      await assert.rejects(restaurarBackup(copia, novo), erro, nome);
      await novo.close();
    }
  });

  test("migração registrada com SHA-256 diferente dos arquivos locais: a restauração recusa", async () => {
    const copia = join(pasta, "migracao");
    const m = await exportarBackup(leituraPGlite(origem), copia);
    m.migracoes[0].sha256 = "0".repeat(64);
    await writeFile(join(copia, "manifesto.json"), JSON.stringify(m));
    const novo = await PGlite.create({ extensions: { postgis } });
    await assert.rejects(restaurarBackup(copia, novo), /SHA-256 diferente do backup/);
    await novo.close();
  });

  test("pelo adaptador (função backup, guarda de leitura): mesmo conteúdo da exportação direta", async () => {
    const conexao = criarConexao("backup", driverPGlite(origem));
    const leitura = (fn) => conexao.leitura((tx) => fn(async (s, p = []) => (await tx.query(s, p)).rows));
    const m = await exportarBackup(leitura, join(pasta, "adaptador"));
    assert.deepEqual(m.tabelas.map((t) => [t.tabela, t.linhas, t.md5]), manifesto.tabelas.map((t) => [t.tabela, t.linhas, t.md5]));
    assert.equal(m.estrutura_sha256, manifesto.estrutura_sha256);
    // A guarda de backup recusa escrita mesmo dentro do snapshot.
    await assert.rejects(conexao.leitura((tx) => tx.query("delete from protegido.lote")), /não previsto para backup/);
  });
});
