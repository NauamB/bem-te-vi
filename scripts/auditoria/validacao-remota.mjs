// Validação REMOTA do Supabase, SOMENTE LEITURA (Fase 20.1; roteiro em docs/operacao/VALIDACAO_REMOTA.md).
//
//   node --use-system-ca scripts/auditoria/validacao-remota.mjs <arquivo-de-saida.json>
//
// Parte A — credencial administrativa (SUPABASE_DB_URL), usada SÓ para metadados que o papel do site não enxerga por
// projeto (registro de migrações e catálogo de privilégios), dentro de BEGIN READ ONLY, só com SELECT. Nada de
// SET ROLE, nada de escrita. Não é usada para ler dados nem para repetir consulta que falhou com o papel do site.
// Parte B — papel do site (BANCO_LEITURA_URL, bemtevi_site), pela ponte scripts/auditoria/consulta-remota.mjs:
// contagens, existência das views exigidas pelo código, negação de acesso a protegido, rotas da API (funções de
// lib/api/v1.ts) com tempos e a auditoria de consistência da amostra.
// Parte C (revisão final de prontidão) — mesma credencial da parte A, READ ONLY: modo do pooler, P2–P6 de
// PRIVILEGIOS_E_CREDENCIAIS.md, contagens de nomes e o tempo da consulta do índice (scripts/auditoria/prontidao.mjs).
// Nenhuma string de conexão é impressa. Falhas são registradas, nunca corrigidas.
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { conectarRemoto, inspecionar } from "../banco/remoto.mjs";
import { listarMigracoes } from "../banco/local.mjs";
import { criarConsultaRemota } from "./consulta-remota.mjs";
import { verificarProntidao } from "./prontidao.mjs";

const saida = process.argv[2];
if (!saida) throw new Error("informe o arquivo de saída");
const relatorio = { iniciado_em: new Date().toISOString(), A: {}, B: {} };
const registrarErro = (e) => ({ erro: String(e?.message ?? e).replace(/postgres(ql)?:\/\/\S+/g, "[conexão omitida]"), codigo: e?.code ?? null });

