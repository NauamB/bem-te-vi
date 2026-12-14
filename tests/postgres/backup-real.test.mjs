// Fase 20.5: backup lógico e restauração (scripts/banco/backup.mjs) no PostgreSQL REAL, LOCAL e DESCARTÁVEL de
// TESTE_POSTGRES_URL. A exportação passa pelo adaptador (função backup, driver real, snapshot só leitura, UTC); a
// restauração vai para OUTRO banco novo do mesmo cluster. Só dados SINTÉTICOS (coordenadas perto de 0°, 0°, no
// oceano); a pasta temporária é apagada no fim. Sem TESTE_POSTGRES_URL, tudo é PULADO.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { criarConexao, driverLocal } from "../../scripts/banco/adaptador-remoto.mjs";
import { exportarBackup, restaurarBackup } from "../../scripts/banco/backup.mjs";
import { comparar } from "../../scripts/banco/estrutura.mjs";
import { carregarListas } from "../../scripts/ingestao/mma-ameacadas.mjs";
import { abrirCluster, comoPGlite, conectar, prepararComoSupabase, pular } from "./apoio.mjs";

const REGISTRO = "supabase_migrations.schema_migrations";
const CSV = ["Nº;#;Família;Espécie ou Subespécie/Variedade;Categoria de Risco", "1; ;Sintéticaceae;Sinteticus inexistens;VU"].join("\r\n");
const bytes = Buffer.from(CSV, "latin1");
const manifestoMma = {
  fonte: { codigo: "teste-sintetico-mma", nome: "[SINTÉTICO] Lista", url: "https://teste.invalid/mma", papel: "conservacao" },
  licenca: "CC-BY-4.0", licenca_evidencia: "[SINTÉTICO]", citacao: "[SINTÉTICO]", obtido_em: "2026-12-01T00:00:00Z",
  arquivos: [{ nome: "[SINTÉTICO] flora", papel: "lista", grupo: "flora", url: "https://teste.invalid/f.csv", caminho_local: "flora.csv", tamanho_bytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"), last_modified_servidor: "teste", colunas: { linha: 0, nova_inclusao: 1, familia: 2, nome: 3, categoria: 4 },
    ato_normativo: "[SINTÉTICO] Portaria", ato_publicado_em: "2026-01-02" }],
};