// ---------- Parte A: metadados (administrador, READ ONLY) ----------
const admin = conectarRemoto();
try {
  relatorio.A.inspecao = await inspecionar(admin);
  relatorio.A.catalogo = await admin.begin("read only", async (tx) => {
    const historico = await tx`select version, name, statements from supabase_migrations.schema_migrations order by version`;
    const locais = await listarMigracoes();
    const migracoes = locais.map((m) => {
      const [, version] = m.nome.match(/^(\d{14})_/);
      const remota = historico.find((h) => h.version === version);
      const sha = remota?.statements?.length === 1 ? createHash("sha256").update(remota.statements[0]).digest("hex") : null;
      return { nome: m.nome, aplicada: Boolean(remota), sha256_local: m.sha256, sha256_remoto: sha, igual: remota ? sha === m.sha256 : null };
    });
    const soRemotas = historico.filter((h) => !locais.some((m) => m.nome.startsWith(h.version))).map((h) => `${h.version}_${h.name}`);
    const viewsPublico = (await tx`select viewname from pg_views where schemaname = 'publico' order by 1`).map((r) => r.viewname);
    const privLeitura = await tx`
      select n.nspname as schema, c.relname as objeto, c.relkind as tipo,
             has_table_privilege('bemtevi_leitura', c.oid, 'SELECT') as select_, has_table_privilege('bemtevi_leitura', c.oid, 'INSERT') as insert_,
             has_table_privilege('bemtevi_leitura', c.oid, 'UPDATE') as update_, has_table_privilege('bemtevi_leitura', c.oid, 'DELETE') as delete_
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('protegido', 'publico') and c.relkind in ('r', 'v', 'm') order by 1, 2`;
    const schemas = await tx`
      select p.papel, s.nspname as schema, has_schema_privilege(p.papel, s.oid, 'USAGE') as usage_, has_schema_privilege(p.papel, s.oid, 'CREATE') as create_
      from pg_namespace s cross join (values ('bemtevi_leitura'), ('bemtevi_site'), ('anon'), ('authenticated')) as p(papel)
      where s.nspname in ('protegido', 'publico', 'extensions') and exists (select 1 from pg_roles r where r.rolname = p.papel) order by 1, 2`;
    const anonAuth = await tx`
      select p.papel, count(*) filter (where has_table_privilege(p.papel, c.oid, 'SELECT'))::int as objetos_com_select
      from pg_class c join pg_namespace n on n.oid = c.relnamespace cross join (values ('anon'), ('authenticated')) as p(papel)
      where n.nspname in ('protegido', 'publico') and c.relkind in ('r', 'v', 'm') group by 1`;
    const site = await tx`
      select r.rolname, r.rolcanlogin, r.rolsuper, r.rolcreaterole, r.rolcreatedb, r.rolbypassrls,
             array(select g.rolname from pg_auth_members m join pg_roles g on g.oid = m.roleid where m.member = r.oid order by 1) as membro_de
      from pg_roles r where r.rolname in ('bemtevi_site', 'bemtevi_leitura') order by 1`;
    const rls = await tx`select count(*)::int as tabelas, count(*) filter (where c.relrowsecurity)::int as com_rls
      from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'protegido' and c.relkind = 'r'`;
    return {
      migracoes, migracoes_so_remotas: soRemotas, views_publico: viewsPublico,
      privilegios_bemtevi_leitura: {
        escrita_em_algum_objeto: privLeitura.filter((p) => p.insert_ || p.update_ || p.delete_).map((p) => `${p.schema}.${p.objeto}`),
        select_em_protegido: privLeitura.filter((p) => p.schema === "protegido" && p.select_).map((p) => p.objeto),
        publico_sem_select: privLeitura.filter((p) => p.schema === "publico" && !p.select_).map((p) => p.objeto),
        publico_com_select: privLeitura.filter((p) => p.schema === "publico" && p.select_).length,
      },
      schemas, anon_authenticated: anonAuth, papeis_do_site: site, rls_protegido: rls[0],
    };
  });
  // Parte C — prontidão para a execução controlada (revisão final): mesma credencial e mesmo modo READ ONLY da parte A.
  // Pooler: três transações seguidas na mesma conexão caem no mesmo processo do servidor só em modo de sessão (ou
  // conexão direta); em modo de transação, podem cair em processos diferentes.
  relatorio.C = {};
  const pids = [];
  for (let i = 0; i < 3; i++) pids.push((await admin.begin("read only", (tx) => tx`select pg_backend_pid() as pid`))[0].pid);
  relatorio.C.pooler = { pids, modo_de_sessao: new Set(pids).size === 1, porta: new URL(process.env.SUPABASE_DB_URL).port };
  relatorio.C.prontidao = await admin.begin("read only", (tx) => verificarProntidao(tx));
} catch (e) {
  relatorio.A.falha = registrarErro(e);
} finally {
  await admin.end();
}