describe("backup e restauração no PostgreSQL real", { skip: pular }, () => {
  let cluster;
  let pasta;
  let origem;
  let urlOrigem;
  let manifesto;
  const drivers = [];
  const exportar = (destino, opcoes = { registro: REGISTRO }) => {
    const d = driverLocal("backup", urlOrigem);
    drivers.push(d);
    const conexao = criarConexao("backup", d);
    return exportarBackup((fn) => conexao.leitura((tx) => fn(async (s, p = []) => (await tx.query(s, p)).rows)), destino, opcoes);
  };
  // Banco novo para restaurar, com sessão em UTC (exigência da conferência).
  const bancoNovo = async () => comoPGlite(conectar((await cluster.criarBanco("bemtevi_restaurado")).url, { connection: { TimeZone: "UTC" } }));

  before(async () => {
    cluster = await abrirCluster();
    pasta = await mkdtemp(join(tmpdir(), "bemtevi-backup-pg-"));
    ({ url: urlOrigem } = await cluster.criarBanco("bemtevi_backup_origem"));
    origem = conectar(urlOrigem, { connection: { TimeZone: "UTC" } });
    await prepararComoSupabase(origem, { sinteticos: true });
    // Dados de todos os tipos que a sincronização envolve (como em tests/banco/fase20-backup.test.mjs).
    await carregarListas(comoPGlite(origem), { manifesto: manifestoMma, arquivos: { "flora.csv": bytes } });
    await origem.unsafe(`
      insert into protegido.licenca_do_lote (lote_id, licenca, evidencia) select id, 'CC-BY-4.0', '[SINTÉTICO]' from protegido.lote where descricao = 'sintetico-taxonomia';
      insert into protegido.regra_nome_popular (alvo, chave, motivo, evidencia, proposta_por) values ('chave', 'sintetico arvore de teste', 'outro', '[SINTÉTICO]', '[SINTÉTICO]');
      insert into protegido.decisao_regra_nome_popular (regra_id, situacao, decidido_por, justificativa) select id, 'aprovada', 'x', 'x' from protegido.regra_nome_popular;
      insert into protegido.tratamento_nome_popular (nome_popular_id, tipos, justificativa, fonte_documental, proposta_por)
        select id, array['correcao_ortografica'], 'x', 'x', 'x' from protegido.nome_popular_recebido order by id limit 1;
      insert into protegido.nome_popular_tratado (tratamento_id, ordem, nome) select id, 1, '[SINTÉTICO] tratada' from protegido.tratamento_nome_popular;
      insert into protegido.decisao_tratamento_nome_popular (tratamento_id, situacao, decidido_por, justificativa) select id, 'aprovada', 'x', 'x' from protegido.tratamento_nome_popular;
      select protegido.reconstruir_indice_busca();`);
    // Precisão numérica: escala ("1002.0") e valor acima de 2^53.
    await origem.unsafe(`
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
    for (const d of drivers) await d.encerrar().catch(() => {});
    await origem?.end();
    await cluster?.encerrar();
    if (pasta) await rm(pasta, { recursive: true, force: true });
  });

  test("exporta pelo adaptador (função backup, driver real): tabelas, contagens, MD5, SHA-256, registro e estrutura", async () => {
    manifesto = await exportar(join(pasta, "completo"));
    const porTabela = Object.fromEntries(manifesto.tabelas.map((t) => [t.tabela, t]));
    for (const t of ["fonte", "lote", "arquivo_original", "licenca_do_lote", "avaliacao_nacional_recebida", "regra_nome_popular", "tratamento_nome_popular", "ocorrencia", "ocorrencia_recebida"]) assert.ok(porTabela[t], t);
    assert.deepEqual(porTabela.ocorrencia.geometrias, ["geom"]);
    // Contagens do manifesto = contagens do banco.
    for (const t of manifesto.tabelas) assert.equal(t.linhas, (await origem.unsafe(`select count(*)::int as n from protegido.${t.tabela}`))[0].n, t.tabela);
    // Registro do Supabase: 18 migrações, SHA-256 igual ao dos arquivos locais.
    assert.equal(manifesto.migracoes.length, 19);
    const { listarMigracoes } = await import("../../scripts/banco/local.mjs");
    const locais = new Map((await listarMigracoes()).map((m) => [m.nome, m.sha256]));
    for (const m of manifesto.migracoes) assert.equal(m.sha256, locais.get(m.nome), m.nome);
    for (const t of manifesto.tabelas) assert.equal(createHash("sha256").update(await readFile(join(pasta, "completo", t.arquivo), "utf8")).digest("hex"), t.sha256_arquivo);
  });

  test("restaura em banco novo: contagens, MD5, estrutura, chaves estrangeiras, views públicas, precisão numérica e geometria", async () => {
    const novo = await bancoNovo();
    const r = await restaurarBackup(join(pasta, "completo"), novo);
    assert.deepEqual(r.problemas, []);
    assert.equal(r.tabelas, manifesto.tabelas.length);
    assert.ok(r.chaves_estrangeiras > 10, `${r.chaves_estrangeiras} chaves estrangeiras conferidas`);
    assert.deepEqual((await novo.query("select incerteza_m::text as v from protegido.ocorrencia where incerteza_m is not null order by 1")).rows.map((x) => x.v), ["1002.0", "12345678901234567.125"]);
    const geo = (s) => s.unsafe("select id::text, extensions.st_srid(geom) as srid, extensions.st_asewkb(geom)::text as ewkb from protegido.ocorrencia order by id");
    const [a, b] = [await geo(origem), (await novo.query("select id::text, extensions.st_srid(geom) as srid, extensions.st_asewkb(geom)::text as ewkb from protegido.ocorrencia order by id")).rows];
    assert.deepEqual(b.map((x) => ({ ...x })), a.map((x) => ({ ...x })), "geometrias idênticas (EWKB, SRID)");
    assert.equal((await novo.query("select has_table_privilege('bemtevi_leitura', 'publico.avaliacao_iucn', 'SELECT') as l")).rows[0].l, false);
    // Sequências ajustadas: a próxima inserção não colide.
    await novo.exec("insert into protegido.fonte (codigo, nome, papel, url) values ('teste-sintetico-pos', '[SINTÉTICO] pós-restauração', 'taxonomia', 'https://teste.invalid/p')");
    await novo.exec("insert into protegido.lote (fonte_codigo, descricao, versao_conector, situacao, concluido_em) values ('teste-sintetico-pos', 'pos', 'teste', 'ok', now())");
    await novo.close();
  });

  test("ida e volta: exportar o banco restaurado dá os mesmos MD5 e a mesma estrutura", async () => {
    const novo = await bancoNovo();
    await restaurarBackup(join(pasta, "completo"), novo);
    const m2 = await exportarBackup((fn) => novo.transaction(async (tx) => {
      await tx.exec("set transaction isolation level repeatable read, read only");
      return fn(async (s, p = []) => (await tx.query(s, p)).rows);
    }), join(pasta, "volta"));
    assert.deepEqual(m2.tabelas.map((t) => [t.tabela, t.linhas, t.md5]), manifesto.tabelas.map((t) => [t.tabela, t.linhas, t.md5]));
    // estrutura_sha256 é o hash do arquivo (a ordem das linhas do catálogo pode variar); a estrutura se compara item a item.
    const ler = async (d) => JSON.parse(await readFile(join(pasta, d, "estrutura.json"), "utf8"));
    assert.deepEqual(comparar(await ler("completo"), await ler("volta")), {});
    await novo.close();
  });

  test("recusas: arquivo de dados alterado, estrutura alterada, migração com outro SHA-256, migração desconhecida, formato desconhecido", async () => {
    const casos = [
      ["dados", (dir) => alterar(join(dir, "regra_nome_popular.ndjson"), (t) => t.replace("outro", "marcador_sem_nome")), /regra_nome_popular\.ndjson: SHA-256 diferente/],
      ["estrutura", (dir) => alterar(join(dir, "estrutura.json"), (t) => t.replace('"colunas":{', '"colunas":{"protegido.inventada.x":"text",')), /estrutura\.json: SHA-256 diferente/],
      ["migracao", (dir) => alterarManifesto(dir, (m) => { m.migracoes[0].sha256 = "0".repeat(64); }), /SHA-256 diferente do backup/],
      ["desconhecida", (dir) => alterarManifesto(dir, (m) => { m.migracoes.push({ nome: "20991231000000_inexistente.sql", sha256: "0".repeat(64) }); }), /ausente nos arquivos locais/],
      ["formato", (dir) => alterarManifesto(dir, (m) => { m.formato = "bem-te-vi/backup-logico@2"; }), /formato de backup não suportado/],
    ];
    for (const [nome, estragar, erro] of casos) {
      const dir = join(pasta, `alterado-${nome}`);
      await exportar(dir);
      await estragar(dir);
      const novo = await bancoNovo();
      await assert.rejects(restaurarBackup(dir, novo), erro, nome);
      await novo.close();
    }
  });

  test("manifesto com contagem ou MD5 adulterado: a restauração aponta o problema", async () => {
    const dir = join(pasta, "md5");
    await exportar(dir);
    await alterarManifesto(dir, (m) => { m.tabelas.find((t) => t.tabela === "fonte").md5 = "0".repeat(32); });
    const novo = await bancoNovo();
    const r = await restaurarBackup(dir, novo);
    assert.equal(r.problemas.length, 1);
    assert.match(r.problemas[0], /^fonte: /);
    await novo.close();
  });

  test("fuso: exportação ou restauração fora de UTC é recusada", async () => {
    const fora = conectar(urlOrigem);
    await assert.rejects(exportarBackup((fn) => fora.begin("read only", (tx) => fn((s, p = []) => (p.length ? tx.unsafe(s, p) : tx.unsafe(s)))), join(pasta, "fuso")), /exige UTC/);
    await fora.end();
    const novo = comoPGlite(conectar((await cluster.criarBanco("bemtevi_restaurado_fuso")).url));
    await assert.rejects(restaurarBackup(join(pasta, "completo"), novo), /exige UTC/);
    await novo.close();
  });

  test("a pasta temporária fica fora do repositório e é apagada no fim", () => {
    assert.ok(!pasta.startsWith(join(import.meta.dirname, "..", "..")));
    assert.ok(existsSync(pasta));
  });
});

async function alterar(arquivo, fn) {
  await writeFile(arquivo, fn(await readFile(arquivo, "utf8")));
}
async function alterarManifesto(dir, fn) {
  const m = JSON.parse(await readFile(join(dir, "manifesto.json"), "utf8"));
  fn(m);
  await writeFile(join(dir, "manifesto.json"), JSON.stringify(m));
}