// ---------- Parte B: papel do site (READ ONLY) ----------
const { consultar, papel, encerrar } = criarConsultaRemota();
relatorio.B.papel = papel;
const tentar = async (rotulo, sql, parametros = []) => {
  const t = Date.now();
  try {
    const linhas = await consultar(sql, parametros);
    return { rotulo, ok: true, ms: Date.now() - t, linhas: linhas.map((l) => ({ ...l })) };
  } catch (e) {
    return { rotulo, ok: false, ms: Date.now() - t, ...registrarErro(e), causa: e?.causa ?? null };
  }
};
try {
  relatorio.B.identidade = await tentar("identidade", "select current_user as usuario, session_user as sessao, current_setting('transaction_read_only') as somente_leitura, version() as versao");
  relatorio.B.views_exigidas = await tentar(
    "views exigidas pelo código",
    `select v as view, to_regclass(v) is not null as existe from unnest(array['publico.busca_palavra','publico.nome_popular','publico.avaliacao_nacional',
      'publico.avaliacao_iucn','publico.especie','publico.ocorrencia','publico.ocorrencia_celula','publico.municipio_mapa','publico.fonte','publico.lote',
      'publico.conjunto_dados','publico.distribuicao','publico.perfil','publico.nome_cientifico','publico.busca']) as v`,
  );
  relatorio.B.colunas_nome_popular = await tentar("colunas de publico.nome_popular",
    "select column_name from information_schema.columns where table_schema = 'publico' and table_name = 'nome_popular' order by ordinal_position");
  relatorio.B.contagens = [
    await tentar("ocorrências públicas", "select count(*)::int as n from publico.ocorrencia_celula"),
    await tentar("sem espécie", "select count(*)::int as n from publico.ocorrencia_celula where especie_id is null"),
    await tentar("por licença", "select licenca_efetiva, count(*)::int as n from publico.ocorrencia_celula group by 1 order by 1"),
    await tentar("só por município", "select count(*)::int as n from publico.ocorrencia_celula where protecao = 'municipio'"),
    await tentar("por grupo", "select grupo, count(*)::int as n from publico.ocorrencia_celula group by 1 order by 1"),
    await tentar("espécies", "select referencia, count(*)::int as n from publico.especie group by 1 order by 1"),
    await tentar("conjuntos publicados", "select licenca, count(*)::int as n from publico.conjunto_dados group by 1 order by 1"),
    await tentar("fontes", "select codigo, papel, termos_de_uso is not null as tem_termos from publico.fonte order by 1"),
    await tentar("lotes", "select id, fonte_codigo, versao_fonte, doi from publico.lote order by id"),
    await tentar("nomes populares", "select count(*)::int as n from publico.nome_popular"),
    await tentar("municípios", "select count(*)::int as n from publico.municipio_mapa"),
  ];
  // Acesso negado esperado: o papel do site não lê protegido.
  relatorio.B.negacao_protegido = await tentar("select em protegido.especie (deve ser negado)", "select 1 from protegido.especie limit 1");
  // Amostra da auditoria: ids conferidos pelo nome.
  relatorio.B.amostra = await tentar("amostra por id", "select id::int8 as id, nome, grupo, referencia, sensivel from publico.especie where id = any($1::bigint[]) order by id",
    [[2777, 40412, 59378, 18302, 5096, 58552, 24271, 24213, 4071, 8876, 22992, 52731, 2371, 33727, 33775, 58028, 59568, 58299]]);

  // Rotas da API (mesmas funções do site), 3 repetições cada.
  const v1 = await import("../../lib/api/v1.ts");
  const u = (s) => new URLSearchParams(s);
  const rotas = [
    ["GET /api/v1/especies?q=tabebuia", () => v1.rotaEspecies(u("q=tabebuia"), consultar)],
    ["GET /api/v1/especies?q=cactus", () => v1.rotaEspecies(u("q=cactus"), consultar)],
    ["GET /api/v1/especies?q=pequi", () => v1.rotaEspecies(u("q=pequi"), consultar)],
    ["GET /api/v1/especies?q=Haasica", () => v1.rotaEspecies(u("q=Haasica"), consultar)],
    ["GET /api/v1/especies/5096", () => v1.rotaEspecie("5096", u(""), consultar)],
    ["GET /api/v1/distribuicao/municipios", () => v1.rotaMunicipios(u(""), consultar)],
    ["GET /api/v1/distribuicao/celulas", () => v1.rotaCelulas(u(""), consultar)],
    ["GET /api/v1/distribuicao/municipios?especie=5096", () => v1.rotaMunicipios(u("especie=5096"), consultar)],
    ["GET /api/v1/ocorrencias?especie=5096", () => v1.rotaOcorrencias(u("especie=5096"), consultar)],
    ["GET /api/v1/territorio/municipios", () => v1.rotaMalha(u(""), consultar)],
    ["GET /api/v1/fontes", () => v1.rotaFontes(u(""), consultar)],
  ];
  relatorio.B.rotas = [];
  for (const [rotulo, f] of rotas) {
    const tempos = [];
    let status;
    let resumo;
    for (let i = 0; i < 3; i++) {
      const t = Date.now();
      const r = await f();
      tempos.push(Date.now() - t);
      status = r.status;
      const corpo = await r.json();
      resumo = status === 200
        ? (corpo.dados.especies?.slice(0, 5).map((e) => `${e.nome} (${e.ocorrencias_publicas})`) ?? { total: corpo.dados.total, chaves: Object.keys(corpo.dados) })
        : corpo.erro;
    }
    relatorio.B.rotas.push({ rotulo, status, ms: tempos, resumo });
  }
  // Auditoria de consistência da amostra (só leitura), espécie a espécie: falha de uma não impede as outras.
  const { auditarEspecie } = await import("./consistencia.mjs");
  relatorio.B.auditoria = [];
  for (const id of [2777, 40412, 59378, 18302, 5096, 58552, 24271, 24213, 4071, 8876, 22992, 52731, 2371, 33727, 33775, 58028, 59568, 58299]) {
    try {
      const r = await auditarEspecie(consultar, id);
      relatorio.B.auditoria.push({ id, verificacoes: r.length, falhas: r.filter((x) => !x.ok) });
    } catch (e) {
      relatorio.B.auditoria.push({ id, erro: registrarErro(e).erro });
    }
  }
} finally {
  await encerrar();
}
relatorio.terminado_em = new Date().toISOString();
await writeFile(saida, JSON.stringify(relatorio, null, 2));
console.log(`relatório gravado (${saida})`);
